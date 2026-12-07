// Hub 3.1.2 — nationality precedence checks (node, no browser).
// Field precedence in the Guest sheet + Purpose of Stay export:
//   his manual edit > captured from OPERA > Guest Memory > empty,
// and Origin of Travel derives from the (corrected) Nationality.
// Run: node proj/tests/precedence.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(here, '..', 'src');
let pass = 0, fail = 0;
const eq = (name, cond, extra) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra || ''); } };

// ---- functional: Guest Memory re-learns a corrected value ----
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const gmemPath = path.join('/tmp', 'gmem-under-test.mjs');
const esbuild = path.join(here, '..', '..', 'node_modules', '.bin', 'esbuild');
const { execFileSync } = await import('node:child_process');
execFileSync(esbuild, [path.join(srcDir, 'gmem.ts'), '--format=esm', '--outfile=' + gmemPath], { stdio: 'inherit' });
const { gmemRemember, gmemFor } = await import(gmemPath);
gmemRemember('Test Guest', { nat: 'Mongolia' });
eq('memory learns first value', gmemFor('Test Guest')?.nat === 'Mongolia');
gmemRemember('Guest, Test', { nat: 'China' }); // same guest, sheet order — his correction
eq('memory re-learns the corrected nationality', gmemFor('Test Guest')?.nat === 'China', gmemFor('Test Guest')?.nat);
gmemRemember('Test Guest', { nat: '' });
eq('empty edit does not wipe memory', gmemFor('Test Guest')?.nat === 'China');

// ---- functional: Origin derivation follows the corrected nationality ----
const srPath = path.join('/tmp', 'sheetrows-under-test.mjs');
fs.copyFileSync(path.join(srcDir, 'sheetrows.ts'), srPath);
const { originFromNat } = await import(srPath);
eq('origin from captured code CN', originFromNat('CN') === 'China');
eq('origin from captured name China', originFromNat('China') === 'China');
eq('origin from adjective Chinese', originFromNat('Chinese') === 'China');
eq('origin no longer follows the stale memory value', originFromNat('China') !== originFromNat('Mongolia') && originFromNat('Mongolia') === 'Mongolia');

// ---- source shape: the composition order inside opera.tsx ----
const opera = fs.readFileSync(path.join(srcDir, 'opera.tsx'), 'utf8');
// Both final passes (Guest sheet + Purpose export) apply the captured
// profile BEFORE Guest Memory, then derive Origin from the nationality.
eq('captured-before-memory in both sheet builders', (opera.match(/capFill\(row\); memFill\(row\);/g) || []).length === 2);
eq('old memory-first profile order is gone', !opera.includes('memFill(row); if (!row.nat'));
// keepGuest merges reservation captures instead of replacing them, so a
// later partial read cannot wipe a captured nationality.
eq('keepGuest merges captures', opera.includes('guestMem.set(cf, prevG ? { ...prevG, ...keepF } : keepF)'));
// A fresh Guest Profile capture overrides the stored reservation fields.
eq('profile capture overrides stored', opera.includes('if (p.profile.nationality) g.nationality = ') && !opera.includes('p.profile.nationality && !g.nationality'));
// His sheet edits teach Guest Memory (learn-on-edit), nationality included.
eq('sheet nationality edit re-teaches memory', opera.includes("gmemRemember(r.name, { nat: e.target.value })"));
eq('sheet origin edit re-teaches memory', opera.includes("gmemRemember(r.name, { origin: e.target.value })"));

console.log('\nTOTAL: ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
