import { calculate, getProfile, parseMoney, validateBackup } from './core.mjs';
import { esc, money, inputValue } from './format.mjs';
import { CARRY, parts, progress, rows } from './ledger.mjs';
import { reviewMonth } from './close.mjs';

const current = (s) => s.months[s.selectedMonth + '|' + s.selectedProfile];
const potsFor = (s) =>
  (s.goals ?? []).filter(
    (g) => g.profile === s.selectedProfile && g.kind === 'savings' && g.itemId.startsWith('pot-'),
  );
function following(month) {
  const date = new Date(month + '-01T00:00Z');
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString().slice(0, 7);
}
export function savingStats(s, p) {
  const calc = calculate(p);
  let essentials = 0,
    roundUp = 0;
  const expenses = new Set();
  for (const group of calc.groups)
    for (const item of group.items) {
      if (item.countsAs === 'savings') continue;
      if (['bills', 'living', 'debt'].includes(group.kind)) essentials += item.planned ?? 0;
      if (['bills', 'living', 'business'].includes(group.kind)) expenses.add(item.id);
    }
  for (const entry of p.transactions ?? []) {
    if (!entry.refund && parts(entry).every((part) => expenses.has(part.itemId)))
      roundUp += (100 - (entry.amount % 100)) % 100;
  }
  const pots = potsFor(s).map((goal) => {
    const balance = progress(s, goal);
    const mark = [25, 50, 75, 100].find((pct) => balance * 100 < goal.target * pct);
    return {
      ...goal,
      balance,
      mark,
      next: mark ? Math.ceil((goal.target * mark) / 100) - balance : 0,
    };
  });
  return { pots, essentials, roundUp };
}

// Called on a detached preview or the app's commit draft. Leave actuals and entries alone.
export function prepareMonth(s, choice, cents) {
  const p = current(s),
    month = following(s.selectedMonth);
  if (!p || p.closed) throw Error('This month is closed.');
  if (month > '2099-12') throw Error('There is no later month in this calendar.');
  const previous = s.months[month + '|' + p.id];
  if (previous?.closed) throw Error('Next month is closed.');
  const left = calculate(p).actualRemaining;
  if (
    choice !== 'leave' &&
    (!Number.isSafeInteger(cents) || cents <= 0 || cents > left || cents > 1e12)
  )
    throw Error('Choose an amount within the money left.');
  const next = getProfile(s, null, month, p.id);
  if (choice === 'leave') return { month };
  const income = next.groups.find((g) => g.kind === 'income');
  if (!income) throw Error('Add an income section next month first.');
  const reserve = rows(next).find((i) => i.id === CARRY);
  if (
    reserve &&
    (!income.items.includes(reserve) ||
      reserve.planned != null ||
      reserve.actual != null ||
      calculate(next).groups.some((g) => g.items.some((i) => i.id === CARRY && i.actual != null)))
  )
    throw Error('Next month already has a carry-in. Review it on the monthly sheet.');
  let target;
  if (choice !== 'carry') {
    const kind = potsFor(s).some((g) => g.itemId === choice) ? 'savings' : 'debt';
    target = next.groups
      .filter((g) => g.kind === kind)
      .flatMap((g) => g.items)
      .find((i) => i.id === choice);
    if (!target || target.rate != null)
      throw Error('Choose a fixed amount line available next month.');
    if ((target.planned ?? 0) + cents > 1e12) throw Error('This plan would exceed the line limit.');
  }
  const before = calculate(next);
  if (reserve) reserve.planned = cents;
  else
    income.items.push({
      id: CARRY,
      name: 'Carry-in (plan only)',
      planned: cents,
      actual: null,
      dueDay: null,
      source: null,
      formula: null,
      rate: null,
      countsAs: null,
    });
  if (target) target.planned = (target.planned ?? 0) + cents;
  const after = calculate(next);
  return {
    month,
    target: target?.name,
    planned: target?.planned,
    remaining: after.remaining,
    rateChange: after.allocated - before.allocated - (target ? cents : 0),
  };
}

