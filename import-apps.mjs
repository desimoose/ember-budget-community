import {
  DATE_FORMATS,
  detectDates,
  detectDecimal,
  parseAmount,
  parseDate,
  readRows,
  sniffDelimiter,
  stripBOM,
} from './parse.mjs';
import { readStatement } from './imports.mjs';
import { createBudget } from './state.mjs';
import { canRecord, kindOf } from './ledger.mjs';

// ---------- zip reader ----------
export const ZIP_LIMITS = {
  entryBytes: 20 * 1024 * 1024,
  totalBytes: 40 * 1024 * 1024,
  entries: 200,
};

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;
const DAMAGED = 'This zip is damaged.';
const TOO_LARGE = 'This zip is larger than Ember can import.';
const SPLIT = 'This zip is too large or split into parts.';
const PASSWORD = 'This zip is password-protected.';
const CANT_READ = 'This zip uses a compression Ember cannot read.';
const NO_UNZIP = 'This browser cannot open zip files. Unzip it first, then choose the CSV files.';

export function canUnzip() {
  if (typeof globalThis.DecompressionStream !== 'function') return false;
  try {
    new globalThis.DecompressionStream('deflate-raw');
    return true;
  } catch {
    return false;
  }
}

function asBytes(bytes) {
  if (ArrayBuffer.isView(bytes))
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  return null;
}

export function isZip(bytes) {
  const u8 = asBytes(bytes);
  return !!u8 && u8.length >= 4 && u8[0] === 0x50 && u8[1] === 0x4b && u8[2] === 3 && u8[3] === 4;
}

export async function readZip(bytes, limits = ZIP_LIMITS) {
  const u8 = asBytes(bytes);
  if (!u8) throw new Error(DAMAGED);
  try {
    return await extract(u8, limits);
  } catch (err) {
    // Out-of-range DataView reads and malformed slices mean a broken file, not a bug.
    if (err instanceof RangeError || err instanceof TypeError) throw new Error(DAMAGED);
    throw err;
  }
}

async function extract(u8, limits) {
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const eocd = findEocd(u8, view);
  const diskNo = view.getUint16(eocd + 4, true);
  const cdDisk = view.getUint16(eocd + 6, true);
  const onDisk = view.getUint16(eocd + 8, true);
  const count = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (diskNo || cdDisk || onDisk !== count) throw new Error(SPLIT);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new Error(SPLIT);
  if (count > limits.entries) throw new Error(TOO_LARGE);
  if (cdOffset + cdSize > eocd) throw new Error(DAMAGED);

  const entries = [];
  const names = new Set();
  let total = 0;
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (view.getUint32(p, true) !== CEN_SIG) throw new Error(DAMAGED);
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const csize = view.getUint32(p + 20, true);
    const usize = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const nameBytes = u8.subarray(p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    if (flags & 1) throw new Error(PASSWORD);
    if (csize === 0xffffffff || usize === 0xffffffff || local === 0xffffffff)
      throw new Error(SPLIT);
    if (method !== 0 && method !== 8) throw new Error(CANT_READ);
    if (method === 8 && !canUnzip()) throw Object.assign(new Error(NO_UNZIP), { code: 'NO_UNZIP' });
    if (nameBytes.length !== nameLen) throw new Error(DAMAGED);
    if (usize > limits.entryBytes) throw new Error(TOO_LARGE);
    total += usize;
    if (total > limits.totalBytes) throw new Error(TOO_LARGE);

    const name = flags & 0x800 ? new globalThis.TextDecoder().decode(nameBytes) : latin1(nameBytes);
    if (names.has(name)) throw new Error(DAMAGED);
    names.add(name);
    entries.push({ name, method, crc, csize, usize, local });
  }

  const files = new Map();
  for (const e of entries) {
    if (e.name.endsWith('/')) continue;
    if (view.getUint32(e.local, true) !== LOC_SIG) throw new Error(DAMAGED);
    const start =
      e.local + 30 + view.getUint16(e.local + 26, true) + view.getUint16(e.local + 28, true);
    if (start + e.csize > u8.length) throw new Error(DAMAGED);
    const data = u8.subarray(start, start + e.csize);
    const body = e.method === 0 ? data.slice() : await inflate(data, e.usize);
    if (body.length !== e.usize || crc32(body) !== e.crc) throw new Error(DAMAGED);
    files.set(e.name, body);
  }
  return files;
}

function findEocd(u8, view) {
  const floor = Math.max(0, u8.length - 22 - 0xffff);
  for (let i = u8.length - 22; i >= floor; i--) {
    if (view.getUint32(i, true) === EOCD_SIG) return i;
  }
  throw new Error(DAMAGED);
}

