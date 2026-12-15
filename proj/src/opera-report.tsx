// @ts-nocheck
// Local OPERA report processing. Imported report rows and daily results stay in React memory;
// only editable mapping preferences are written to this browser's localStorage.
import React, { useEffect, useRef, useState } from 'react';
import { fileToText, xlsxSheets } from './extract';
import { buildXlsx, downloadBlob } from './xlsxwrite';
import {
  analyzeMatrix, parseAndAnalyzeText, processReport, normalizeProfile,
  profileForExport, PROFILE_KEY, COLUMN_DEFS,
} from './opera-report-logic.mjs';

const MODES = [['contains', 'Contains'], ['exact', 'Exact token'], ['starts', 'Starts with']];
const COUNTS = [['room', 'Rooms'], ['pax', 'Pax']];
const GROUPS = [
  ['upsell', 'Upsell rooms'],
  ['fo', 'Front office F&B upsell'],
  ['fb', 'With F&B package'],
];
const inputStyle = { boxSizing: 'border-box', width: '100%', minHeight: 44, padding: '9px 11px', border: '1px solid var(--ds-hairline)', borderRadius: 10, background: 'var(--ds-page)', color: 'var(--ds-ink)', font: 'inherit' };
const labelStyle = { display: 'grid', gap: 5, fontSize: 13, color: 'var(--ds-ink-2)' };
const numeric = (n) => Number(n || 0).toLocaleString('en-US');

function storedProfile() {
  try { return normalizeProfile(JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}')); }
  catch (e) { return normalizeProfile({}); }
}

function bestWorkbookSheet(sheets) {
  const choices = (sheets || []).map((sheet) => {
    const report = analyzeMatrix(sheet.rows || [], sheet.name || '');
    const required = ['dateLabel', 'status', 'confNo'].filter((key) => report.mapping[key] >= 0).length;
    return { report, score: required * 10000 + Math.min(report.rowCount, 9999) };
  }).sort((a, b) => b.score - a.score);
  return choices[0]?.report || analyzeMatrix([], '');
}

async function readReportFile(file) {
  const name = String(file.name || 'report').toLowerCase();
  if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) {
    const sheets = await xlsxSheets(await file.arrayBuffer());
    const report = bestWorkbookSheet(sheets);
    return { ...report, sourceName: 'Imported Excel report' };
  }
  if (name.endsWith('.pdf')) {
    const text = await fileToText(file);
    return parseAndAnalyzeText(text, 'Imported PDF report', 'pdf');
  }
  const text = await file.text();
  const format = name.endsWith('.html') || name.endsWith('.htm') ? 'html'
    : name.endsWith('.csv') ? 'csv'
    : name.endsWith('.tsv') ? 'tsv'
    : name.endsWith('.txt') ? 'txt' : 'auto';
  return parseAndAnalyzeText(text, 'Imported report', format);
}

function updatePackage(profile, code, category) {
  const next = normalizeProfile(profile);
  for (const key of Object.keys(next.pkgData)) next.pkgData[key] = next.pkgData[key].filter((x) => x !== code);
  if (category && next.pkgData[category]) next.pkgData[category] = [...next.pkgData[category], code].sort();
  return next;
}

function Metric({ label, value, detail }) {
  return <div className="arrp-metric"><b>{value}</b><span>{label}</span>{detail ? <small>{detail}</small> : null}</div>;
}

