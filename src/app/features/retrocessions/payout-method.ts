import { PAYMENT_METHODS, PaymentMethod } from '../../core/services/finance-api.service';

/** How the practice can pay a doctor: the usual methods, without the one only an insurer uses. */
export const PAYOUT_METHODS: readonly PaymentMethod[] = PAYMENT_METHODS.filter(m => m !== 'INSURANCE');

/**
 * The translation key for how a payout or an advance was paid. The server keeps it as free text, and
 * until now it was typed by hand: what a person wrote is shown as they wrote it.
 */
export function payoutMethodLabel(method: string | null | undefined): string {
  const text = method?.trim();
  if (!text) {
    return '—';
  }
  return (PAYMENT_METHODS as readonly string[]).includes(text) ? `BILLING.METHODS.${text}` : text;
}
