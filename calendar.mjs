import { kindOf, scheduledDay } from './ledger.mjs';
import { esc, money } from './format.mjs';

const iso = (d) => d.toISOString().slice(0, 10);
const shift = (date, days) => iso(new Date(Date.parse(date) + 86400000 * days));
const dayText = (day) => String(day).padStart(2, '0');
const nextMonth = (month) => shift(month + '-01', 31).slice(0, 7);
const display = (date, options = { month: 'short', day: 'numeric' }) =>
  new Date(date).toLocaleDateString(undefined, { ...options, timeZone: 'UTC' });

function cadence(active) {
  if (active.length === 1) return 12;
  if (active.length === 4 && active.every((m) => m % 3 === active[0] % 3)) return 3;
  return 0;
}

// Count scheduled instalments from this month. No loan balance or interest is inferred.
function remaining(s, rule) {
  let count = 0;
  for (let month = s.selectedMonth; month <= rule.endMonth; month = nextMonth(month)) {
    if (
      scheduledDay(month, rule.day, rule.active, rule) &&
      !s.months[month + '|' + s.selectedProfile]?.paid?.includes(rule.itemId)
    )
      count++;
  }
  return count;
}

export function calendarPlan(s, today) {
  const profile = s.selectedProfile;
  const rules = new Map(
    (s.schedules ?? []).filter((r) => r.profile === profile).map((r) => [r.itemId, r]),
  );
  const keys = Object.keys(s.months)
    .filter((k) => k.endsWith('|' + profile))
    .sort();
  const plans = [];
  function eventsFor(month) {
    const actual = s.months[month + '|' + profile];
    const source = actual ?? s.months[keys.filter((k) => k.slice(0, 7) < month).at(-1)];
    const events = [];
    for (const group of source?.groups ?? []) {
      const income = kindOf(group) === 'income';
      for (const item of group.items) {
        const { id, name } = item;
        const rule = rules.get(id);
        const amount = rule?.amount ?? item.planned;
        if (amount != null && !Number.isSafeInteger(amount))
          throw Error('Check the schedule amount.');
        const day = scheduledDay(month, rule?.day ?? item.dueDay, rule?.active, rule);
        if (day)
          events.push({
            id,
            name,
            income,
            amount,
            date: month + '-' + dayText(day),
            paid: !!actual?.paid?.includes(id),
            projected: !actual,
          });
        if (month !== s.selectedMonth || income || !rule || rule.endMonth < month) continue;
        const interval = cadence(rule.active);
        if (!interval && !rule.endMonth) continue;
        const count = rule.endMonth ? remaining(s, rule) : null;
        plans.push({
          id,
          name,
          interval,
          monthly: interval && amount != null ? Math.ceil(amount / interval) : null,
          remaining: count,
          end: rule.endMonth,
        });
      }
    }
    return events.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  }
  const through = shift(today, 6);
  const events = eventsFor(s.selectedMonth);
  const week = [...new Set([today.slice(0, 7), through.slice(0, 7)])]
    .flatMap((m) => (m === s.selectedMonth ? events : eventsFor(m)))
    .filter((e) => !e.paid && e.date >= today && e.date <= through);
  return { events, week, plans };
}

export function businessDate(date, direction, holidays) {
  if (direction !== 1 && direction !== -1) return date;
  while ([0, 6].includes(new Date(date).getUTCDay()) || holidays.includes(date))
    date = shift(date, direction);
  return date;
}

