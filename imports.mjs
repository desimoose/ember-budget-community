import { esc } from './format.mjs';
import { canRecord, kindOf, direction } from './ledger.mjs';
import {
  DATE_FORMATS,
  detectDates,
  detectDecimal,
  findHeaderRow,
  headerHash,
  normalizeCell,
  parseAmount,
  parseDate,
  readRows,
  sniffDelimiter,
  stripBOM,
} from './parse.mjs';
import { findImportProfiles, newProfileId, saveImportProfile } from './import-profiles.mjs';
import { normalizeDescription, matchIn, makeRule, addRule, suggestText } from './rules.mjs';

// --- Pure helpers ---

// Moved to rules.mjs so rules and duplicate detection share it.
export { normalizeDescription };

const isBlank = (cell) => String(cell ?? '').trim() === '';
const hasValue = (value) => value !== undefined && value !== null && value !== '';
const fitsAnyDate = (cell) => DATE_FORMATS.some((format) => parseDate(cell, format) !== null);

function trimTrailingBlanks(cells) {
  const out = cells.slice();
  while (out.length > 0 && isBlank(out[out.length - 1])) out.pop();
  return out;
}

// One signed amount cell to absolute cents plus flow. rowNum is the 0-based line index.
function parseSignedAmount(raw, rowNum, signConvention = 'bank', decimal = '.') {
  let signed;
  try {
    signed = parseAmount(raw == null ? '' : String(raw), { allowSign: true, decimal });
  } catch (err) {
    throw new Error(`Row ${rowNum + 1}: Invalid amount. ${err.message}`);
  }
  if (signed === null) throw new Error(`Row ${rowNum + 1}: Empty amount.`);
  return {
    cents: Math.abs(signed),
    flow: signed < 0 !== (signConvention === 'reverse') ? 'debit' : 'credit',
  };
}

/** Reads the delimiter, the header row and the headers of a statement without a mapping. */
export function inspectFile(text) {
  if (typeof text !== 'string') throw new TypeError('CSV text must be a string.');
  const clean = stripBOM(text);
  const delimiter = sniffDelimiter(clean);
  const records = readRows(clean, delimiter);
  let headerIndex = findHeaderRow(records);
  if (headerIndex === -1) {
    headerIndex = records.findIndex((cells) => cells.filter((c) => !isBlank(c)).length >= 2);
    if (headerIndex === -1) headerIndex = 0;
  }
  const headers = trimTrailingBlanks(records[headerIndex] ?? []);
  return { text: clean, delimiter, records, headerIndex, headers };
}

