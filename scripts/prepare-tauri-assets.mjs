import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dependenciesReady } from '../server/bootstrap.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const VENDOR_DIR = path.join(ROOT, 'src-tauri', 'vendor');
const VENDOR_FONTS_DIR = path.join(VENDOR_DIR, 'fonts');
const VENDOR_DIST_DIR = path.join(VENDOR_DIR, 'dist');
const KATEX_FONTS_DIR = path.join(ROOT, 'node_modules', 'katex', 'dist', 'fonts');

const REQUIRED_SOURCES = [
  ['node_modules/pele/dist/pele.js', 'pele.js', 'raw'],
  ['node_modules/marked/lib/marked.esm.js', 'marked.js', 'raw'],
  ['node_modules/dompurify/dist/purify.min.js', 'purify.js', 'umd'],
  ['node_modules/katex/dist/katex.min.js', 'katex.js', 'umd'],
  ['node_modules/katex/dist/katex.min.css', 'katex.css', 'katex-css'],
];

function stripSourceMapComment(source) {
  return source.replace(/\n?\/\/# sourceMappingURL=[^\n]+\s*$/u, '');
}

function wrapUmdAsEsm(source) {
  const clean = stripSourceMapComment(source);
  return `const __module={exports:{}};((module,exports)=>{${clean}}).call(globalThis,__module,__module.exports);export default __module.exports;\n`;
}

function stripLegacyKatexFonts(css) {
  return stripSourceMapComment(css).replace(
    /,url\(fonts\/[^)]+\.(?:woff|ttf)\)\s*format\("(?:woff|truetype)"\)/g,
    '',
  );
}

function ensureProdDeps() {
  const ready =
    dependenciesReady(ROOT) &&
    REQUIRED_SOURCES.every(([src]) => fs.existsSync(path.join(ROOT, src))) &&
    fs.existsSync(KATEX_FONTS_DIR);
  if (ready) return;

  console.log('Installing production frontend dependencies for Tauri...');
  const npmExec = process.env.npm_execpath;
  const result = npmExec
    ? spawnSync(
        process.execPath,
        [npmExec, 'ci', '--omit=dev', '--no-audit', '--no-fund'],
        { cwd: ROOT, stdio: 'inherit' },
      )
    : spawnSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], {
        cwd: ROOT,
        stdio: 'inherit',
        shell: process.platform === 'win32',
      });

  if (result.error || result.status !== 0) {
    throw new Error('Failed to install frontend dependencies with npm ci.');
  }
}

function copyVendorAssets() {
  fs.rmSync(VENDOR_DIR, { recursive: true, force: true });
  fs.mkdirSync(VENDOR_FONTS_DIR, { recursive: true });
  fs.mkdirSync(VENDOR_DIST_DIR, { recursive: true });
  // Tauri serves the UI over the local HTTP server; keep frontendDist minimal so web assets are never double-embedded.
  fs.writeFileSync(path.join(VENDOR_DIST_DIR, 'index.html'), '<!doctype html><html></html>\n');

  for (const [srcRel, destName, mode] of REQUIRED_SOURCES) {
    const src = path.join(ROOT, srcRel);
    const dest = path.join(VENDOR_DIR, destName);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing vendor asset: ${srcRel}`);
    }
    const raw = fs.readFileSync(src, 'utf8');
    const out =
      mode === 'umd'
        ? wrapUmdAsEsm(raw)
        : mode === 'katex-css'
          ? stripLegacyKatexFonts(raw)
          : stripSourceMapComment(raw);
    fs.writeFileSync(dest, out);
  }

  let fontCount = 0;
  for (const entry of fs.readdirSync(KATEX_FONTS_DIR, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (!/\.woff2$/i.test(entry.name)) continue;
    fs.copyFileSync(
      path.join(KATEX_FONTS_DIR, entry.name),
      path.join(VENDOR_FONTS_DIR, entry.name),
    );
    fontCount++;
  }
  if (fontCount === 0) {
    throw new Error('No KaTeX .woff2 font files were found in node_modules/katex/dist/fonts.');
  }
  console.log(`Prepared ${REQUIRED_SOURCES.length} vendor files and ${fontCount} KaTeX .woff2 fonts in src-tauri/vendor.`);
}

ensureProdDeps();
copyVendorAssets();