// Output is capped at the declared size; the stream is cancelled on overrun.
async function inflate(data, size) {
  try {
    const reader = new Blob([data])
      .stream()
      .pipeThrough(new globalThis.DecompressionStream('deflate-raw'))
      .getReader();
    const out = new Uint8Array(size);
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (n + value.length > size) {
        await reader.cancel();
        throw new Error(DAMAGED);
      }
      out.set(value, n);
      n += value.length;
    }
    if (n !== size) throw new Error(DAMAGED);
    return out;
  } catch {
    throw new Error(DAMAGED);
  }
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function latin1(bytes) {
  return Array.from(bytes, (b) => String.fromCharCode(b)).join('');
}

// ---------- YNAB and Actual (PRD F7) ----------
// The import builds a bundle (sections, lines, months, accounts, entries) from the files alone,
// then adds it to the ledger as a new budget. Existing budgets are never touched.

// UNVERIFIED (decision D4): these column names follow YNAB's documented export and have not
// been checked against a real export yet. Launch is blocked on that check (BUILD_PLAN E).
export const YNAB_VERIFIED = false;
export const YNAB_REGISTER = {
  account: 'Account',
  date: 'Date',
  payee: 'Payee',
  group: 'Category Group',
  category: 'Category',
  memo: 'Memo',
  outflow: 'Outflow',
  inflow: 'Inflow',
};
export const YNAB_PLAN = {
  month: 'Month',
  group: 'Category Group',
  category: 'Category',
  assigned: ['Assigned', 'Budgeted'], // "Budgeted" in older exports
};
// UNVERIFIED as well: Actual Budget's transaction export.
export const ACTUAL_MAPPING = {
  date: 'Date',
  description: 'Payee',
  amount: 'Amount',
  category: 'Category',
  account: 'Account',
  dateFormat: 'YYYY-MM-DD',
  decimal: '.',
  signConvention: 'bank',
};
export const SIZE_LIMIT = 2_500_000; // bytes of the whole ledger after the import (R3)

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SECTION_LIMIT = 20;
const LINE_LIMIT = 1000;
const ENTRY_LIMIT = 10000;
const TRANSFER = /^transfer\s*:\s*(.+)$/i;
export const FILE_LIMIT = 16 * 1024 * 1024; // bytes of one chosen file, checked before reading
export const ROW_LIMIT = 60000; // rows of one export file
const STARTING = /^starting balance$/i;
const lower = (text) =>
  String(text ?? '')
    .trim()
    .toLowerCase();
const clip = (text, max) =>
  String(text ?? '')
    .trim()
    .slice(0, max)
    .trim();

class ImportProblem extends Error {}
const problem = (message) => new ImportProblem(message);

function table(text) {
  const clean = stripBOM(String(text));
  // Line numbers count every line of the file, blank ones too, as the bank-file reader does.
  const records = readRows(clean, sniffDelimiter(clean))
    .map((cells, i) => ({ cells, line: i + 1 }))
    .filter(({ cells }) => cells.some((c) => c.trim()));
  if (records.length - 1 > ROW_LIMIT)
    throw problem(
      `This file has more than ${ROW_LIMIT.toLocaleString('en')} rows, more than Ember can import at once.`,
    );
  const header = (records[0]?.cells ?? []).map((h) => h.trim());
  const at = (name) => header.findIndex((h) => lower(h) === lower(name));
  return { header, rows: records.slice(1), at };
}

/** Which app and file a CSV is, from its header: 'ynab-register', 'ynab-plan', 'actual' or null. */
export function identify(text) {
  const { at } = table(String(text).split(/\r?\n/, 1)[0]);
  const has = (names) => names.every((n) => at(n) !== -1);
  if (has(['Account', 'Date', 'Payee', 'Category Group', 'Category', 'Outflow', 'Inflow']))
    return 'ynab-register';
  if (has(['Month', 'Category Group', 'Category']) && YNAB_PLAN.assigned.some((n) => at(n) !== -1))
    return 'ynab-plan';
  if (has(['Account', 'Date', 'Payee', 'Category', 'Amount'])) return 'actual';
  return null;
}

function money(raw, line, column, decimal) {
  try {
    const cents = parseAmount(String(raw ?? ''), { allowSign: true, decimal });
    return cents ?? 0;
  } catch (error) {
    throw problem(`Line ${line}: the ${column} amount "${raw}" can't be read. ${error.message}`);
  }
}

function planMonth(raw, line) {
  const text = lower(raw);
  let match = /^([a-z]{3})[a-z]*\.?\s+(\d{4})$/.exec(text);
  if (match && MONTHS.includes(match[1]))
    return `${match[2]}-${String(MONTHS.indexOf(match[1]) + 1).padStart(2, '0')}`;
  match = /^(\d{4})-(0[1-9]|1[0-2])(?:-\d{2})?$/.exec(text);
  if (match) return `${match[1]}-${match[2]}`;
  throw problem(`Plan line ${line}: "${raw}" is not a month Ember can read.`);
}