function icsText(value) {
  return String(value)
    .replace(/([\\,;])/g, '\\$1')
    .replace(/\r\n?|\n/g, '\\n');
}
function fold(line) {
  let length = 0,
    out = '';
  const encoder = new TextEncoder();
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (length + bytes > 75) {
      out += '\r\n ';
      length = 1;
    }
    length += bytes;
    out += char;
  }
  return out;
}
export function calendarFile(events, profile) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Ember//Bills//EN',
    ...events.flatMap((e) => [
      'BEGIN:VEVENT',
      'UID:' + icsText(profile + '-' + e.id + '-' + (e.originalDate ?? e.date) + '@ember.local'),
      'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + e.date.replaceAll('-', ''),
      'DTEND;VALUE=DATE:' + shift(e.date, 1).replaceAll('-', ''),
      'SUMMARY:' + (e.income ? 'Income' : 'Due') + ' - ' + icsText(e.name),
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n');
}

function presets(form, month) {
  const wrap = document.createElement('div');
  wrap.className = 'cal-presets';
  wrap.innerHTML = `<label>Repeat pattern<select>
    <option value="">Choose months below</option>
    <option value="1">Monthly subscription</option>
    <option value="emi">Monthly instalment (EMI)</option>
    <option value="3">Quarterly payment</option>
    <option value="12">Annual insurance</option>
    <option value="gift">Birthday or gift every year</option>
    </select></label><p>Pick the category and first month before choosing a pattern. Save schedule to apply.</p>`;
  form.querySelector('fieldset').before(wrap);
  const pattern = wrap.querySelector('select');
  const reset = () => {
    pattern.value = '';
    form.elements.endMonth.required = false;
  };
  for (const input of form.querySelectorAll('[name=active],[name=itemId],[name=startMonth]'))
    input.addEventListener('change', reset);
  for (const button of document.querySelectorAll('[data-edit-schedule]'))
    button.addEventListener('click', reset);
  pattern.onchange = () => {
    const value = pattern.value;
    form.elements.endMonth.required = value === 'emi';
    if (!value) return;
    if (!form.elements.startMonth.value) form.elements.startMonth.value = month;
    const start = Number(form.elements.startMonth.value.slice(-2));
    const step = value === 'emi' ? 1 : value === 'gift' ? 12 : Number(value);
    for (const box of form.querySelectorAll('[name=active]'))
      box.checked = (Number(box.value) - start) % step === 0;
    if (value === 'emi') form.elements.endMonth.focus();
  };
}

export function mountCalendar(root, { state: s }) {
  const form = root.querySelector('#schedule');
  if (!form || root.querySelector('#bill-calendar')) return;
  const month = s.selectedMonth;
  const now = new Date();
  const today = [now.getFullYear(), dayText(now.getMonth() + 1), dayText(now.getDate())].join('-');
  const { events, week, plans } = calendarPlan(s, today);
  const first = month + '-01';
  const length = Number(shift(nextMonth(month) + '-01', -1).slice(-2));
  const fmt = (n) => (n == null ? 'Amount unset' : money(n, s.currency));
  const title = display(first, { month: 'long', year: 'numeric' });
  const list = (rows) =>
    rows
      .map(
        (e) => `<div class="cal-line">
    <span>${display(e.date)}</span><span>${esc(e.name)}<small>${e.income ? 'Income' : 'Expense'}${e.paid ? ' · Paid' : ''}${e.projected ? ' · Projected' : ''}</small></span>
    <strong>${e.income && e.amount != null ? '+' : ''}${fmt(e.amount)}</strong></div>`,
      )
      .join('');
  const cells = Array.from({ length }, (_, i) => {
    const date = month + '-' + dayText(i + 1);
    const rows = events.filter((e) => e.date === date);
    const out = rows.filter((e) => !e.income).length;
    const incoming = rows.length - out;
    const attrs = `${i === 0 ? 'style="grid-column-start:' + (new Date(first).getUTCDay() + 1) + '"' : ''} ${date === today ? 'aria-current="date"' : ''}`;
    if (!rows.length) return `<span ${attrs}>${i + 1}</span>`;
    return `<button type="button" ${attrs} data-day="${date}" aria-pressed="false" aria-label="${display(date)}, ${out} expenses, ${incoming} income events">${i + 1}<small>${out ? '<b>−' + out + '</b>' : ''}${incoming ? '<b class="cal-in">+' + incoming + '</b>' : ''}</small></button>`;
  }).join('');
  const panel = document.createElement('section');
  panel.id = 'bill-calendar';
  panel.className = 'panel';
  panel.innerHTML = `<div class="cal-main">
    <h2>${title}</h2><p>${events.length} scheduled · − Expenses &nbsp; + Income</p>
    <div class="cal-grid">${['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => '<b>' + d + '</b>').join('')}${cells}</div>
    <div class="cal-day" aria-live="polite"></div>
  </div><div class="cal-aside">
    <details class="cal-week" ${week.length ? 'open' : ''}><summary>Next 7 days · ${week.length}</summary>
    <p>${display(today)} – ${display(shift(today, 6))} · Excludes paid items</p>
    ${list(week) || '<p>No upcoming items.</p>'}</details>
    <details><summary>Set aside &amp; instalments · ${plans.length}</summary>
    <p>Quarterly and annual costs spread evenly, rounded up. Counts start in ${title} and skip paid dates.</p>
    ${plans
      .map(
        (p) => `<div class="cal-plan"><strong>${esc(p.name)}</strong>
    ${p.interval ? `<span>${p.interval === 12 ? 'Annual' : 'Quarterly'} · ${fmt(p.monthly)}${p.monthly != null ? ' / month' : ''}</span>` : ''}
    ${p.remaining != null ? `<span>${p.remaining} left through ${display(p.end + '-01', { month: 'short', year: 'numeric' })}</span>` : ''}</div>`,
      )
      .join('')}
    </details>
    <details class="cal-preview"><summary>Weekend &amp; holiday preview</summary>
      <p>Compare dates for ${title}. Your budget stays unchanged. The preview file includes names and dates. Keep it private.</p>
      <label>Move non-working days to<select><option value="-1">Previous business day</option><option value="1">Next business day</option></select></label>
      <label>Holiday<input type="date" min="2000-01-01" max="2099-12-31"></label>
      <button type="button" class="button secondary" data-holiday>Add holiday</button>
      <div class="cal-holidays"></div><div class="cal-changes" aria-live="polite"></div>
      <button type="button" class="button secondary" data-adjusted>Download adjusted .ics</button>
    </details>
    <details><summary>Export calendar (.ics)</summary><p>Includes names and original dates for ${title}, even if paid. Amounts are omitted. Imported copies may sync with your calendar provider.</p>
    <button type="button" class="button secondary" data-export ${events.length ? '' : 'disabled'}>Download .ics</button></details>
    <button type="button" class="button secondary" data-repeat>Schedule a bill or income</button>
  </div>`;
  form.closest('details').before(panel);
  if (form.querySelector('button').disabled) {
    panel.querySelector('[data-repeat]').hidden = true;
    form.closest('details').hidden = true;
  } else presets(form, month);
  panel.querySelector('[data-repeat]').onclick = () => {
    form.closest('details').open = true;
    form.elements.itemId.focus();
    form.scrollIntoView({ block: 'center' });
  };
  const dayPanel = panel.querySelector('.cal-day');
  const selectDay = (date) => {
    for (const button of panel.querySelectorAll('[data-day]'))
      button.setAttribute('aria-pressed', button.dataset.day === date);
    dayPanel.innerHTML = date
      ? list(events.filter((e) => e.date === date))
      : '<p>Add a bill or schedule income to see dates here.</p>';
  };
  selectDay((events.find((e) => e.date >= today) ?? events[0])?.date);
  for (const button of panel.querySelectorAll('[data-day]'))
    button.onclick = () => selectDay(button.dataset.day);
  const holidays = new Set();
  const direction = panel.querySelector('.cal-preview select');
  const input = panel.querySelector('.cal-preview input');
  const adjustedButton = panel.querySelector('[data-adjusted]');
  let adjustedEvents = [];
  const preview = () => {
    const chips = panel.querySelector('.cal-holidays');
    chips.replaceChildren();
    for (const date of holidays) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button secondary';
      button.textContent = 'Remove ' + date;
      button.onclick = () => {
        holidays.delete(date);
        preview();
        input.focus();
      };
      chips.append(button);
    }
    adjustedEvents = events.map((e) => ({
      ...e,
      originalDate: e.date,
      date: businessDate(e.date, Number(direction.value), [...holidays]),
    }));
    const changes = adjustedEvents.filter((e) => e.date !== e.originalDate);
    adjustedButton.disabled = !changes.length;
    panel.querySelector('.cal-changes').innerHTML =
      changes
        .map((e) => `<p>${esc(e.name)} · ${display(e.originalDate)} → ${display(e.date)}</p>`)
        .join('') || '<p>No dates move.</p>';
  };
  direction.onchange = preview;
  panel.querySelector('[data-holiday]').onclick = () => {
    input.required = true;
    if (!input.reportValidity()) return;
    holidays.add(input.value);
    input.value = '';
    input.required = false;
    preview();
  };
  preview();
  adjustedButton.onclick = () => download(adjustedEvents, '-adjusted');
  panel.querySelector('[data-export]').onclick = () => download(events, '');
  function download(entries, suffix) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([calendarFile(entries, s.selectedProfile)], { type: 'text/calendar;charset=utf-8' }),
    );
    link.download = 'ember-' + month + suffix + '.ics';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
}
