import { calculate } from './core.mjs';
import { amountInputCents, esc, money } from './format.mjs';
import { monthName } from './structure.mjs';

const maxCents = 1_000_000_000_000;

// Each term is a rational number of cents. Keep division exact until the final rounding.
export function sheetAmount(value, badInput = false, currency = 'CAD') {
  if (badInput || !/[=+*/−-]/.test(value)) return amountInputCents(value, badInput, currency);
  const invalid = () => {
    throw Error('Use amounts and +, −, * or /, for example 125 + 25 * 2.');
  };
  if (value.length > 160) invalid();
  const tokens = value
    .trim()
    .replace(/^=/, '')
    .replaceAll('−', '-')
    .split(/([+*/-])/);
  const read = (text) => {
    if (!text.trim() || /[()]/.test(text)) invalid();
    return BigInt(amountInputCents(text, false, currency));
  };
  let num = read(tokens[0]),
    den = 1n;
  let total = 0n,
    scale = 1n;
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i],
      amount = read(tokens[i + 1]);
    if (op === '*') {
      num *= amount;
      den *= 100n;
    } else if (op === '/') {
      if (!amount) throw Error('Cannot divide by zero.');
      num *= 100n;
      den *= amount;
    } else {
      total = total * den + num * scale;
      scale *= den;
      num = op === '+' ? amount : -amount;
      den = 1n;
    }
  }
  total = total * den + num * scale;
  scale *= den;
  if (total < 0n || total > BigInt(maxCents) * scale)
    throw Error('Amount is outside the supported range.');
  return Number((total * 2n + scale) / (2n * scale));
}

