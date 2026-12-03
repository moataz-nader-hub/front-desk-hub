// @ts-nocheck
// Reads text out of PDF, xlsx and csv files entirely in the browser. Nothing is sent anywhere.
import * as pdfNs from './vendor/pdf.min.js';
import * as workerNs from './vendor/pdf.worker.min.js';

const pick = (ns, key) => (ns && ns[key]) || (ns && ns.default && ns.default[key]) || null;

const prog = (m) => { try { if (typeof globalThis.__hubProg === 'function') globalThis.__hubProg(m); } catch (e) {} };
const BASE = () => new URL('ocr/', document.baseURI).href;
function loadScript(src) { return new Promise((res, rej) => { const el = document.createElement('script'); el.src = src; el.onload = res; el.onerror = () => rej(new Error('OCR files did not load')); document.head.appendChild(el); }); }
let ocrWorker = null;
async function getOcr() {
  if (ocrWorker) return ocrWorker;
  if (!globalThis.Tesseract) await loadScript(BASE() + 'tesseract.min.js');
  const T = globalThis.Tesseract; if (!T) throw new Error('OCR engine did not load');
  const base = BASE();
  ocrWorker = await T.createWorker('eng', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: true, workerBlobURL: false, cacheMethod: 'none', logger: () => {} });
  try { await ocrWorker.setParameters({ preserve_interword_spaces: '1' }); } catch (e) {}
  return ocrWorker;
}
const OCR_SCALE = 4;
async function ocrPage(pgo, w) {
  const vp = pgo.getViewport({ scale: OCR_SCALE });
  const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
  const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  await pgo.render({ canvasContext: ctx, viewport: vp }).promise;
  const r = await w.recognize(cv); cv.width = 1; cv.height = 1;
  const words = (r && r.data && r.data.words) || [];
  return words.filter((x) => x.text && x.text.trim() && x.confidence > 20).map((x) => ({ s: x.text, x: x.bbox.x0 / OCR_SCALE, y: -((x.bbox.y0 + x.bbox.y1) / 2) / OCR_SCALE, w: (x.bbox.x1 - x.bbox.x0) / OCR_SCALE }));
}

// OCR often glues or garbles the small count columns of an OPERA row. Only the three count slots after the room type are repaired; the Hub's totals check flags anything still wrong.
const DT = '\\d\\d-\\d\\d-\\d\\d';
function ocrFixLine(l) {
  const m = l.match(new RegExp('^(.*?' + DT + '\\s+' + DT + '\\s+[A-Z]{2,4}\\s+)(.*)$'));
  if (!m) return l;
  const t = m[2].split(/\s+/); const o = [];
  const dig = (x) => x.replace(/[\[\]()|!]/g, (c) => (c === '[' || c === ']' || c === '(' || c === ')' ? '' : '1')).replace(/[Il]/g, '1').replace(/[oO]/g, '0');
  for (let i = 0; i < t.length; i++) {
    let x = t[i];
    if (o.length < 3) {
      const g = x.match(/^([\[\](){}|!+iIlLoO0-9]{1,3})([A-Z]{2,3})$/);
      if (g && /[0-9iIl|!oO\[\]+]/.test(g[1])) { o.push(/^[\[({].*[\])}]$/.test(g[1]) || /^\+$/.test(g[1]) ? '0' : dig(g[1])); x = g[2]; o.push(x); continue; }
      if (/^[\[({].{0,2}[\])}]$/.test(x) || x === '+') x = '0'; else if (/^[iIl|!oO0-9]{1,3}$/.test(x)) x = dig(x);
    }
    o.push(x);
  }
  return m[1] + o.join(' ');
}

