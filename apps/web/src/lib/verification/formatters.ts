export function getSafeHttpsUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function formatTriggerReason(reason: string): string {
  if (reason === 'handle_change_rereview') return 'Handle Change Re-Review';
  if (reason === 'display_name_rereview') return 'Display Name Re-Review';
  return 'Applicant Request';
}

export function getVerificationStatusPillClass(status: string): string {
  switch (status) {
    case 'approved':
      return 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300';
    case 'pending':
      return 'bg-brand-goldenHour/15 border-brand-goldenHour/40 text-brand-goldenHour';
    case 'resubmission_required':
      return 'bg-orange-500/15 border-orange-500/40 text-orange-300';
    case 'rejected':
    case 'revoked':
      return 'bg-rose-500/15 border-rose-500/40 text-rose-300';
    default:
      return 'bg-slate-800 border-slate-700 text-slate-300';
  }
}

export function formatVerificationDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function formatVerificationDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  }).format(date);
}
