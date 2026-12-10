import type { WorkerPayType } from '@workforce/validators';

/**
 * Format paise (minor-unit bigint carried as a string) as INR. Companies are
 * INR-only until billing (D-057); this lives in one place so S7 can switch
 * on the company's currency.
 */
const INR = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatRupees(minor: string): string {
  if (!/^\d+$/.test(minor)) return '—';
  const paise = BigInt(minor);
  const whole = paise / 100n;
  const remainder = Number(paise % 100n);
  return remainder === 0 ? INR.format(Number(whole)) : INR.format(Number(whole) + remainder / 100);
}

/** Paise (as BigInt-safe string) from a rupee amount shown to the admin. */
export function rupeesToPaise(rupees: string): string {
  const match = rupees.trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) throw new Error('Enter rupees (e.g. 750 or 1250.50)');
  const paise = BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
  return paise.toString();
}

export function paiseToRupeesInput(minor: string): string {
  if (!/^\d+$/.test(minor)) return '';
  const paise = BigInt(minor);
  const whole = paise / 100n;
  const remainder = Number(paise % 100n);
  return remainder === 0 ? whole.toString() : `${whole}.${String(remainder).padStart(2, '0')}`;
}

export function payTypeLabel(type: WorkerPayType): string {
  return type === 'daily' ? 'Daily wage' : 'Monthly salary';
}