const COLUMN_FIELDS = [
  'date',
  'description',
  'amount',
  'debit',
  'credit',
  'direction',
  'category',
  'account',
];
// Values a "Type" column uses to say which way an unsigned amount goes.
const DIRECTION_WORDS = new Map([
  ['dr', 'debit'],
  ['debit', 'debit'],
  ['cr', 'credit'],
  ['credit', 'credit'],
]);
const directionOf = (cell) => DIRECTION_WORDS.get(normalizeCell(cell)) ?? null;
const hasSignMark = (cell) => /[-\u2212(]/.test(String(cell ?? ''));

/**
 * Reads a statement with a column mapping. Returns the rows, the skipped records and what was
 * detected. Every error names the 1-based line of the record in the file.
 */
export function readStatement(text, mapping) {
  if (typeof text !== 'string') throw new TypeError('CSV text must be a string.');
  if (!mapping || typeof mapping !== 'object') throw new TypeError('Mapping must be an object.');
  const hasAmount = hasValue(mapping.amount);
  const hasDebitCredit = hasValue(mapping.debit) && hasValue(mapping.credit);
  if (!hasAmount && !hasDebitCredit)
    throw new Error('Mapping must include amount or debit+credit columns.');
  for (const key of ['date', 'description'])
    if (!hasValue(mapping[key])) throw new Error(`Missing required column: ${key}`);
  if (!hasAmount && mapping.debit === mapping.credit)
    throw new Error('Debit and credit columns must differ.');
  if (hasValue(mapping.decimal) && mapping.decimal !== '.' && mapping.decimal !== ',')
    throw new Error('Decimal must be "." or ",".');
  if (hasValue(mapping.dateFormat) && !DATE_FORMATS.includes(mapping.dateFormat))
    throw new Error(`Unknown date format: ${mapping.dateFormat}`);

  const clean = stripBOM(text);
  const delimiter = hasValue(mapping.delimiter) ? mapping.delimiter : sniffDelimiter(clean);
  const records = readRows(clean, delimiter);
  if (records.length === 0) throw new Error('CSV is empty.');

  const columns = COLUMN_FIELDS.filter((field) => hasValue(mapping[field])).map(
    (field) => mapping[field],
  );
  const headerIndex = findHeaderRow(records, columns);
  if (headerIndex === -1) {
    const first = records.find((cells) => cells.some((c) => !isBlank(c))) ?? [];
    const present = first.map(normalizeCell);
    const missing = columns.find((name) => !present.includes(normalizeCell(name))) ?? columns[0];
    throw new Error(`Missing required column: ${missing}`);
  }

  const headerCells = records[headerIndex];
  const headers = trimTrailingBlanks(headerCells);
  const width = headers.length;
  const indexOf = (field) => {
    if (!hasValue(mapping[field])) return -1;
    const wanted = normalizeCell(mapping[field]);
    return headerCells.findIndex((h) => normalizeCell(h) === wanted);
  };
  const dateIdx = indexOf('date');
  const descIdx = indexOf('description');
  const amountIdx = indexOf('amount');
  const debitIdx = hasAmount ? -1 : indexOf('debit');
  const creditIdx = hasAmount ? -1 : indexOf('credit');
  const categoryIdx = indexOf('category');
  const accountIdx = indexOf('account');

  const candidates = [];
  for (let r = headerIndex + 1; r < records.length; r++)
    if (!records[r].every((c) => isBlank(c))) candidates.push({ cells: records[r], line: r + 1 });
  // Lines after the last dated row that are narrower than the header or have no digit where the
  // date goes ("Total,,-12.50", "End of statement") are footers, listed and skipped.
  let lastDated = -1;
  candidates.forEach(({ cells }, i) => {
    if (fitsAnyDate(cells[dateIdx] ?? '')) lastDated = i;
  });
  const skipped = [];
  const shaped = [];
  candidates.forEach(({ cells, line }, i) => {
    if (i > lastDated && (cells.length < width || !/\d/.test(cells[dateIdx] ?? ''))) {
      skipped.push({ line, reason: 'Not a transaction' });
      return;
    }
    if (cells.length < width || cells.slice(width).some((c) => !isBlank(c)))
      throw new Error(`Row ${line} has a different number of columns than the header.`);
    shaped.push({ cells, line });
  });

  const amountTexts = [];
  for (const { cells } of shaped)
    for (const idx of [amountIdx, debitIdx, creditIdx])
      if (idx !== -1 && !isBlank(cells[idx])) amountTexts.push(cells[idx]);
  const decimal = hasValue(mapping.decimal) ? mapping.decimal : detectDecimal(amountTexts);
  const signedCents = (raw, line) => {
    try {
      return parseAmount(String(raw ?? ''), { allowSign: true, decimal });
    } catch (err) {
      throw new Error(`Row ${line}: Invalid amount. ${err.message}`);
    }
  };
  const isZero = (cell) => {
    if (isBlank(cell)) return true;
    try {
      return parseAmount(String(cell), { allowSign: true, decimal }) === 0;
    } catch {
      return false;
    }
  };

  const kept = [];
  for (const { cells, line } of shaped) {
    const amountCells = amountIdx !== -1 ? [cells[amountIdx]] : [cells[debitIdx], cells[creditIdx]];
    if (amountCells.every((c) => isBlank(c))) skipped.push({ line, reason: 'No amount' });
    else if (amountCells.every(isZero)) skipped.push({ line, reason: 'Zero amount' });
    else kept.push({ cells, line });
  }
  skipped.sort((a, b) => a.line - b.line);

  // Unsigned amounts next to a column holding only DR/CR (or Debit/Credit): that column says
  // which way each amount goes. It is used and reported, never ignored.
  let directionIdx = hasAmount ? indexOf('direction') : -1;
  if (hasAmount && directionIdx === -1 && kept.length > 0) {
    const used = new Set([dateIdx, descIdx, amountIdx, categoryIdx, accountIdx]);
    // The direction column says DR/CR on every row, or uses both DR and CR with some rows blank.
    // Ignoring the second kind booked every debit as money in; its blank rows stop the import
    // below. A column with one word and blanks (a payment method, a stray note) is not one.
    if (kept.every(({ cells }) => !hasSignMark(cells[amountIdx])))
      directionIdx = headerCells.findIndex((h, i) => {
        if (used.has(i)) return false;
        const ways = kept.map(({ cells }) => directionOf(cells[i]));
        if (kept.some(({ cells }, k) => !isBlank(cells[i]) && ways[k] === null)) return false;
        if (ways.every((w) => w !== null)) return true;
        return ways.includes('debit') && ways.includes('credit');
      });
  }
  const directionColumn = directionIdx === -1 ? null : String(headerCells[directionIdx]).trim();

  let dateFormat = hasValue(mapping.dateFormat) ? mapping.dateFormat : null;
  // Every format the dates fit. More than one means the order is not settled yet, even when
  // every date so far reads the same both ways (03/03/2027).
  let dateFormats = dateFormat === null ? [] : [dateFormat];
  if (dateFormat === null && kept.length > 0) {
    const dates = kept.map(({ cells }) => cells[dateIdx]).filter((c) => !isBlank(c));
    if (dates.length > 0) {
      const detected = detectDates(dates);
      if (detected.formats.length === 0) {
        const bad = kept.find(
          ({ cells }) => !isBlank(cells[dateIdx]) && !fitsAnyDate(cells[dateIdx]),
        );
        if (bad) throw new Error(`Row ${bad.line}: Invalid date.`);
        throw new Error('Dates in this file use more than one format.');
      }
      if (detected.ambiguous) {
        const err = new Error(
          'Dates in this file fit both day-first and month-first. Choose how to read them.',
        );
        err.code = 'AMBIGUOUS_DATES';
        err.formats = detected.formats;
        throw err;
      }
      dateFormat = detected.formats[0];
      dateFormats = detected.formats;
    }
  }

  const rows = [];
  for (const { cells, line } of kept) {
    const date = cells[dateIdx];
    const description = cells[descIdx];
    if (isBlank(date) || isBlank(description))
      throw new Error(`Row ${line}: Missing date or description.`);
    const isoDate = parseDate(date, dateFormat);
    if (isoDate === null) throw new Error(`Row ${line}: Invalid date.`);

    let amountCents;
    let flow;
    if (directionIdx !== -1) {
      const mark = cells[directionIdx];
      const way = directionOf(mark);
      if (way === null)
        throw new Error(
          isBlank(mark)
            ? `Row ${line}: the ${directionColumn} column is blank here but says DR on some rows and CR on others. Add DR or CR to this row, then import again.`
            : `Row ${line}: "${mark}" in the ${directionColumn} column is not DR or CR.`,
        );
      const value = signedCents(cells[amountIdx], line);
      if (value < 0)
        throw new Error(
          `Row ${line}: the amount has a sign and the ${directionColumn} column also gives a direction. Remove one.`,
        );
      amountCents = value;
      flow = way;
    } else if (amountIdx !== -1) {
      ({ cents: amountCents, flow } = parseSignedAmount(
        cells[amountIdx],
        line - 1,
        mapping.signConvention,
        decimal,
      ));
    } else {
      const debitRaw = cells[debitIdx];
      const creditRaw = cells[creditIdx];
      // 0.00 in the other column means nothing was paid that way.
      if (!isZero(debitRaw) && !isZero(creditRaw))
        throw new Error(`Row ${line}: Both debit and credit present.`);
      flow = isZero(debitRaw) ? 'credit' : 'debit';
      const value = signedCents(flow === 'debit' ? debitRaw : creditRaw, line);
      if (value < 0)
        throw new Error(
          `Row ${line}: negative amount in the ${flow === 'debit' ? mapping.debit : mapping.credit} column. Ember won't guess which way it goes; fix the row or the column mapping.`,
        );
      amountCents = value;
    }
    if (amountCents === 0) throw new Error(`Row ${line} has a zero amount.`);

    const row = { date: isoDate, description, amountCents, flow, line };
    if (categoryIdx !== -1) row.category = cells[categoryIdx] || '';
    if (accountIdx !== -1) row.account = cells[accountIdx] || '';
    rows.push(row);
  }
  return {
    rows,
    skipped,
    headers,
    headerIndex,
    delimiter,
    decimal,
    dateFormat,
    dateFormats,
    directionColumn,
  };
}

export function parseCSV(text, mapping) {
  return readStatement(text, mapping).rows;
}

// Header names for the common export layouts. Exact matches win over substring matches.
const GUESS_CATEGORIES = [
  [
    'date',
    ['date', 'transaction date', 'posting date', 'booking date', 'buchung', 'buchungstag', 'datum'],
  ],
  [
    'description',
    [
      'description',
      'payee',
      'merchant',
      'name',
      'auftraggeber/empfänger',
      'empfänger',
      'description 1',
      'verwendungszweck',
      'memo',
      'narrative',
      'details',
    ],
  ],
  [
    'amount',
    (currency) => [
      `${currency}$`,
      'amount',
      `amount (${currency})`,
      'betrag',
      'montant',
      'bedrag',
      'importe',
      'value',
    ],
  ],
  ['debit', ['paid out', 'money out', 'debit', 'withdrawal', 'withdrawals']],
  ['credit', ['paid in', 'money in', 'credit', 'deposit', 'deposits']],
  ['category', ['category', 'kategorie']],
  ['account', ['account', 'account name']],
];

/** Guesses which header is which field. Returns only the fields it found. */
export function guessMapping(headers, currency = 'CAD') {
  const cur = String(currency).toLowerCase();
  const list = Array.isArray(headers) ? headers : [];
  const names = list.map((h) =>
    String(h ?? '')
      .normalize('NFC')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' '),
  );
  const taken = new Set();
  const pick = (patterns, modes = [true, false], allow = () => true) => {
    for (const exact of modes) {
      for (const pattern of patterns) {
        const idx = names.findIndex(
          (name, i) =>
            !taken.has(i) &&
            name !== '' &&
            allow(name) &&
            (exact ? name === pattern : name.includes(pattern)),
        );
        if (idx !== -1) {
          taken.add(idx);
          return String(list[idx] ?? '').trim();
        }
      }
    }
    return null;
  };
  const patternsFor = Object.fromEntries(
    GUESS_CATEGORIES.map(([field, patterns]) => [
      field,
      typeof patterns === 'function' ? patterns(cur) : patterns,
    ]),
  );

  const found = {};
  const set = (key, value) => {
    if (value) found[key] = value;
  };
  set('date', pick(patternsFor.date));
  set('description', pick(patternsFor.description));
  // A debit/credit pair wins over one amount column: "Debit Amount" and "Credit Amount"
  // both contain "amount", and reading either as the amount gets every direction wrong.
  const before = new Set(taken);
  const debit = pick(patternsFor.debit);
  const credit = pick(patternsFor.credit);
  if (debit && credit) {
    set('debit', debit);
    set('credit', credit);
  } else {
    taken.clear();
    for (const i of before) taken.add(i);
    const directional = /debit|credit|paid (?:out|in)|money (?:out|in)|withdrawal|deposit/;
    set(
      'amount',
      pick(patternsFor.amount, [true, false], (name) => !directional.test(name)),
    );
  }
  set('category', pick(patternsFor.category));
  // Exact only: "Account Type" or "Account Number" hold no account name.
  set('account', pick(patternsFor.account, [true]));
  return found;
}

