export const COLUMN_DEFS = [
  { key: 'dateLabel', label: 'Arrival date', required: true, aliases: ['GROUPBY1_COL', 'ARRIVAL_DATE', 'ARR_DATE', 'DATE'] },
  { key: 'dateSort', label: 'Date sort', required: false, aliases: ['GROUPBY1_SORT_COL', 'DATE_SORT'] },
  { key: 'status', label: 'Reservation status', required: true, aliases: ['SHORT_RESV_STATUS', 'RESV_STATUS', 'STATUS'] },
  { key: 'products', label: 'Products / packages', required: false, aliases: ['PRODUCTS', 'PACKAGES', 'PACKAGE', 'PKG'] },
  { key: 'adults', label: 'Adults / pax', required: true, aliases: ['ADULTS', 'ADL', 'ADU', 'PAX'] },
  { key: 'persons', label: 'Persons fallback', required: false, aliases: ['PERSONS', 'CF_ADULTS'] },
  { key: 'chl', label: 'Children / total pax', required: false, aliases: ['CHL', 'CHD', 'CHILD', 'CHILDREN'] },
  { key: 'confNo', label: 'Confirmation number', required: true, aliases: ['CONFIRMATION_NO', 'CONF_NO', 'CONFNO', 'RESERVATION_NO'] },
  { key: 'rownum', label: 'Opera row number', required: false, aliases: ['ROWNUM', 'ROW_NUM', 'ROW_NO'] },
  { key: 'adlArr', label: 'Opera arrival pax total', required: false, aliases: ['ADL_ARRIVAL', 'ADL_ARR'] },
  { key: 'rmsArr', label: 'Opera arrival rooms total', required: false, aliases: ['RMS_ARRIVAL', 'RMS_ARR'] },
  { key: 'roomCat', label: 'Room category', required: false, aliases: ['ROOM_CATEGORY_LABEL', 'ROOM_CATEGORY', 'ROOM_TYPE', 'ROOM_CAT'] },
];

export const PACKAGE_DEFAULTS = {
  upsell: ['USS100EC', 'USS100LC'],
  fo: ['UPS40BB', 'UPS80BB'],
  fb: ['BBSUM', 'BBWIN', 'COMPBB', 'FBSUM', 'HBINC', 'HBWIN', 'MBREAK'],
};

export const PROFILE_KEY = 'hub.opera.arrivals.profile.v1';

export function normalizeProfile(input = {}) {
  const p = input && typeof input === 'object' ? input : {};
  const pkg = p.pkgData || p.packages || {};
  const oldModes = p.modes || {};
  const oldCounts = p.counts || {};
  const validMode = (v) => ['contains', 'exact', 'starts'].includes(v) ? v : 'contains';
  const validCount = (v, fallback) => ['room', 'pax'].includes(v) ? v : fallback;
  const list = (v, fallback) => Array.isArray(v) ? [...new Set(v.map((x) => String(x || '').trim().toUpperCase()).filter(Boolean))] : [...fallback];
  const excluded = Array.isArray(p.excludedStatuses) ? p.excludedStatuses : String(p.exclStatus || '').split(',');
  return {
    pkgData: {
      upsell: list(pkg.upsell, PACKAGE_DEFAULTS.upsell),
      fo: list(pkg.fo, PACKAGE_DEFAULTS.fo),
      fb: list(pkg.fb, PACKAGE_DEFAULTS.fb),
    },
    modes: {
      upsell: validMode(oldModes.upsell || p.upsellMode),
      fo: validMode(oldModes.fo || p.foMode),
      fb: validMode(oldModes.fb || p.fbMode),
    },
    counts: {
      upsell: validCount(oldCounts.upsell || p.upsellCount, 'room'),
      fo: validCount(oldCounts.fo || p.foCount, 'pax'),
      fb: validCount(oldCounts.fb || p.fbCount, 'pax'),
    },
    excludedStatuses: [...new Set(excluded.map((x) => String(x || '').trim().toUpperCase()).filter(Boolean))],
  };
}

export function profileForExport(input = {}) {
  const p = normalizeProfile(input);
  return {
    schema: 'front-desk-hub-arrivals-profile-v1',
    pkgData: p.pkgData,
    upsellMode: p.modes.upsell,
    foMode: p.modes.fo,
    fbMode: p.modes.fb,
    upsellCount: p.counts.upsell,
    foCount: p.counts.fo,
    fbCount: p.counts.fb,
    exclStatus: p.excludedStatuses.join(','),
  };
}

