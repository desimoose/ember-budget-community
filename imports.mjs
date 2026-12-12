import { esc } from './format.mjs';

// --- Pure helpers ---

export function normalizeDescription(description) {
  return String(description)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseCSV(text, mapping) {
  if (typeof text !== 'string') throw new TypeError('CSV text must be a string.');
  if (!mapping || typeof mapping !== 'object') throw new TypeError('Mapping must be an object.');
  const required = ['date', 'description'];
  const hasAmount = mapping.amount !== undefined;
  const hasDebitCredit = mapping.debit !== undefined && mapping.credit !== undefined;
  if (!hasAmount && !hasDebitCredit)
    throw new Error('Mapping must include amount or debit+credit columns.');
  for (const key of required)
    if (mapping[key] == null || mapping[key] === '')
      throw new Error(`Missing required column: ${key}`);
  if (!hasAmount && mapping.debit != null && mapping.debit === mapping.credit)
    throw new Error('Debit and credit columns must differ.');

  const records = parseCSVRows(text);
  if (records.length === 0) throw new Error('CSV is empty.');
  const headers = records[0];
  const findHeader = (name) => {
    const idx = headers.findIndex(
      (header) => header.trim().toLowerCase() === String(name).trim().toLowerCase(),
    );
    if (idx === -1) throw new Error(`Missing required column: ${name}`);
    return idx;
  };

  const dateIdx = findHeader(mapping.date);
  const descIdx = findHeader(mapping.description);
  const amountIdx = mapping.amount != null ? findHeader(mapping.amount) : -1;
  const debitIdx = mapping.debit != null ? findHeader(mapping.debit) : -1;
  const creditIdx = mapping.credit != null ? findHeader(mapping.credit) : -1;
  const categoryIdx = mapping.category != null ? findHeader(mapping.category) : -1;
  const accountIdx = mapping.account != null ? findHeader(mapping.account) : -1;

  const rows = [];
  for (let i = 1; i < records.length; i++) {
    const record = records[i];
    const date = record[dateIdx];
    const description = record[descIdx];
    if (record.length !== headers.length)
      throw Error('Row ' + (i + 1) + ' has a different number of columns than the header.');
    if (!date || !description) throw new Error(`Row ${i + 1}: Missing date or description.`);

    let amountCents, flow;
    if (amountIdx !== -1) {
      const raw = record[amountIdx];
      ({ cents: amountCents, flow } = parseSignedAmount(raw, i, mapping.signConvention));
    } else {
      const debitRaw = record[debitIdx] || '';
      const creditRaw = record[creditIdx] || '';
      if (debitRaw && creditRaw) throw new Error(`Row ${i + 1}: Both debit and credit present.`);
      const raw = debitRaw || creditRaw;
      if (!raw) throw new Error(`Row ${i + 1}: Missing amount.`);
      const parsed = parseSignedAmount(raw, i, mapping.signConvention);
      amountCents = parsed.cents;
      flow = debitRaw ? 'debit' : 'credit';
    }

    if (amountCents === 0) throw Error('Row ' + (i + 1) + ' has a zero amount.');
    const row = {
      date: validDate(date)
        ? date
        : (() => {
            throw new Error(`Row ${i + 1}: Invalid date.`);
          })(),
      description,
      amountCents,
      flow,
    };
    if (categoryIdx !== -1) row.category = record[categoryIdx] || '';
    if (accountIdx !== -1) row.account = record[accountIdx] || '';
    rows.push(row);
  }
  return rows;
}

function parseCSVRows(text) {
  const rows = [];
  let field = '';
  let row = [];
  let inQuotes = false;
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
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && i + 1 < text.length && text[i + 1] === '\n') i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  // Last field/row
  if (inQuotes) throw new Error('Malformed CSV: unterminated quote.');
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function parseSignedAmount(raw, rowNum, signConvention = 'bank') {
  let s = String(raw).trim();
  if (!s) throw new Error(`Row ${rowNum + 1}: Empty amount.`);
  const negative = s.startsWith('(') || s.startsWith('-');
  // Remove currency signs, commas, spaces, parentheses
  s = s
    .replace(/[$€£¥]/g, '')
    .replace(/,/g, '')
    .replace(/[()]/g, '')
    .replace(/^-/, '')
    .trim();
  if (s === '') throw new Error(`Row ${rowNum + 1}: Invalid amount.`);
  const match = s.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) throw new Error(`Row ${rowNum + 1}: Invalid amount format.`);
  const whole = match[1];
  const frac = (match[2] || '').padEnd(2, '0').slice(0, 2);
  const cents = Number(whole) * 100 + Number(frac);
  if (!Number.isSafeInteger(cents) || cents > 1_000_000_000_000)
    throw new Error(`Row ${rowNum + 1}: Amount out of range.`);
  return {
    cents,
    flow: negative !== (signConvention === 'reverse') ? 'debit' : 'credit',
  };
}

