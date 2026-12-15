// Pure parsing helpers for money, dates and CSV text. No DOM, no imports from core.mjs.

const MAX_CENTS = 1_000_000_000_000;
const MAX_WHOLE_DIGITS = 13;
const RANGE_ERROR = 'Amount is outside the supported range.';
const GENERIC = {
  '.': 'Enter an amount like 1200 or 1,200.50.',
  ',': 'Enter an amount like 1200 or 1.200,50.',
};

// ---------- amounts ----------

const NUMBER_SHAPES = {
  '.': {
    plain: /^\d+(?:\.\d{1,2})?$|^\.\d{1,2}$/,
    grouped: /^[1-9]\d{0,2}(?:(?:,\d{3})+|(?: \d{3})+)(?:\.\d{1,2})?$/,
  },
  ',': {
    plain: /^\d+(?:,\d{1,2})?$|^,\d{1,2}$/,
    grouped: /^[1-9]\d{0,2}(?:(?:\.\d{3})+|(?: \d{3})+)(?:,\d{1,2})?$/,
  },
};

const CURRENCY_PREFIX = /^(?:CA\$|C\$|US\$|CAD|USD|EUR|GBP|[$€£¥])/i;
const CURRENCY_SUFFIX = /(?:CAD|USD|EUR|GBP|[$€£¥])$/i;

function fits(body, decimal) {
  const shapes = NUMBER_SHAPES[decimal];
  return shapes.plain.test(body) || shapes.grouped.test(body);
}

function groupBy(digits, separator) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

// Removes signs, parentheses and currency markers from both ends until none are left.
function peel(text) {
  let s = text;
  let markers = 0;
  let negative = false;
  let currencies = 0;
  for (;;) {
    s = s.trim();
    if (s.length >= 2 && s.startsWith('(') && s.endsWith(')')) {
      markers++;
      negative = true;
      s = s.slice(1, -1);
      continue;
    }
    const lead = /^[+\-−]/.exec(s);
    if (lead) {
      markers++;
      if (lead[0] !== '+') negative = true;
      s = s.slice(1);
      continue;
    }
    if (/[\-−]$/.test(s)) {
      markers++;
      negative = true;
      s = s.slice(0, -1);
      continue;
    }
    const prefix = CURRENCY_PREFIX.exec(s);
    if (prefix) {
      currencies++;
      s = s.slice(prefix[0].length);
      continue;
    }
    const suffix = CURRENCY_SUFFIX.exec(s);
    if (suffix) {
      currencies++;
      s = s.slice(0, suffix.index);
      continue;
    }
    break;
  }
  return { body: s.trim(), markers, negative, currencies };
}

// When the text only makes sense under the other decimal convention, say so and say what to type.
function otherConventionMessage(text, body, decimal) {
  const other = decimal === '.' ? ',' : '.';
  if (!fits(body, other)) return null;

  if (decimal === '.') {
    if (body.includes(',')) {
      let plain = body.replace(/[. ]/g, '').replace(',', '.');
      if (plain.startsWith('.')) plain = `0${plain}`;
      return `"${text}" uses a comma for cents. Type ${plain}.`;
    }
    if (/^\d+\.\d{3}$/.test(body)) {
      const [whole, part] = body.split('.');
      return `"${text}" has three digits after the dot, and those aren't cents. Type ${whole}${part} or ${whole}.${part.slice(0, 2)}.`;
    }
    const digits = body.replace(/\D/g, '');
    return `"${text}" uses dots to group thousands in this field. Type ${digits} or ${groupBy(digits, ',')}.`;
  }

  if (/^\d*\.\d{1,2}$/.test(body)) {
    const [whole, part] = body.split('.');
    return `"${text}" uses a dot for cents. In euros, type ${whole || '0'},${part}.`;
  }
  if (/^\d{1,3}(?:,\d{3})+$/.test(body)) {
    const digits = body.replace(/,/g, '');
    return `"${text}" is ambiguous in euros: the comma marks cents, so it can't have three digits after it. Type ${digits} or ${groupBy(digits, '.')},00.`;
  }
  const m = /^(\d{1,3}(?:,\d{3})+)\.(\d{1,2})$/.exec(body);
  if (m) {
    const digits = m[1].replace(/,/g, '');
    const cents = m[2].padEnd(2, '0');
    return `"${text}" is ambiguous in euros: the dot can't mark cents when commas group thousands. Type ${digits},${cents} or ${groupBy(digits, '.')},${cents}.`;
  }
  return null;
}

/**
 * Parses a typed amount into integer cents.
 * Returns null for blank text. Throws TypeError for non-text and Error for anything else.
 */
