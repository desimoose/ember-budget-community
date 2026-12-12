import { parseMoney } from './core.mjs';

const INVALID_AMOUNT = 'Enter an amount like 1200 or 1200.50.';

export function amountInputCents(value, badInput = false) {
  if (badInput) throw new Error(INVALID_AMOUNT);
  if (value.trim() === '') return null;

  try {
    return parseMoney(value);
  } catch {
    throw new Error(INVALID_AMOUNT);
  }
}

export function money(cents, currency = 'CAD') {
  if (cents == null) return '—';
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function inputValue(cents) {
  return cents == null ? '' : (cents / 100).toFixed(2);
}

export function esc(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character],
  );
}

export { INVALID_AMOUNT };