function checkMonth(month, where) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))
    throw problem(`${where}: Ember keeps months from 2000 to 2099.`);
}

/**
 * Reads YNAB's Register (and Plan, when given) into common rows. Dates are read in the one
 * format they fit; when they fit both day-first and month-first, the error says so and
 * carries the choices, and the caller passes `dateFormat`.
 */
export function readYnab({ register, plan = null }, { dateFormat = null } = {}) {
  if (!register) throw problem('Choose the Register file from the YNAB export.');
  const reg = table(register);
  const col = Object.fromEntries(Object.entries(YNAB_REGISTER).map(([k, n]) => [k, reg.at(n)]));
  const missing = Object.entries(col).find(([k, i]) => i === -1 && k !== 'memo');
  if (missing) throw problem(`The Register file has no ${YNAB_REGISTER[missing[0]]} column.`);
  const amounts = reg.rows.flatMap(({ cells }) => [cells[col.outflow], cells[col.inflow]]);
  const decimal = detectDecimal(amounts.filter((a) => a && a.trim()));
  const format = settleDates(
    reg.rows.map(({ cells }) => cells[col.date]),
    dateFormat,
  );
  const rows = reg.rows.map(({ cells, line }) => {
    const out = money(cells[col.outflow], line, 'Outflow', decimal);
    const inn = money(cells[col.inflow], line, 'Inflow', decimal);
    if (out < 0 || inn < 0)
      throw problem(`Line ${line}: Outflow and Inflow should not be negative. Ember won't guess.`);
    if (out && inn)
      throw problem(`Line ${line}: both Outflow and Inflow have an amount. Ember won't guess.`);
    const date = parseDate(cells[col.date], format);
    if (!date) throw problem(`Line ${line}: "${cells[col.date]}" is not a date.`);
    checkMonth(date.slice(0, 7), `Line ${line}`);
    return {
      line,
      account: clip(cells[col.account], 120),
      date,
      payee: clip(cells[col.payee], 120),
      memo: col.memo === -1 ? '' : clip(cells[col.memo], 120),
      group: col.group === -1 ? '' : clip(cells[col.group], 100),
      category: clip(cells[col.category], 200),
      cents: inn - out,
    };
  });
  for (const row of rows)
    if (!row.account) throw problem(`Line ${row.line}: the Account is empty.`);
  const planned = plan ? readPlan(plan) : { amounts: [], groups: [] };
  return { app: 'YNAB', rows, plan: planned, dateFormat: format };
}

function settleDates(samples, chosen) {
  const filled = samples.filter((d) => String(d ?? '').trim());
  if (chosen) {
    if (!DATE_FORMATS.includes(chosen)) throw problem(`Unknown date format: ${chosen}`);
    return chosen;
  }
  if (!filled.length) throw problem('The Register file has no rows.');
  const { formats, ambiguous } = detectDates(filled);
  if (!formats.length) throw problem('The dates in this file use more than one format.');
  if (ambiguous) {
    const error = problem('Dates fit both day-first and month-first. Choose how to read them.');
    error.code = 'AMBIGUOUS_DATES';
    error.formats = formats;
    error.sample = filled.find((d) => new Set(formats.map((f) => parseDate(d, f))).size > 1);
    throw error;
  }
  return formats[0];
}

function readPlan(text) {
  const plan = table(text);
  const at = {
    month: plan.at(YNAB_PLAN.month),
    group: plan.at(YNAB_PLAN.group),
    category: plan.at(YNAB_PLAN.category),
    assigned: YNAB_PLAN.assigned.map((n) => plan.at(n)).find((i) => i !== -1) ?? -1,
  };
  for (const [key, index] of Object.entries(at))
    if (index === -1) throw problem(`The Plan file has no ${key} column.`);
  const values = plan.rows.map(({ cells }) => cells[at.assigned]).filter((v) => v && v.trim());
  const decimal = detectDecimal(values);
  const amounts = plan.rows.map(({ cells, line }) => {
    const month = planMonth(cells[at.month], line);
    checkMonth(month, `Plan line ${line}`);
    return {
      month,
      group: clip(cells[at.group], 100),
      category: clip(cells[at.category], 200),
      cents: money(cells[at.assigned], line, 'Assigned', decimal),
    };
  });
  return { amounts };
}

