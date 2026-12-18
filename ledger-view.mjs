// Group existing controls without rebuilding forms or losing their listeners.
function group(label, items, open = false) {
  const nodes = items.filter(Boolean);
  if (!nodes.length) return;
  const details = document.createElement('details'),
    summary = document.createElement('summary');
  details.className = 'drawer18';
  details.open = open;
  summary.textContent = label;
  nodes[0].before(details);
  details.append(summary, ...nodes);
  return details;
}
function action(text, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'toggle18';
  // The row menu uses the same outline icon set as the navigation, not a text glyph.
  if (text === '•••') {
    button.classList.add('icon18');
    button.innerHTML =
      '<svg class="ui-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg>';
  } else button.textContent = text;
  button.setAttribute('aria-label', label);
  return button;
}
function toggle(b, target) {
  const show = (v) => {
    target.hidden = !v;
    b.setAttribute('aria-expanded', String(v));
  };
  show(false);
  b.onclick = () => show(target.hidden);
}
export function simplify(view) {
  const root = document.querySelector('.content');
  if (!root) return;
  root.dataset.screen = view;
  const one = (sel) => root.querySelector(sel),
    all = (sel) => [...root.querySelectorAll(sel)];
  if (view === 'budget') {
    const tools = one('.budget-toolbar');
    if (!tools) return;
    const total = one('.budget-total');

    const strip = document.createElement('div');
    strip.className = 'tools18';
    tools.before(strip);
    const b = action('Filter', 'Filter budget categories');
    strip.append(total, b);
    toggle(b, tools);
    if (
      one('#search')?.value ||
      one('#group-filter')?.value !== 'all' ||
      one('#show-blanks')?.checked
    )
      b.click();
    const sheet = one('.sheet-tools'),
      roll = one('.roll');
    if (
      sheet &&
      roll &&
      !roll.querySelector('form:invalid') &&
      !roll.querySelector('[role=alert]:not(:empty)')
    ) {
      const bar = document.createElement('div');
      bar.className = 'plan18';
      sheet.before(bar);
      bar.append(sheet, roll);
    }
    for (const row of all('.budget-section tr[data-row]')) {
      const cell = row.querySelector('.row-actions'),
        name = row.querySelector('.name-cell');
      if (!cell?.querySelector('button')) continue;
      const more = action('•••', 'Options for ' + name.querySelector('strong').textContent);
      name.prepend(more);
      toggle(more, cell);
    }
  }
  if (view === 'transactions') {
    const form = one('#purchase');
    if (!form) return;
    const editor = group('Add or edit a transaction', [
      form,
      one('label[for=account-select]'),
      one('#account-select'),
      one('#cancel-edit'),
    ]);
    editor.classList.add('editor18');
    const filters = one('.filters'),
      search = one('#filter-search'),
      undo = one('#undo-activity');
    const bar = document.createElement('div');
    bar.className = 'tools18';
    search.placeholder = 'Search activity';
    const b = action('Filter', 'Filter activity by date or category');
    filters.before(bar);
    bar.append(search, b, undo);
    toggle(b, filters);
    const list = one('.transactions-list');
    const breakdown = one('#category-breakdown')?.closest('details');
    if (breakdown) {
      breakdown.querySelector('summary').textContent = 'Totals by category';
      list.after(breakdown);
    }
    list.after(editor);
    // The list leads. The quick entry row opens from one button beside the heading;
    // the full editor above stays hidden until a row's Edit opens it.
    const entry = one('[data-entry-row]');
    if (entry && !entry.contains(document.activeElement)) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'button primary add-entry18';
      add.textContent = 'Add a transaction';
      const h1 = one('.activity > h1');
      if (h1) {
        const head = document.createElement('div');
        head.className = 'page-heading';
        h1.before(head);
        head.append(h1, add);
      }
      entry.hidden = true;
      add.onclick = () => {
        entry.hidden = false;
        add.hidden = true;
        entry.querySelector('input')?.focus();
      };
    }
    if (!list.children.length)
      list.textContent = 'No transactions this month yet. Use Add to record one.';
    for (const row of all('.transaction-row')) {
      const edit = row.querySelector('[data-edit]');
      const extra = document.createElement('div');
      extra.className = 'extra18';
      extra.append(row.querySelector('[data-split]'), row.querySelector('[data-remove]'));
      const more = action('•••', 'More actions for ' + row.children[1].textContent);
      row.append(more, extra);
      toggle(more, extra);
      edit.addEventListener('click', () => {
        editor.open = true;
      });
    }
  }
  if (view === 'overview') {
    one('.records + button[data-view=goals]')?.remove();
    // Order by what people check most: what's left to spend and what's due, then
    // what's still unplanned, then the routine checks. Totals and records wait in
    // one closed section.
    const daily = one(':scope > .daily10'),
      hero = one(':scope > .hero-summary');
    if (daily && hero) daily.after(hero);
    const details = group('Month details', [
      one(':scope > .metric-grid'),
      one(':scope > .panel.records'),
      one('.overview-lower'),
    ]);
    details?.classList.add('month-details');
  }
  if (view === 'goals') {
    const pots = one('.pots'),
      cards = one('.saving-cards');
    if (pots && cards) cards.before(pots);
  }
  if (view === 'insights') group('Year-end estimate', [one('.forecast-panel')]);
  if (view === 'year') {
    const body = one('.year tbody');
    if (body) {
      const blanks = [...body.rows]
        .slice(0, -1)
        .filter((row) => [...row.cells].slice(1).every((c) => c.textContent.trim() === '—'));
      if (blanks.length && blanks.length < 12) {
        const button = action('Show empty months', 'Show or hide empty months');
        one('.year').before(button);
        const show = (open) => {
          for (const row of blanks) row.hidden = !open;
          button.textContent = open ? 'Hide empty months' : 'Show empty months';
          button.setAttribute('aria-expanded', String(open));
        };
        show(false);
        button.onclick = () => show(blanks[0].hidden);
      }
      const last = body.lastElementChild;
      last.classList.add('year-total18');
      body.prepend(last);
      for (const row of body.rows)
        Array.from(row.cells).forEach(
          (c, i) => (c.dataset.label = ['Month', 'Income', 'Spending', 'Savings', 'Left'][i]),
        );
    }
  }
  if (view === 'accounts') {
    for (const row of all('.accounts-screen tbody tr')) {
      const balance = row.querySelector('[data-label="Current balance"]');
      if (!balance) continue;
      const b = action('•••', 'Account details for ' + row.cells[0].textContent);
      row.cells[0].prepend(b);
      row.classList.add('account18');
      b.setAttribute('aria-expanded', 'false');
      b.onclick = () => b.setAttribute('aria-expanded', String(row.classList.toggle('expanded18')));
    }
  }
  if (view === 'import') {
    const secondary = all(':scope > .import-view,:scope > .app-import');
    if (one('.statement-review') && secondary.length) group('Other import formats', secondary);
  }
  if (view === 'close') {
    const panel = one('.account-statements');
    if (panel && panel.querySelector('form')) {
      const h = panel.querySelector('h2');
      if (h) h.textContent = 'Match your statements';
    }
  }
  if (view === 'settings') {
    for (const card of all('.settings-grid > .setting-card')) {
      const h = card.querySelector('h2');
      if (!h || card.querySelector('#backup-json,#secret,#checkpoint') || card.id === 'devices')
        continue;
      const content = [...card.children].filter((c) => c !== h);
      if (content.length) {
        group(h.textContent, content);
        h.remove();
      }
    }
  }
}