export function cellText(value) {
  if (value == null) return '';
  if (typeof value === 'object') {
    if (typeof value.d === 'string') return value.d;
    if (value.text != null) return String(value.text);
    return '';
  }
  return String(value).replace(/\u0000/g, '').trim();
}

function cleanMatrix(matrix) {
  return (Array.isArray(matrix) ? matrix : []).map((row) => (Array.isArray(row) ? row.map(cellText) : [cellText(row)]));
}

function parseDelimited(text, delimiter) {
  const input = String(text || '').replace(/^\uFEFF/, '');
  const rows = []; let row = []; let field = ''; let quoted = false;
  const pushField = () => { row.push(field); field = ''; };
  const pushRow = () => { pushField(); if (row.some((x) => String(x).trim() !== '')) rows.push(row); row = []; };
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) pushField();
    else if (ch === '\n') pushRow();
    else if (ch !== '\r') field += ch;
  }
  if (field !== '' || row.length) pushRow();
  return rows;
}

function htmlMatrix(text) {
  if (typeof DOMParser === 'undefined') return null;
  try {
    const doc = new DOMParser().parseFromString(String(text || ''), 'text/html');
    const tables = [...doc.querySelectorAll('table')];
    const best = tables.map((table) => {
      const rows = [...table.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('th,td')].map((td) => (td.innerText || td.textContent || '').replace(/\s+/g, ' ').trim()));
      return { rows, score: rows.reduce((sum, r) => sum + r.length, 0) };
    }).sort((a, b) => b.score - a.score)[0];
    if (best && best.rows.length >= 2 && best.score > 0) return best.rows;
    const fallback = doc.querySelector('pre,textarea');
    return fallback ? parseDelimited(fallback.value || fallback.textContent || '', '\t') : parseDelimited(doc.body?.innerText || doc.body?.textContent || '', '\t');
  } catch (e) { return null; }
}

function looksLikeDateOrId(value) {
  const s = String(value || '').trim();
  return /^(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[ -][A-Za-z]{3})$/.test(s) || /^\d{4,}$/.test(s);
}

function repairTabRows(rows, width) {
  const minCells = Math.max(2, Math.ceil(Math.max(2, width) * 0.55));
  const out = [];
  for (const source of rows) {
    const row = [...source];
    if (!row.some((x) => String(x || '').trim())) continue;
    if (!out.length || row.length >= minCells || looksLikeDateOrId(row[0])) { out.push(row); continue; }
    const prev = out[out.length - 1];
    if (row.length === 1) {
      let at = prev.length - 1;
      while (at > 0 && !String(prev[at] || '').trim()) at--;
      prev[at] = [prev[at], row[0]].filter(Boolean).join(' ');
    } else {
      row.forEach((value, i) => { if (!String(value || '').trim()) return; const at = Math.min(i, Math.max(0, prev.length - 1)); prev[at] = [prev[at], value].filter(Boolean).join(' '); });
    }
  }
  return out;
}

export function parseReportText(text, format = 'auto') {
  const s = String(text || '').replace(/^\uFEFF/, '');
  const f = String(format || 'auto').toLowerCase();
  if (f === 'html' || f === 'htm' || /<\s*(?:html|table|body)\b/i.test(s)) {
    const html = htmlMatrix(s);
    if (html && html.length) return cleanMatrix(html);
  }
  let delimiter = '\t';
  if (f === 'csv') delimiter = ',';
  else if (f === 'pdf') {
    return s.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => line.split(/\s{2,}/).map((x) => x.trim()));
  } else if (f === 'auto') {
    const first = s.split(/\r?\n/).find((line) => line.trim()) || '';
    if (!first.includes('\t') && (first.match(/,/g) || []).length >= 2) delimiter = ',';
  }
  const rows = parseDelimited(s, delimiter);
  return (f === 'tsv' || f === 'txt' || delimiter === '\t') && rows.length > 1 ? [rows[0], ...repairTabRows(rows.slice(1), rows[0].length)] : rows;
}