/** Reads an Actual transaction export through the bank-file reader with the Actual preset. */
export function readActual(text) {
  let read;
  try {
    read = readStatement(String(text), ACTUAL_MAPPING);
  } catch (error) {
    throw problem(`This Actual file can't be read. ${error.message}`);
  }
  const clean = table(text);
  const notes = clean.at('Notes');
  const byLine = new Map(clean.rows.map((r) => [r.line, r.cells]));
  const rows = read.rows.map((r) => {
    checkMonth(r.date.slice(0, 7), `Line ${r.line}`);
    if (!clip(r.account, 120)) throw problem(`Line ${r.line}: the Account is empty.`);
    return {
      line: r.line,
      account: clip(r.account, 120),
      date: r.date,
      payee: clip(r.description, 120),
      memo: notes === -1 ? '' : clip(byLine.get(r.line)?.[notes], 120),
      group: '',
      category: clip(r.category, 200),
      cents: r.flow === 'credit' ? r.amountCents : -r.amountCents,
    };
  });
  return { app: 'Actual', rows, plan: { amounts: [] }, dateFormat: 'YYYY-MM-DD' };
}

function kindFor(groupName) {
  const name = lower(groupName);
  if (/credit card|debt|loan/.test(name)) return 'debt';
  if (/saving|goal|emergency|invest|rainy/.test(name)) return 'savings';
  if (/bill|utilit|fixed|monthly/.test(name)) return 'bills';
  return 'living';
}
// YNAB's money to assign: the Inflow group, or the category by any of its names.
const isInflowGroup = (row) =>
  lower(row.group) === 'inflow' ||
  /^(inflow\b|ready to assign$|to be budgeted$)/i.test(row.category.trim());
const pad = (n) => n.toString(36).padStart(8, '0');

/**
 * The structure and contents of the new budget, from read rows. For Actual, `base` is the
 * selected month's structure: categories are matched to its lines by name, and new ones are
 * added. For YNAB the category groups become the sections.
 */
