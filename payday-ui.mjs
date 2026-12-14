import { forecast, asOf } from './payday.mjs';
import { esc, money, inputValue } from './format.mjs';
import { parseAmount } from './parse.mjs';

const localDay = () => {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
};
const label = (d) =>
  new Date(d + 'T12:00:00').toLocaleDateString('en', { month: 'short', day: 'numeric' });
const later = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);

function resultHtml(result, options, cash) {
  const { low, room, day, events, warnings } = result;
  const entries = [
    { date: options.today, name: 'Starting balance', balance: options.opening },
    ...events,
  ];
  const floor = Math.min(0, low);
  const span = Math.max(options.cushion, ...entries.map((row) => row.balance)) - floor || 1;
  const at = (value) => (((value - floor) * 100) / span).toFixed(2);
  return `<div class="pd-result">
 ${warnings.length ? `<aside><strong>Incomplete estimate</strong><ul>${warnings.map((w) => '<li>' + esc(w) + '</li>').join('')}</ul><button class="text-button" type="button" data-bills>Review bills</button></aside>` : ''}
 <div class="pd-amount ${room < 0 ? 'pd-short' : ''}"><strong>${cash(Math.abs(room))}</strong> ${room < 0 ? 'below' : 'above'} your cushion${options.preview ? ' with this preview' : ''}</div>
 <p>Estimated low of <b>${cash(low)}</b> on ${label(day)}. Cushion of ${cash(options.cushion)}.</p>
 <ol>${entries
   .map(
     (row) => `<li ${row.preview ? 'class="pd-try"' : ''}>
 <time datetime="${row.date}">${label(row.date)}</time><span>${esc(row.name)} ${row.amount != null ? '<small>' + (row.amount > 0 ? '+' : '') + cash(row.amount) + '</small>' : ''}</span>
 <b>${cash(row.balance)}</b>
 <div aria-hidden="true" style="--level:${at(row.balance)}%;--mark:${at(options.cushion)}%"><i></i></div></li>`,
   )
   .join('')}</ol>
 <p class="fine10">The tick marks your cushion. Balances include dated account entries and unpaid scheduled amounts through ${label(options.until)}. Payments come before deposits on the same day. Check for missing bills and pending payments.</p>
 </div>`;
}

export function mountPayday(root, { state: s }) {
  const card = document.createElement('details');
  card.id = 'payday';
  card.className = 'panel';
  const accounts = (s.accounts ?? []).filter(
    (a) => a.profile === s.selectedProfile && a.kind === 'asset',
  );
  const today = localDay(),
    currency = s.currency;
  const cash = (n) => money(n, currency);
  card.innerHTML = `<summary>Before payday <span>${accounts.length ? accounts.length + (accounts.length === 1 ? ' account' : ' accounts') + ' · Check lowest balance' : 'Add an account to start'}</span></summary>`;
  (root.querySelector('.daily10') ?? root.querySelector('.hero-summary')).after(card);
  if (!accounts.length) {
    card.insertAdjacentHTML(
      'beforeend',
      '<p>Add a chequing or cash account to see how bills and purchases affect your balance.</p><button class="button secondary">Add an account</button>',
    );
    card.querySelector('button').onclick = () => window.emberNavigate('accounts');
    return;
  }
  card.insertAdjacentHTML(
    'beforeend',
    `<p>Check your balance today, ${label(today)}. Change it here to try a different starting point. Nothing in this estimate changes your budget.</p>
 <form autocomplete="off">
 <div class="pd-grid"><label>Account<select name="account">${accounts.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></label>
 <label>Balance today<input required name="opening" inputmode="decimal"></label>
 <label>Next payday<input type="date" name="until" required min="${later(today, 1)}" max="${later(today, 366)}"></label>
 <label>Keep at least<input name="cushion" inputmode="decimal" placeholder="0.00"></label></div>
 <label class="pd-check"><input type="checkbox" name="income">Include expected income scheduled before payday</label>
 <div class="pd-grid"><label>Preview a purchase or transfer<input name="preview" inputmode="decimal" placeholder="Optional"></label>
 <label>Preview date<input type="date" name="on" value="${today}" min="${today}"></label></div>
 <div class="pd-actions"><button class="button primary">Check balance</button><button type="button" class="text-button" hidden data-clear>Clear preview</button></div>
 <div role="alert"></div></form><div class="pd-output" aria-live="polite"></div>`,
  );
  const form = card.querySelector('form'),
    fields = form.elements,
    output = card.querySelector('.pd-output'),
    clear = card.querySelector('[data-clear]'),
    error = form.querySelector('[role=alert]');
  const refresh = () => {
    try {
      fields.opening.value = inputValue(asOf(s, fields.account.value, today), currency);
    } catch {
      fields.opening.value = '';
    }
  };
  refresh();
  fields.account.onchange = refresh;
  let shown = false;
  form.oninput = () => {
    output.replaceChildren();
    error.textContent = '';
    clear.hidden = !fields.preview.value;
    fields.on.max = fields.until.value || later(today, 366);
  };
  function calculate() {
    output.replaceChildren();
    error.textContent = '';
    try {
      if (localDay() !== today)
        throw Error('The date changed. Reopen Overview to refresh your balance.');
      const read = (field, allowSign = false) => parseAmount(field.value, { currency, allowSign });
      const options = {
        today,
        account: fields.account.value,
        until: fields.until.value,
        opening: read(fields.opening, true),
        cushion: read(fields.cushion) ?? 0,
        preview: read(fields.preview) ?? 0,
        on: fields.on.value,
        income: fields.income.checked,
      };
      if (options.opening == null) throw Error('Enter your balance today.');
      const result = forecast(s, options);
      output.innerHTML = resultHtml(result, options, cash);
      const bills = output.querySelector('[data-bills]');
      if (bills) bills.onclick = () => window.emberNavigate('bills');
      shown = true;
    } catch (err) {
      error.textContent = err.message;
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    calculate();
  };
  clear.onclick = () => {
    fields.preview.value = '';
    fields.on.value = today;
    form.oninput();
    if (shown) calculate();
    fields.preview.focus();
  };
  card.addEventListener('preview-pot', (e) => {
    fields.on.value = e.detail.date || today;
    if (fields.on.value > today) fields.until.value = fields.on.value;
    fields.preview.value = inputValue(e.detail.cents, currency);
    form.oninput();
    fields.until.focus({ preventScroll: true });
  });
}

window.addEventListener('ember-preview', ({ detail }) => {
  if (!Number.isSafeInteger(detail?.cents) || detail.cents <= 0) return;
  window.emberNavigate('overview');
  const card = document.querySelector('#payday');
  if (!card) return;
  card.open = true;
  card.dispatchEvent(new window.CustomEvent('preview-pot', { detail }));
  card.scrollIntoView({ block: 'start' });
});