const normHeader = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export function mapColumns(headers) {
  const h = headers.map(normHeader);
  const mapping = Object.fromEntries(COLUMN_DEFS.map((d) => [d.key, -1]));
  const confidence = Object.fromEntries(COLUMN_DEFS.map((d) => [d.key, 'missing']));
  const used = new Set();
  // Exact aliases first, so e.g. DATE_SORT cannot steal the DATE column.
  for (const def of COLUMN_DEFS) {
    const aliases = def.aliases.map(normHeader);
    const i = h.findIndex((name, at) => !used.has(at) && aliases.includes(name));
    if (i >= 0) { mapping[def.key] = i; confidence[def.key] = 'exact'; used.add(i); }
  }
  for (const def of COLUMN_DEFS) {
    if (mapping[def.key] >= 0) continue;
    const aliases = def.aliases.map(normHeader).filter((x) => x.length >= 4);
    const i = h.findIndex((name, at) => !used.has(at) && name.length >= 4 && aliases.some((alias) => name.includes(alias) || alias.includes(name)));
    if (i >= 0) { mapping[def.key] = i; confidence[def.key] = 'approximate'; used.add(i); }
  }
  return { mapping, confidence };
}

export function summarizeReport(headers, rows, sourceName = '', mapping = null, confidence = null) {
  const cleanHeaders = headers.map(cellText);
  const cleanRows = rows.map((row) => row.map(cellText));
  const auto = mapColumns(cleanHeaders);
  const actualMap = { ...auto.mapping, ...(mapping || {}) };
  const actualConfidence = { ...auto.confidence, ...(confidence || {}) };
  for (const def of COLUMN_DEFS) {
    if (!Number.isInteger(actualMap[def.key])) actualMap[def.key] = -1;
    if (actualMap[def.key] < 0 || actualMap[def.key] >= cleanHeaders.length) { actualMap[def.key] = -1; actualConfidence[def.key] = 'missing'; }
  }
  const statusCounts = {};
  const codeCounts = {};
  if (actualMap.status >= 0) cleanRows.forEach((row) => {
    const status = cellText(row[actualMap.status]).trim().toUpperCase() || '(BLANK)';
    statusCounts[status] = (statusCounts[status] || 0) + 1;
  });
  if (actualMap.products >= 0) cleanRows.forEach((row) => productTokens(cellText(row[actualMap.products])).forEach((code) => { codeCounts[code] = (codeCounts[code] || 0) + 1; }));
  const requiredMissing = ['dateLabel', 'status', 'confNo'].filter((key) => actualMap[key] < 0);
  if (actualMap.adults < 0 && actualMap.persons < 0 && actualMap.chl < 0 && actualMap.roomCat < 0) requiredMissing.push('adults');
  return {
    sourceName: String(sourceName || ''), headers: cleanHeaders, rows: cleanRows, mapping: actualMap, confidence: actualConfidence,
    statusCounts, productCodes: Object.keys(codeCounts).sort().map((code) => ({ code, rows: codeCounts[code] })),
    rowCount: cleanRows.length, columnCount: cleanHeaders.length, requiredMissing,
    hasOperaTotals: actualMap.adlArr >= 0 && actualMap.rmsArr >= 0,
  };
}

export function analyzeMatrix(input, sourceName = '', mapping = null) {
  const matrix = cleanMatrix(input).filter((row) => row.some((x) => String(x || '').trim() !== ''));
  if (!matrix.length) return summarizeReport([], [], sourceName, mapping);
  // Opera exports can include a title line before the actual header. Prefer the
  // first row in the first ten that matches the most known column aliases.
  const candidateRows = matrix.slice(0, Math.min(10, matrix.length));
  let headerIndex = 0; let bestScore = -1;
  for (let i = 0; i < candidateRows.length; i++) {
    const { mapping: found } = mapColumns(candidateRows[i]);
    const score = Object.values(found).filter((x) => x >= 0).length;
    if (score > bestScore) { bestScore = score; headerIndex = i; }
  }
  const headers = matrix[headerIndex] || [];
  let rows = matrix.slice(headerIndex + 1);
  if (bestScore === 0 && matrix.length === 1) rows = [];
  return summarizeReport(headers, rows, sourceName, mapping);
}

export function parseAndAnalyzeText(text, sourceName = '', format = 'auto') {
  return analyzeMatrix(parseReportText(text, format), sourceName);
}

function productTokens(value) {
  return String(value || '').toUpperCase().split(/[,;\s/|]+/).map((x) => x.trim()).filter((x) => /^[A-Z0-9_-]{2,32}$/.test(x));
}

