import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { PALETTE_KEYS, applyPalette, darkenHex, namespaceSvgIds, resolveTokens } from '../scripts/lib/palettes.mjs';
import { PRESETS, getPreset } from '../scripts/lib/presets.mjs';
import { lintSvg } from '../scripts/lib/lint-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GALLERY_DIR = path.join(ROOT, 'gallery');

test('all gallery SVGs pass structural lint with zero errors', () => {
  const files = fs.readdirSync(GALLERY_DIR).filter((f) => f.endsWith('.svg')).sort();
  assert.equal(files.length, 6);

  for (const file of files) {
    const src = fs.readFileSync(path.join(GALLERY_DIR, file), 'utf8');
    const res = lintSvg(src, file);
    assert.equal(res.pass, true, `${file} failed lint: ${res.issues.join('; ')}`);
    assert.equal(res.issues.length, 0);
  }
});

test('gallery SVG IDs do not collide across files when inlined together', () => {
  const files = fs.readdirSync(GALLERY_DIR).filter((f) => f.endsWith('.svg'));
  const seen = new Map();
  for (const file of files) {
    const src = fs.readFileSync(path.join(GALLERY_DIR, file), 'utf8');
    for (const m of src.matchAll(/\bid="([^"]+)"/g)) {
      const id = m[1];
      assert.equal(seen.has(id), false, `Duplicate ID "${id}" shared by ${seen.get(id)} and ${file}`);
      seen.set(id, file);
    }
  }
});

test('applyPalette updates fallbacks, bakes flat HEX, and strips grain cleanly', () => {
  const sample = fs.readFileSync(path.join(GALLERY_DIR, '01-skyline-bridge.svg'), 'utf8');

  // Fallback swap keeps CSS variables live
  const themed = applyPalette(sample, 'deep-teal', { bake: false });
  assert.match(themed, /var\(--art-bg,\s*#3A8277\)/);
  assert.equal(lintSvg(themed, 'themed.svg').pass, true);

  // Baked mode removes CSS variables and @supports color-mix block
  const baked = applyPalette(sample, 'deep-teal', { bake: true, stripGrain: true });
  assert.doesNotMatch(baked, /var\(--art-/);
  assert.doesNotMatch(baked, /color-mix/);
  assert.doesNotMatch(baked, /feTurbulence/);
  assert.match(baked, /#3A8277/);
  assert.equal(lintSvg(baked, 'baked.svg').pass, true);
});

test('namespaceSvgIds rewrites all id, url(#id), and href="#id" consistently', () => {
  const sample = fs.readFileSync(path.join(GALLERY_DIR, '01-skyline-bridge.svg'), 'utf8');
  const namespaced = namespaceSvgIds(sample, 'hero2');
  assert.match(namespaced, /id="hero2-water-clip"/);
  assert.match(namespaced, /url\(#hero2-water-clip\)/);
  assert.match(namespaced, /href="#hero2-city"/);
  assert.equal(lintSvg(namespaced, 'ns.svg').pass, true);
});

test('resolveTokens auto-derives shade colors from custom base tokens', () => {
  const tokens = resolveTokens({
    '--art-bg': '#F0ECE6',
    '--art-light': '#FAF7F2',
    '--art-1': '#E08090',
  });
  assert.equal(tokens['--art-1-shade'], darkenHex('#E08090', 0.15));
  assert.equal(PALETTE_KEYS.length, 4);
});

test('lintSvg catches missing viewBox, disallowed stroke, bare CSS vars, and print-unsafe grain', () => {
  const broken = `<svg xmlns="http://www.w3.org/2000/svg">
    <defs><filter id="grain"><feTurbulence baseFrequency="0.8"/></filter></defs>
    <rect fill="var(--art-1)" stroke="#000000" filter="url(#missing)"/>
    <text>bad</text>
  </svg>`;
  const res = lintSvg(broken, 'broken.svg');
  assert.equal(res.pass, false);
  assert.ok(res.issues.some((i) => i.includes('viewBox')));
  assert.ok(res.issues.some((i) => i.includes('<text>')));
  assert.ok(res.issues.some((i) => i.includes('Disallowed stroke')));
  assert.ok(res.issues.some((i) => i.includes('missing a fallback')));
  assert.ok(res.issues.some((i) => i.includes('Undefined url(#missing)')));
  assert.ok(res.issues.some((i) => i.includes('@media print')));
});

test('presets return expected dimensions', () => {
  assert.equal(Object.keys(PRESETS).length, 4);
  assert.equal(getPreset('16:9').viewBox, '0 0 1280 720');
  assert.equal(getPreset('ogp').viewBox, '0 0 1200 630');
  assert.equal(getPreset('banner').viewBox, '0 0 1280 400');
  assert.equal(getPreset('square').viewBox, '0 0 800 800');
});

test('CLI lint-svg.mjs passes on all gallery SVGs', () => {
  const files = fs.readdirSync(GALLERY_DIR).filter((f) => f.endsWith('.svg')).map((f) => path.join(GALLERY_DIR, f));
  const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts/lint-svg.mjs'), ...files], { encoding: 'utf8' });
  assert.match(out, /\[PASS\] 01-skyline-bridge\.svg/);
  assert.match(out, /\[PASS\] 06-golden-gate\.svg/);
});
