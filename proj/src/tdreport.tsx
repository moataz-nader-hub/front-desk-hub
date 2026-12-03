// @ts-nocheck
import React, { useState } from 'react';
import { Callout, Caption, CopyButton } from '@instinct/files';
import { nameRows, buildTd } from './diff';
import { annotateMoves } from './journal';
import { FileButton } from '@instinct/files';

const GRADE = { 'Close match': 'spelling', 'Partial': 'partly different', 'No match': 'different name' };

export function tdProblems(td) {
  if (!td) return [];
  const out = [];
  for (const e of td.rooms) {
    const has = (id) => e.issues.find((i) => i.id === id);
    const fee = has('fee');
    if (fee) out.push({ room: e.room, type: 'Fee differs', detail: fee.text.replace(/, OPERA code .*/, '') });
    if (has('onlyPortal')) out.push({ room: e.room, type: 'Only in portal', detail: e.moved ? `Guest moved. OPERA has it under room ${e.moved}.` : 'Not in OPERA.' });
    if (has('onlyOpera')) out.push({ room: e.room, type: 'Only in OPERA', detail: e.moved ? `Guest moved from room ${e.moved}. Portal has it there.` : (e.accountLike ? 'Account code, not in portal.' : 'Not in portal.') });
    if (has('name')) {
      nameRows(e).filter((r) => r.portal && r.opera && r.status !== 'Match' && r.status !== 'Account row').forEach((r) => out.push({ room: e.room, type: 'Name differs', detail: `Portal: ${r.portal}. OPERA: ${r.opera}. (${GRADE[r.status] || r.status})` }));
    }
  }
  return out;
}

const demo = () => annotateMoves(buildTd(
  [{ room: '101', name: 'Doe Jane', fee: 10 }, { room: '102', name: 'Roe Samuel', fee: 20 }, { room: '103', name: 'Poe Alex', fee: 10 }, { room: '104', name: 'Lee Kim', fee: 10 }, { room: '105', name: 'Kay Omar', fee: 10 }],
  [{ room: '101', name: 'Doe Jane', fee: 10 }, { room: '102', name: 'Roe Samual', fee: 20 }, { room: '103', name: 'Moe Dana', fee: 20 }, { room: '9023', name: 'Lee Kim', fee: 10 }, { room: '106', name: 'Ray Tom', fee: 10 }], { printed: {} }), [{ from: '104', to: '9023' }]);

export function TdReport({ td }) {
  const [fake, setFake] = useState(false);
  if (fake) td = demo();
  if (!td) return <div><Callout title="No TD files loaded" tone="note">Drop the portal Excel and the OPERA Journal PDF above. This page lists only the rooms with a problem.</Callout><FileButton variant="secondary" compact onClick={() => setFake(true)}>Show fake demo</FileButton></div>;
  const rows = tdProblems(td);
  const rooms = new Set(rows.map((r) => r.room)).size;
  const text = rows.map((r) => `${r.room} | ${r.type} | ${r.detail}`).join('\n');
  return <div>
    {fake && <Caption>Fake demo data. Reload to clear.</Caption>}
    <Paragraph0 n={rooms} rows={rows.length} />
    {!rows.length ? <Callout title="No problems" tone="note">Every room matches on fee and name.</Callout> :
      <div className="hub-td">{rows.map((r, i) => <div className="hub-td-row" key={i}><b>{r.room}</b><span className="hub-td-type">{r.type}</span><span>{r.detail}</span></div>)}</div>}
    {rows.length > 0 && <div className="hub-actions"><CopyButton text={text} label="Copy list" variant="secondary" compact /></div>}
  </div>;
}
const Paragraph0 = ({ n, rows }) => <Caption>{n} {n === 1 ? 'room' : 'rooms'} with a problem{rows !== n ? `, ${rows} lines` : ''}.</Caption>;
