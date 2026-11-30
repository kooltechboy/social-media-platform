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

    // 2. Resolve creator_accounts & verify KYC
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

    // 3. Provision/resolve double-entry ledger accounts via ensure_ledger_account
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

    // 4. Verify sufficient ledger balance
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
      String(rawIdempKey || '').trim() ||
      `payout_${creatorAcc.id}_${Date.now()}_${randomUUID().slice(0, 8)}`;

    // 5. Optional live PayPal disbursement when recipientEmail is supplied and adapter configured
    let providerPayoutId: string | null = null;
    let payoutState: 'queued' | 'processing' | 'paid' = 'queued';

    if (recipientEmail && resolvedProvider === 'paypal') {
      const paypalAdapter = new PayPalAdapter();
      if (paypalAdapter.isConfigured) {
        const payoutResult = await paypalAdapter.createPayout({
          recipientId: creatorAcc.profile_id,
          recipientEmail: String(recipientEmail).trim(),
          amountMinor: resolvedAmountMinor,
          currency: normalizedCurrency,
          idempotencyKey,
          note: `TUKUBI creator payout for ${creatorAcc.profile_id}`,
        });

        if (!payoutResult.success) {
          return NextResponse.json(
            { error: payoutResult.errorMessage || 'PayPal payout failed' },
            { status: 502 }
          );
        }

        providerPayoutId = payoutResult.providerPayoutId || null;
        payoutState = payoutResult.status === 'succeeded' ? 'paid' : 'processing';
      }
    }

    // 6. Record PAYOUT transaction in payment_transactions to obtain UUID transaction_id
    let ledgerTransactionId = randomUUID();
    const { data: payoutTx } = await supabase
      .from('payment_transactions')
      .insert({
        idempotency_key: idempotencyKey,
        transaction_type: 'PAYOUT',
        status: payoutState === 'paid' ? 'COMPLETED' : 'PROCESSING',
        payer_id: null,
        recipient_id: creatorAcc.profile_id,
        creator_id: creatorAcc.profile_id,
        provider: resolvedProvider,
        provider_transaction_id: providerPayoutId,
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

    // 7. Insert payout record aligned strictly with 00011_payments_engine.sql schema
    const { data: payoutRecord, error: payoutError } = await supabase
      .from('payouts')
      .insert({
        creator_account_id: creatorAcc.id,
        amount_minor: resolvedAmountMinor,
        currency: normalizedCurrency,
        provider: resolvedProvider,
        provider_payout_id: providerPayoutId,
        state: payoutState,
        ledger_transaction_id: ledgerTransactionId,
        idempotency_key: idempotencyKey,
        paid_at: payoutState === 'paid' ? new Date().toISOString() : null,
      })
      .select()
      .single();

    if (payoutError || !payoutRecord) {
      console.error('[payouts] Payout record insertion failed:', payoutError);
      return NextResponse.json(
        { error: payoutError?.message || 'Failed to persist payout record' },
        { status: 500 }
      );
    }

    // 8. Post balanced double-entry ledger entries (Creator Pending Debit + Clearing Credit = 0)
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
      throw new Error(`Ledger entries insertion failed: ${ledgerError.message}`);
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