// ---------- saved import profiles ----------
// They live in the ledger (import-profiles.mjs, B-6). Re-exported for existing callers.
export {
  PROFILES_KEY,
  DAMAGED_KEY,
  validImportProfile,
  loadImportProfiles,
  saveImportProfile,
  deleteImportProfile,
  findImportProfiles,
  newProfileId,
  migrateLegacyProfiles,
} from './import-profiles.mjs';

// Conservative matching against category names; unknown merchants stay unassigned.
export function categorize(description, categories) {
  if (!Array.isArray(categories) || categories.length === 0)
    throw new TypeError('categories must be non-empty array.');
  const norm = normalizeDescription(description);
  const groups = [
    { words: ['salary', 'wage', 'paycheck', 'payroll'], names: ['salary', 'income', 'pay'] },
    {
      words: ['grocery', 'groceries', 'food', 'restaurant', 'dining', 'cafe', 'coffee'],
      names: ['food', 'grocery', 'dining'],
    },
    { words: ['rent', 'mortgage', 'housing'], names: ['housing', 'rent'] },
    { words: ['electric', 'water', 'utility', 'internet', 'phone'], names: ['utility', 'bill'] },
    { words: ['insurance'], names: ['insurance'] },
    { words: ['transport', 'fuel', 'parking', 'taxi', 'uber'], names: ['transport', 'transit'] },
    { words: ['movie', 'game', 'streaming'], names: ['entertainment'] },
    { words: ['shopping', 'clothing', 'retail'], names: ['shopping'] },
    { words: ['health', 'medical', 'pharmacy', 'doctor'], names: ['health', 'medical'] },
    { words: ['education', 'tuition', 'course'], names: ['education'] },
    { words: ['travel', 'flight', 'hotel'], names: ['travel'] },
  ];
  const group = groups.find((entry) => entry.words.some((word) => norm.includes(word)));
  return group
    ? (categories.find((category) =>
        group.names.some((word) => normalizeDescription(category).includes(word)),
      ) ?? null)
    : null;
}

// Strict internal categorization using keyword list; returns null if no confident match.
const KEYWORD_MAP = [
  { keywords: ['salary', 'wage', 'paycheck', 'payroll'], id: 'salary' },
  { keywords: ['grocery', 'food', 'restaurant', 'dining', 'cafe', 'coffee'], id: 'food' },
  { keywords: ['rent', 'mortgage', 'housing'], id: 'housing' },
  { keywords: ['electric', 'gas', 'water', 'utility', 'internet', 'phone'], id: 'utilities' },
  { keywords: ['insurance'], id: 'insurance' },
  { keywords: ['transport', 'fuel', 'gas station', 'parking', 'taxi', 'uber'], id: 'transport' },
  { keywords: ['entertainment', 'movie', 'game', 'streaming'], id: 'entertainment' },
  { keywords: ['shopping', 'clothing', 'retail'], id: 'shopping' },
  { keywords: ['health', 'medical', 'pharmacy', 'doctor'], id: 'health' },
  { keywords: ['education', 'tuition', 'course'], id: 'education' },
  { keywords: ['travel', 'flight', 'hotel'], id: 'travel' },
  { keywords: ['business', 'office', 'supplies'], id: 'business' },
  { keywords: ['debt', 'loan', 'credit card payment'], id: 'debt' },
  { keywords: ['investment', 'savings', 'interest'], id: 'savings' },
];

function strictCategorize(description, items) {
  const norm = normalizeDescription(description);
  if (!norm || norm.includes('unknown') || norm.includes('misc')) return null;
  for (const entry of KEYWORD_MAP) {
    if (entry.keywords.some((kw) => norm.includes(kw))) {
      const match = items.find(
        (item) =>
          item.id === entry.id ||
          entry.keywords.some((keyword) => normalizeDescription(item.name).includes(keyword)),
      );
      if (match) return match.id;
    }
  }
  // Fallback: check if any item name keyword appears
  for (const item of items) {
    const nameNorm = normalizeDescription(item.name);
    if (nameNorm && norm.includes(nameNorm)) return item.id;
  }
  return null;
}

// Duplicates key on the money's direction (in or out), not on `refund`: a rule or a person can
// put the same bank row on an income line or a spending line, which flips `refund` but not
// the money. `groups` are the month's sections, to read a stored entry's direction.
export function entryMoneyIn(groups, t) {
  return (direction(t, { groups: groups ?? [] }) === 1) !== Boolean(t.refund);
}
const rowMoneyIn = (row) => (row.flow ? row.flow === 'credit' : Boolean(row.refund));

export function findDuplicates(rows, existing, groups = []) {
  const withinFile = new Set();
  const againstExisting = new Set();
  const existingKeys = new Set();
  for (const t of existing) {
    const amount = Number(t.amountCents ?? t.amount);
    const merchant = t.description ?? t.note ?? '';
    existingKeys.add(
      duplicateKey(t.date, amount, keyText(merchant), entryMoneyIn(groups, t)),
    );
  }
  const map = new Map();
  rows.forEach((row, idx) => {
    const key = duplicateKey(
      row.date,
      row.amountCents,
      keyText(row.description),
      rowMoneyIn(row),
    );
    if (existingKeys.has(key)) againstExisting.add(idx);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(idx);
  });
  for (const indices of map.values()) {
    if (indices.length > 1) {
      indices.slice(1).forEach((idx) => withinFile.add(idx));
    }
  }
  return { withinFile, againstExisting };
}

