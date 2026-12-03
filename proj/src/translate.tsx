// @ts-nocheck
// On-device translation + rewriting via the native ML Kit bridge (app only).
// Nothing leaves the phone: models are downloaded once, then it works offline.
import React, { useEffect, useState } from 'react';
import { Caption, Group } from '@instinct/files';

const ML = (typeof window !== 'undefined' && (window as any).AndroidML) || null;
let seq = 0;
const pending = {};
if (typeof window !== 'undefined') {
  (window as any).__mlcb = (id, json) => {
    const p = pending[id];
    if (p) { delete pending[id]; try { p(JSON.parse(json)); } catch (e) { p({ ok: false, error: 'bad reply' }); } }
  };
}
function ml(action, payload) {
  return new Promise((res) => {
    if (!ML) { res({ ok: false, error: 'app-only' }); return; }
    const id = 'ml' + (++seq);
    pending[id] = res;
    try { ML.call(id, action, JSON.stringify(payload || {})); }
    catch (e) { delete pending[id]; res({ ok: false, error: String(e) }); }
  });
}

const LANGS = [['ar', 'Arabic'], ['en', 'English'], ['ru', 'Russian']];
const lname = (c) => (LANGS.find((l) => l[0] === c) || [c, c])[1];

const STYLES = [['REPHRASE', 'Reword'], ['SHORTEN', 'Shorter'], ['FRIENDLY', 'Friendlier'], ['PROFESSIONAL', 'More formal'], ['ELABORATE', 'Longer']];