export function monthlySheet(state, profile) {
  const { selectedMonth: month, selectedProfile: id, currency } = state;
  const [year, number] = month.split('-').map(Number);
  const prior = number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, '0')}`;
  const previous = state.months[prior + '|' + id];
  const before = new Map(
    previous
      ? calculate(previous).groups.flatMap((g) =>
          g.items.map((item) => [item.id, { ...item, kind: g.kind }]),
        )
      : [],
  );
  const result = calculate(profile);
  const lines = result.groups.flatMap((group) =>
    group.items.map((item) => {
      const old = before.get(item.id);
      const spending = !['income', 'savings', 'adjustments'].includes(group.kind);
      const last = old?.actual ?? null;
      const change = last == null || item.actual == null ? null : item.actual - last;
      const high = spending && item.variance < 0;
      const target = old?.planned + old?.variance;
      const carry =
        spending &&
        old?.kind === group.kind &&
        item.rate == null &&
        old.variance > 0 &&
        old.actual >= 0 &&
        target <= maxCents &&
        target !== item.planned &&
        !profile.closed
          ? old.variance
          : null;
      return {
        ...item,
        section: group.name,
        last,
        change,
        high,
        carry,
        target: carry ? target : null,
      };
    }),
  );
  return { month, prior, id, currency, name: profile.name, lines, result, hasPrior: !!previous };
}

export function carryPlan(state, profile, line) {
  const current = monthlySheet(state, profile).lines.find((x) => x.id === line.id);
  if (
    !current?.carry ||
    current.carry !== line.carry ||
    current.target !== line.target ||
    current.planned !== line.planned
  )
    throw Error('This plan changed. Review the amounts again.');
  profile.groups.flatMap((group) => group.items).find((item) => item.id === line.id).planned =
    current.target;
}

const headings = (s) => [
  'Section',
  'Category',
  'Planned',
  'Actual',
  'Variance',
  s.prior + ' actual',
  'Change',
];
function reportRows(s) {
  const r = s.result;
  return [
    ...s.lines.map((x) => [x.section, x.name, x.planned, x.actual, x.variance, x.last, x.change]),
    ['Totals', 'Income', r.income, r.actualIncome],
    ['Totals', 'Allocated', r.allocated, r.actualAllocated],
    ['Totals', 'Remaining', r.remaining, r.actualRemaining],
  ];
}
const title = (s) => [s.name, monthName(s.month), s.currency].join(' · ');

// SpreadsheetML 2003. Explicit string cells keep names inert, including leading "=".
export function workbook(s) {
  const cell = (value) =>
    value == null
      ? '<Cell/>'
      : typeof value === 'number'
        ? `<Cell ss:StyleID="amount"><Data ss:Type="Number">${(value / 100).toFixed(2)}</Data></Cell>`
        : `<Cell><Data ss:Type="String">${esc(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')}</Data></Cell>`;
  const row = (values) => `<Row>${values.map(cell).join('')}</Row>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="heading"><Font ss:Bold="1"/></Style><Style ss:ID="amount"><NumberFormat ss:Format="#,##0.00"/></Style></Styles>
<Worksheet ss:Name="${s.month}"><Table>
<Column ss:Width="135"/><Column ss:Width="180"/><Column ss:Width="105" ss:Span="4"/>
<Row ss:StyleID="heading"><Cell ss:MergeAcross="6"><Data ss:Type="String">${esc(title(s))}</Data></Cell></Row>
<Row ss:StyleID="heading">${headings(s).map(cell).join('')}</Row>
${reportRows(s).map(row).join('')}
</Table></Worksheet></Workbook>`;
}

function printSheet(s) {
  const table = document.createElement('table');
  table.id = 'sheet-print';
  table.innerHTML = `<caption>${esc(title(s))}</caption><thead><tr>${headings(s)
    .map((x) => `<th>${esc(x)}</th>`)
    .join('')}</tr></thead><tbody>${reportRows(s)
    .map(
      (row) =>
        `<tr>${row.map((x, i) => `<td>${esc(i < 2 ? x : money(x, s.currency))}</td>`).join('')}</tr>`,
    )
    .join('')}</tbody>`;
  document.body.append(table);
  try {
    window.print();
  } finally {
    table.remove();
  }
}

// Keep comparison visible while saving cells or filtering rows in this month.
let activeMonth, expanded, comparing;
export function mountSheet(root, { state, profile, edit }) {
  const toolbar = root.querySelector('.budget-toolbar');
  if (!toolbar) return;
  const s = monthlySheet(state, profile);
  const key = s.id + '|' + s.month;
  if (key !== activeMonth) {
    activeMonth = key;
    expanded = comparing = false;
  }
  const show = (x) => esc(money(x, s.currency));
  const lines = new Map(s.lines.map((line) => [line.id, line]));
  const options = s.lines.filter((line) => line.carry);
  const panel = document.createElement('details');
  panel.className = 'sheet-tools';
  const count = s.lines.filter((x) => x.high).length;
  panel.innerHTML = `<summary>${count ? count + ' over plan · ' : ''}Compare months &amp; export</summary>
 <p>In Planned or Actual, try 125 + 25 * 2. Ember saves the result.</p>
 <div class="sheet-controls">
 ${s.hasPrior ? `<label><input type="checkbox" id="sheet-compare"> Compare actuals with ${monthName(s.prior)}</label>` : `<span>No saved budget for ${monthName(s.prior)}.</span>`}
 <button class="button secondary" id="sheet-print-button">Print month</button>
 <button class="button secondary" id="sheet-excel">Export Excel XML</button></div>
 ${
   options.length
     ? `<details><summary>Carry forward unused amounts</summary><p>Set this month's plan to last month's plan plus the amount left over. This changes Planned only.</p>
 ${options.map((line, i) => `<div class="sheet-carry"><span>${esc(line.section)} · ${esc(line.name)}<br>${show(line.target - line.carry)} + ${show(line.carry)} unused</span><button class="button secondary" data-carry="${i}">Set plan to ${show(line.target)}</button></div>`).join('')}</details>`
     : ''
 }`;
  toolbar.after(panel);
  panel.open = expanded;
  panel.ontoggle = () => {
    if (panel.isConnected) expanded = panel.open;
  };
  const comparisons = [];
  for (const row of root.querySelectorAll('tr[data-row]')) {
    const line = lines.get(row.dataset.row);
    const name = row.querySelector('.name-cell');
    if (!name || !line) continue;
    if (line.high)
      name.insertAdjacentHTML(
        'beforeend',
        `<span class="sheet-high">Over by ${show(-line.variance)}</span>`,
      );
    if (s.hasPrior) {
      const note = document.createElement('span');
      note.className = 'sheet-previous';
      note.hidden = !comparing;
      note.textContent =
        `${monthName(s.prior)} · ${money(line.last, s.currency)}` +
        (line.change == null
          ? ''
          : ` · ${line.change > 0 ? '+' : ''}${money(line.change, s.currency)}`);
      name.append(note);
      comparisons.push(note);
    }
  }
  const compare = panel.querySelector('#sheet-compare');
  if (compare) {
    compare.checked = comparing;
    compare.onchange = () => {
      comparing = compare.checked;
      for (const note of comparisons) note.hidden = !comparing;
    };
  }
  panel.querySelector('#sheet-print-button').onclick = () => printSheet(s);
  panel.querySelector('#sheet-excel').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([workbook(s)], { type: 'application/xml;charset=utf-8' }),
    );
    a.download = `ember-budget-${s.month}.xml`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  for (const button of panel.querySelectorAll('[data-carry]'))
    button.onclick = () => {
      const line = options[button.dataset.carry];
      if (
        confirm(
          `Change the ${line.name} plan from ${money(line.planned, s.currency)} to ${money(line.target, s.currency)} for ${monthName(s.month)}?`,
        )
      )
        edit((target, latest) => carryPlan(latest, target, line));
    };
}