export function buildBundle(read, { base = null, name } = {}) {
  const sections = [];
  const lineByKey = new Map();
  // New ids never repeat one the base structure already uses.
  const taken = new Set(
    base ? base.groups.flatMap((g) => [g.id, ...g.items.map((i) => i.id)]) : [],
  );
  let next = 0;
  const freshId = (prefix) => {
    let id;
    do id = `${prefix}-${pad(++next)}`;
    while (taken.has(id));
    taken.add(id);
    return id;
  };
  const section = (sectionName, kind) => {
    let found = sections.find((s) => lower(s.name) === lower(sectionName) && s.kind === kind);
    if (!found) {
      found = {
        id: freshId('s'),
        name: sectionName,
        kind,
        items: [],
        created: true,
      };
      sections.push(found);
    }
    return found;
  };
  const line = (sec, lineName, key) => {
    if (lineByKey.has(key)) return lineByKey.get(key);
    let item = sec.items.find((i) => canRecord(i) && lower(i.name) === lower(lineName));
    if (!item) {
      item = { id: freshId('l'), name: clip(lineName, 200) || 'Unnamed', created: true };
      sec.items.push(item);
    }
    const found = { item, income: kindOf(sec) === 'income' };
    lineByKey.set(key, found);
    return found;
  };

  if (base) {
    for (const g of base.groups)
      sections.push({
        id: g.id,
        name: g.name,
        kind: kindOf(g),
        items: g.items.map((i) => ({ ...i, planned: null, actual: null })),
        created: false,
      });
    const known = new Map();
    for (const s of sections)
      for (const i of s.items) if (canRecord(i) && !known.has(lower(i.name))) known.set(lower(i.name), { s, i });
    // Actual names categories, not groups: match by name, else a new line. A category whose
    // rows only bring money in is income; anything else is spending.
    const flows = new Map();
    for (const r of read.rows) {
      const key = lower(r.category);
      if (!key) continue;
      const f = flows.get(key) ?? { in: 0, out: 0 };
      if (r.cents > 0) f.in += 1;
      else f.out += 1;
      flows.set(key, f);
    }
    for (const [key, f] of flows) {
      const hit = known.get(key);
      if (hit) {
        lineByKey.set(`|${key}`, { item: hit.i, income: kindOf(hit.s) === 'income' });
        continue;
      }
      const original = read.rows.find((r) => lower(r.category) === key).category;
      const income = f.out === 0;
      const target = income
        ? (sections.find((s) => kindOf(s) === 'income') ?? section('Income', 'income'))
        : section(`From ${read.app}`, 'living');
      line(target, original, `|${key}`);
    }
  } else {
    const income = section('Income', 'income');
    line(income, 'Ready to Assign', 'inflow');
    for (const a of read.plan.amounts)
      if (lower(a.group) !== 'inflow')
        line(
          section(a.group || 'Other', kindFor(a.group)),
          a.category,
          `${lower(a.group)}|${lower(a.category)}`,
        );
  }

  const accounts = [];
  const accountOf = (accountName) => {
    let a = accounts.find((x) => x.name === accountName);
    if (!a) {
      a = { key: accounts.length + 1, name: accountName, opening: 0 };
      accounts.push(a);
    }
    return a;
  };
  const skipped = { zero: 0, unpairedTransfers: 0, trackingHalves: 0, negativePlanned: 0 };
  const uncategorized = () =>
    line(section('Uncategorized', 'living'), 'Uncategorized', 'uncategorized');
  const entries = [];
  const pending = [];
  const categorised = new Map();
  const transferKey = (date, cents, from, to) => `${date}|${cents}|${lower(from)}|${lower(to)}`;
  for (const r of read.rows) {
    const account = accountOf(r.account);
    if (r.cents === 0) {
      skipped.zero += 1;
      continue;
    }
    if (STARTING.test(r.payee)) {
      account.opening += r.cents;
      continue;
    }
    const transferTo = TRANSFER.exec(r.payee)?.[1]?.trim();
    if (transferTo && !r.category) {
      pending.push({ ...r, to: transferTo });
      continue;
    }
    // A transfer to a tracking account carries a category on one side: that side is the entry.
    if (transferTo) {
      const key = transferKey(r.date, r.cents, r.account, transferTo);
      categorised.set(key, (categorised.get(key) ?? 0) + 1);
    }
    let target;
    if (!r.category) target = uncategorized();
    else if (!base && isInflowGroup(r)) target = lineByKey.get('inflow');
    else if (base) target = lineByKey.get(`|${lower(r.category)}`);
    else
      target = line(
        section(r.group || 'Other', kindFor(r.group)),
        r.category,
        `${lower(r.group)}|${lower(r.category)}`,
      );
    addEntry(r, target);
  }
  function addEntry(r, target) {
    entries.push({
      date: r.date,
      amount: Math.abs(r.cents),
      // Money in on a spending line, or out on an income line, is a refund.
      refund: target.income ? r.cents < 0 : r.cents > 0,
      itemId: target.item.id,
      account: accountOf(r.account).key,
      payee: clip(r.payee, 60),
      note: clip([r.payee, r.memo].filter(Boolean).join(' · '), 120),
    });
  }
  // A transfer appears once in each account: money out of one, the same amount into the other
  // on the same day. Pairs become transfers. A half without its pair (a closed account, or a
  // row cut off by the export's dates) is imported as Uncategorized, so balances still match.
  const transfers = [];
  const used = new Set();
  // Money-in halves waiting for their money-out half, by date, amount and both accounts.
  const waiting = new Map();
  pending.forEach((inn, k) => {
    if (inn.cents <= 0) return;
    const key = transferKey(inn.date, inn.cents, inn.to, inn.account);
    if (!waiting.has(key)) waiting.set(key, []);
    waiting.get(key).push(k);
  });
  pending.forEach((out, i) => {
    if (out.cents >= 0) return;
    const j = waiting.get(transferKey(out.date, -out.cents, out.account, out.to))?.shift();
    if (j === undefined) return;
    used.add(i).add(j);
    transfers.push({
      date: out.date,
      amount: -out.cents,
      from: accountOf(out.account).key,
      to: accountOf(pending[j].account).key,
      note: clip(out.memo || 'Transfer', 120),
    });
  });
  pending.forEach((r, i) => {
    if (used.has(i)) return;
    // The other side of a categorised transfer: that side is already the entry.
    const twin = transferKey(r.date, -r.cents, r.to, r.account);
    if (categorised.get(twin) > 0) {
      categorised.set(twin, categorised.get(twin) - 1);
      skipped.trackingHalves += 1;
      return;
    }
    skipped.unpairedTransfers += 1;
    addEntry(r, uncategorized());
  });
  entries.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const months = new Set([...entries, ...transfers].map((e) => e.date.slice(0, 7)));
  const planned = new Map();
  for (const a of read.plan.amounts) {
    months.add(a.month);
    if (lower(a.group) === 'inflow') continue;
    const target = lineByKey.get(`${lower(a.group)}|${lower(a.category)}`);
    if (!target) continue;
    if (a.cents < 0) {
      skipped.negativePlanned += 1;
      continue;
    }
    if (a.cents > 0) planned.set(`${a.month}|${target.item.id}`, a.cents);
  }
  const used2 = sections.filter((s) => s.items.length || !s.created);
  if (used2.length > SECTION_LIMIT)
    throw problem(
      `This export has ${used2.length} category groups. Ember holds up to ${SECTION_LIMIT} sections in a budget. Merge or hide some in ${read.app} and export again.`,
    );
  if (used2.reduce((n, s) => n + s.items.length, 0) > LINE_LIMIT)
    throw problem(`This export has more than ${LINE_LIMIT} categories, more than Ember holds.`);
  if (!used2.some((s) => kindOf(s) === 'income')) used2.unshift(section('Income', 'income'));
  return {
    app: read.app,
    name: name ?? `${read.app} import`,
    sections: used2,
    accounts,
    entries,
    transfers,
    planned,
    months: [...months].sort(),
    skipped,
  };
}