export function OperaReportProcessor() {
  const [profile, setProfile] = useState(storedProfile);
  const [report, setReport] = useState(null);
  const [result, setResult] = useState(null);
  const [paste, setPaste] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [newCodes, setNewCodes] = useState({ upsell: '', fo: '', fb: '' });
  const fileRef = useRef(null);
  const profileRef = useRef(null);

  useEffect(() => {
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profileForExport(profile))); } catch (e) {}
  }, [profile]);

  const acceptReport = (next) => {
    setReport(next);
    setResult(null);
    const required = next.requiredMissing.length ? ' Map the required columns below.' : '';
    setMessage(`Read ${numeric(next.rowCount)} rows and ${numeric(next.columnCount)} columns locally.${required}`);
  };

  const importFile = async (file) => {
    if (!file) return;
    setBusy(true); setMessage('Reading the report in this browser…'); setResult(null);
    try {
      const next = await readReportFile(file);
      acceptReport(next);
      if (!next.headers.length) setMessage('No table header was found. Try another sheet, or paste the report text below.');
    } catch (e) {
      setMessage('Could not read that file. Try HTML, CSV, TSV, text, Excel, or PDF, or paste the report text.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const analyzePaste = () => {
  const next = parseAndAnalyzeText(paste, 'Pasted report', 'auto');
    acceptReport(next);
    if (!next.rowCount) setMessage('No report rows were found. Paste a header row and at least one data row.');
  };

  const changeColumn = (key, value) => {
    if (!report) return;
    const mapping = { ...report.mapping, [key]: Number(value) };
    const next = analyzeMatrix([report.headers, ...report.rows], report.sourceName, mapping);
    setReport(next); setResult(null); setMessage('Column mapping updated. Process again to refresh the daily totals.');
  };

  const changeProfile = (fn) => { setProfile((old) => normalizeProfile(fn(normalizeProfile(old)))); setResult(null); setMessage('Settings changed. Process the report again to refresh the daily totals.'); };

  const process = () => {
    if (!report) return;
    const next = processReport(report, profile);
    if (next.error) { setResult(null); setMessage(next.error); return; }
    setResult(next);
    const source = next.operaTotalsDays === next.dayCount ? 'Opera arrival totals' : next.operaTotalsDays ? `Opera totals for ${next.operaTotalsDays} day(s), row sums otherwise` : 'unique report rows';
    setMessage(`Processed ${numeric(next.dayCount)} day(s) using ${source}${next.skippedDateRows ? ` · ${numeric(next.skippedDateRows)} row(s) skipped for unreadable dates` : ''}.`);
  };

  const exportExcel = () => {
    if (!result) return;
    const headers = ['Date', 'Arrival Rooms', upsellLabel, 'Arrival Pax', fbWithLabel, fbWithoutLabel, foLabel];
    const rows = [headers, ...result.days.map((day) => [day.date, day.rooms, day.upsellRooms, day.pax, day.fbWith, day.fbWithout, day.foUpsell]),
      ['TOTAL', result.totals.rooms, result.totals.upsellRooms, result.totals.pax, result.totals.fbWith, result.totals.fbWithout, result.totals.foUpsell]];
    const blob = buildXlsx([{ name: 'Arrivals', rows, widths: [16, 16, 16, 14, 16, 18, 16], boldRows: new Set([0, rows.length - 1]) }]);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadBlob(blob, `arrivals_report_${stamp}.xlsx`);
    setMessage('Daily report exported to an Excel file on this device.');
  };

  const saveProfile = () => {
    const blob = new Blob([JSON.stringify(profileForExport(profile), null, 2)], { type: 'application/json' });
    downloadBlob(blob, 'arrivals_profile.json');
    setMessage('Package-code settings exported as arrivals_profile.json. No report rows are included.');
  };

  const loadProfile = async (file) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      setProfile(normalizeProfile(parsed));
      setResult(null);
      setMessage('Package-code profile loaded. Report data was not changed.');
    } catch (e) { setMessage('That profile file is not valid JSON.'); }
    finally { if (profileRef.current) profileRef.current.value = ''; }
  };

  const clearReport = () => {
    setReport(null); setResult(null); setPaste(''); setMessage('Report and results cleared from memory. Your saved profile remains.');
  };

  const statusKeys = report ? Object.keys(report.statusCounts).sort((a, b) => a.localeCompare(b)) : [];
  const packageCategory = (code) => Object.keys(profile.pkgData).find((key) => profile.pkgData[key].includes(code)) || '';
  const countUnit = (key) => profile.counts[key] === 'pax' ? 'pax' : 'rooms';
  const groupLabel = (key, title) => key === 'upsell' ? `Upsell ${countUnit(key)}` : key === 'fo' ? `FO F&B upsell ${countUnit(key)}` : key === 'fb' ? `With F&B package ${countUnit(key)}` : title;
  const totals = result?.totals;
  const upsellLabel = groupLabel('upsell', 'Upsell rooms');
  const upsellBaseLabel = countUnit('upsell');
  const upsellBase = profile.counts.upsell === 'pax' ? totals?.pax : totals?.rooms;
  const fbWithLabel = groupLabel('fb', 'With F&B package');
  const fbWithoutLabel = `Without F&B package ${countUnit('fb')}`;
  const fbBase = profile.counts.fb === 'room' ? totals?.rooms : totals?.pax;
  const foLabel = groupLabel('fo', 'FO F&B upsell');
  const pct = (a, b) => b ? `${Math.round((a / b) * 1000) / 10}%` : '—';

  return <section className="d-card arrp-card" aria-labelledby="arrp-title" aria-busy={busy}>
    <div className="hub-card-top" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
      <h3 id="arrp-title" style={{ margin: 0 }}>OPERA Cloud report processor</h3>
      <span className="hub-tag">Local report · separate from Cloud Scan</span>
    </div>
    <p className="st-m">Import an arrivals report, review its columns and package codes, then build a daily breakdown. The report is processed in this browser; it is not uploaded, saved with your profile, or used to start a Cloud Scan.</p>

    <div className="arrp-step">
      <h4>1. Import a report</h4>
      <div className={`hub-drop arrp-drop${dragOver ? ' is-over' : ''}`} onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={(e) => { e.preventDefault(); setDragOver(false); importFile(e.dataTransfer.files?.[0]); }}>
        <div className="hub-drop-title">Choose or drop an arrivals report</div>
        <div className="hub-meta">HTML, CSV, TSV, TXT, Excel (.xlsx/.xlsm), or PDF. File contents stay in browser memory.</div>
        <label className="file-button arrp-file" aria-disabled={busy}>{busy ? 'Reading…' : 'Choose report'}<input ref={fileRef} type="file" accept=".html,.htm,.csv,.tsv,.txt,.xlsx,.xlsm,.pdf" disabled={busy} onChange={(e) => importFile(e.target.files?.[0])} /></label>
      </div>
      <details className="hub-pastebox">
        <summary>Or paste report text</summary>
        <textarea aria-label="Paste arrivals report text" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Paste a tab-separated, CSV, or HTML report with its header row" style={{ ...inputStyle, minHeight: 120, margin: '8px 0', fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12 }} />
        <div className="st-btns"><button type="button" className="pri" disabled={!paste.trim() || busy} onClick={analyzePaste}>Analyze pasted report</button></div>
      </details>
    </div>

    {message ? <p className="hub-meta" role="status" aria-live="polite">{message}</p> : null}

    {report ? <>
      <div className="arrp-step">
        <div className="hub-card-top" style={{ alignItems: 'baseline', flexWrap: 'wrap' }}><h4>2. Review the report</h4><button type="button" onClick={clearReport}>Clear report</button></div>
        <div className="arrp-summary">
          <span><b>{numeric(report.rowCount)}</b> data rows</span><span><b>{numeric(report.columnCount)}</b> columns</span>
          {report.sourceName ? <span className="arrp-source">{report.sourceName}</span> : null}
          {report.hasOperaTotals ? <span className="hub-tag">Opera totals detected</span> : null}
        </div>
        {report.requiredMissing.length ? <p className="hub-bad">Required columns not detected: {report.requiredMissing.map((k) => COLUMN_DEFS.find((d) => d.key === k)?.label || k).join(', ')}. Use the selectors below.</p> : null}
        <details className="hub-pastebox arrp-details" open>
          <summary>Review column mapping</summary>
          <div className="arrp-mapgrid">
            {COLUMN_DEFS.map((def) => <label key={def.key} className="arrp-mapfield">
              <span>{def.label}{def.required ? ' *' : ''}{report.confidence[def.key] === 'exact' ? ' · auto' : report.confidence[def.key] === 'approximate' ? ' · approx' : ''}</span>
              <select aria-label={`Column for ${def.label}`} value={report.mapping[def.key]} onChange={(e) => changeColumn(def.key, e.target.value)}>
                <option value={-1}>Not mapped</option>
                {report.headers.map((header, i) => <option key={`${i}-${header}`} value={i}>{i + 1}. {header || '(blank header)'}</option>)}
              </select>
            </label>)}
          </div>
          <div className="hub-meta">* Date, status, confirmation number, and at least one pax source are needed. Approximate matches should be checked before processing.</div>
        </details>

        <details className="hub-pastebox arrp-details">
          <summary>Reservation statuses ({statusKeys.length})</summary>
          {statusKeys.length ? <div className="arrp-statuses">{statusKeys.map((status) => {
            const excluded = profile.excludedStatuses.includes(status);
            return <label className="arrp-status" key={status}>
              <input type="checkbox" checked={excluded} onChange={() => changeProfile((p) => ({ ...p, excludedStatuses: excluded ? p.excludedStatuses.filter((x) => x !== status) : [...p.excludedStatuses, status] }))} />
              <span>Exclude {status} <small>({numeric(report.statusCounts[status])})</small></span>
            </label>;
          })}</div> : <p className="hub-meta">Map the reservation-status column to see status counts.</p>}
          <p className="hub-meta">Excluded statuses do not contribute to row-summed arrivals or package counts. When Opera arrival totals are available, those report totals are retained.</p>
        </details>

        <details className="hub-pastebox arrp-details" open>
          <summary>Package-code mapping ({report.productCodes.length} codes detected)</summary>
          {report.mapping.products < 0 ? <p className="hub-meta">Map the Products / packages column to detect codes.</p> : null}
          {report.productCodes.length ? <div className="arrp-codes">{report.productCodes.map(({ code, rows }) => <label className="arrp-code-row" key={code}>
            <span><b>{code}</b><small>{numeric(rows)} row(s)</small></span>
              <select aria-label={`Assign ${code}`} value={packageCategory(code)} onChange={(e) => changeProfile((p) => updatePackage(p, code, e.target.value))}>
              <option value="">Not assigned</option><option value="upsell">{groupLabel('upsell', 'Upsell rooms')}</option><option value="fo">FO F&B upsell</option><option value="fb">With F&B package</option>
            </select>
          </label>)}</div> : null}
          <div className="arrp-groups">
            {GROUPS.map(([key, title]) => <div className="arrp-group" key={key}>
              <div className="hub-card-top"><b>{groupLabel(key, title)}</b><span className="hub-tag">{profile.pkgData[key].length} code(s)</span></div>
              <div className="arrp-chips">{profile.pkgData[key].length ? profile.pkgData[key].map((code) => <span className="hub-tag arrp-chip" key={code}>{code}<button type="button" aria-label={`Remove ${code} from ${groupLabel(key, title)}`} onClick={() => changeProfile((p) => updatePackage(p, code, ''))}>×</button></span>) : <span className="hub-meta">No codes assigned</span>}</div>
              <form className="arrp-add" onSubmit={(e) => { e.preventDefault(); const code = newCodes[key].trim().toUpperCase(); if (!/^[A-Z0-9_-]{2,32}$/.test(code)) return; changeProfile((p) => updatePackage(p, code, key)); setNewCodes((o) => ({ ...o, [key]: '' })); }}>
                <input aria-label={`Add code to ${groupLabel(key, title)}`} value={newCodes[key]} onChange={(e) => setNewCodes((o) => ({ ...o, [key]: e.target.value.toUpperCase() }))} placeholder="Add package code" style={inputStyle} />
                <button type="submit" disabled={!/^[A-Z0-9_-]{2,32}$/.test(newCodes[key].trim())}>Add</button>
              </form>
              <div className="arrp-options">
                <label className="arrp-mapfield"><span>Match</span><select value={profile.modes[key]} onChange={(e) => changeProfile((p) => ({ ...p, modes: { ...p.modes, [key]: e.target.value } }))}>{MODES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
                <label className="arrp-mapfield"><span>Count as</span><select value={profile.counts[key]} onChange={(e) => changeProfile((p) => ({ ...p, counts: { ...p.counts, [key]: e.target.value } }))}>{COUNTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
              </div>
            </div>)}
          </div>
          <p className="hub-meta">Starter codes are editable and may need adjustment for your property's Opera package names. Only counts and day totals appear in results.</p>
        </details>
      </div>

      <div className="arrp-step">
        <h4>3. Process, review, and export</h4>
        <div className="st-btns"><button type="button" className="pri" disabled={!report.rows.length} onClick={process}>Process daily breakdown</button><button type="button" onClick={saveProfile}>Save profile JSON</button><label className="arrp-load-profile">Load profile<input ref={profileRef} type="file" accept=".json,application/json" onChange={(e) => loadProfile(e.target.files?.[0])} /></label></div>
        {result ? <>
          <div className="arrp-metrics">
            <Metric label="Arrival rooms" value={numeric(totals.rooms)} />
            <Metric label="Arrival pax" value={numeric(totals.pax)} />
            <Metric label={upsellLabel} value={numeric(totals.upsellRooms)} detail={pct(totals.upsellRooms, upsellBase) + ' of ' + upsellBaseLabel} />
            <Metric label={foLabel} value={numeric(totals.foUpsell)} />
            <Metric label={fbWithLabel} value={numeric(totals.fbWith)} detail={pct(totals.fbWith, fbBase) + ' of ' + countUnit('fb')} />
            <Metric label={fbWithoutLabel} value={numeric(totals.fbWithout)} />
            <Metric label="Days in report" value={numeric(result.dayCount)} />
          </div>
          <div className="arrp-table-wrap">
            <table className="arrp-table"><caption className="arrp-caption">Daily arrivals summary — aggregate counts only</caption><thead><tr>{['Date', 'Arrival Rooms', upsellLabel, 'Arrival Pax', fbWithLabel, fbWithoutLabel, foLabel].map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
              <tbody>{result.days.map((day) => <tr key={day.date}><td>{day.date}</td><td>{numeric(day.rooms)}</td><td>{numeric(day.upsellRooms)}</td><td>{numeric(day.pax)}</td><td>{numeric(day.fbWith)}</td><td>{numeric(day.fbWithout)}</td><td>{numeric(day.foUpsell)}</td></tr>)}</tbody>
              <tfoot><tr><th scope="row">Total</th><td>{numeric(totals.rooms)}</td><td>{numeric(totals.upsellRooms)}</td><td>{numeric(totals.pax)}</td><td>{numeric(totals.fbWith)}</td><td>{numeric(totals.fbWithout)}</td><td>{numeric(totals.foUpsell)}</td></tr></tfoot>
            </table>
          </div>
          {result.inconsistentOperaDates?.length ? <p className="hub-bad" role="alert">Opera arrival totals differ across rows on {numeric(result.inconsistentOperaDates.length)} day(s). The first complete total pair per day was used; check the source report.</p> : null}
          <div className="st-btns"><button type="button" className="pri" onClick={exportExcel}>Export Excel</button></div>
        </> : <p className="hub-meta">Process the imported report to see daily totals. Results contain aggregate counts only, not guest-level rows.</p>}
      </div>
    </> : <div className="arrp-step"><h4>2–3. Review and process</h4><p className="hub-meta">After import, check the detected columns and codes, then process the daily totals. You can save or load a settings-only profile at any time.</p><div className="st-btns"><button type="button" onClick={saveProfile}>Save profile JSON</button><label className="arrp-load-profile">Load profile<input ref={profileRef} type="file" accept=".json,application/json" onChange={(e) => loadProfile(e.target.files?.[0])} /></label></div></div>}
  </section>;
}