export async function pdfToText(buf) {
  // The bundler may not expose the UMD exports; the libraries then register themselves on globalThis.
  const G = globalThis;
  const lib = pick(pdfNs, 'getDocument') ? (pdfNs.getDocument ? pdfNs : pdfNs.default) : (G.pdfjsLib && G.pdfjsLib.getDocument ? G.pdfjsLib : null);
  const wm = pick(workerNs, 'WorkerMessageHandler') || (G.pdfjsWorker && G.pdfjsWorker.WorkerMessageHandler) || null;
  if (!lib || !wm) throw new Error('PDF reader did not load');
  globalThis.pdfjsWorker = { WorkerMessageHandler: wm };
  const doc = await lib.getDocument({ data: new Uint8Array(buf), useSystemFonts: false, isEvalSupported: false, disableFontFace: true, useWorkerFetch: false, isOffscreenCanvasSupported: false }).promise;
  const pages = []; const diag = { pages: doc.numPages, textPages: 0, ocrPages: 0, items: 0, retried: 0, ocrMs: 0 };
  let w = null;
  const toItems = (tc) => tc.items.filter((i) => i.str && i.str.trim() !== '' || (i.str && i.str.length)).map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width }));
  const real = (a) => a.filter((i) => i.s.trim()).join('').replace(/\s/g, '').length;
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const pgo = await doc.getPage(p); let items = toItems(await pgo.getTextContent());
      if (real(items) < 10) { diag.retried++; try { items = toItems(await pgo.getTextContent({ includeMarkedContent: false, disableNormalization: true })); } catch (x) {} }
      if (real(items) >= 10) { diag.textPages++; diag.items += items.length; pages.push({ items, ocr: false }); }
      else {
        const t0 = Date.now(); prog('Reading page ' + p + ' of ' + doc.numPages + ' with OCR (no text layer in this PDF). This runs on your device and takes a few seconds per page.');
        if (!w) { prog('Starting the OCR engine on your device...'); w = await getOcr(); prog('Reading page ' + p + ' of ' + doc.numPages + ' with OCR...'); }
        const its = await ocrPage(pgo, w); diag.ocrPages++; diag.ocrMs += Date.now() - t0; pages.push({ items: its, ocr: true });
      }
      try { pgo.cleanup(); } catch (x) {}
      if (p % 5 === 0) await new Promise((r) => setTimeout(r, 0));
    }
  } finally { if (w) { try { await w.terminate(); } catch (x) {} ocrWorker = null; } prog(''); }
  globalThis.__pdfDiag = diag;
  const ws = pages.flatMap((q) => q.items).filter((i) => i.s.trim().length >= 3 && i.w > 0).map((i) => i.w / i.s.length).sort((a, b) => a - b);
  const cw = ws.length ? ws[Math.floor(ws.length / 2)] : 5;
  const out = [];
  for (const pg of pages) {
    const items = pg.items; const tol = pg.ocr ? 3.5 : 2.5;
    if (pg.ocr && items.length) { const mx = Math.min(...items.map((i) => i.x)); items.forEach((i) => { i.x -= mx; }); }
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const it of items) {
      const l = lines.find((q) => Math.abs(q.y - it.y) <= tol);
      if (l) l.items.push(it); else lines.push({ y: it.y, items: [it] });
    }
    lines.sort((a, b) => b.y - a.y);
    for (const l of lines) {
      l.items.sort((a, b) => a.x - b.x);
      let s = '';
      for (const it of l.items) {
        const col = Math.round(it.x / cw);
        if (col > s.length) s += ' '.repeat(col - s.length);
        else if (pg.ocr && s && !/\s$/.test(s)) s += ' ';
        else if (s && !/\s$/.test(s) && !/^\s/.test(it.s) && it.x - 0 > 0 && col <= s.length && s.length - col < 1) s += ' ';
        s += it.s;
      }
      out.push(pg.ocr ? ocrFixLine(s.replace(/\s+$/, '')) : s.replace(/\s+$/, ''));
    }
    out.push('');
  }
  return out.join('\n');
}

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter(); w.write(bytes); w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}
async function unzip(buf) {
  const u = new Uint8Array(buf); const dv = new DataView(buf);
  let e = u.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a valid xlsx file');
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const files = {};
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(p + 10, true); const csz = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true); const el = dv.getUint16(p + 30, true); const cl = dv.getUint16(p + 32, true); const off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl));
    const ln = dv.getUint16(off + 26, true); const le = dv.getUint16(off + 28, true);
    const data = u.subarray(off + 30 + ln + le, off + 30 + ln + le + csz);
    files[name] = { method, data };
    p += 46 + nl + el + cl;
  }
  const get = async (name) => { const f = files[name]; if (!f) return null; const b = f.method === 0 ? f.data : await inflateRaw(f.data); return new TextDecoder().decode(b); };
  return { get, names: Object.keys(files) };
}
const colNum = (ref) => { const m = ref.match(/^([A-Z]+)/); let n = 0; for (const ch of m[1]) n = n * 26 + ch.charCodeAt(0) - 64; return n; };
const pad2 = (n) => String(n).padStart(2, '0');
function serialToDate(v) { const d = new Date(Math.round((v - 25569) * 864e5)); return `${pad2(d.getUTCDate())}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCFullYear() % 100)}`; }

