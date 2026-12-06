// Standalone build of the Hub for GitHub Pages. Run: node tools/build.mjs  (needs esbuild)
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, rmSync, cpSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { bundleSite } from './bundle.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', 'proj'); const out = path.join(here, '..', 'docs');
const require = createRequire(import.meta.url);
const esbuild = require('esbuild');
const kit = path.join(here, 'kit.js');
const names = Object.keys((await import(pathToFileURL(kit).href)).Files);
const kitModules = { react: 'React', 'react/jsx-runtime': 'ReactJsxRuntime', 'react/jsx-dev-runtime': 'ReactJsxRuntime', 'react-dom': 'ReactDom', 'react-dom/client': 'ReactDomClient', 'react-router-dom': 'ReactRouterDom', 'react-router': 'ReactRouterDom', '@instinct/files': 'Files' };
const plugin = { name: 'page-kit', setup(build) {
  build.onResolve({ filter: /.*/ }, (a) => (kitModules[a.path] ? { path: a.path, namespace: 'page-kit' } : undefined));
  build.onLoad({ filter: /.*/, namespace: 'page-kit' }, (a) => ({ contents: a.path === '@instinct/files' ? `export const { ${names.join(', ')} } = require(${JSON.stringify(kit)}).Files;` : `module.exports = require(${JSON.stringify(kit)}).${kitModules[a.path]};`, loader: 'js', resolveDir: here }));
} };
const site = await bundleSite({ esbuild, root, kit: { names, plugin, allowed: (f) => f === kit || f.includes('/node_modules/') }, nodePaths: [path.join(here, '..', 'node_modules')] });
if (!site.files) { console.error(site.diagnostics.join('\n')); process.exit(1); }
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const kitCss = readFileSync(path.join(here, 'kit.css'), 'utf8').replace(/url\("?\.\/([^")]+)"?\)/g, 'url("kit/$1")');
site.files['main.css'] = `${kitCss}\n${new TextDecoder().decode(site.files['main.css'])}`;
for (const [n, c] of Object.entries(site.files)) { if (n === 'index.html') continue; mkdirSync(path.dirname(path.join(out, n)), { recursive: true }); writeFileSync(path.join(out, n), c); }
mkdirSync(path.join(out, 'kit'), { recursive: true });
for (const f of readdirSync(here).filter((f) => f.endsWith('.woff2'))) copyFileSync(path.join(here, f), path.join(out, 'kit', f));
copyFileSync(path.join(here, 'host.js'), path.join(out, 'host.js'));
// Single source of truth for the displayed app version: package.json "version".
// No build-timestamp suffix: every surface (footer, Settings, auth screen) shows
// exactly this version, so two different version strings can never appear again.
const VERSION = JSON.parse(readFileSync(path.join(here, '..', 'package.json'), 'utf8')).version;
for (const f of readdirSync(path.join(here, 'static'))) {
  let c = readFileSync(path.join(here, 'static', f));
  if (f === 'sw.js') c = c.toString().replace('__VERSION__', VERSION);
  writeFileSync(path.join(out, f), c);
}
writeFileSync(path.join(out, '.nojekyll'), '');
writeFileSync(path.join(out, 'index.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Front Desk Hub</title><meta name="theme-color" content="#0b0f17"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Shoghli"><link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon-192.png"><link rel="apple-touch-icon" href="apple-touch-icon.png"><link rel="stylesheet" href="main.css?v=${VERSION}"><script>window.__HUB_VERSION__=${JSON.stringify(VERSION)}</script></head><body><div id="root"></div><script src="host.js?v=${VERSION}"></script><script type="module" src="main.js?v=${VERSION}"></script></body></html>`);
console.log(Object.keys(site.files), site.diagnostics);
await esbuild.stop?.();
copyFileSync(path.join(here, '..', 'static', 'opera-to-hub-extension.zip'), path.join(out, 'opera-to-hub-extension.zip'));
cpSync(path.join(here, '..', 'static', 'ocr'), path.join(out, 'ocr'), { recursive: true });