function numberValue(value) {
  const s = cellText(value).replace(/,/g, '').trim();
  if (!s) return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function parseDateValue(value) {
  const s = cellText(value).trim();
  let m;
  const iso = (year, month, day) => {
    const y = Number(year), mo = Number(month), d = Number(day);
    const date = new Date(Date.UTC(y, mo - 1, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() + 1 !== mo || date.getUTCDate() !== d) return '';
    return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) return iso(m[1], m[2], m[3]);
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) {
    const year = m[3].length === 2 ? `20${m[3]}` : m[3];
    return iso(year, m[2], m[1]);
  }
  if ((m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ ,/-]*(\d{2,4})$/))) {
    const month = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[2].toLowerCase()) + 1;
    if (month > 0) { const year = m[3].length === 2 ? `20${m[3]}` : m[3]; return iso(year, month, m[1]); }
  }
  return '';
}

function matchGeneric(source, patterns, mode) {
  const text = String(source || '').toUpperCase();
  const tokens = productTokens(text);
  return patterns.some((raw) => {
    const pat = String(raw || '').trim().toUpperCase();
    if (!pat) return false;
    if (mode === 'exact') return tokens.some((token) => token === pat);
    if (mode === 'starts') return tokens.some((token) => token.startsWith(pat));
    return text.includes(pat);
  });
}

function matchFb(source, patterns, mode) {
  const tokens = productTokens(source);
  return patterns.some((raw) => {
    const pat = String(raw || '').trim().toUpperCase();
    if (!pat) return false;
    if (mode === 'exact') return tokens.some((token) => token === pat);
    if (mode === 'starts') return tokens.some((token) => token.startsWith(pat));
    return tokens.some((token) => token === pat || token.startsWith(pat));
  });
}