export function monthSummary(s, p) {
  const c = calculate(p),
    cash = (n) => esc(money(n, s.currency));
  const row = (name, plan, actual) =>
    `<tr><th scope="row">${esc(name)}</th><td>${cash(plan)}</td><td>${cash(actual)}</td></tr>`;
  return `<h1>${esc(p.name)} · ${esc(s.selectedMonth)}</h1><p>${p.closed ? 'Closed' : 'Open'} month · ${esc(s.currency)} · A dash means no entry.</p>
 <table><thead><tr><th>Section</th><th>Planned</th><th>Actual</th></tr></thead><tbody>${c.groups.map((g) => row(g.name, g.planned, g.actual)).join('')}</tbody><tfoot>${row('Income', c.income, c.actualIncome)}${row('Allocated', c.allocated, c.actualAllocated)}${row('Left', c.remaining, c.actualRemaining)}</tfoot></table>
 ${p.closed ? `<p>Opening balance ${cash(p.closed.opening)} · Ending balance ${cash(p.closed.ending)}</p>` : ''}
 ${
   potsFor(s).length
     ? `<h2>Savings pots through this month</h2>${potsFor(s)
         .map((g) => `<p>${esc(g.name)} · ${cash(progress(s, g))} of ${cash(g.target)}</p>`)
         .join('')}`
     : ''
 }`;
}

