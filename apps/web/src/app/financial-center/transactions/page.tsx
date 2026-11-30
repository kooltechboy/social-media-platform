import React from 'react';
import {
  createSupabaseServerClient,
  getCurrentUser,
} from '../../../lib/supabase/server';
import TransactionHistoryTable, {
  type TransactionEntryView,
  type PaymentTransactionView,
} from '../../../components/financial-center/transaction-history-table';
import PaypalReturnSync from '../../../components/financial-center/paypal-return-sync';

export const dynamic = 'force-dynamic';

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams?: Promise<{ status?: string; intentId?: string; token?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const user = await getCurrentUser();
  if (!user) return null;

  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  // 1. Fetch user payment_transactions (as payer or recipient)
  const [payTxRes, accountsRes] = await Promise.all([
    supabase
      .from('payment_transactions')
      .select('id, transaction_type, gross_amount_minor, platform_fee_minor, processing_fee_minor, net_amount_minor, currency, provider, status, payer_id, recipient_id, created_at')
      .or(`payer_id.eq.${user.id},recipient_id.eq.${user.id}`)
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('ledger_accounts')
      .select('id, account_type, currency')
      .eq('owner_id', user.id)
      .in('account_type', ['Payments_wallet', 'creator_pending']),
  ]);

  const MODEL_A_TYPES = new Set(['TUKUBI_SUBSCRIPTION', 'AD_PAYMENT', 'BOOST_PAYMENT']);
  const paymentTransactions: PaymentTransactionView[] = (payTxRes.data ?? []).map((t: any) => ({
    id: t.id,
    transactionType: t.transaction_type,
    amountMinor: Number(t.gross_amount_minor || 0),
    feeAmountMinor: Number(t.platform_fee_minor || 0) + Number(t.processing_fee_minor || 0),
    netAmountMinor: Number(t.net_amount_minor || 0),
    currency: t.currency || 'USD',
    provider: t.provider || 'paypal',
    state: t.status || 'COMPLETED',
    modelType: MODEL_A_TYPES.has(t.transaction_type) ? 'MODEL_A' : 'MODEL_B',
    role: t.payer_id === user.id ? 'PAYER' : 'RECIPIENT',
    createdAt: t.created_at,
  }));

  // 2. Fetch double-entry ledger entries
  const userAccounts = accountsRes.data ?? [];
  const accountIds = userAccounts.map((a: any) => a.id);
  const accountTypeMap = new Map(
    userAccounts.map((a: any) => [a.id, a.account_type]),
  );
  const currencyMap = new Map(
    userAccounts.map((a: any) => [a.id, a.currency || 'USD']),
  );

  let entries: TransactionEntryView[] = [];

  if (accountIds.length > 0) {
    const { data: dbEntries } = await supabase
      .from('ledger_entries')
      .select(
        'id, transaction_id, account_id, amount, entry_type, description, created_at',
      )
      .in('account_id', accountIds)
      .order('created_at', { ascending: false })
      .limit(50);

    entries = (dbEntries ?? []).map((e: any) => ({
      id: e.id,
      transactionId: e.transaction_id,
      amountMinor: Number(e.amount),
      currency: currencyMap.get(e.account_id) || 'USD',
      entryType: e.entry_type,
      description: e.description,
      accountType: accountTypeMap.get(e.account_id) || 'account',
      createdAt: e.created_at,
    }));
  }

  return (
    <div className="space-y-6">
      <PaypalReturnSync
        mode="capture"
        intentId={params.intentId}
        token={params.token}
        returnStatus={params.status}
      />
      <TransactionHistoryTable
        paymentTransactions={paymentTransactions}
        entries={entries}
      />
    </div>
  );
}