export function parseAmount(text, { currency = 'CAD', allowSign = false, decimal } = {}) {
  if (typeof text !== 'string') throw new TypeError('Amount must be text.');
  let dec = decimal ?? (currency === 'EUR' ? ',' : '.');
  if (dec !== '.' && dec !== ',') throw new Error('Decimal must be "." or ",".');

  const trimmed = text.replace(/[\u00a0\u202f]/g, ' ').trim();
  if (trimmed === '') return null;

  const { body, markers, negative, currencies } = peel(trimmed);
  if (markers > 1 || currencies > 1 || body === '') throw new Error(GENERIC[dec]);
  // Typed euros may also use a dot for cents when it can only mean cents: one or two digits
  // after a single dot (12.50, 3000.5). Three digits after a dot stay thousands (1.234). A
  // decimal passed in explicitly, such as a bank file's detected convention, stays strict.
  if (decimal === undefined && dec === ',' && /^\d*\.\d{1,2}$/.test(body)) dec = '.';
  if (!fits(body, dec)) throw new Error(otherConventionMessage(trimmed, body, dec) ?? GENERIC[dec]);

  const at = body.indexOf(dec);
  const wholeText = at === -1 ? body : body.slice(0, at);
  const fraction = at === -1 ? '' : body.slice(at + 1);
  const digits = wholeText.replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length > MAX_WHOLE_DIGITS) throw new Error(RANGE_ERROR);

  const cents = (digits === '' ? 0 : Number(digits)) * 100 + Number((fraction + '00').slice(0, 2));
  if (!Number.isSafeInteger(cents) || cents > MAX_CENTS) throw new Error(RANGE_ERROR);
  if (cents === 0) return 0;
  if (negative && !allowSign) throw new Error('Enter a non-negative amount.');
  return negative ? -cents : cents;
}

// ---------- dates ----------

export const DATE_FORMATS = [
  'YYYY-MM-DD',
  'MM/DD/YYYY',
  'DD/MM/YYYY',
  'YYYY/MM/DD',
  'DD-Mon-YYYY',
  'D Mon YYYY',
  'DD.MM.YYYY',
];

const MONTH_BY_NAME = new Map([
  ['jan', 1],
  ['feb', 2],
  ['mar', 3],
  ['apr', 4],
  ['may', 5],
  ['jun', 6],
  ['jul', 7],
  ['aug', 8],
  ['sep', 9],
  ['sept', 9],
  ['oct', 10],
  ['nov', 11],
  ['dec', 12],
]);

const DATE_SHAPES = {
  'YYYY-MM-DD': {
    re: /^(\d{4})-(\d{2})-(\d{2})$/,
    pick: (m) => [m[1], Number(m[2]), m[3]],
  },
  'YYYY/MM/DD': {
    re: /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/,
    pick: (m) => [m[1], Number(m[2]), m[3]],
  },
  'MM/DD/YYYY': {
    re: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
    pick: (m) => [m[3], Number(m[1]), m[2]],
  },
  'DD/MM/YYYY': {
    re: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
    pick: (m) => [m[3], Number(m[2]), m[1]],
  },
  'DD.MM.YYYY': {
    re: /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/,
    pick: (m) => [m[3], Number(m[2]), m[1]],
  },
  'DD-Mon-YYYY': {
    re: /^(\d{1,2})-([A-Za-z]{3,4})-(\d{4})$/,
    pick: (m) => [m[3], MONTH_BY_NAME.get(m[2].toLowerCase()) ?? null, m[1]],
  },
  'D Mon YYYY': {
    re: /^(\d{1,2}) ([A-Za-z]{3,4}) (\d{4})$/,
    pick: (m) => [m[3], MONTH_BY_NAME.get(m[2].toLowerCase()) ?? null, m[1]],
  },
};

function isLeap(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Parses one date in the given format to 'YYYY-MM-DD', or returns null. */
export function parseDate(text, format) {
  const shape = DATE_SHAPES[format];
  if (!shape) throw new Error(`Unknown date format: ${format}`);
  if (typeof text !== 'string') return null;
  const m = shape.re.exec(text.trim());
  if (!m) return null;
  const [yearText, month, dayText] = shape.pick(m);
  const year = Number(yearText);
  const day = Number(dayText);
  if (month === null || month < 1 || month > 12) return null;
  const daysInMonth = [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day < 1 || day > daysInMonth[month - 1]) return null;
  return `${yearText}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function isAnyDate(cell) {
  return DATE_FORMATS.some((format) => parseDate(cell, format) !== null);
}

/** Finds which date formats fit every non-blank sample, and whether they disagree. */
export function detectDates(samples) {
  const texts = samples
    .map((s) => (s === null || s === undefined ? '' : String(s)).trim())
    .filter((t) => t !== '');
  if (texts.length === 0) return { formats: [], ambiguous: false };
  const formats = DATE_FORMATS.filter((format) =>
    texts.every((t) => parseDate(t, format) !== null),
  );
  const ambiguous = texts.some(
    (t) => new Set(formats.map((format) => parseDate(t, format))).size > 1,
  );
  return { formats, ambiguous };
}

// ---------- CSV ----------

export function stripBOM(text) {
  return typeof text === 'string' && text.startsWith('\uFEFF') ? text.slice(1) : text;
}

/** RFC 4180 tokenizer with a configurable single-character delimiter. */
export function readRows(text, delimiter = ',') {
  const rows = [];
  let field = '';
  let row = [];
  let inQuotes = false;
  let started = false;
  // A quote opens a quoted field only when nothing but spaces or tabs comes before it in the
  // field (`, "Smith, John"` is common). After other text it is literal, so `Coffee 5" cup`
  // stays one field instead of swallowing later rows.
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < text.length && text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && i + 1 < text.length && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      started = false;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
      started = true;
    } else if (ch === '"' && /^[ \t]*$/.test(field)) {
      inQuotes = true;
      started = true;
    } else {
      field += ch;
      started = true;
    }
  }
  if (inQuotes) throw new Error('Malformed CSV: unterminated quote.');
  if (started) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Picks ',', ';' or tab by how consistently each one splits the first 200 lines. */