function validDate(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() + 1 === m && date.getUTCDate() === d;
}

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

export function findDuplicates(rows, existing) {
  const withinFile = new Set();
  const againstExisting = new Set();
  const existingKeys = new Set();
  for (const t of existing) {
    const amount = Number(t.amountCents ?? t.amount);
    const merchant = t.description ?? t.note ?? '';
    existingKeys.add(
      duplicateKey(t.date, amount, normalizeDescription(merchant), Boolean(t.refund)),
    );
  }
  const map = new Map();
  rows.forEach((row, idx) => {
    const key = duplicateKey(
      row.date,
      row.amountCents,
      normalizeDescription(row.description),
      Boolean(row.refund),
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

function duplicateKey(date, amountCents, normDesc, refund = false) {
  return `${date}|${amountCents}|${refund ? 1 : 0}|${normDesc}`;
}

export function createImportPreview(parsedRows, state, profile) {
  const selectedMonth = state.selectedMonth;
  const items = profile.groups.flatMap((g) => g.items);
  const accounts = (state.accounts || []).filter((a) => a.profile === state.selectedProfile);

  // Filter rows in selected month and map category
  const validRows = [];
  for (const row of parsedRows) {
    if (row.date.startsWith(selectedMonth)) {
      const requested = String(row.category || '')
        .trim()
        .toLowerCase();
      const itemId =
        items.find(
          (item) => item.id.toLowerCase() === requested || item.name.toLowerCase() === requested,
        )?.id || strictCategorize(row.description, items);
      {
        const group = profile.groups.find((candidate) =>
          candidate.items.some((candidateItem) => candidateItem.id === itemId),
        );
        const income = group?.id === 'income';
        validRows.push({
          ...row,
          itemId: itemId || null,
          refund: Boolean(itemId) && (income ? row.flow === 'debit' : row.flow === 'credit'),
          accountId:
            accounts.find(
              (a) =>
                a.id === row.account ||
                a.name.toLowerCase() === String(row.account || '').toLowerCase(),
            )?.id || null,
          id: crypto.randomUUID(),
        });
      }
    }
  }

  // Duplicate detection on valid rows
  const existingTx = profile.transactions || [];
  const { withinFile, againstExisting } = findDuplicates(validRows, existingTx);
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

export function statement(s, p) {
  return `
    <section class="import-view" aria-labelledby="import-heading">
      <h1 id="import-heading">Import transactions for ${esc(s.selectedMonth)}</h1>
      <div class="import-form">
        <label for="import-file">Choose a CSV file</label>
        <input id="import-file" type="file" accept=".csv,text/csv">
        <span>or paste CSV text below</span>
        <label for="import-csv">CSV text</label>
        <textarea id="import-csv" rows="10" placeholder="Paste CSV here"></textarea>
        <label for="import-sign">Amount sign convention</label>
        <select id="import-sign"><option value="bank">Bank statement: negative is expense, positive is credit</option><option value="reverse">Reverse: positive is expense, negative is credit</option></select>
        <button id="import-parse" type="button" class="button primary">Parse CSV</button>
      </div>
      <div id="import-mapping" class="import-mapping" hidden>
        <h3>Map columns</h3>
        <div class="mapping-grid">
          <label>Date <select id="map-date"></select></label>
          <label>Description <select id="map-description"></select></label>
          <label>Amount <select id="map-amount"></select></label>
          <label>Debit <select id="map-debit"></select></label>
          <label>Credit <select id="map-credit"></select></label>
          <label>Category <select id="map-category"></select></label>
          <label>Account <select id="map-account"></select></label>
        </div>
      </div>
      <div id="import-preview" class="import-preview">
        <!-- preview will be rendered here -->
      </div>
      <div class="import-actions">
        <button id="import-confirm" type="button" disabled>Import</button>
        <button id="import-cancel" type="button">Cancel</button>
      </div>
      <div id="import-status" role="status" aria-live="polite"></div>
    </section>
  `;
}

export function bindImports({ s, p, change, render, status }) {
  const csvInput = document.getElementById('import-csv');
  const fileInput = document.getElementById('import-file');
  const signSelect = document.getElementById('import-sign');
  const parseBtn = document.getElementById('import-parse');
  const mappingDiv = document.getElementById('import-mapping');
  const previewDiv = document.getElementById('import-preview');
  const confirmBtn = document.getElementById('import-confirm');
  const cancelBtn = document.getElementById('import-cancel');
  const statusDiv = document.getElementById('import-status');
  const selectIds = ['date', 'description', 'amount', 'debit', 'credit', 'category', 'account'];
  const selects = {};
  for (const id of selectIds) selects[id] = document.getElementById(`map-${id}`);

  let parsedRows = [];
  let currentMapping = {};
  let previewRows = [];

  // Helper to show status
  function setStatus(message, isError = false) {
    if (isError && typeof status === 'function') status(message, true);
    if (statusDiv) {
      statusDiv.textContent = message;
      statusDiv.className = isError ? 'status-error' : 'status-success';
    }
  }

  function clearPreview(message) {
    previewRows = [];
    previewDiv.replaceChildren();
    confirmBtn.disabled = true;
    if (message) setStatus(message, true);
  }

  // Retrieve headers from CSV text (first line)
  function getHeaders(text) {
    // Quick parse first line only
    return parseCSVRows(text)[0] || [];
  }

  // Auto-detect mapping based on common header names
  function autoDetect(headers) {
    const map = {};
    const lower = headers.map((h) => h.toLowerCase().trim());
    const find = (patterns) => {
      for (const p of patterns) {
        const idx = lower.findIndex((h) => h.includes(p));
        if (idx !== -1) return headers[idx];
      }
      return '';
    };
    map.date = find(['date']);
    map.description = find(['description', 'desc', 'memo', 'payee', 'merchant']);
    map.amount = find(['amount']);
    map.debit = find(['debit', 'withdrawal']);
    map.credit = find(['credit', 'deposit']);
    map.category = find(['category', 'cat']);
    map.account = find(['account', 'acct']);
    return map;
  }

  // Populate mapping dropdowns with header options
  function populateMapping(headers, detected) {
    mappingDiv.hidden = false;
    for (const id of selectIds) {
      const select = selects[id];
      select.innerHTML =
        `<option value="">— Skip —</option>` +
        headers.map((h) => `<option value="${esc(h)}">${esc(h)}</option>`).join('');
      // Set selected based on detected mapping
      if (detected[id]) select.value = detected[id];
      else select.selectedIndex = 0;
    }
  }

  // Update current mapping from selects
  function updateMappingFromSelects() {
    currentMapping = {};
    for (const id of selectIds) {
      const val = selects[id].value;
      if (val) currentMapping[id] = val;
    }
    currentMapping.signConvention = signSelect.value;
  }

  // Render preview table
  function renderPreview() {
    if (!previewRows.length) {
      previewDiv.innerHTML = '<p>No rows to preview.</p>';
      confirmBtn.disabled = true;
      return;
    }
    const scopedAccounts = (s.accounts || []).filter(
      (account) => account.profile === s.selectedProfile,
    );
    let html =
      '<h3>Preview</h3><table><thead><tr><th>Include</th><th>Date</th><th>Description</th><th>Amount</th><th>Refund</th><th>Category</th><th>Account</th><th>Duplicate</th></tr></thead><tbody>';
    previewRows.forEach((row, idx) => {
      const dupClass = row.duplicate ? ' class="duplicate-row"' : '';
      const dupReason = row.duplicate
        ? `<span class="dup-reason">${esc(row.duplicateReason)}</span>`
        : '';
      html += `<tr${dupClass}>
        <td><input type="checkbox" class="include-row" aria-label="Include ${esc(row.description)}" data-idx="${idx}" ${row.include ? 'checked' : ''} ${row.duplicate || !row.itemId || row.outOfMonth ? 'disabled' : ''}></td>
        <td>${esc(row.date)}${row.outOfMonth ? ' <span class="import-warning">Outside selected month</span>' : ''}</td>
        <td>${esc(row.description)}</td>
        <td>${(row.amountCents / 100).toFixed(2)}</td>
        <td>${row.refund ? 'Yes' : 'No'}</td>
        <td><select class="row-category" aria-label="Category for ${esc(row.description)}" data-idx="${idx}"><option value="" ${!row.itemId ? 'selected' : ''}>Choose category</option>${p.groups.flatMap((g) => g.items.map((i) => `<option value="${esc(i.id)}" ${i.id === row.itemId ? 'selected' : ''}>${esc(i.name)}</option>`)).join('')}</select></td>
        <td><select class="row-account" aria-label="Account for ${esc(row.description)}" data-idx="${idx}"><option value="" ${!row.accountId ? 'selected' : ''}>No account</option>${scopedAccounts.map((a) => `<option value="${esc(a.id)}" ${a.id === row.accountId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></td>
        <td>${dupReason}</td>
      </tr>`;
    });
    html += '</tbody></table>';
    previewDiv.innerHTML = html;
    confirmBtn.disabled = false;

    // Attach change listeners to include checks and selects
    previewDiv.querySelectorAll('.include-row').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.idx);
        previewRows[idx].include = e.target.checked;
      });
    });
    previewDiv.querySelectorAll('.row-category').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.idx);
        previewRows[idx].itemId = e.target.value || null;
        const item = p.groups
          .flatMap((group) => group.items)
          .find((candidate) => candidate.id === previewRows[idx].itemId);
        const group = p.groups.find((candidate) =>
          candidate.items.some((candidateItem) => candidateItem.id === item?.id),
        );
        const income = group?.id === 'income';
        previewRows[idx].refund =
          Boolean(item) &&
          (income ? previewRows[idx].flow === 'debit' : previewRows[idx].flow === 'credit');
        previewRows[idx].include =
          Boolean(item) && !previewRows[idx].duplicate && !previewRows[idx].outOfMonth;
        renderPreview();
      });
    });
    previewDiv.querySelectorAll('.row-account').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.idx);
        previewRows[idx].accountId = e.target.value;
      });
    });
  }

  // Main parse function
  function parseCSVFromText() {
    const text = csvInput.value.trim();
    if (!text) {
      setStatus('Please paste CSV text.', true);
      return;
    }
    try {
      const headers = getHeaders(text);
      if (headers.length < 2) throw new Error('CSV must have at least two columns.');
      const detected = autoDetect(headers);
      populateMapping(headers, detected);
      updateMappingFromSelects();
      parsedRows = parseCSV(text, currentMapping);
      // Create preview
      const preview = createImportPreview(parsedRows, s, p);
      previewRows = preview.rows.map((r) => ({
        ...r,
        include: Boolean(r.itemId) && !r.duplicate && !r.outOfMonth,
      }));
      renderPreview();
      setStatus(
        `Parsed ${parsedRows.length} CSV rows; ${previewRows.length} eligible rows for ${s.selectedMonth}. Choose a category to include an unassigned row. Rows from other months are excluded.`,
      );
    } catch (e) {
      clearPreview(e.message);
    }
  }

  // Re-parse when mapping changes
  function onMappingChange() {
    updateMappingFromSelects();
    try {
      const text = csvInput.value.trim();
      if (!text) return;
      parsedRows = parseCSV(text, currentMapping);
      const preview = createImportPreview(parsedRows, s, p);
      previewRows = preview.rows.map((r) => ({
        ...r,
        include: Boolean(r.itemId) && !r.duplicate && !r.outOfMonth,
      }));
      renderPreview();
      setStatus(`Updated mapping, ${previewRows.length} eligible rows for ${s.selectedMonth}.`);
    } catch (e) {
      clearPreview(e.message);
    }
  }

  // Confirm import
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
          normalizeDescription(t.note || ''),
          Boolean(t.refund),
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
          duplicateKey(
            r.date,
            r.amountCents,
            normalizeDescription(r.description),
            Boolean(r.refund),
          ),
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
              normalizeDescription(t.note || ''),
              Boolean(t.refund),
            ),
          ),
        );
        for (const r of ready) {
          const key = duplicateKey(
            r.date,
            r.amountCents,
            normalizeDescription(r.description),
            Boolean(r.refund),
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
    // Clear local state
    parsedRows = [];
    previewRows = [];
    previewDiv.innerHTML = '';
    confirmBtn.disabled = true;
    csvInput.value = '';
    mappingDiv.hidden = true;
  }

  // Cancel: just clear UI
  function cancelImport() {
    parsedRows = [];
    previewRows = [];
    previewDiv.innerHTML = '';
    confirmBtn.disabled = true;
    csvInput.value = '';
    mappingDiv.hidden = true;
    setStatus('Import cancelled.');
  }

  // Event listeners
  parseBtn.addEventListener('click', parseCSVFromText);
  csvInput.addEventListener('input', () =>
    clearPreview('CSV changed. Parse again to refresh the preview.'),
  );
  signSelect.addEventListener('change', () => {
    updateMappingFromSelects();
    if (csvInput.value.trim()) onMappingChange();
  });
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      csvInput.value = await file.text();
      setStatus(`Loaded ${file.name}. Review the CSV and mapping, then parse.`);
    } catch {
      setStatus('Could not read that file. Paste the CSV text instead.', true);
    }
  });
  for (const id of selectIds) {
    selects[id].addEventListener('change', onMappingChange);
  }
  confirmBtn.addEventListener('click', confirmImport);
  cancelBtn.addEventListener('click', cancelImport);

  // Initial status
  setStatus('Ready to import. Paste CSV and click Parse.');
}
