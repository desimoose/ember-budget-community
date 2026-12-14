import { parseMoney } from './core.mjs';

const INVALID_AMOUNT = 'Enter an amount like 1200 or 1200.50.';

export function amountInputCents(value, badInput = false, currency = 'CAD') {
  if (badInput) throw new Error(INVALID_AMOUNT);
  if (value.trim() === '') return null;

  return parseMoney(value, currency);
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

// Euro amounts are typed with a decimal comma (parse.mjs), so they are shown with one.
export function inputValue(cents, currency = 'CAD') {
  if (cents == null) return '';
  const text = (cents / 100).toFixed(2);
  return currency === 'EUR' ? text.replace('.', ',') : text;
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