export function processReport(report, profileInput = {}) {
  const profile = normalizeProfile(profileInput);
  const mapping = report?.mapping || {};
  const missing = [];
  if ((mapping.dateLabel ?? -1) < 0) missing.push('arrival date');
  if ((mapping.status ?? -1) < 0) missing.push('reservation status');
  if ((mapping.confNo ?? -1) < 0) missing.push('confirmation number');
  if ((mapping.adults ?? -1) < 0 && (mapping.persons ?? -1) < 0 && (mapping.chl ?? -1) < 0 && (mapping.roomCat ?? -1) < 0) missing.push('adults / pax');
  if (missing.length) return { error: 'Map the required field(s): ' + missing.join(', ') + '.' };

  const paxKey = ['adults', 'persons', 'chl', 'roomCat'].find((key) => mapping[key] >= 0);
  const critical = ['dateLabel', 'status', 'confNo', paxKey].filter(Boolean);
  const criticalByColumn = new Map();
  for (const key of critical) {
    const column = mapping[key];
    if (criticalByColumn.has(column)) return { error: `Required fields ${criticalByColumn.get(column)} and ${key} use the same column. Correct the mapping before processing.` };
    criticalByColumn.set(column, key);
  }

  const useOperaTotals = mapping.adlArr >= 0 && mapping.rmsArr >= 0;
  const rows = report.rows || [];
  let paxColumn = mapping.adults;
  let useChildrenAsPax = false;
  if (mapping.adults >= 0 && mapping.chl >= 0) {
    const totals = rows.reduce((sum, row) => ({
      adults: sum.adults + (numberValue(row[mapping.adults]) || 0),
      children: sum.children + (numberValue(row[mapping.chl]) || 0),
      persons: sum.persons + (mapping.persons >= 0 ? (numberValue(row[mapping.persons]) || 0) : 0),
    }), { adults: 0, children: 0, persons: 0 });
    if (totals.adults === 0 && totals.children > 0 && totals.persons === 0) { paxColumn = mapping.chl; useChildrenAsPax = true; }
  }
  const excluded = new Set(profile.excludedStatuses);
  const daysByDate = new Map();
  const seenRooms = new Set();
  const seenMetrics = new Set();
  let skippedDateRows = 0;
  const inconsistentOperaDates = [];
  const at = (row, key) => mapping[key] >= 0 ? cellText(row[mapping[key]]).trim() : '';

  rows.forEach((row, rowIndex) => {
    const dateRaw = at(row, 'dateLabel');
    const date = parseDateValue(dateRaw);
    if (!date) { skippedDateRows++; return; }
    const status = at(row, 'status').toUpperCase() || '(BLANK)';
    const confNo = at(row, 'confNo');
    const rownum = at(row, 'rownum');
    const dedupId = rownum || confNo || `row-${rowIndex}`;
    const products = at(row, 'products');
    const sortRaw = at(row, 'dateSort') || dateRaw;

    let day = daysByDate.get(date);
    if (!day) {
      day = { date, sortValue: parseDateValue(sortRaw) || sortRaw || date, rooms: 0, pax: 0, upsellRooms: 0, fbWith: 0, fbWithout: 0, foUpsell: 0, roomsSum: 0, paxSum: 0, operaTotals: null, operaPairs: new Set() };
      daysByDate.set(date, day);
    }
    if (useOperaTotals) {
      const operaPax = numberValue(at(row, 'adlArr'));
      const operaRooms = numberValue(at(row, 'rmsArr'));
      if (Number.isFinite(operaPax) && operaPax >= 0 && Number.isFinite(operaRooms) && operaRooms >= 0) {
        day.operaPairs.add(`${operaPax}|${operaRooms}`);
        if (!day.operaTotals) day.operaTotals = { pax: operaPax, rooms: operaRooms };
      }
    }

    const adultsRaw = numberValue(row[paxColumn]);
    const personsRaw = numberValue(at(row, 'persons'));
    const childRaw = numberValue(at(row, 'chl'));
    const children = childRaw > 0 ? childRaw : 0;
    const roomCat = at(row, 'roomCat').toUpperCase();
    let inferred = NaN;
    if (/^(TWC|DBL|TWN|DLX|SUITE|STD2|SUP|KING|QUEEN|DOUBLE|TWIN)/.test(roomCat)) inferred = 2;
    else if (/^(SNG|SGL|STD1|ECO|SINGLE|SOLO)/.test(roomCat)) inferred = 1;
    const basePax = adultsRaw > 0 ? adultsRaw : personsRaw > 0 ? personsRaw : inferred > 0 ? inferred : 1;
    const pax = useChildrenAsPax ? basePax : basePax + (adultsRaw > 0 || personsRaw > 0 ? children : 0);
    const dedupKey = `${date}|${dedupId}`;

    if (!excluded.has(status) && !seenRooms.has(dedupKey)) {
      seenRooms.add(dedupKey); day.roomsSum += 1; day.paxSum += pax;
    }
    if (excluded.has(status)) return;

    const upsellKey = `upsell|${dedupKey}`;
    if (profile.pkgData.upsell.length && !seenMetrics.has(upsellKey) && matchGeneric(products, profile.pkgData.upsell, profile.modes.upsell)) {
      seenMetrics.add(upsellKey); day.upsellRooms += profile.counts.upsell === 'pax' ? pax : 1;
    }
    const foKey = `fo|${dedupKey}`;
    if (profile.pkgData.fo.length && !seenMetrics.has(foKey) && matchGeneric(products, profile.pkgData.fo, profile.modes.fo)) {
      seenMetrics.add(foKey); day.foUpsell += profile.counts.fo === 'room' ? 1 : pax;
    }
    const fbKey = `fb|${dedupKey}`;
    if (profile.pkgData.fb.length && !seenMetrics.has(fbKey) && matchFb(products, profile.pkgData.fb, profile.modes.fb)) {
      seenMetrics.add(fbKey); day.fbWith += profile.counts.fb === 'room' ? 1 : pax;
    }
  });

  let operaTotalsDays = 0;
  const days = [...daysByDate.values()].map((day) => {
    if (day.operaPairs.size > 1) inconsistentOperaDates.push(day.date);
    if (day.operaTotals) { day.pax = day.operaTotals.pax; day.rooms = day.operaTotals.rooms; day.usedOperaTotals = true; operaTotalsDays++; }
    else { day.rooms = day.roomsSum; day.pax = day.paxSum; day.usedOperaTotals = false; }
    const fbBase = profile.counts.fb === 'room' ? day.rooms : day.pax;
    day.fbWithout = Math.max(0, fbBase - day.fbWith);
    delete day.roomsSum; delete day.paxSum; delete day.operaTotals; delete day.operaPairs;
    return day;
  }).sort((a, b) => String(a.sortValue).localeCompare(String(b.sortValue)) || a.date.localeCompare(b.date));
  if (!days.length) return { error: 'No rows with a readable arrival date were found. Check the column mapping and date format.', skippedDateRows };
  const totals = days.reduce((sum, day) => {
    sum.rooms += day.rooms; sum.pax += day.pax; sum.upsellRooms += day.upsellRooms; sum.fbWith += day.fbWith; sum.fbWithout += day.fbWithout; sum.foUpsell += day.foUpsell; return sum;
  }, { rooms: 0, pax: 0, upsellRooms: 0, fbWith: 0, fbWithout: 0, foUpsell: 0 });
  return { days, totals, useOperaTotals: operaTotalsDays > 0, operaTotalsDays, inconsistentOperaDates, skippedDateRows, dayCount: days.length, sourceName: report.sourceName || '' };
}