const blankItem = (item) => ({
  id: item.id,
  name: item.name,
  planned: null,
  actual: null,
  rate: null,
  dueDay: null,
  source: null,
  formula: null,
  countsAs: null,
  ...(item.created
    ? {}
    : {
        rate: item.rate ?? null,
        dueDay: item.dueDay ?? null,
        source: item.source ?? null,
        formula: item.formula ?? null,
        countsAs: item.countsAs ?? null,
      }),
});

function freeName(state, wanted) {
  const taken = new Set(state.budgets.map((b) => lower(b.name)));
  if (!taken.has(lower(wanted))) return wanted;
  for (let n = 2; ; n++) if (!taken.has(lower(`${wanted} ${n}`))) return `${wanted} ${n}`;
}

/**
 * Adds the bundle to the ledger as a new budget and selects it. Mutates `state`; call it inside
 * the app's commit. `ids` gives the eight characters of the budget id (tests fix it).
 */
export function addBundle(state, bundle, { ids } = {}) {
  const groups = bundle.sections.map((s) => ({
    id: s.id,
    name: clip(s.name, 100) || 'Section',
    kind: s.kind,
    items: s.items.map(blankItem),
  }));
  const id = createBudget(state, {
    name: freeName(state, bundle.name),
    template: { groups },
    ...(ids ? { ids } : {}),
  });
  const suffix = id.slice(2);
  const accountIds = new Map(bundle.accounts.map((a) => [a.key, `a-${suffix}-${a.key}`]));
  state.accounts ??= [];
  for (const a of bundle.accounts)
    state.accounts.push({
      id: accountIds.get(a.key),
      profile: id,
      name: clip(a.name, 120),
      opening: a.opening,
      kind: 'asset',
    });
  let n = 0;
  for (const month of bundle.months) {
    const entries = bundle.entries.filter((e) => e.date.startsWith(month));
    const transfers = bundle.transfers.filter((t) => t.date.startsWith(month));
    if (entries.length > ENTRY_LIMIT || transfers.length > ENTRY_LIMIT)
      throw problem(`${month} has more than ${ENTRY_LIMIT} entries, more than Ember holds.`);
    const record = {
      id,
      name: state.budgets.find((b) => b.id === id).name,
      groups: groups.map((g) => ({
        ...g,
        items: g.items.map((i) => ({
          ...i,
          planned: bundle.planned.get(`${month}|${i.id}`) ?? null,
        })),
      })),
      transactions: entries.map((row) => ({
        id: `t-${suffix}-${++n}`,
        date: row.date,
        amount: row.amount,
        itemId: row.itemId,
        note: row.note,
        refund: row.refund,
        accountId: accountIds.get(row.account),
        ...(row.payee ? { payee: row.payee } : {}),
      })),
    };
    if (transfers.length)
      record.transfers = transfers.map((t) => ({
        id: `x-${suffix}-${++n}`,
        date: t.date,
        amount: t.amount,
        note: t.note,
        fromAccountId: accountIds.get(t.from),
        toAccountId: accountIds.get(t.to),
      }));
    state.months[`${month}|${id}`] = record;
  }
  if (bundle.months.length) state.selectedMonth = bundle.months.at(-1);
  return id;
}

export const ledgerBytes = (state) =>
  new globalThis.TextEncoder().encode(JSON.stringify(state)).length;

/**
 * Everything the preview shows, worked out on a copy of the ledger: counts per month, the
 * sections and lines that will be created, and the size against the limit. Nothing is saved.
 */
export function previewBundle(state, bundle) {
  const copy = structuredClone(state);
  addBundle(copy, bundle, { ids: () => 'previewx' });
  const bytes = ledgerBytes(copy);
  const perMonth = bundle.months.map((month) => ({
    month,
    entries: bundle.entries.filter((e) => e.date.startsWith(month)).length,
    transfers: bundle.transfers.filter((t) => t.date.startsWith(month)).length,
    planned: [...bundle.planned.keys()].filter((k) => k.startsWith(`${month}|`)).length,
  }));
  const created = bundle.sections
    .map((s) => ({
      name: s.name,
      created: s.created,
      lines: s.items.filter((i) => i.created).map((i) => i.name),
    }))
    .filter((s) => s.created || s.lines.length);
  return {
    name: freeName(state, bundle.name),
    sections: bundle.sections.length,
    lines: bundle.sections.reduce((n, s) => n + s.items.length, 0),
    entries: bundle.entries.length,
    transfers: bundle.transfers.length,
    accounts: bundle.accounts.map((a) => a.name),
    months: perMonth,
    created,
    skipped: bundle.skipped,
    bytes,
    limit: SIZE_LIMIT,
    fits: bytes <= SIZE_LIMIT,
  };
}

