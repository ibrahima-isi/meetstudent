import type { Program } from '@models/entities';

/** Preserve fractional fees even when the currency usually has no minor units. */
export function formatAnnualFee(amount: number, currency: Program['annualFeeCurrency'], locale: string): string {
  const code = currency ?? 'XOF';
  const digits = Number.isInteger(amount) ? 0 : 2;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: code,
    currencyDisplay: code === 'EUR' ? 'symbol' : 'code',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount).replace('XOF', 'FCFA');
}