function duplicateKey(date, amountCents, normDesc, moneyIn = false) {
  return `${date}|${amountCents}|${moneyIn ? 'in' : 'out'}|${normDesc}`;
}

// Saved notes keep the first 120 characters of the bank's description, so duplicate keys
// compare that same prefix on both sides. When normalizing leaves nothing (emoji only),
// the raw text is used so different descriptions still differ.
const NOTE_LIMIT = 120;
function keyText(text) {
  const raw = String(text ?? '').slice(0, NOTE_LIMIT);
  return normalizeDescription(raw) || raw.trim().toLowerCase();
}

// Where each row's category comes from, in order: the file's own category column, a rule
// (PRD F3: before the built-in guesses), then the keyword guess. `defaultAccountId` is the
// account of the saved settings in use, so account-specific rules can apply.
export function createImportPreview(parsedRows, state, profile, { defaultAccountId = null } = {}) {
  const selectedMonth = state.selectedMonth;
  const items = profile.groups.flatMap((g) => g.items).filter(canRecord);
  const accounts = (state.accounts || []).filter((a) => a.profile === state.selectedProfile);
  const fallbackAccount = accounts.some((a) => a.id === defaultAccountId) ? defaultAccountId : null;

  const validRows = [];
  for (const row of parsedRows) {
    if (!row.date.startsWith(selectedMonth)) continue;
    const accountId =
      accounts.find(
        (a) =>
          a.id === row.account || a.name.toLowerCase() === String(row.account || '').toLowerCase(),
      )?.id || fallbackAccount;
    const requested = String(row.category || '')
      .trim()
      .toLowerCase();
    const fromFile = requested
      ? items.find(
          (item) => item.id.toLowerCase() === requested || item.name.toLowerCase() === requested,
        )?.id
      : null;
    const ruled = fromFile
      ? null
      : matchIn(state, profile, { description: row.description, accountId });
    const guessed = fromFile || ruled ? null : strictCategorize(row.description, items);
    const itemId = fromFile || ruled?.itemId || guessed || null;
    const group = profile.groups.find((candidate) =>
      candidate.items.some((candidateItem) => candidateItem.id === itemId),
    );
    const income = Boolean(group) && kindOf(group) === 'income';
    const out = {
      ...row,
      itemId,
      source: fromFile ? 'file' : ruled ? 'rule' : guessed ? 'guess' : null,
      refund: Boolean(itemId) && (income ? row.flow === 'debit' : row.flow === 'credit'),
      accountId,
      id: crypto.randomUUID(),
    };
    if (ruled?.payee) out.payee = ruled.payee;
    validRows.push(out);
  }

  // Duplicate detection on valid rows
  const existingTx = profile.transactions || [];
  const { withinFile, againstExisting } = findDuplicates(validRows, existingTx, profile.groups);
  const duplicateSet = new Set([...withinFile, ...againstExisting]);
  const rows = validRows.map((row, idx) => ({
    ...row,
    duplicate: duplicateSet.has(idx),
    duplicateReason:
      withinFile.has(idx) && againstExisting.has(idx)
        ? 'Duplicate in file and existing'
        : withinFile.has(idx)
          ? 'Duplicate in file'
          : againstExisting.has(idx)
            ? 'Duplicate of existing transaction'
            : '',
  }));

  const duplicates = {
    count: duplicateSet.size,
    reasons: rows.filter((r) => r.duplicate).map((r) => r.duplicateReason),
  };

  return { rows, duplicates };
}

export function applyImport(state, profile, approvedRows) {
  const newState = structuredClone(state);
  const monthKey = `${newState.selectedMonth}|${newState.selectedProfile}`;
  if (!newState.months[monthKey]) {
    // Should not happen if profile exists, but guard
    throw new Error('Profile for selected month not found in state.');
  }
  const targetProfile = newState.months[monthKey];
  if (!targetProfile.transactions) targetProfile.transactions = [];
  for (const row of approvedRows) {
    if (!canRecord({ id: row.itemId })) throw Error('Carry-in is for planned income only.');
    if (
      !row.date?.startsWith(newState.selectedMonth) ||
      !Number.isSafeInteger(row.amountCents) ||
      row.amountCents < 0
    )
      continue;
    targetProfile.transactions.push({
      id: row.id || crypto.randomUUID(),
      itemId: row.itemId,
      date: row.date,
      amount: row.amountCents,
      note: String(row.note || row.description || '').slice(0, 120),
      accountId:
        row.accountId ||
        state.accounts?.find((account) => account.profile === state.selectedProfile)?.id,
      refund: row.refund,
    });
  }
  return newState;
}

// --- UI Component ---

const MAPPING_FIELDS = [
  'date',
  'description',
  'amount',
  'debit',
  'credit',
  'direction',
  'category',
  'account',
];
const READ_LABEL = 'Read file';
const SOURCE_WORDS = { rule: 'Rule', guess: 'Guess', file: 'File', you: 'You' };
const DATE_LABELS = { 'MM/DD/YYYY': 'Month first', 'DD/MM/YYYY': 'Day first' };
const dateLabel = (format) => DATE_LABELS[format] || format;
const SIGN_OPTIONS = [
  ['bank', 'Negative is money out'],
  ['reverse', 'Positive is money out'],
];