export async function xlsxToText(buf) {
  const z = await unzip(buf); const dp = new DOMParser();
  const xml = async (n) => { const t = await z.get(n); return t ? dp.parseFromString(t, 'application/xml') : null; };
  const ss = await xml('xl/sharedStrings.xml');
  const shared = ss ? [...ss.getElementsByTagName('si')].map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent).join('')) : [];
  const st = await xml('xl/styles.xml'); const dateXf = new Set();
  if (st) {
    const custom = {}; [...st.getElementsByTagName('numFmt')].forEach((f) => { custom[f.getAttribute('numFmtId')] = f.getAttribute('formatCode') || ''; });
    const xfs = st.getElementsByTagName('cellXfs')[0];
    if (xfs) [...xfs.getElementsByTagName('xf')].forEach((xf, i) => { const id = xf.getAttribute('numFmtId'); const n = +id; if ((n >= 14 && n <= 22) || (n >= 45 && n <= 47) || (custom[id] && /[dmy]/i.test(custom[id].replace(/"[^"]*"/g, '')) && !/general/i.test(custom[id]))) dateXf.add(i); });
  }
  const sheets = z.names.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/(\d+)\.xml/)[1]) - parseInt(b.match(/(\d+)\.xml/)[1]));
  const lines = [];
  for (const sn of sheets) {
    const doc = await xml(sn);
    for (const row of [...doc.getElementsByTagName('row')]) {
      const cells = [];
      for (const c of [...row.getElementsByTagName('c')]) {
        const t = c.getAttribute('t'); const s = +(c.getAttribute('s') || 0); const vEl = c.getElementsByTagName('v')[0];
        let val = '';
        if (t === 's') val = shared[+vEl.textContent] ?? '';
        else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
        else if (vEl) { val = vEl.textContent; if (t !== 'str' && t !== 'b' && t !== 'e' && dateXf.has(s) && !isNaN(+val)) val = serialToDate(+val); }
        val = String(val).replace(/\s+/g, ' ').trim();
        if (val) cells.push({ col: colNum(c.getAttribute('r') || 'A1'), val });
      }
      cells.sort((a, b) => a.col - b.col);
      if (cells.length) lines.push(cells.map((c) => c.val).join('    '));
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function csvToText(text) {
  const lines = []; let row = []; let cur = ''; let q = false;
  const push = () => { row.push(cur.trim()); cur = ''; };
  const endRow = () => { push(); const c = row.filter(Boolean); if (c.length) lines.push(c.join('    ')); row = []; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',' || ch === ';' || ch === '\t') push();
    else if (ch === '\n') endRow();
    else if (ch !== '\r') cur += ch;
  }
  endRow();
  return lines.join('\n');
}

export async function fileToText(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) return pdfToText(await file.arrayBuffer());
  if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) return xlsxToText(await file.arrayBuffer());
  if (name.endsWith('.csv') || name.endsWith('.txt')) return name.endsWith('.csv') ? csvToText(await file.text()) : file.text();
  throw new Error('Use a PDF, .xlsx, .csv or .txt file. Old .xls files need saving as .xlsx first.');
}

// Sheets as typed cell grids: strings, numbers, and { d: 'YYYY-MM-DD' } for date cells.
export async function xlsxSheets(buf) {
  const z = await unzip(buf); const dp = new DOMParser();
  const xml = async (n) => { const t = await z.get(n); return t ? dp.parseFromString(t, 'application/xml') : null; };
  const ss = await xml('xl/sharedStrings.xml');
  const shared = ss ? [...ss.getElementsByTagName('si')].map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent).join('')) : [];
  const st = await xml('xl/styles.xml'); const dateXf = new Set();
  if (st) {
    const custom = {}; [...st.getElementsByTagName('numFmt')].forEach((f) => { custom[f.getAttribute('numFmtId')] = f.getAttribute('formatCode') || ''; });
    const xfs = st.getElementsByTagName('cellXfs')[0];
    if (xfs) [...xfs.getElementsByTagName('xf')].forEach((xf, i) => { const id = xf.getAttribute('numFmtId'); const n = +id; if ((n >= 14 && n <= 22) || (n >= 45 && n <= 47) || (custom[id] && /[dmy]/i.test(custom[id].replace(/"[^"]*"/g, '')) && !/general/i.test(custom[id]))) dateXf.add(i); });
  }
  const wb = await xml('xl/workbook.xml'); const rels = await xml('xl/_rels/workbook.xml.rels');
  const relMap = {}; if (rels) [...rels.getElementsByTagName('Relationship')].forEach((r) => { relMap[r.getAttribute('Id')] = r.getAttribute('Target'); });
  const out = [];
  for (const sh of [...wb.getElementsByTagName('sheet')]) {
    const rid = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    let target = relMap[rid] || ''; target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    const doc = await xml(target); if (!doc) continue;
    const rows = [];
    for (const row of [...doc.getElementsByTagName('row')]) {
      const rn = +row.getAttribute('r') - 1; const cells = [];
      for (const c of [...row.getElementsByTagName('c')]) {
        const t = c.getAttribute('t'); const s = +(c.getAttribute('s') || 0); const vEl = c.getElementsByTagName('v')[0];
        let val = null;
        if (t === 's') val = shared[+vEl.textContent] ?? null;
        else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
        else if (vEl && t !== 'e') {
          if (t === 'str') val = vEl.textContent;
          else if (!isNaN(+vEl.textContent)) { const n = +vEl.textContent; if (dateXf.has(s)) { const d = new Date(Math.round((n - 25569) * 864e5)); val = { d: d.toISOString().slice(0, 10) }; } else val = n; }
        }
        cells[colNum(c.getAttribute('r') || 'A1') - 1] = val;
      }
      for (let i = 0; i < cells.length; i++) if (cells[i] === undefined) cells[i] = null;
      rows[rn] = cells;
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    out.push({ name: sh.getAttribute('name'), rows });
  }
  return out;
}