/** addBundle inside the commit, refusing a ledger over the size limit (R3). */
export function importBundle(state, bundle) {
  const id = addBundle(state, bundle);
  const bytes = ledgerBytes(state);
  if (bytes > SIZE_LIMIT)
    throw problem(
      `With this import your data would be ${(bytes / 1e6).toFixed(1)} MB. Ember keeps up to ${(SIZE_LIMIT / 1e6).toFixed(1)} MB in this browser. Nothing was imported.`,
    );
  return id;
}

// ---------- Import › From another app ----------

const mb = (bytes) => `${(bytes / 1e6).toFixed(bytes < 1e5 ? 2 : 1)} MB`;
const count = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const escape = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

export function appImportPanel() {
  return `<section class="import-view app-import" aria-labelledby="app-import-heading">
    <h2 id="app-import-heading">From another app</h2>
    <p class="app-import-intro">A YNAB export (the zip, or its Register and Plan files) or an Actual transaction export becomes a new budget. Your budgets stay as they are.</p>
    <div class="import-form">
      <label for="app-files">Choose the export files</label>
      <input id="app-files" type="file" multiple accept=".zip,.csv,text/csv,application/zip">
    </div>
    <fieldset id="app-dates" class="import-dates" hidden>
      <legend id="app-dates-question"></legend>
      <div class="import-date-choices">
        <label><input type="radio" name="app-date-order" value="MM/DD/YYYY"> Month first</label>
        <label><input type="radio" name="app-date-order" value="DD/MM/YYYY"> Day first</label>
      </div>
    </fieldset>
    <div id="app-preview" class="app-preview" hidden></div>
    <div class="import-actions" id="app-actions" hidden>
      <button id="app-confirm" type="button" class="button secondary">Import</button>
      <button id="app-cancel" type="button" class="text-button">Cancel</button>
    </div>
    <p id="app-status" class="app-status" role="status" aria-live="polite"></p>
  </section>`;
}

async function textOf(bytes) {
  try {
    return new globalThis.TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new globalThis.TextDecoder('windows-1252').decode(bytes);
  }
}