// The year is the same under both readings, so only month and day are shown.
function readingLabel(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  const formatter = new Intl.DateTimeFormat(undefined, {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return formatter.format(new Date(Date.UTC(year, month - 1, day)));
}

function indexOfColumn(cells, name) {
  const wanted = normalizeCell(name);
  if (!wanted) return -1;
  return cells.findIndex((cell) => normalizeCell(cell) === wanted);
}

export function statement(s, p) {
  const accounts = (s.accounts || []).filter((a) => a.profile === s.selectedProfile);
  const accountOptions = accounts
    .map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`)
    .join('');
  const dateFormatOptions = DATE_FORMATS.map(
    (format) => `<option value="${esc(format)}">${esc(format)}</option>`,
  ).join('');
  const signOptions = SIGN_OPTIONS.map(
    ([value, label]) => `<option value="${value}">${esc(label)}</option>`,
  ).join('');
  return `
    <section class="import-view" aria-labelledby="import-heading">
      <h1 id="import-heading">Import transactions for ${esc(s.selectedMonth)}</h1>
      <div class="import-form">
        <label for="import-file">Choose a CSV file</label>
        <input id="import-file" type="file" accept=".csv,.txt,text/csv">
        <span>or paste CSV text below</span>
        <label for="import-csv">CSV text</label>
        <textarea id="import-csv" rows="10" placeholder="Paste CSV here"></textarea>
        <button id="import-parse" type="button" class="button secondary">${READ_LABEL}</button>
      </div>
      <p id="import-profile" class="import-profile" hidden>Using your <strong id="import-profile-label"></strong> settings. <label id="import-profile-pick-label" hidden>Saved settings for these columns <select id="import-profile-pick"></select></label> <button type="button" class="text-button" id="import-profile-change">Change</button></p>
      <fieldset id="import-dates" class="import-dates" hidden>
        <legend id="import-dates-question"></legend>
        <div class="import-table-scroll">
          <table>
            <thead><tr id="import-dates-head"></tr></thead>
            <tbody id="import-dates-body"></tbody>
          </table>
        </div>
        <div id="import-date-choices" class="import-date-choices"></div>
      </fieldset>
      <div id="import-mapping" class="import-mapping" hidden>
        <h2>Columns</h2>
        <div class="mapping-grid">
          <label>Date <select id="map-date"></select></label>
          <label>Description <select id="map-description"></select></label>
          <label>Amount <select id="map-amount"></select></label>
          <label>Debit <select id="map-debit"></select></label>
          <label>Credit <select id="map-credit"></select></label>
          <label>Money in or out <select id="map-direction"></select></label>
          <label>Category <select id="map-category"></select></label>
          <label>Account <select id="map-account"></select></label>
          <label>Date format <select id="import-date-format"><option value="">Detect</option>${dateFormatOptions}</select></label>
          <label>Decimal <select id="import-decimal"><option value="">Detect</option><option value=".">1,234.56</option><option value=",">1.234,56</option></select></label>
          <label>Amount sign <select id="import-sign">${signOptions}</select></label>
        </div>
      </div>
      <div id="import-rule-offer" class="rule-offer" hidden></div>
      <div id="import-preview" class="import-preview">
        <!-- preview will be rendered here -->
      </div>
      <p id="import-skipped" class="import-skipped" hidden></p>
      <div id="import-save" class="import-save" hidden>
        <label>Save these settings as <input id="import-profile-name" maxlength="60" autocomplete="off" placeholder="RBC chequing"></label>
        <label>Account <select id="import-profile-account"><option value="">No account</option>${accountOptions}</select></label>
        <button type="button" class="button secondary" id="import-profile-save">Save settings</button>
      </div>
      <div class="import-actions">
        <button id="import-confirm" type="button" class="button primary" disabled>Import</button>
        <button id="import-cancel" type="button" class="button secondary">Cancel</button>
      </div>
      <div id="import-status" role="status" aria-live="polite"></div>
    </section>
  `;
}

// `commit(fn, label)` saves without re-rendering, so the review on screen survives a settings or
// rule save. It returns true only when the ledger was saved.
export function bindImports({ s, p, change, commit, status }) {
  const el = (id) => document.getElementById(id);
  const csvInput = el('import-csv');
  const fileInput = el('import-file');
  const parseBtn = el('import-parse');
  const profileLine = el('import-profile');
  const profileLabel = el('import-profile-label');
  const pickLabel = el('import-profile-pick-label');
  const pickSelect = el('import-profile-pick');
  let matches = []; // every saved profile whose header matches this file
  const changeBtn = el('import-profile-change');
  const mappingDiv = el('import-mapping');
  const dateFormatSelect = el('import-date-format');
  const decimalSelect = el('import-decimal');
  const signSelect = el('import-sign');
  const datesDiv = el('import-dates');
  const datesQuestion = el('import-dates-question');
  const datesHead = el('import-dates-head');
  const datesBody = el('import-dates-body');
  const datesChoices = el('import-date-choices');
  const previewDiv = el('import-preview');
  const offerDiv = el('import-rule-offer');
  const skippedP = el('import-skipped');
  const saveDiv = el('import-save');
  const nameInput = el('import-profile-name');
  const accountSelect = el('import-profile-account');
  const saveBtn = el('import-profile-save');
  const confirmBtn = el('import-confirm');
  const cancelBtn = el('import-cancel');
  const fieldSelects = Object.fromEntries(MAPPING_FIELDS.map((f) => [f, el(`map-${f}`)]));

  let text = ''; // CSV text as last read
  let info = null; // inspectFile() of that text
  let hash = ''; // header hash of that text
  let mapping = {}; // column mapping and read options in use
  let matched = null; // saved profile used for this file, if any
  let result = null; // last successful readStatement() result
  let previewRows = [];
  // The ledger's saved settings, kept current after each save made from this screen.
  let savedProfiles = structuredClone(s.importProfiles ?? []);
  // The ledger's rules, kept current after "Always use…" saves one from this screen.
  let rulesNow = structuredClone(s.rules ?? []);
  const manual = new Map(); // file line -> category the person chose, kept across re-reads
  let offerIdx = -1; // row whose "Always use…" form is open

  function setStatus(message, isError = false) {
    if (isError && typeof status === 'function') status(message, true);
    // Look the element up on each write: a re-render after an import replaces it.
    const statusDiv = el('import-status');
    if (statusDiv) {
      statusDiv.textContent = message;
      statusDiv.className = isError ? 'status-error' : 'status-success';
    }
  }

  function updateConfirm() {
    const count = previewRows.filter((r) => r.include === true).length;
    confirmBtn.textContent =
      count === 0 ? 'Import' : `Import ${count} ${count === 1 ? 'row' : 'rows'}`;
    confirmBtn.disabled = count === 0;
  }

  function clearPreview(message) {
    previewRows = [];
    result = null;
    previewDiv.replaceChildren();
    offerIdx = -1;
    offerDiv.hidden = true;
    offerDiv.replaceChildren();
    skippedP.hidden = true;
    updateConfirm();
    if (message) setStatus(message, true);
  }

  function resetReading() {
    manual.clear();
    offerIdx = -1;
    info = null;
    result = null;
    matched = null;
    matches = [];
    pickLabel.hidden = true;
    mapping = {};
    mappingDiv.hidden = true;
    saveDiv.hidden = true;
    profileLine.hidden = true;
    datesDiv.hidden = true;
    skippedP.hidden = true;
    // A new file starts from the bank convention; a reversed sign never carries over.
    signSelect.value = 'bank';
  }

  // Fills the column selects and the read options from a mapping.
  function showMapping(headers, values) {
    for (const f of MAPPING_FIELDS) {
      const select = fieldSelects[f];
      select.innerHTML =
        '<option value="">— Skip —</option>' +
        headers.map((h) => `<option value="${esc(h)}">${esc(h)}</option>`).join('');
      select.value = values[f] || '';
    }
    dateFormatSelect.value = values.dateFormat || '';
    decimalSelect.value = values.decimal || '';
    signSelect.value = values.signConvention || 'bank';
    mappingDiv.hidden = false;
  }

  // Reads the mapping back from the controls, keeping the delimiter of a saved profile.
  function readControls() {
    const next = { delimiter: mapping.delimiter };
    for (const f of MAPPING_FIELDS) if (fieldSelects[f].value) next[f] = fieldSelects[f].value;
    if (dateFormatSelect.value) next.dateFormat = dateFormatSelect.value;
    if (decimalSelect.value) next.decimal = decimalSelect.value;
    next.signConvention = signSelect.value;
    mapping = next;
  }

  function withProfileAccount(rows) {
    const accountId = matched?.accountId;
    const exists = (s.accounts || []).some(
      (a) => a.id === accountId && a.profile === s.selectedProfile,
    );
    if (!accountId || !exists) return rows;
    return rows.map((r) => (r.accountId ? r : { ...r, accountId }));
  }

  function showSkipped(skipped) {
    if (!skipped.length) {
      skippedP.hidden = true;
      skippedP.textContent = '';
      return;
    }
    const n = skipped.length;
    const why = { 'No amount': 'no amount', 'Zero amount': 'zero amount' };
    const parts = skipped.map((r) => `line ${r.line} (${why[r.reason] ?? 'not a transaction'})`);
    skippedP.textContent = `${n} ${n === 1 ? 'row' : 'rows'} skipped: ${parts.join(', ')}.`;
    skippedP.hidden = false;
  }

  // Asks which reading of an ambiguous date column is right, with sample rows read both ways.
  function showDates(error) {
    const formats = error.formats;
    const delimiter = mapping.delimiter || info.delimiter;
    const records = readRows(info.text, delimiter);
    const columns = MAPPING_FIELDS.filter((f) => mapping[f]).map((f) => mapping[f]);
    const headerIndex = findHeaderRow(records, columns);
    const headerCells = records[headerIndex] ?? [];
    const dateIdx = indexOfColumn(headerCells, mapping.date);
    const descIdx = indexOfColumn(headerCells, mapping.description);
    const samples = records
      .slice(headerIndex + 1)
      .filter((cells) => !cells.every((c) => isBlank(c)) && !isBlank(cells[dateIdx]))
      .slice(0, 3);
    const readings = (raw) =>
      formats.map((format) => {
        const iso = parseDate(raw, format);
        return iso ? readingLabel(iso) : '—';
      });
    const differing = samples.find(
      (cells) => new Set(formats.map((f) => parseDate(cells[dateIdx], f))).size > 1,
    );
    const sample = differing ?? samples[0];
    if (!differing) {
      datesQuestion.textContent =
        'Every date in this file reads the same either way. Does this bank write the month or the day first?';
    } else if (sample) {
      const [first, second] = readings(sample[dateIdx]);
      datesQuestion.textContent = `Is ${sample[dateIdx]} ${first} or ${second}?`;
    }
    datesHead.innerHTML =
      '<th scope="col">In the file</th>' +
      formats.map((f) => `<th scope="col">${esc(dateLabel(f))}</th>`).join('') +
      '<th scope="col">Description</th>';
    datesBody.innerHTML = samples
      .map(
        (cells) =>
          `<tr><td>${esc(cells[dateIdx])}</td>${readings(cells[dateIdx])
            .map((reading) => `<td>${esc(reading)}</td>`)
            .join('')}<td class="import-dates-description">${esc(cells[descIdx] ?? '')}</td></tr>`,
      )
      .join('');
    datesChoices.innerHTML = formats
      .map(
        (f) =>
          `<label><input type="radio" name="import-date-order" value="${esc(f)}"> ${esc(dateLabel(f))}</label>`,
      )
      .join('');
    datesDiv.hidden = false;
  }

  function renderPreview() {
    if (!previewRows.length) {
      offerDiv.hidden = true;
      offerDiv.replaceChildren();
      previewDiv.innerHTML = '<p>No rows to preview.</p>';
      updateConfirm();
      return;
    }
    const scopedAccounts = (s.accounts || []).filter(
      (account) => account.profile === s.selectedProfile,
    );
    const lineName = (id) => p.groups.flatMap((g) => g.items).find((i) => i.id === id)?.name ?? '';
    let html =
      '<h3>Preview</h3><table><thead><tr><th>Include</th><th>Date</th><th>Description</th><th>Amount</th><th>Refund</th><th>Category</th><th>From</th><th>Account</th><th>Duplicate</th></tr></thead><tbody>';
    previewRows.forEach((row, idx) => {
      const dupClass = row.duplicate ? ' class="duplicate-row"' : '';
      const dupReason = row.duplicate
        ? `<span class="dup-reason">${esc(row.duplicateReason)}</span>`
        : '';
      html += `<tr${dupClass} data-flow="${esc(row.flow)}">
        <td><input type="checkbox" class="include-row" aria-label="Include ${esc(row.description)}" data-idx="${idx}" ${row.include ? 'checked' : ''} ${row.duplicate || !row.itemId || row.outOfMonth ? 'disabled' : ''}></td>
        <td class="date">${esc(row.date)}${row.outOfMonth ? ' <span class="import-warning">Outside selected month</span>' : ''}</td>
        <td>${esc(row.description)}${row.payee ? `<span class="import-payee">Shown as ${esc(row.payee)}</span>` : ''}</td>
        <td class="amount">${(row.amountCents / 100).toFixed(2)}</td>
        <td>${row.refund ? 'Yes' : 'No'}</td>
        <td><select class="row-category" aria-label="Category for ${esc(row.description)}" data-idx="${idx}"><option value="" ${!row.itemId ? 'selected' : ''}>Choose category</option>${p.groups.flatMap((g) => g.items.filter(canRecord).map((i) => `<option value="${esc(i.id)}" ${i.id === row.itemId ? 'selected' : ''}>${esc(i.name)}</option>`)).join('')}</select></td>
        <td class="import-source">${SOURCE_WORDS[row.source] ?? ''}${row.itemId && row.source !== 'rule' ? `<button type="button" class="text-button" data-always="${idx}" aria-label="Always use ${esc(lineName(row.itemId))} for ${esc(row.description)}">Always use…</button>` : ''}</td>
        <td><select class="row-account" aria-label="Account for ${esc(row.description)}" data-idx="${idx}"><option value="" ${!row.accountId ? 'selected' : ''}>No account</option>${scopedAccounts.map((a) => `<option value="${esc(a.id)}" ${a.id === row.accountId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></td>
        <td>${dupReason}</td>
      </tr>`;
    });
    html += '</tbody></table>';
    previewDiv.innerHTML = html;
    // The rule form sits above the table, outside its horizontal scroll, so a phone shows it whole.
    const offerRow = previewRows[offerIdx];
    offerDiv.innerHTML = offerRow?.itemId
      ? `<form class="rule-offer-form" data-offer="${offerIdx}">
          <p class="rule-offer-row">For ${esc(offerRow.description)}</p>
          <label>Always use <strong>${esc(lineName(offerRow.itemId))}</strong> when the description contains <input name="text" maxlength="80" autocomplete="off" value="${esc(suggestText(offerRow.description))}"></label>
          <div class="rule-offer-actions"><button type="submit" class="button secondary">Save rule</button>
          <button type="button" class="text-button" data-offer-cancel>Cancel</button></div>
        </form>`
      : '';
    offerDiv.hidden = !offerRow?.itemId;

    previewDiv.querySelectorAll('.include-row').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.idx);
        previewRows[idx].include = e.target.checked;
        updateConfirm();
      });
    });
    previewDiv.querySelectorAll('.row-category').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.idx);
        previewRows[idx].itemId = e.target.value || null;
        previewRows[idx].source = previewRows[idx].itemId ? 'you' : null;
        delete previewRows[idx].payee;
        if (previewRows[idx].itemId) manual.set(previewRows[idx].line, previewRows[idx].itemId);
        else manual.delete(previewRows[idx].line);
        const item = p.groups
          .flatMap((group) => group.items)
          .find((candidate) => candidate.id === previewRows[idx].itemId);
        const group = p.groups.find((candidate) =>
          candidate.items.some((candidateItem) => candidateItem.id === item?.id),
        );
        const income = Boolean(group) && kindOf(group) === 'income';
        previewRows[idx].refund =
          Boolean(item) &&
          (income ? previewRows[idx].flow === 'debit' : previewRows[idx].flow === 'credit');
        previewRows[idx].include =
          Boolean(item) && !previewRows[idx].duplicate && !previewRows[idx].outOfMonth;
        renderPreview();
      });
    });
    previewDiv.querySelectorAll('[data-always]').forEach((button) =>
      button.addEventListener('click', () => {
        offerIdx = Number(button.dataset.always);
        renderPreview();
        offerDiv.scrollIntoView({ block: 'nearest' });
        offerDiv.querySelector('input')?.focus({ preventScroll: true });
      }),
    );
    const offer = offerDiv.querySelector('.rule-offer-form');
    offer?.querySelector('[data-offer-cancel]').addEventListener('click', () => {
      offerIdx = -1;
      renderPreview();
    });
    offer?.addEventListener('submit', (e) => {
      e.preventDefault();
      const row = previewRows[Number(offer.dataset.offer)];
      let rule;
      try {
        rule = makeRule({
          budgetId: s.selectedProfile,
          match: 'contains',
          text: offer.elements.text.value,
          accountId: null,
          itemId: row.itemId,
        });
      } catch (error) {
        setStatus(error.message, true);
        return;
      }
      let saved = false;
      try {
        saved = commit((latest) => addRule(latest, rule), '') === true;
      } catch (error) {
        setStatus(error.message || 'The rule was not saved.', true);
        return;
      }
      if (!saved) {
        setStatus('The rule was not saved. Review the save status and try again.', true);
        return;
      }
      const local = { rules: rulesNow };
      addRule(local, rule);
      rulesNow = local.rules;
      manual.delete(row.line);
      offerIdx = -1;
      run();
      setStatus(
        `Rule saved: description contains ${rule.text}. ${previewRows.filter((r) => r.source === 'rule').length} rows here now use a rule.`,
      );
    });
    previewDiv.querySelectorAll('.row-account').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.idx);
        previewRows[idx].accountId = e.target.value;
      });
    });
    updateConfirm();
  }

  // Reads the current text with the current mapping and shows the preview or the problem.
  function run() {
    if (!info) return;
    let read;
    try {
      read = readStatement(text, mapping);
    } catch (error) {
      if (error.code === 'AMBIGUOUS_DATES') {
        clearPreview();
        showDates(error);
        setStatus('Choose how to read the dates in this file.');
        return;
      }
      datesDiv.hidden = true;
      clearPreview(error.message);
      return;
    }
    datesDiv.hidden = true;
    result = read;
    if (read.directionColumn && !mapping.direction) {
      mapping.direction = read.directionColumn;
      fieldSelects.direction.value = read.directionColumn;
    }
    const reviewed = createImportPreview(read.rows, { ...s, rules: rulesNow }, p, {
      defaultAccountId: matched?.accountId ?? null,
    }).rows.map((r) => {
      const chosen = manual.get(r.line);
      if (!chosen || !p.groups.some((g) => g.items.some((i) => i.id === chosen))) return r;
      const income = p.groups.some(
        (g) => kindOf(g) === 'income' && g.items.some((i) => i.id === chosen),
      );
      const rest = { ...r };
      delete rest.payee;
      return {
        ...rest,
        itemId: chosen,
        source: 'you',
        refund: income ? r.flow === 'debit' : r.flow === 'credit',
      };
    });
    previewRows = withProfileAccount(reviewed).map((r) => ({
      ...r,
      include: Boolean(r.itemId) && !r.duplicate && !r.outOfMonth,
    }));
    renderPreview();
    showSkipped(read.skipped);
    setStatus(
      `Read ${read.rows.length} rows; ${previewRows.length} are in ${s.selectedMonth}.${read.directionColumn ? ` Money in or out comes from the ${read.directionColumn} column.` : ''} Choose a category to include an unassigned row. Rows from other months are excluded.`,
    );
  }

  function useProfile(profile) {
    matched = profile;
    mapping = {
      ...profile.mapping,
      dateFormat: profile.dateFormat,
      decimal: profile.decimal,
      delimiter: profile.delimiter,
      signConvention: profile.signConvention,
    };
    profileLabel.textContent = profile.name;
    profileLine.hidden = false;
    mappingDiv.hidden = true;
    saveDiv.hidden = true;
  }

  async function readFile() {
    const source = csvInput.value;
    if (!source.trim()) {
      clearPreview('Choose a bank file or paste its text first.');
      return;
    }
    let read;
    try {
      read = inspectFile(source);
    } catch (error) {
      clearPreview(error.message);
      return;
    }
    if (read.headers.length < 2) {
      clearPreview('This file has fewer than two columns.');
      return;
    }
    parseBtn.disabled = true;
    parseBtn.textContent = 'Reading…';
    try {
      const fileHash = await headerHash(read.headers);
      if (csvInput.value !== source) return;
      text = source;
      info = read;
      hash = fileHash;
      matches = findImportProfiles(savedProfiles, fileHash);
      matched = matches[0] || null;
      if (matched) {
        useProfile(matched);
        // Two accounts at one bank share a header: let the user say which settings apply.
        pickSelect.innerHTML = matches
          .map((m, i) => {
            const account = (s.accounts || []).find((a) => a.id === m.accountId);
            const label = account ? `${m.name} · ${account.name}` : m.name;
            return `<option value="${i}">${esc(label)}</option>`;
          })
          .join('');
        pickSelect.value = '0';
        pickLabel.hidden = matches.length < 2;
      } else {
        pickLabel.hidden = true;
        mapping = { ...guessMapping(read.headers, s.currency), signConvention: 'bank' };
        profileLine.hidden = true;
        showMapping(read.headers, mapping);
        nameInput.value = '';
        accountSelect.value = '';
        saveDiv.hidden = false;
      }
    } catch (error) {
      clearPreview(error.message || 'Could not read that file.');
      return;
    } finally {
      parseBtn.disabled = false;
      parseBtn.textContent = READ_LABEL;
    }
    run();
  }

  function saveSettings() {
    const name = nameInput.value.trim();
    if (!name) {
      setStatus('Name these settings, for example RBC chequing.', true);
      return;
    }
    if (!result) {
      setStatus('Read the file first.', true);
      return;
    }
    if (!mapping.dateFormat && result.dateFormats.length > 1) {
      // Saved settings are reused without asking, so the date order must be the user's choice.
      showDates({ formats: result.dateFormats });
      setStatus('Choose how this bank writes dates, then save again.');
      return;
    }
    const columns = MAPPING_FIELDS.filter((f) => mapping[f]).filter(
      (f) =>
        !(mapping.amount && (f === 'debit' || f === 'credit')) &&
        !(!mapping.amount && f === 'direction'),
    );
    try {
      const profile = {
        id: newProfileId(),
        name,
        headerHash: hash,
        accountId: accountSelect.value || null,
        mapping: Object.fromEntries(columns.map((f) => [f, mapping[f]])),
        dateFormat: result.dateFormat,
        decimal: result.decimal,
        delimiter: result.delimiter,
        signConvention: mapping.signConvention || 'bank',
        skipRows: result.headerIndex,
      };
      saveImportProfile(savedProfiles, profile); // checks the shape before anything is saved
      let next = null;
      const saved = commit((latest) => {
        next = saveImportProfile(latest.importProfiles ?? [], profile);
        latest.importProfiles = next;
      }, '');
      if (saved !== true) {
        setStatus('These settings were not saved. Review the save status and try again.', true);
        return;
      }
      savedProfiles = next;
      matched = profile;
    } catch (error) {
      setStatus(error.message || 'Could not save these settings.', true);
      return;
    }
    profileLabel.textContent = matched.name;
    profileLine.hidden = false;
    pickLabel.hidden = true;
    saveDiv.hidden = true;
    mappingDiv.hidden = true;
    setStatus(`Saved as ${matched.name}. Files with these columns will use it next time.`);
  }

  function confirmImport() {
    const toImport = previewRows.filter((r) => r.include === true);
    if (toImport.length === 0) {
      setStatus('No rows selected for import.', true);
      return;
    }
    // Validate dates are in selected month
    const invalid = toImport.find((r) => !r.date.startsWith(s.selectedMonth));
    if (invalid) {
      setStatus('Some rows have dates outside selected month.', true);
      return;
    }
    const keySet = new Set(
      (p.transactions || []).map((t) =>
        duplicateKey(
          t.date,
          Number(t.amount ?? t.amountCents),
          keyText(t.note || ''),
          entryMoneyIn(p.groups, t),
        ),
      ),
    );
    const ready = toImport.filter(
      (r) =>
        r.date.startsWith(s.selectedMonth) &&
        p.groups.some((g) => g.items.some((i) => i.id === r.itemId)) &&
        (!r.accountId ||
          (s.accounts || []).some(
            (a) => a.id === r.accountId && a.profile === s.selectedProfile,
          )) &&
        !keySet.has(
          duplicateKey(r.date, r.amountCents, keyText(r.description), rowMoneyIn(r)),
        ),
    );
    if (!ready.length) {
      setStatus('Selected rows are no longer eligible. Review duplicates and scope.', true);
      return;
    }
    let committed = false,
      importedCount = 0;
    try {
      committed = change((st, pr) => {
        pr.transactions ||= [];
        const currentKeys = new Set(
          pr.transactions.map((t) =>
            duplicateKey(
              t.date,
              Number(t.amount ?? t.amountCents),
              keyText(t.note || ''),
              entryMoneyIn(pr.groups, t),
            ),
          ),
        );
        for (const r of ready) {
          const key = duplicateKey(
            r.date,
            r.amountCents,
            keyText(r.description),
            rowMoneyIn(r),
          );
          if (
            currentKeys.has(key) ||
            !r.date.startsWith(st.selectedMonth) ||
            st.selectedProfile !== s.selectedProfile
          )
            continue;
          pr.transactions.push({
            id: crypto.randomUUID(),
            itemId: r.itemId,
            date: r.date,
            amount: r.amountCents,
            note: String(r.description).slice(0, 120),
            accountId: r.accountId || undefined,
            refund: Boolean(r.refund),
            ...(r.payee ? { payee: r.payee } : {}),
          });
          currentKeys.add(key);
          importedCount++;
        }
      }, 'Import transactions');
    } catch (error) {
      setStatus(error.message || 'Import was not saved.', true);
      return;
    }
    if (committed !== true) {
      setStatus('Import was not saved. Review the save status and try again.', true);
      return;
    }
    setStatus(`Imported ${importedCount} transactions.`);
    clearImport();
  }

  // Clears the file, the read and the review. Saved profiles stay.
  function clearImport() {
    resetReading();
    previewRows = [];
    previewDiv.innerHTML = '';
    offerDiv.hidden = true;
    offerDiv.replaceChildren();
    csvInput.value = '';
    if (fileInput) fileInput.value = '';
    updateConfirm();
  }

  function cancelImport() {
    clearImport();
    setStatus('Import cancelled.');
  }

  parseBtn.addEventListener('click', readFile);
  csvInput.addEventListener('input', () => {
    resetReading();
    clearPreview('CSV changed. Read the file again to refresh the preview.');
  });
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const bytes = await file.arrayBuffer();
      let decoded;
      try {
        decoded = new globalThis.TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        decoded = new globalThis.TextDecoder('windows-1252').decode(bytes);
      }
      csvInput.value = decoded;
      resetReading();
      clearPreview();
      setStatus(`Loaded ${file.name}. Select Read file.`);
    } catch {
      setStatus('Could not read that file. Paste the CSV text instead.', true);
    }
  });
  const onControlChange = () => {
    if (!info) return;
    readControls();
    run();
  };
  for (const f of MAPPING_FIELDS) fieldSelects[f].addEventListener('change', onControlChange);
  for (const control of [dateFormatSelect, decimalSelect, signSelect])
    control.addEventListener('change', onControlChange);
  datesChoices.addEventListener('change', (e) => {
    if (e.target.name !== 'import-date-order') return;
    mapping.dateFormat = e.target.value;
    dateFormatSelect.value = e.target.value;
    datesDiv.hidden = true;
    run();
    // The question is gone, so keep keyboard focus on the outcome instead of the page body.
    const statusDiv = el('import-status');
    statusDiv?.setAttribute('tabindex', '-1');
    statusDiv?.focus();
  });
  changeBtn.addEventListener('click', () => {
    if (!info) return;
    showMapping(info.headers, mapping);
    nameInput.value = matched?.name ?? '';
    accountSelect.value = matched?.accountId ?? '';
    saveDiv.hidden = false;
  });
  saveBtn.addEventListener('click', saveSettings);
  pickSelect.addEventListener('change', () => {
    const profile = matches[Number(pickSelect.value)];
    if (!profile) return;
    useProfile(profile);
    run();
  });
  confirmBtn.addEventListener('click', confirmImport);
  cancelBtn.addEventListener('click', cancelImport);

  updateConfirm();
  setStatus('Choose a bank file or paste its text, then select Read file.');
}
