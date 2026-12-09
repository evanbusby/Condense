// Sanity-checks the extension package. Exits non-zero on any problem.
//   - manifest.json is valid MV3 with only the permissions we intend
//   - every file the manifest references exists
//   - every local <script>/<link>/<img> in the HTML pages exists, with no remote code
//   - every relative ES-module import under src/ resolves
//   - every file injected via scripting.executeScript exists
//
// Run: node scripts/validate-manifest.mjs

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXTRACTION_FILES } from '../src/constants.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const problems = [];
const fail = (msg) => problems.push(msg);
const exists = (p) => existsSync(join(root, p));

const ALLOWED_PERMISSIONS = new Set(['activeTab', 'scripting', 'storage']);
const ALLOWED_HOSTS = new Set([
  'https://generativelanguage.googleapis.com/*',
  'https://api.groq.com/*',
  'http://localhost/*',
  'http://127.0.0.1/*',
]);

let manifest;
try {
  manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
} catch (err) {
  console.error(`manifest.json is not valid JSON: ${err.message}`);
  process.exit(1);
}

// --- shape ---
if (manifest.manifest_version !== 3) fail('manifest_version must be 3');
for (const key of ['name', 'version', 'description']) if (!manifest[key]) fail(`missing "${key}"`);
if (!/^\d+(\.\d+){0,3}$/.test(manifest.version ?? '')) fail('version must be dotted numbers');
if ((manifest.description ?? '').length > 132) fail('description exceeds the 132 character store limit');

for (const p of manifest.permissions ?? []) if (!ALLOWED_PERMISSIONS.has(p)) fail(`unexpected permission: ${p}`);
for (const h of manifest.host_permissions ?? []) if (!ALLOWED_HOSTS.has(h)) fail(`unexpected host permission: ${h}`);
if (manifest.content_security_policy) fail('custom CSP is not expected; keep the default');
if (manifest.background?.service_worker === undefined) fail('missing background.service_worker');
if (!manifest.commands?._execute_action) fail('missing _execute_action command (keyboard shortcut)');

// --- referenced files ---
const referenced = [
  ...Object.values(manifest.icons ?? {}),
  ...Object.values(manifest.action?.default_icon ?? {}),
  manifest.action?.default_popup,
  manifest.background?.service_worker,
  manifest.options_ui?.page,
  ...EXTRACTION_FILES,
].filter(Boolean);
for (const file of new Set(referenced)) if (!exists(file)) fail(`referenced file missing: ${file}`);

// --- HTML pages: local assets exist, no remote code ---
const htmlPages = [manifest.action?.default_popup, manifest.options_ui?.page].filter(Boolean);
for (const page of htmlPages) {
  if (!exists(page)) continue;
  const html = readFileSync(join(root, page), 'utf8');
  for (const [, tag, url] of html.matchAll(/<(script|link|img)\b[^>]*?\b(?:src|href)="([^"]+)"/g)) {
    if (/^(https?:)?\/\//.test(url)) {
      if (tag === 'script') fail(`${page}: remote script ${url}`);
      continue;
    }
    if (!existsSync(join(root, dirname(page), url))) fail(`${page}: missing ${url}`);
  }
  if (/<script(?![^>]*\bsrc=)[^>]*>[^<]/.test(html)) fail(`${page}: inline script (blocked by extension CSP)`);
}

// --- ES module imports ---
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
for (const file of walk(join(root, 'src')).filter((f) => f.endsWith('.js'))) {
  const source = readFileSync(file, 'utf8');
  for (const [, spec] of source.matchAll(/^\s*(?:import|export)\b[^'"\n]*?from\s+['"]([^'"]+)['"]/gm)) {
    if (!spec.startsWith('.')) {
      fail(`${relative(root, file)}: non-relative import "${spec}" (no bundler, so it can't resolve)`);
    } else if (!existsSync(resolve(dirname(file), spec))) {
      fail(`${relative(root, file)}: unresolved import ${spec}`);
    }
  }
  if (/https?:\/\/[^\s'"`]+\.js\b/.test(source)) fail(`${relative(root, file)}: references remote JavaScript`);
}

if (problems.length) {
  console.error(`Manifest validation failed:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(`manifest OK: ${new Set(referenced).size} referenced files, ${htmlPages.length} pages, all imports resolve.`);