/** Reads chosen files (zips opened) into texts keyed by what they are. */
export async function sortExport(files) {
  const found = {};
  const add = async (bytes) => {
    const text = await textOf(bytes);
    const kind = identify(text);
    if (kind && !found[kind]) found[kind] = text;
  };
  for (const file of files) {
    if (file.size > FILE_LIMIT)
      throw problem(`${file.name} is larger than 16 MB, more than Ember can import.`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (isZip(bytes)) {
      for (const [name, body] of await readZip(bytes)) if (/\.csv$/i.test(name)) await add(body);
    } else await add(bytes);
  }
  return found;
}

function previewHtml(preview, app) {
  const lines = [
    `Creates budget ‘${escape(preview.name)}’ · ${count(preview.sections, 'section', 'sections')} · ${count(preview.lines, 'line', 'lines')} · ${count(preview.entries, 'entry', 'entries')} · ${count(preview.transfers, 'transfer', 'transfers')} · ${count(preview.months.length, 'month', 'months')} · ${mb(preview.bytes)} of ${mb(preview.limit)}`,
  ];
  const notes = [];
  if (preview.skipped.unpairedTransfers)
    notes.push(
      `${count(preview.skipped.unpairedTransfers, 'transfer row has', 'transfer rows have')} no matching row in the other account, so ${preview.skipped.unpairedTransfers === 1 ? 'it goes' : 'they go'} to Uncategorized, where money out counts as spending and money in as a refund.`,
    );
  if (preview.skipped.trackingHalves)
    notes.push(
      `${count(preview.skipped.trackingHalves, 'transfer to a tracking account is', 'transfers to tracking accounts are')} imported once, as spending in ${preview.skipped.trackingHalves === 1 ? 'its' : 'their'} category. The tracking account's side is left out.`,
    );
  if (preview.skipped.negativePlanned)
    notes.push(
      `${count(preview.skipped.negativePlanned, 'negative planned amount is', 'negative planned amounts are')} left blank.`,
    );
  if (preview.skipped.zero)
    notes.push(
      `${count(preview.skipped.zero, 'row with no amount is', 'rows with no amount are')} left out.`,
    );
  if (app === 'YNAB' && !YNAB_VERIFIED)
    notes.push(
      'Ember reads YNAB exports by their column names, which have not been checked against a current YNAB export yet. Check the counts before you import.',
    );
  if (app === 'Actual')
    notes.push(
      'Ember reads Actual exports by their column names, which have not been checked against a current Actual export yet. Check the counts before you import.',
    );
  if (!preview.fits)
    notes.push(
      `With this import your data would be ${mb(preview.bytes)}. Ember keeps up to ${mb(preview.limit)} in this browser, so it can't be imported.`,
    );
  return `<p class="app-summary">${lines.join('')}</p>
    <p class="app-accounts">Accounts: ${preview.accounts.map(escape).join(', ') || 'none'}</p>
    <div class="import-table-scroll"><table class="app-months">
      <thead><tr><th scope="col">Month</th><th scope="col">Entries</th><th scope="col">Transfers</th><th scope="col">Planned amounts</th></tr></thead>
      <tbody>${preview.months
        .map(
          (m) =>
            `<tr><th scope="row">${escape(m.month)}</th><td>${m.entries}</td><td>${m.transfers}</td><td>${m.planned}</td></tr>`,
        )
        .join('')}</tbody></table></div>
    <h3>Sections and lines it creates</h3>
    <ul class="app-created">${preview.created
      .map(
        (s) =>
          `<li><strong>${escape(s.name)}</strong>${s.created ? '' : ' (existing)'}: ${s.lines.map(escape).join(', ') || 'no new lines'}</li>`,
      )
      .join('')}</ul>
    ${notes.map((n) => `<p class="app-note">${n}</p>`).join('')}`;
}

/** Binds the panel. `change(fn, label)` saves and re-renders; `p` is the selected month. */
export function bindAppImport({ p, s, change, status }) {
  const input = document.getElementById('app-files');
  if (!input) return;
  const el = (id) => document.getElementById(id);
  const preview = el('app-preview');
  const actions = el('app-actions');
  const confirm = el('app-confirm');
  const dates = el('app-dates');
  const say = (message, error = false) => {
    el('app-status').textContent = message;
    el('app-status').classList.toggle('status-error', error);
  };
  let found = null;
  let bundle = null;

  const reset = () => {
    bundle = null;
    preview.hidden = true;
    preview.replaceChildren();
    actions.hidden = true;
    dates.hidden = true;
  };

  const build = (dateFormat = null) => {
    reset();
    try {
      let read;
      if (found['ynab-register'])
        read = readYnab(
          { register: found['ynab-register'], plan: found['ynab-plan'] ?? null },
          { dateFormat },
        );
      else if (found['ynab-plan'])
        throw problem('Choose the Register file as well as the Plan file.');
      else if (found.actual) read = readActual(found.actual);
      else throw problem("These files don't look like a YNAB or Actual export.");
      bundle = buildBundle(read, read.app === 'Actual' ? { base: p } : {});
      const result = previewBundle(s, bundle);
      preview.innerHTML = previewHtml(result, read.app);
      preview.hidden = false;
      actions.hidden = false;
      confirm.disabled = !result.fits;
      confirm.textContent = `Import into a new budget`;
      say(
        read.app === 'YNAB' && !found['ynab-plan']
          ? 'No Plan file was chosen, so planned amounts stay blank.'
          : 'Nothing is saved until you import.',
      );
    } catch (error) {
      if (error.code === 'AMBIGUOUS_DATES') {
        el('app-dates-question').textContent =
          `Dates in this export fit both orders. Is ${error.sample ?? 'the first date'} month first or day first?`;
        dates.querySelectorAll('input').forEach((r) => (r.checked = false));
        dates.hidden = false;
        say('Choose how the dates are written.');
        return;
      }
      say(error.message || 'This export could not be read.', true);
    }
  };

  input.addEventListener('change', async () => {
    reset();
    const files = [...(input.files ?? [])];
    if (!files.length) return;
    say('Reading…');
    try {
      found = await sortExport(files);
    } catch (error) {
      say(error.message || 'Those files could not be read.', true);
      return;
    }
    build();
  });
  dates.addEventListener('change', (e) => {
    if (e.target.name === 'app-date-order') build(e.target.value);
  });
  el('app-cancel').addEventListener('click', () => {
    reset();
    input.value = '';
    found = null;
    say('Nothing was imported.');
  });
  confirm.addEventListener('click', () => {
    if (!bundle) return;
    const label = `Before importing from ${bundle.app}`;
    let name = '';
    const saved = change((latest) => {
      importBundle(latest, bundle);
      name = latest.budgets.at(-1).name;
    }, label);
    if (saved) status(`Imported into the new budget ${name}.`);
    else say('Nothing was imported. Review the save status and try again.', true);
  });
}