export function TranslatePanel() {
  const [from, setFrom] = useState('ar');
  const [to, setTo] = useState('en');
  const [text, setText] = useState('');
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [models, setModels] = useState(null); // null = unknown, [] = none
  const [dl, setDl] = useState(''); // lang currently downloading
  const [rwStatus, setRwStatus] = useState(null); // 0 unavailable 1 downloadable 2 downloading 3 available
  const [rwBusy, setRwBusy] = useState('');

  const refresh = async () => {
    const r = await ml('models', {});
    if (r.ok) setModels(r.models || []);
    const s = await ml('rewriteStatus', {});
    if (s.ok) setRwStatus(s.status);
  };
  useEffect(() => { if (ML) refresh(); }, []);

  if (!ML) {
    return <Group label="Translate">
      <p className="tr-note">Translation runs inside the شغلي app on your phone. It is free, works offline after a one-time model download, and nothing is sent anywhere. This web page cannot run it.</p>
    </Group>;
  }

  const need = [from, to].filter((l) => models && !models.includes(l));

  const download = async (lang) => {
    setDl(lang); setNote(`Downloading the ${lname(lang)} model (about 30 MB, once only). Keep the app open…`);
    const r = await ml('download', { lang });
    setDl('');
    if (r.ok) { setNote(`${lname(lang)} is ready.`); refresh(); }
    else setNote(`Download did not finish (${r.error || 'unknown'}). Check the internet and try again.`);
  };

  const translate = async () => {
    if (!text.trim()) return;
    setBusy(true); setNote(''); setOut('');
    const r = await ml('translate', { from, to, text });
    setBusy(false);
    if (r.ok) setOut(r.text);
    else if (r.needDownload) { setNote(`The ${lname(r.lang || to)} model is not downloaded yet.`); refresh(); }
    else setNote(`Could not translate: ${r.error || 'unknown error'}`);
  };

  const rewrite = async (style) => {
    if (!text.trim()) return;
    setRwBusy(style); setOut(''); setNote('');
    const r = await ml('rewrite', { text, style });
    setRwBusy('');
    if (r.ok) setOut((r.suggestions || []).join('\n'));
    else if (r.status === 1) setNote('Rewriting needs a one-time model download. Use the button below, then try again.');
    else if (r.status === 0) setNote('NO_REWRITE');
    else setNote(`Could not rewrite: ${r.error || 'unknown error'}`);
  };

  const roundTrip = async () => {
    if (!text.trim()) return;
    setRwBusy('RT'); setOut('');
    const mid = from === 'en' ? 'ar' : 'en';
    const r1 = await ml('translate', { from, to: mid, text });
    if (!r1.ok) { setRwBusy(''); setNote(r1.needDownload ? `Download the ${lname(mid)} model first.` : 'First step failed.'); return; }
    const r2 = await ml('translate', { from: mid, to: from, text: r1.text });
    setRwBusy('');
    if (r2.ok) { setOut(r2.text); setNote('Reworded by translating there and back. Meaning can shift, so read it before using.'); }
    else setNote('Second step failed.');
  };

  const swap = () => { setFrom(to); setTo(from); setOut(''); };

  return <Group label="Translate">
    <div className="tr-box">
      <div className="tr-langs">
        <select value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From language">{LANGS.map((l) => <option key={l[0]} value={l[0]}>{l[1]}</option>)}</select>
        <button type="button" className="tr-swap" onClick={swap} aria-label="Swap languages">⇄</button>
        <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="To language">{LANGS.map((l) => <option key={l[0]} value={l[0]}>{l[1]}</option>)}</select>
      </div>
      <textarea className="tr-in" rows={4} placeholder="Type or paste text…" value={text} onChange={(e) => setText(e.target.value)} dir="auto" />
      <div className="tr-actions">
        <button type="button" className="file-button" data-variant="primary" onClick={translate} disabled={busy}>{busy ? 'Translating…' : 'Translate'}</button>
        {out ? <button type="button" className="file-button" onClick={() => { navigator.clipboard && navigator.clipboard.writeText(out); setNote('Copied.'); }}>Copy</button> : null}
      </div>
      {models && need.length > 0 && <div className="tr-models">
        <span>Missing for offline use: {need.map(lname).join(', ')}.</span>
        {need.map((l) => <button key={l} type="button" className="file-button" data-compact="true" disabled={!!dl} onClick={() => download(l)}>{dl === l ? 'Downloading…' : `Download ${lname(l)}`}</button>)}
      </div>}
      {models && models.length === 0 && <Caption>First use needs a one-time download per language (about 30 MB each). After that it works with no internet.</Caption>}
      {out ? <div className="tr-out" dir="auto">{out}</div> : null}
      {note && note !== 'NO_REWRITE' ? <p className="tr-note">{note}</p> : null}
    </div>

    <div className="tr-box">
      <div className="tr-h">Reword / paraphrase</div>
      <Caption>Uses the same text above. Runs on the phone, nothing is sent.</Caption>
      {rwStatus === 3 && <div className="tr-actions">{STYLES.map((s) => <button key={s[0]} type="button" className="file-button" data-compact="true" disabled={!!rwBusy} onClick={() => rewrite(s[0])}>{rwBusy === s[0] ? 'Working…' : s[1]}</button>)}</div>}
      {rwStatus === 1 && <div className="tr-actions"><button type="button" className="file-button" disabled={!!rwBusy} onClick={async () => { setRwBusy('dl'); setNote('Downloading the rewriting model…'); const r = await ml('rewriteDownload', {}); setRwBusy(''); if (r.ok) { setNote('Rewriting is ready.'); setRwStatus(3); } else setNote('Download failed: ' + (r.error || 'unknown')); }}>{rwBusy === 'dl' ? 'Downloading…' : 'Download rewriting model'}</button></div>}
      {rwStatus === 2 && <Caption>The rewriting model is downloading. Try again in a little while.</Caption>}
      {rwStatus === 0 && <div>
        <p className="tr-note">Instant on-device rewriting (Gemini Nano) is not available on this phone. Google's list covers Galaxy S25 / Pixel 9 and newer.</p>
        <div className="tr-actions"><button type="button" className="file-button" data-compact="true" disabled={!!rwBusy} onClick={roundTrip}>{rwBusy === 'RT' ? 'Working…' : 'Reword anyway (experimental)'}</button></div>
        <Caption>Experimental: rewords by translating to the other language and back, fully on the phone. It changes wording, and sometimes meaning — check before using.</Caption>
      </div>}
      {rwStatus === null && <Caption>Checking rewriting support…</Caption>}
    </div>
  </Group>;
}