export function sniffDelimiter(text) {
  const sample = text
    .split(/\r\n|\r|\n/)
    .slice(0, 200)
    .join('\n');
  let best = null;
  for (const delimiter of [',', ';', '\t']) {
    let agree = 0;
    let mode = 0;
    try {
      const counts = new Map();
      for (const cells of readRows(sample, delimiter)) {
        if (cells.length >= 2) counts.set(cells.length, (counts.get(cells.length) ?? 0) + 1);
      }
      for (const [width, rowsWithWidth] of counts) {
        if (rowsWithWidth > agree || (rowsWithWidth === agree && width > mode)) {
          agree = rowsWithWidth;
          mode = width;
        }
      }
    } catch {
      agree = 0;
      mode = 0;
    }
    if (!best || agree > best.agree || (agree === best.agree && mode > best.mode)) {
      best = { delimiter, agree, mode };
    }
  }
  return best.agree > 0 ? best.delimiter : ',';
}

/** Index of the header row, or -1. With `columns`, finds the first row containing all of them. */
export function findHeaderRow(rows, columns) {
  if (Array.isArray(columns) && columns.length > 0) {
    const wanted = columns.map(normalizeCell);
    return rows.findIndex((row) => {
      const cells = row.map(normalizeCell);
      return wanted.every((name) => cells.includes(name));
    });
  }
  // The header is the label row followed by the longest run of rows that are at least as wide
  // and carry a date in the same column. A preamble line followed by one dated line loses.
  const isBlank = (row) => row.every((c) => c.trim() === '');
  const width = (row) => {
    let n = row.length;
    while (n > 0 && row[n - 1].trim() === '') n--;
    return n;
  };
  let best = -1;
  let bestRun = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.filter((c) => c.trim() !== '').length < 2) continue;
    if (row.some(isAnyDate)) continue;
    let run = 0;
    let dateCol = -1;
    for (let j = i + 1; j < rows.length; j++) {
      if (isBlank(rows[j])) {
        if (run > 0) break;
        continue;
      }
      const col = dateCol === -1 ? rows[j].findIndex(isAnyDate) : dateCol;
      // Raw cell count: a data row's last column may be blank (an empty USD$ or memo).
      if (col === -1 || !isAnyDate(rows[j][col]) || rows[j].length < width(row)) break;
      dateCol = col;
      run++;
    }
    if (run > bestRun) {
      best = i;
      bestRun = run;
    }
  }
  return best;
}

/** One header cell, compared the same way everywhere: NFC, trimmed, single spaces, lowercase. */
export function normalizeCell(cell) {
  return String(cell ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizeHeader(cells) {
  const cleaned = cells.map(normalizeCell);
  while (cleaned.length > 0 && cleaned[cleaned.length - 1] === '') cleaned.pop();
  return cleaned.join('\u001f');
}

export async function headerHash(cells) {
  const bytes = new globalThis.TextEncoder().encode(normalizeHeader(cells));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `sha256:${hex}`;
}

/** ',' only when a sample ends in a 1-2 digit comma decimal and none end in a dot decimal. */
export function detectDecimal(samples) {
  const texts = samples
    .map((s) => (s === null || s === undefined ? '' : String(s)).trim())
    .filter((t) => t !== '');
  const bare = texts.map((t) =>
    t
      .replace(/CA\$|C\$|US\$|CAD|USD|EUR|GBP|[$€£¥]/gi, '')
      .replace(/[\s\u00a0\u202f]+/g, ' ')
      .trim(),
  );
  const comma = bare.some((t) => /,\d{1,2}\)?-?$/.test(t));
  const dot = bare.some((t) => /\.\d{1,2}\)?-?$/.test(t));
  return comma && !dot ? ',' : '.';
}
