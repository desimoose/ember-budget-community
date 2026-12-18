import { findEntries, searchResults, saveLine, linePreference, reverseCell } from './focus.mjs';
import { esc, money } from './format.mjs';
import { kindOf } from './ledger.mjs';
import { getProfile } from './core.mjs';
import { reviewMonth } from './close.mjs';

const folded = new Set();
// Sections the person opened themselves, so an empty one stays open after re-renders.
const opened = new Set();
function dialog(title, html, parent = document.getElementById('app')) {
  const d = document.createElement('dialog');
  d.className = 'dialog14';
  d.setAttribute('aria-label', title);
  d.innerHTML = `<header><h2>${esc(title)}</h2><button aria-label="Close" type="button">✕</button></header>${html}`;
  parent.append(d);
  d.querySelector('header button').onclick = () => d.close();
  d.onclose = () => d.remove();
  d.showModal();
  return d;
}
function search(ctx) {
  const d = dialog(
    'Search this budget',
    '<label>Category, note, payee or amount<input type="search" autocomplete="off" placeholder="All saved months"></label><small role="status"></small><div class="matches14"></div>',
  );
  const input = d.querySelector('input'),
    matches = d.querySelector('.matches14');
  input.focus();
  let rows = [];
  input.oninput = () => {
    rows = findEntries(ctx.state, input.value);
    matches.innerHTML = input.value.trim() ? searchResults(rows) : '';
    d.querySelector('[role=status]').textContent =
      rows.length > 60
        ? 'First 60 matches. Type more to narrow the list.'
        : rows.length
          ? rows.length + ' found'
          : '';
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter') matches.querySelector('button')?.click();
  };
  matches.onclick = (e) => {
    const button = e.target.closest('[data-match]');
    if (!button) return;
    const r = rows[Number(button.dataset.match)];
    if (
      ctx.state.selectedMonth !== r.month &&
      !ctx.commit((s) => {
        if (
          s.selectedProfile !== ctx.state.selectedProfile ||
          !s.months[r.month + '|' + s.selectedProfile]
        )
          throw Error('Reload and search again.');
        s.selectedMonth = r.month;
      })
    )
      return;
    d.close();
    ctx.navigate(r.view);
    const target =
      r.view === 'budget'
        ? document.getElementById('planned-' + r.id)
        : [...document.querySelectorAll('[data-txn-id]')]
            .find((el) => el.dataset.txnId === r.id)
            ?.querySelector('[data-edit]');
    if (target) {
      const section = target.closest('.budget-section');
      section?.querySelector('.fold14[aria-expanded=false]')?.click();
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'center' });
      target.closest('tr,.transaction-row')?.classList.add('focus14');
    }
  };
}
function budget(root, ctx) {
  const s = ctx.state,
    p = ctx.profile;
  const hasAmount = (el, sel = 'tr[data-row] input') =>
    [...el.querySelectorAll(sel)].some((i) => i.value.trim() !== '');
  // While a month is being planned every section stays open. Once spending is
  // recorded (any Actual amount), sections with nothing in them fold to one line.
  const started = hasAmount(root, 'tr[data-row] input[id^="actual-"]');
  const sections = [...root.querySelectorAll('.budget-section')];
  // Column headings show on the first section that is open (CSS hides the rest).
  const markHeads = () => {
    const first = sections.find((sec) => !sec.querySelector('.table-wrap')?.hidden);
    for (const sec of sections) sec.classList.toggle('heads14', sec === first);
  };
  for (const section of root.querySelectorAll('.budget-section')) {
    const key = JSON.stringify([s.selectedProfile, section.dataset.sectionId]);
    const table = section.querySelector('.table-wrap'),
      head = section.querySelector('.section-heading');
    if (!table || !head) continue;
    const toggle = document.createElement('button');
    toggle.className = 'fold14';
    const name = head.querySelector('h2')?.textContent;
    function show(open) {
      table.hidden = !open;
      toggle.textContent = open ? '−' : '+';
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', (open ? 'Collapse ' : 'Expand ') + name);
    }
    head.prepend(toggle);
    // Income never folds on its own: it is what every other line is planned against.
    const empty = started && section.dataset.kind !== 'income' && !hasAmount(section);
    if (empty) {
      section.classList.add('empty14');
      const note = document.createElement('span');
      note.className = 'empty-note14';
      note.textContent = 'Nothing planned';
      head.append(note);
    }
    const fold = folded.has(key) || (empty && !opened.has(key));
    show(!fold || !!root.querySelector('#search')?.value);
    toggle.onclick = () => {
      if (table.hidden) {
        folded.delete(key);
        opened.add(key);
      } else {
        folded.add(key);
        opened.delete(key);
      }
      show(table.hidden);
      markHeads();
    };
  }
  markHeads();
  for (const row of root.querySelectorAll('tr[data-row]')) {
    const id = row.dataset.row;
    const current = linePreference(s, id);
    const name = row.querySelector('.name-cell strong')?.textContent;
    const star = document.createElement('button');
    star.className = 'star14' + (current?.star || current?.note ? ' has14' : '');
    star.textContent = current?.star ? '★' : current?.note ? '✎' : '☆';
    star.title = 'Note and favourite for ' + name;
    star.setAttribute('aria-label', star.title);
    row.querySelector('.name-cell').prepend(star);
    star.onclick = () => {
      const d = dialog(
        name,
        `<form><label><input type="checkbox" name="star" ${current?.star ? 'checked' : ''}> Favourite for quick entry</label><label>Category note<textarea rows="3" name="note" maxlength="500">${esc(current?.note)}</textarea></label><p>Shared across months in this budget. Saved with the ledger.</p><div role="alert"></div><button class="save14" ${p.closed ? 'disabled' : ''}>${p.closed ? 'Month closed' : 'Save'}</button></form>`,
      );
      const form = d.querySelector('form');
      form.onsubmit = (e) => {
        e.preventDefault();
        if (
          ctx.commit((latest) => {
            if (
              latest.selectedMonth !== s.selectedMonth ||
              latest.selectedProfile !== s.selectedProfile ||
              JSON.stringify(linePreference(latest, id)) !== JSON.stringify(current)
            )
              throw Error('Budget changed. Refresh and try again.');
            getProfile(latest, ctx.seed, s.selectedMonth, s.selectedProfile);
            saveLine(latest, id, form.elements.note.value, form.elements.star.checked);
          }, 'Category note and favourite')
        ) {
          d.close();
          ctx.render();
        } else
          d.querySelector('[role=alert]').textContent =
            document.getElementById('save-status').textContent;
      };
    };
  }
  const r = ctx.lastCell;
  if (r && !p.closed && r.month === s.selectedMonth && r.profile === s.selectedProfile) {
    const b = document.createElement('button');
    b.className = 'undo14';
    b.textContent = '↶ Undo ' + r.name + ' ' + r.field + ' edit';
    b.onclick = () => {
      if (ctx.commit((st) => reverseCell(st, r), 'Undo cell edit')) {
        ctx.clearUndo();
        ctx.render();
      }
    };
    root.querySelector('.budget-toolbar')?.after(b);
  }
}
function disclosure(card, lines, action, go) {
  if (!card) return;
  const details = document.createElement('details'),
    summary = document.createElement('summary');
  details.className = 'detail14';
  summary.append(...Array.from(card.childNodes));
  const body = document.createElement('div');
  body.className = 'detail-body14';
  for (const [label, amount] of lines) {
    const line = document.createElement('div');
    line.innerHTML = '<span>' + esc(label) + '</span><b>' + esc(amount) + '</b>';
    body.append(line);
  }
  const b = document.createElement('button');
  b.className = 'spot14';
  b.textContent = action + ' →';
  b.onclick = go;
  body.append(b);
  details.append(summary, body);
  card.append(details);
}
function overview(root, ctx) {
  const { result: r, profile: p } = ctx.getComputed(),
    s = ctx.state,
    cash = (n) => money(n, s.currency);

  disclosure(
    root.querySelector('.hero-summary'),
    [
      ['Planned income', cash(r.income)],
      ['Minus everything planned', cash(r.allocated)],
      ['Not planned yet', cash(r.remaining)],
    ],
    'Open budget',
    () => ctx.navigate('budget'),
  );
  const [income, allocated, left] = root.querySelectorAll('.metric-card');
  const categories = (isIncome) =>
    r.groups
      .filter((g) => (kindOf(g) === 'income') === isIncome)
      .flatMap((g) => (isIncome ? g.items : [g]))
      .filter((i) => i.planned != null || i.actual != null)
      .map((i) => [i.name, cash(i.planned)]);
  disclosure(income, categories(true), 'Edit income', () => ctx.navigate('budget'));
  disclosure(allocated, categories(false), 'Review plan', () => ctx.navigate('budget'));
  disclosure(
    left,
    [
      ['Recorded income', cash(r.actualIncome)],
      ['Recorded spending and savings', cash(r.actualAllocated)],
    ],
    'Open activity',
    () => ctx.navigate('transactions'),
  );
  const [recorded, bills] = root.querySelectorAll('.records-feature');
  const review = reviewMonth(s, p);
  disclosure(
    recorded,
    review.missing.map((i) => [i.name || i, 'Missing']),
    'Check budget',
    () => ctx.navigate('budget'),
  );
  disclosure(
    bills,
    [
      ['Marked paid', String(p.paid?.length ?? 0)],
      ['Still due', cash(review.outstanding)],
    ],
    'See calendar',
    () => ctx.navigate('bills'),
  );
  const recent = root.querySelector('.records-activity'),
    over = root.querySelector('.records-overspent');
  for (const [card, list, action, view] of [
    [recent, '.activity-list', 'All activity', 'transactions'],
    [over, '.overspent-list', 'Review spending', 'budget'],
  ]) {
    const ul = card?.querySelector(list);
    if (!ul) continue;
    const count = ul.children.length;
    ul.remove();
    card.querySelector('h2').append(' · ' + count);
    disclosure(card, [], action, () => ctx.navigate(view));
    card.querySelector('.detail-body14').prepend(ul);
  }
}
export function mountFocus(root, ctx) {
  const q = (s) => document.querySelector(s);
  q('#find14').onclick = () => search(ctx);
  q('#hide14').onclick = () => {
    const d = dialog(
      'Balances hidden',
      '<p>This screen covers the ledger. Use the lock for protection when you step away.</p><button class="save14">Show budget</button>',
      document.body,
    );
    d.classList.add('curtain14');
    d.querySelector('.save14').onclick = () => d.close();
  };
  const resume = q('#resume14');
  try {
    resume.checked = sessionStorage.getItem('ember-resume') === 'yes';
    if (!ctx.demo && resume.checked) sessionStorage.setItem('ember-route', ctx.view);
  } catch {
    resume.disabled = true;
  }
  resume.onchange = () => {
    try {
      sessionStorage.setItem('ember-resume', resume.checked ? 'yes' : 'no');
      if (resume.checked) sessionStorage.setItem('ember-route', ctx.view);
      else sessionStorage.removeItem('ember-route');
    } catch {
      resume.checked = false;
    }
  };
  if (ctx.view === 'budget') budget(root, ctx);
  if (ctx.view === 'overview' && root.querySelector('.hero-summary')) overview(root, ctx);
}
