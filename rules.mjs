// Payee rules (PRD F3). A rule says: when an entry's description contains, starts with or is
// some text (optionally in one account), use this line and optionally show this payee. The
// bank's description stays in `note`, because duplicate detection keys on it.
import { esc, money } from './format.mjs';
import { canRecord, kindOf, parts, touches } from './ledger.mjs';

export const RULE_LIMIT = 500;
export const MATCH_WORDS = { contains: 'contains', starts: 'starts with', equals: 'is' };
const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/**
 * Lower case, Latin accents and punctuation removed, spaces collapsed. Rules and duplicates
 * use it. Letters, digits and marks from every script are kept, so セブン-イレブン and ローソン
 * stay different (an a–z filter turned all non-Latin text into the same empty string).
 */
export function normalizeDescription(description) {
  return String(description)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    // Emoji presentation selectors and joiners carry no meaning of their own.
    .replace(/[\uFE00-\uFE0F\u200D]/g, '')
    // Latin letters outside a–z (ø, ß, ł) stay word breaks as before, so saved rules still match.
    .replace(/(?![a-z])\p{Script=Latin}/gu, ' ')
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when the rule covers this description and account. */
export function ruleMatches(rule, description, accountId) {
  const text = normalizeDescription(rule.text);
  if (!text) return false;
  if (rule.accountId && rule.accountId !== accountId) return false;
  const norm = normalizeDescription(description ?? '');
  if (rule.match === 'equals') return norm === text;
  if (rule.match === 'starts') return norm.startsWith(text);
  return norm.includes(text);
}

const lineIdsOf = (month) => new Set(month.groups.flatMap((g) => g.items.filter(canRecord).map((i) => i.id)));

/**
 * The first rule of this budget, in order, that matches and whose line exists in `month`.
 * Returns { itemId, payee?, rule } or null. Without a month every line counts as present.
 */
export function match(rules, { description, accountId = null, budgetId }, month = null) {
  const lines = month ? lineIdsOf(month) : null;
  for (const rule of Array.isArray(rules) ? rules : []) {
    if (rule.budgetId !== budgetId) continue;
    if (lines && !lines.has(rule.itemId)) continue;
    if (!ruleMatches(rule, description, accountId)) continue;
    return rule.payee
      ? { itemId: rule.itemId, payee: rule.payee, rule }
      : { itemId: rule.itemId, rule };
  }
  return null;
}

/** Rule lookup for one month of the selected budget. */
export const matchIn = (state, month, entry) =>
  match(state.rules, { ...entry, budgetId: month.id }, month);

/**
 * Suggested rule text for a bank description: the leading words before the first word with a
 * digit (store numbers, dates, card digits), at most three. "LOBLAWS #1234 TORONTO" → "loblaws".
 */
export function suggestText(description) {
  const words = normalizeDescription(description).split(' ').filter(Boolean);
  const lead = [];
  for (const word of words) {
    if (/\d/.test(word) || lead.length === 3) break;
    lead.push(word);
  }
  return (lead.length ? lead.join(' ') : (words[0] ?? '')).slice(0, 80);
}

function newRuleId() {
  let out = '';
  const byte = new Uint8Array(1);
  while (out.length < 12) {
    globalThis.crypto.getRandomValues(byte);
    if (byte[0] < 252) out += ID_ALPHABET[byte[0] % 36];
  }
  return `r-${out}`;
}

/** A checked rule from form input. Throws a message for the person when something is missing. */
export function makeRule({ budgetId, match: kind, text, accountId, itemId, payee }, id) {
  if (!MATCH_WORDS[kind]) throw new Error('Choose how the description should match.');
  const clean = String(text ?? '').trim();
  if (!normalizeDescription(clean)) throw new Error('Enter the text to look for.');
  if (clean.length > 80) throw new Error('Keep the text to 80 characters.');
  if (!itemId) throw new Error('Choose a category for this rule.');
  const name = String(payee ?? '').trim();
  if (name.length > 60) throw new Error('Keep the payee name to 60 characters.');
  const rule = {
    id: id ?? newRuleId(),
    budgetId,
    match: kind,
    text: clean,
    accountId: accountId || null,
    itemId,
  };
  if (name) rule.payee = name;
  return rule;
}

const sameCondition = (a, b) =>
  a.budgetId === b.budgetId &&
  a.match === b.match &&
  a.accountId === b.accountId &&
  normalizeDescription(a.text) === normalizeDescription(b.text);

/** Adds a rule last, or replaces one with the same condition in place. Returns the rule. */
export function addRule(state, rule) {
  state.rules ??= [];
  const index = state.rules.findIndex((r) => sameCondition(r, rule));
  if (index !== -1) {
    state.rules[index] = { ...rule, id: state.rules[index].id };
    return state.rules[index];
  }
  if (state.rules.length >= RULE_LIMIT) throw new Error(`You can have up to ${RULE_LIMIT} rules.`);
  state.rules.push(rule);
  return rule;
}

export function deleteRule(state, id) {
  const before = state.rules?.length ?? 0;
  state.rules = (state.rules ?? []).filter((r) => r.id !== id);
  if (state.rules.length === before) throw new Error('That rule no longer exists.');
}

/** Swaps with the neighbouring rule of the same budget, so priority changes by one place. */
export function moveRule(state, id, direction) {
  const rules = state.rules ?? [];
  const index = rules.findIndex((r) => r.id === id);
  if (index === -1) throw new Error('That rule no longer exists.');
  const budgetId = rules[index].budgetId;
  let other = index + direction;
  while (other >= 0 && other < rules.length && rules[other].budgetId !== budgetId)
    other += direction;
  if (other < 0 || other >= rules.length) return false;
  [rules[index], rules[other]] = [rules[other], rules[index]];
  return true;
}

const monthsOf = (state, budgetId) =>
  Object.keys(state.months)
    .filter((key) => key.split('|')[1] === budgetId)
    .sort()
    .map((key) => [key, state.months[key]]);

/** Past single-category entries in the rule's budget whose description the rule covers. */
export function pastMatches(state, rule) {
  const out = [];
  for (const [key, month] of monthsOf(state, rule.budgetId))
    for (const t of month.transactions ?? [])
      // A rule names one line, so it never collapses a split entry onto it.
      if (!t.splits && t.itemId && ruleMatches(rule, t.note, t.accountId ?? null))
        out.push({ key, t });
  return out;
}

const lineOf = (month, itemId) => {
  for (const group of month.groups) {
    const item = group.items.find((i) => i.id === itemId);
    if (item) return { item, income: kindOf(group) === 'income' };
  }
  return null;
};

/**
 * What "apply to past entries" would change, without changing anything. Money keeps its
 * direction: an entry moved between an income line and a spending line flips `refund`, so the
 * account sees the same money in or out. Closed months and months without the line are skipped
 * and counted.
 */
export function pastChanges(state, rule) {
  const changes = [];
  const skipped = { closed: 0, missing: 0 };
  for (const { key, t } of pastMatches(state, rule)) {
    const month = state.months[key];
    const from = lineOf(month, parts(t)[0].itemId);
    const to = lineOf(month, rule.itemId);
    const renames = Boolean(rule.payee) && t.payee !== rule.payee;
    if (touches(t, rule.itemId) && !renames) continue;
    if (!to || !from) {
      skipped.missing += 1;
      continue;
    }
    if (month.closed) {
      skipped.closed += 1;
      continue;
    }
    const moneyIn = from.income !== Boolean(t.refund);
    changes.push({
      key,
      id: t.id,
      date: t.date,
      note: t.note,
      amount: t.amount,
      from: from.item.name,
      to: to.item.name,
      refund: to.income !== moneyIn,
      payee: rule.payee ?? t.payee ?? null,
    });
  }
  return { changes, skipped };
}

/**
 * Applies the previewed changes, recomputed on the latest ledger, to the entries listed in
 * `ids` only. Anything that changed since the preview is left alone. Returns the count.
 */
export function applyPast(state, ruleId, ids) {
  const rule = state.rules?.find((r) => r.id === ruleId);
  if (!rule) throw new Error('That rule no longer exists.');
  const wanted = new Set(ids);
  let count = 0;
  for (const change of pastChanges(state, rule).changes) {
    if (!wanted.has(change.id)) continue;
    const t = state.months[change.key].transactions.find((x) => x.id === change.id);
    t.itemId = rule.itemId;
    if (change.refund || 'refund' in t) t.refund = change.refund;
    if (rule.payee) t.payee = rule.payee;
    count += 1;
  }
  return count;
}

// ---------- Settings › Rules ----------

const linesOf = (month) =>
  month.groups.flatMap((g) => g.items.filter(canRecord).map((i) => ({ id: i.id, name: i.name, group: g.name })));

function categoryOptions(month, selected = '') {
  return month.groups
    .map(
      (g) =>
        `<optgroup label="${esc(g.name)}">${g.items.filter(canRecord)
          .map(
            (i) =>
              `<option value="${esc(i.id)}" ${i.id === selected ? 'selected' : ''}>${esc(i.name)}</option>`,
          )
          .join('')}</optgroup>`,
    )
    .join('');
}

function sentence(rule, month, accounts) {
  const line = linesOf(month).find((l) => l.id === rule.itemId);
  const account = accounts.find((a) => a.id === rule.accountId);
  return `Description ${MATCH_WORDS[rule.match]} <code class="rule-text">${esc(rule.text)}</code> → ${esc(line?.name ?? 'a line not in this month')}${rule.payee ? `, shown as ${esc(rule.payee)}` : ''}${account ? ` · ${esc(account.name)} only` : rule.accountId ? ' · an account that no longer exists' : ''}`;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** The Rules card for Settings. `month` is the selected month of the selected budget. */
export function rulesCard(state, month) {
  const accounts = (state.accounts ?? []).filter((a) => a.profile === month.id);
  const rules = (state.rules ?? []).filter((r) => r.budgetId === month.id);
  const lines = lineIdsOf(month);
  const list = rules.length
    ? `<ol class="rule-list">${rules
        .map((rule, i) => {
          const active = lines.has(rule.itemId);
          const count = pastMatches(state, rule).length;
          return `<li class="rule-row" data-rule="${esc(rule.id)}">
            <p class="rule-sentence">${sentence(rule, month, accounts)}</p>
            <p class="rule-meta">${active ? plural(count, 'past match', 'past matches') : `Inactive: that line isn't in this month · ${plural(count, 'past match', 'past matches')}`}</p>
            <div class="rule-actions">
              <button type="button" class="text-button" data-rule-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move rule ${i + 1} up">Up</button>
              <button type="button" class="text-button" data-rule-move="1" ${i === rules.length - 1 ? 'disabled' : ''} aria-label="Move rule ${i + 1} down">Down</button>
              <button type="button" class="text-button" data-rule-past>Apply to past entries…</button>
              <button type="button" class="text-button" data-rule-delete aria-label="Delete rule ${i + 1}">Delete</button>
            </div>
            <div class="rule-preview" hidden></div>
          </li>`;
        })
        .join('')}</ol>`
    : '<p class="rule-empty">No rules yet. Add one below, or choose Always use… on a row when you import.</p>';
  const accountOptions = accounts
    .map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`)
    .join('');
  return `<article class="panel setting-card rules-card" id="rules" aria-labelledby="rules-heading">
    <h2 id="rules-heading">Rules</h2>
    <p>When a description matches, Ember picks the category on import, statement review and quick entry. The first matching rule wins. Rules change new entries only, unless you apply one to past entries.</p>
    ${list}
    <form id="rule-form" class="rule-form" novalidate>
      <h3>New rule</h3>
      <div class="rule-fields">
        <label>Description <select name="match">${Object.entries(MATCH_WORDS)
          .map(([value, words]) => `<option value="${value}">${words}</option>`)
          .join('')}</select></label>
        <label>Text <input name="text" maxlength="80" autocomplete="off" placeholder="loblaws"></label>
        <label>Category <select name="itemId"><option value="">Choose category</option>${categoryOptions(month)}</select></label>
        <label>Show as (optional) <input name="payee" maxlength="60" autocomplete="off" placeholder="Loblaws"></label>
        <label>Account <select name="accountId"><option value="">Any account</option>${accountOptions}</select></label>
      </div>
      <p class="rule-count" id="rule-count" aria-live="polite"></p>
      <button type="submit" class="button secondary">Add rule</button>
    </form>
  </article>`;
}

function previewTable(state, change, currency) {
  return `<div class="import-table-scroll"><table class="rule-preview-table">
    <thead><tr><th scope="col">Date</th><th scope="col">Description</th><th scope="col">Amount</th><th scope="col">Now</th><th scope="col">After</th></tr></thead>
    <tbody>${change
      .map(
        (c) =>
          `<tr><td>${esc(c.date)}</td><td>${esc(c.note)}</td><td class="amount">${money(c.amount, currency)}</td><td>${esc(c.from)}</td><td>${esc(c.to)}${c.payee ? `, shown as ${esc(c.payee)}` : ''}</td></tr>`,
      )
      .join('')}</tbody></table></div>`;
}

/**
 * Binds the Rules card. `change(fn, label)` saves and re-renders; it passes (latest, month).
 */
export function bindRules({ s, p, change, status }) {
  const card = document.getElementById('rules');
  if (!card) return;
  const form = card.querySelector('#rule-form');
  const count = card.querySelector('#rule-count');

  const fromForm = () => {
    const data = Object.fromEntries(new FormData(form));
    return { ...data, budgetId: p.id };
  };
  const updateCount = () => {
    const data = fromForm();
    if (!normalizeDescription(data.text ?? '')) {
      count.textContent = '';
      return;
    }
    const probe = { ...data, accountId: data.accountId || null };
    const n = pastMatches(s, probe).length;
    count.textContent = `Would match ${plural(n, 'past entry', 'past entries')}.`;
  };
  form.addEventListener('input', updateCount);
  form.addEventListener('change', updateCount);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    let rule;
    try {
      rule = makeRule(fromForm());
    } catch (error) {
      status(error.message, true);
      return;
    }
    if (change((latest) => addRule(latest, rule), '')) status('Rule added.');
  });

  card.querySelectorAll('.rule-row').forEach((row) => {
    const id = row.dataset.rule;
    row
      .querySelectorAll('[data-rule-move]')
      .forEach((button) =>
        button.addEventListener('click', () =>
          change((latest) => moveRule(latest, id, Number(button.dataset.ruleMove)), ''),
        ),
      );
    row.querySelector('[data-rule-delete]').addEventListener('click', () => {
      if (change((latest) => deleteRule(latest, id), '')) status('Rule deleted.');
    });
    const preview = row.querySelector('.rule-preview');
    row.querySelector('[data-rule-past]').addEventListener('click', () => {
      const rule = s.rules.find((r) => r.id === id);
      const { changes, skipped } = pastChanges(s, rule);
      const notes = [
        skipped.closed &&
          `${plural(skipped.closed, 'entry is', 'entries are')} in closed months and stay as they are.`,
        skipped.missing &&
          `${plural(skipped.missing, 'entry is', 'entries are')} in months without that line and stay as they are.`,
      ]
        .filter(Boolean)
        .map((text) => `<p class="rule-meta">${text}</p>`)
        .join('');
      preview.innerHTML = changes.length
        ? `<p>${changes.length === 1 ? 'This entry changes' : `These ${changes.length} entries change`}. Nothing is saved until you confirm.</p>${previewTable(s, changes, s.currency)}${notes}
          <div class="setting-actions"><button type="button" class="button secondary" data-rule-confirm>Change ${plural(changes.length, 'entry', 'entries')}</button><button type="button" class="text-button" data-rule-cancel>Cancel</button></div>`
        : `<p>No past entries would change.</p>${notes}<div class="setting-actions"><button type="button" class="text-button" data-rule-cancel>Close</button></div>`;
      preview.hidden = false;
      preview.querySelector('[data-rule-cancel]').addEventListener('click', () => {
        preview.hidden = true;
        preview.replaceChildren();
      });
      preview.querySelector('[data-rule-confirm]')?.addEventListener('click', () => {
        const ids = changes.map((c) => c.id);
        let applied = 0;
        if (
          change((latest) => {
            applied = applyPast(latest, id, ids);
          }, 'Before applying a rule')
        )
          status(`Changed ${plural(applied, 'past entry', 'past entries')}.`);
      });
    });
  });
}
