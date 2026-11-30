import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { createServiceSupabaseClient, getStaffUser } from '@/lib/supabase/server';
import {
  LedgerOrchestrator,
  PayPalAdapter,
  sumLedgerMinorUnits,
} from '@caribbean/payments';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  try {
    // 1. Auth check
    const user = await getStaffUser('admin');
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized: admin access required' }, { status: 401 });
    }

    const body = await request.json();
    const {
      creatorId,
      creatorAccountId,
      amount,
      amountMinor: rawAmountMinor,
      currency = 'USD',
      payoutMethod,
      provider,
      recipientEmail,
      idempotencyKey: rawIdempKey,
    } = body;

    const targetCreator = String(creatorAccountId || creatorId || '').trim();
    const resolvedAmountMinor = Number(rawAmountMinor ?? amount);
    const resolvedProvider = String(provider || payoutMethod || 'paypal').trim().toLowerCase();
    const normalizedCurrency = String(currency || 'USD').trim().toUpperCase();
    const explicitIdempKey = String(rawIdempKey || '').trim();

    if (
      !targetCreator ||
      !UUID_REGEX.test(targetCreator) ||
      !Number.isSafeInteger(resolvedAmountMinor) ||
      resolvedAmountMinor <= 0
    ) {
      return NextResponse.json(
        { error: 'Valid creatorId UUID and positive integer amountMinor are required' },
        { status: 400 }
      );
    }

    const supabase = await createServiceSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ error: 'Database service unavailable' }, { status: 503 });
    }

    // 2. Idempotency short-circuit FIRST before external calls or balance/ledger mutations
    if (explicitIdempKey) {
      const { data: existingPayout } = await supabase
        .from('payouts')
        .select('*')
        .eq('idempotency_key', explicitIdempKey)
        .maybeSingle();

      if (existingPayout) {
        return NextResponse.json({
          success: true,
          duplicate: true,
          payout: existingPayout,
        });
      }
    }

    // 3. Resolve creator_accounts & verify KYC
    const { data: creatorAcc, error: creatorErr } = await supabase
      .from('creator_accounts')
      .select('id, profile_id, kyc_status, payout_threshold_minor')
      .or(`id.eq.${targetCreator},profile_id.eq.${targetCreator}`)
      .maybeSingle();

    if (creatorErr || !creatorAcc) {
      return NextResponse.json({ error: 'Creator account not found' }, { status: 404 });
    }

    if (creatorAcc.kyc_status !== 'verified') {
      return NextResponse.json(
        { error: 'Creator KYC verification required before payout' },
        { status: 403 }
      );
    }

    // 4. Provision/resolve double-entry ledger accounts via ensure_ledger_account
    const clearingAccountType =
      resolvedProvider === 'stripe' ? 'stripe_escrow' : 'paypal_escrow';

    const [creatorPendingRes, clearingAccRes] = await Promise.all([
      supabase.rpc('ensure_ledger_account', {
        p_owner_id: creatorAcc.profile_id,
        p_account_type: 'creator_pending',
        p_currency: normalizedCurrency,
      }),
      supabase.rpc('ensure_ledger_account', {
        p_owner_id: creatorAcc.profile_id,
        p_account_type: clearingAccountType,
        p_currency: normalizedCurrency,
      }),
    ]);

    const creatorPendingAccId = creatorPendingRes.data as string | null;
    const clearingAccId = clearingAccRes.data as string | null;

    if (!creatorPendingAccId || !clearingAccId) {
      return NextResponse.json(
        { error: 'Failed to resolve creator ledger accounts' },
        { status: 500 }
      );
    }

    // 5. Verify sufficient ledger balance
    const { data: existingEntries, error: entriesErr } = await supabase
      .from('ledger_entries')
      .select('amount')
      .eq('account_id', creatorPendingAccId);

    if (entriesErr) {
      return NextResponse.json(
        { error: 'Failed to inspect creator ledger balance' },
        { status: 500 }
      );
    }

    const availableMinor = sumLedgerMinorUnits(existingEntries ?? []);
    if (availableMinor < resolvedAmountMinor) {
      return NextResponse.json(
        {
          error: `Insufficient creator ledger balance (${availableMinor} < ${resolvedAmountMinor})`,
        },
        { status: 400 }
      );
    }

    const idempotencyKey =
      explicitIdempKey ||
      `payout_${creatorAcc.id}_${Date.now()}_${randomUUID().slice(0, 8)}`;

    const paypalAdapter =
      recipientEmail && resolvedProvider === 'paypal' ? new PayPalAdapter() : null;
    const willExecutePayPal = Boolean(paypalAdapter && paypalAdapter.isConfigured);
    const initialPayoutState: 'queued' | 'processing' = willExecutePayPal ? 'processing' : 'queued';

    // 6. Reserve funds FIRST in DB (payment_transactions + payouts + debit ledger_entries)
    let ledgerTransactionId = randomUUID();
    const { data: payoutTx } = await supabase
      .from('payment_transactions')
      .insert({
        idempotency_key: idempotencyKey,
        transaction_type: 'PAYOUT',
        status: 'PROCESSING',
        payer_id: null,
        recipient_id: creatorAcc.profile_id,
        creator_id: creatorAcc.profile_id,
        provider: resolvedProvider,
        provider_transaction_id: null,
        gross_amount_minor: resolvedAmountMinor,
        platform_fee_minor: 0,
        processing_fee_minor: 0,
        tax_minor: 0,
        net_amount_minor: resolvedAmountMinor,
        currency: normalizedCurrency,
        metadata: {
          creatorAccountId: creatorAcc.id,
          recipientEmail: recipientEmail || null,
          initiatedByAdminId: user.id,
        },
      })
      .select('id')
      .single();

    if (payoutTx?.id) {
      ledgerTransactionId = payoutTx.id;
    }

    const { data: payoutRecord, error: payoutError } = await supabase
      .from('payouts')
      .insert({
        creator_account_id: creatorAcc.id,
        amount_minor: resolvedAmountMinor,
        currency: normalizedCurrency,
        provider: resolvedProvider,
        provider_payout_id: null,
        state: initialPayoutState,
        ledger_transaction_id: ledgerTransactionId,
        idempotency_key: idempotencyKey,
        paid_at: null,
      })
      .select()
      .single();

    if (payoutError?.code === '23505') {
      const { data: raceExisting } = await supabase
        .from('payouts')
        .select('*')
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();
      if (raceExisting) {
        return NextResponse.json({
          success: true,
          duplicate: true,
          payout: raceExisting,
        });
      }
    }

    if (payoutError || !payoutRecord) {
      if (payoutTx?.id) {
        await supabase
          .from('payment_transactions')
          .update({ status: 'FAILED', updated_at: new Date().toISOString() })
          .eq('id', payoutTx.id);
      }
      console.error('[payouts] Payout record insertion failed:', payoutError);
      return NextResponse.json(
        { error: payoutError?.message || 'Failed to persist payout record' },
        { status: 500 }
      );
    }

    const ledger = new LedgerOrchestrator();
    const ledgerPair = ledger.createDoubleEntryPayload({
      transactionId: ledgerTransactionId,
      sourceAccountId: creatorPendingAccId,
      destinationAccountId: clearingAccId,
      amount: resolvedAmountMinor,
      currency: normalizedCurrency,
      idempotencyKey,
      description: `Creator payout (${resolvedProvider}) for ${creatorAcc.id}`,
    });

    const { error: ledgerError } = await supabase
      .from('ledger_entries')
      .insert([ledgerPair.debitEntry, ledgerPair.creditEntry]);

    if (ledgerError) {
      await supabase
        .from('payouts')
        .update({ state: 'failed' })
        .eq('id', payoutRecord.id);
      throw new Error(`Ledger entries insertion failed: ${ledgerError.message}`);
    }

    // 7. Execute external PayPal disbursement AFTER funds are safely debited in ledger
    if (willExecutePayPal && paypalAdapter) {
      const payoutResult = await paypalAdapter.createPayout({
        recipientId: creatorAcc.profile_id,
        recipientEmail: String(recipientEmail).trim(),
        amountMinor: resolvedAmountMinor,
        currency: normalizedCurrency,
        idempotencyKey,
        note: `TUKUBI creator payout for ${creatorAcc.profile_id}`,
      });

      if (!payoutResult.success) {
        const reversalPair = ledger.createReversalPayload(
          ledgerTransactionId,
          ledgerTransactionId,
          creatorPendingAccId,
          clearingAccId,
          resolvedAmountMinor,
          idempotencyKey,
          payoutResult.errorMessage || 'PayPal payout failed',
          normalizedCurrency
        );

        await supabase
          .from('ledger_entries')
          .insert([reversalPair.debitEntry, reversalPair.creditEntry]);

        await supabase
          .from('payouts')
          .update({ state: 'failed' })
          .eq('id', payoutRecord.id);

        await supabase
          .from('payment_transactions')
          .update({ status: 'FAILED', updated_at: new Date().toISOString() })
          .eq('id', ledgerTransactionId);

        return NextResponse.json(
          { error: payoutResult.errorMessage || 'PayPal payout failed' },
          { status: 502 }
        );
      }

      const finalState: 'paid' | 'processing' =
        payoutResult.status === 'succeeded' ? 'paid' : 'processing';
      const paidAt = finalState === 'paid' ? new Date().toISOString() : null;
      const providerPayoutId = payoutResult.providerPayoutId || null;

      await supabase
        .from('payouts')
        .update({
          provider_payout_id: providerPayoutId,
          state: finalState,
          paid_at: paidAt,
        })
        .eq('id', payoutRecord.id);

      await supabase
        .from('payment_transactions')
        .update({
          provider_transaction_id: providerPayoutId,
          status: finalState === 'paid' ? 'COMPLETED' : 'PROCESSING',
          updated_at: new Date().toISOString(),
        })
        .eq('id', ledgerTransactionId);

      return NextResponse.json({
        success: true,
        payout: {
          ...payoutRecord,
          provider_payout_id: providerPayoutId,
          state: finalState,
          paid_at: paidAt,
        },
      });
    }

    return NextResponse.json({
      success: true,
      payout: payoutRecord,
    });
  } catch (error) {
    console.error('[payout] Error:', error);
    return NextResponse.json({ error: 'Payout failed' }, { status: 500 });
  }
}