function mountGoals(root, s, p) {
  const { pots, essentials, roundUp } = savingStats(s, p);
  const cash = (n) => money(n, s.currency);
  const panel = root.querySelector('.pots');
  if (!panel) return;
  if (p.closed) root.querySelectorAll('#goal, [data-forget]').forEach((el) => el.remove());
  panel.querySelectorAll('article').forEach((article, i) => {
    const pot = pots[i],
      pct = article.querySelector('progress').value;
    article.insertAdjacentHTML(
      'afterbegin',
      `<span class="saving-jar" aria-hidden="true"><i style="height:${pct}%"></i></span>`,
    );
    if (pot.next)
      article
        .querySelector('.track')
        .insertAdjacentHTML('beforeend', `<small>${cash(pot.next)} to reach ${pot.mark}%</small>`);
  });
  const cards = document.createElement('section');
  cards.className = 'saving-cards';
  const index = Math.max(
    0,
    pots.findIndex((g) => /emergency|rainy day/i.test(g.name)),
  );
  const runway = (i) =>
    essentials && pots[i]
      ? (Math.floor((pots[i].balance * 10) / essentials) / 10).toLocaleString(undefined, {
          minimumFractionDigits: 1,
        }) + ' months'
      : 'Estimate cover';
  const hasCash = s.accounts?.some((a) => a.profile === p.id && a.kind === 'asset');
  cards.innerHTML = `
 <details class="panel"><summary>Emergency fund<strong data-runway>${runway(index)}</strong><small data-reserve>${esc(pots[index]?.name ?? 'Create a pot to start')}</small></summary>
 ${pots.length ? `<label>Use this pot<select>${pots.map((g, i) => `<option value="${i}" ${i === index ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>` : ''}
 <p>${essentials ? `Based on ${cash(essentials)} planned for bills, living costs and debt this month. Blank lines count as zero.` : 'Enter planned bills, living costs or debt to estimate months covered.'}</p></details>
 <details class="panel"><summary>Round-up challenge<strong>${cash(roundUp)}</strong><small>Spare change this month</small></summary>
 <p>Round each bill, living or business purchase up to the next whole unit. Refunds and manual totals are skipped. Save the total once with Manage pot.</p>
 ${roundUp && hasCash ? '<button class="button secondary" data-round>Preview transfer</button>' : ''}
 ${p.closed ? '' : '<button class="button secondary" data-challenge>Try a 52-week challenge</button><small>Save 1 in week one, 2 in week two and so on. Track each deposit in your pot.</small>'}</details>
 <details class="panel"><summary>Wishlist<strong>Can it fit?</strong><small>Try a purchase before payday</small></summary>
 ${hasCash ? `<form><label>Purchase price (${esc(s.currency)})<input required inputmode="decimal" name="price"></label><button class="button secondary">Preview purchase</button><small role="alert"></small></form>` : '<p>Add a cash or chequing account to preview a purchase.</p><button class="button secondary" data-account>Add an account</button>'}
 ${p.closed ? '' : '<button class="button secondary" data-wish>Save for a wish</button>'}</details>`;
  panel.before(cards);
  const select = cards.querySelector('select');
  if (select)
    select.onchange = () => {
      cards.querySelector('[data-runway]').textContent = runway(select.value);
      cards.querySelector('[data-reserve]').textContent = pots[select.value].name;
    };
  const preview = (cents) =>
    window.dispatchEvent(new CustomEvent('ember-preview', { detail: { cents } }));
  cards.querySelector('[data-round]')?.addEventListener('click', () => preview(roundUp));
  cards
    .querySelector('[data-account]')
    ?.addEventListener('click', () => window.emberNavigate('accounts'));
  const form = cards.querySelector('form');
  function price() {
    const cents = parseMoney(form.elements.price.value, s.currency);
    if (!cents) throw Error('Enter a positive price.');
    return cents;
  }
  if (form)
    form.onsubmit = (e) => {
      e.preventDefault();
      try {
        preview(price());
      } catch (err) {
        form.querySelector('[role=alert]').textContent = err.message;
      }
    };
  function start(name, amount) {
    const pot = panel.querySelector('#new-pot');
    if (pot.elements.namedItem('name').value || pot.elements.target.value) {
      if (!window.confirm('Replace the unfinished pot form?')) return;
    }
    pot.reset();
    pot.closest('details').open = true;
    pot.elements.namedItem('name').value = name;
    pot.elements.target.value = amount;
    pot.elements.namedItem('name').focus();
  }
  cards
    .querySelector('[data-challenge]')
    ?.addEventListener('click', () => start('52-week challenge', inputValue(137800, s.currency)));
  cards
    .querySelector('[data-wish]')
    ?.addEventListener('click', () => start('', form?.elements.price.value ?? ''));
}

function printSummary(s, p) {
  const report = document.createElement('section');
  report.id = 'saving-print';
  report.innerHTML = monthSummary(s, p);
  document.body.append(report);
  try {
    window.print();
  } finally {
    report.remove();
  }
}

function mountClose(root, ctx, s, p) {
  const cash = (n) => money(n, s.currency);
  const review = reviewMonth(s, p);
  const next = following(s.selectedMonth);
  const future = s.months[next + '|' + p.id];
  const prepared = future && rows(future).find((i) => i.id === CARRY && i.planned != null);
  const reason = p.closed
    ? 'This month is closed.'
    : next > '2099-12'
      ? 'Last supported month.'
      : future?.closed
        ? 'Next month is closed.'
        : prepared
          ? `${cash(prepared.planned)} carried into ${next}. Review on the monthly sheet.`
          : '';
  const card = document.createElement('details');
  card.className = 'panel saving-close';
  const options = (future ?? p).groups
    .filter((g) => ['debt', 'savings'].includes(g.kind))
    .flatMap((g) =>
      g.items
        .filter(
          (i) =>
            i.rate == null &&
            (g.kind === 'debt' || potsFor(s).some((goal) => goal.itemId === i.id)),
        )
        .map(
          (i) =>
            `<option value="${esc(i.id)}">${g.kind === 'debt' ? 'Debt' : 'Pot'} · ${esc(i.name)}</option>`,
        ),
    )
    .join('');
  card.innerHTML = `<summary>Month-end plan<strong>${review.net == null ? 'Income missing' : cash(review.net) + ' left'}</strong><small>${esc(reason || 'Prepare ' + next + ' before closing')}</small></summary>
 <p>Recorded income less actual allocations. Check missing amounts and unpaid bills before using this figure. Scheduled bills still outstanding total ${cash(review.outstanding)}.</p>
 ${
   reason
     ? ''
     : `<form><label>What should happen next?<select name="choice"><option value="leave">Leave it alone</option>${review.net > 0 ? '<option value="carry">Carry forward</option>' + options : ''}</select></label>
 <label hidden>Amount (${esc(s.currency)})<input name="amount" inputmode="decimal" value="${esc(inputValue(review.net, s.currency))}"></label>
 <button class="button secondary">Review next month</button>
 <p role="status"></p><div hidden><button type="button" class="button primary" data-apply>Prepare next month</button><button type="button" class="button secondary" data-cancel>Cancel</button></div></form>`
 }`;
  const heading = root.querySelector('.compact-heading');
  if (heading) heading.after(card);
  else root.prepend(card);
  const form = card.querySelector('form');
  if (!form) return;
  const { choice, amount } = form.elements;
  const message = form.querySelector('[role=status]'),
    actions = form.querySelector('div');
  const reset = () => {
    message.textContent = '';
    actions.hidden = true;
    amount.parentElement.hidden = choice.value === 'leave';
  };
  form.oninput = reset;
  form.querySelector('[data-cancel]').onclick = reset;
  form.onsubmit = (e) => {
    e.preventDefault();
    reset();
    try {
      const id = choice.value,
        cents = id === 'leave' ? 0 : parseMoney(amount.value, s.currency);
      const plan = prepareMonth(structuredClone(s), id, cents);
      message.textContent = [
        `${next} · ${future ? 'Keep existing entries.' : 'Start with the usual scheduled amounts.'}`,
        cents
          ? `Add ${cash(cents)} to planned income as a carry-in. Its Actual stays blank. ${cash(review.net - cents)} stays behind.`
          : 'Leave this month’s balance untouched.',
        plan.target ? `Increase ${plan.target} by ${cash(cents)} to ${cash(plan.planned)}.` : '',
        plan.rateChange ? `Percentage lines increase by ${cash(plan.rateChange)}.` : '',
        cents ? `Next month’s planned balance becomes ${cash(plan.remaining)}.` : '',
        'No money moves. This month stays open.',
      ]
        .filter(Boolean)
        .join(' ');
      actions.hidden = false;
      // Normalize optional fields and key order just as a fresh read does.
      const snapshot = JSON.stringify(validateBackup(s));
      actions.querySelector('[data-apply]').onclick = () => {
        if (
          ctx.commit((latest) => {
            getProfile(latest, ctx.seed, latest.selectedMonth, latest.selectedProfile);
            if (JSON.stringify(validateBackup(latest)) !== snapshot)
              throw Error('Your budget changed. Refresh and review again.');
            prepareMonth(latest, id, cents);
          }, 'Before preparing next month')
        ) {
          ctx.render();
          const updated = root.isConnected
            ? root.querySelector('.saving-close')
            : document.querySelector('.saving-close');
          if (updated) {
            updated.insertAdjacentHTML(
              'afterend',
              `<p role="status">${next} is ready. Finish reconciling ${s.selectedMonth} below.</p>`,
            );
            updated.querySelector('summary').focus();
          }
        } else {
          reset();
          message.textContent =
            'Could not save. Refresh and check your budget before trying again.';
        }
      };
    } catch (err) {
      message.textContent = err.message;
    }
  };
}

export function mountSaving(root, ctx) {
  const s = ctx.s ?? ctx.state,
    p = ctx.p ?? current(s);
  if (!p || !['goals', 'close'].includes(ctx.view)) return;
  if (ctx.view === 'goals') mountGoals(root, s, p);
  else mountClose(root, ctx, s, p);
  const links = document.createElement('div');
  links.className = 'saving-links';
  links.innerHTML =
    '<button class="button secondary" data-worth>Net worth history</button><button class="button secondary" data-summary>Print monthly summary / PDF</button><small>Keep exported copies private.</small>';
  links.querySelector('[data-worth]').onclick = () => {
    window.emberNavigate('insights');
    document.querySelector('.net-worth')?.scrollIntoView();
  };
  links.querySelector('[data-summary]').onclick = () => printSummary(s, p);
  (root.querySelector('.pots,.saving-close') ?? root.lastElementChild)?.after(links);
}
