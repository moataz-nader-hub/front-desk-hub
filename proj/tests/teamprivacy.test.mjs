// Hub 3.1.7 — team Departures board privacy (Phase 7), node, no browser.
// The shared board must never write a guest name or a raw confirmation
// number to Firestore: rows carry room/time/status + a hashed key, ticks
// key by the same hash, and old day docs are cleaned on read.
// Run: node proj/tests/teamprivacy.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(here, '..', 'src');
let pass = 0, fail = 0;
const eq = (name, cond, extra) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra || ''); } };

const teamSrc = fs.readFileSync(path.join(srcDir, 'team.ts'), 'utf8');
function extract(name) {
  const i = teamSrc.indexOf('export function ' + name + '(');
  if (i < 0) throw new Error('not found: ' + name);
  let p = teamSrc.indexOf('(', i), pd = 0, k = p;
  for (; k < teamSrc.length; k++) { if (teamSrc[k] === '(') pd++; else if (teamSrc[k] === ')') { pd--; if (!pd) break; } }
  let j = teamSrc.indexOf('{', k), depth = 0;
  for (k = j; k < teamSrc.length; k++) { if (teamSrc[k] === '{') depth++; else if (teamSrc[k] === '}') { depth--; if (!depth) break; } }
  return teamSrc.slice(i, k + 1);
}
const tmpTs = path.join('/tmp', 'teamprivacy-under-test.ts');
const tmpMjs = path.join('/tmp', 'teamprivacy-under-test.mjs');
fs.writeFileSync(tmpTs, ['teamHash', 'depRowKey', 'sanitizeDepRow', 'sanitizeDeps', 'cleanDepRow', 'extTickKey', 'normalizeTickKey', 'cleanTickId', 'cleanActivityText'].map(extract).join('\n') + '\n');
const esbuild = path.join(here, '..', '..', 'node_modules', '.bin', 'esbuild');
execFileSync(esbuild, [tmpTs, '--format=esm', '--outfile=' + tmpMjs], { stdio: 'inherit' });
const { depRowKey, sanitizeDeps, cleanDepRow, extTickKey, normalizeTickKey, cleanTickId, cleanActivityText } = await import(tmpMjs);

// Placeholder data only.
const row = { room: '0210', conf: '123456', name: 'Placeholder Guest', depTime: '11:00', status: 'Due Out' };
const payload = sanitizeDeps([row]);
const wire = JSON.stringify(payload);
eq('write payload has no guest name', !wire.includes('Placeholder'));
eq('write payload has no raw confirmation', !wire.includes('123456'));
eq('write payload keeps room/time/status', payload[0].room === '0210' && payload[0].depTime === '11:00' && payload[0].status === 'Due Out');
eq('row key is hashed, not the conf', /^210\|h[0-9a-z]+$/.test(payload[0].key), payload[0].key);

// Tick keying stable across devices: same row parsed on two devices
// (leading zero or not) produces the same key; a different conf differs.
eq('same row, two devices -> same tick key', depRowKey({ room: '0210', conf: '123456' }) === depRowKey({ room: '210', conf: '123456' }));
eq('different conf, same room -> different key', depRowKey({ room: '0210', conf: '123456' }) !== depRowKey({ room: '0210', conf: '654321' }));
eq('no conf (report rows) -> room-based key, still stable', depRowKey({ room: '0512', conf: '' }) === '512|r512' && depRowKey({ room: '512' }) === '512|r512');

// Old Firestore docs: name/conf stripped on read, key survives as hash.
const cleaned = cleanDepRow({ room: '0210', conf: '123456', name: 'Placeholder Guest', depTime: '11:00', status: 'Checked Out' });
eq('old doc read: name and conf gone', !('name' in cleaned) && !('conf' in cleaned) && !JSON.stringify(cleaned).includes('123456'));
eq('old doc read: key matches the new key for that row', cleaned.key === depRowKey(row));
const cleanedNew = cleanDepRow(payload[0]);
eq('new doc read: key preserved as stored', cleanedNew.key === payload[0].key);

// Sibling boards: extension ticks and activity text.
eq('extension tick key hashed', /^512\|h[0-9a-z]+$/.test(extTickKey('512|9003')) && !extTickKey('512|9003').includes('9003'));
eq('extension tick key stable', extTickKey('0512|9003') === extTickKey('512|9003'));
eq('normalizeTickKey hashes a raw conf defensively', normalizeTickKey('dep', '210|123456') === depRowKey(row));
eq('normalizeTickKey leaves hashed keys alone', normalizeTickKey('dep', payload[0].key) === payload[0].key);
eq('old tick doc id cleans to the new id', cleanTickId('dep|210|123456') === 'dep|' + depRowKey(row));
eq('old activity text loses the raw conf', cleanActivityText('Sara ticked a departure (210 · 123456) as out') === 'Sara ticked a departure (room 210) as out');

// Source shape: the write path sanitizes, the UI never renders a stored name.
eq('teamSetDeps sanitizes before writing', /teamSetDeps\(rowsIn[^)]*\)[^}]*sanitizeDeps\(rowsIn\)/s.test(teamSrc));
const viewSrc = fs.readFileSync(path.join(srcDir, 'teamview.tsx'), 'utf8');
eq('board renders names only from the local map', viewSrc.includes('depNames[depKey(r)]') && !viewSrc.includes('r.name ?'));
eq('tick key in the view comes from the hashed row key', viewSrc.includes('const depKey = (r: any) => r.key || depRowKey(r);'));

console.log(`\nteamprivacy: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
