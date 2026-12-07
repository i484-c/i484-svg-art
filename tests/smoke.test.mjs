import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { I484_UI_PIGMENTS, PALETTES, PALETTE_KEYS, STANDARD_PALETTE_KEYS, applyPalette, darkenHex, derivePaletteFromSeed, extractShadeRatios, hexToOklabL, loadPaletteSpec, mixOklch, namespaceSvgIds, renderPalettesTable, resolveTokens } from '../skills/i484-svg-art/scripts/lib/palettes.mjs';
import { PRESETS, getPreset } from '../skills/i484-svg-art/scripts/lib/presets.mjs';
import { lintSvg } from '../skills/i484-svg-art/scripts/lib/lint-core.mjs';
import { cropSvg } from '../skills/i484-svg-art/scripts/crop-svg.mjs';
import { parseViewBox, parseViewBoxArg, stripGrainFromSvg, updateRootSvgAttrs, writeDataUrlPng } from '../skills/i484-svg-art/scripts/lib/svg-utils.mjs';
import { separateInks } from '../skills/i484-svg-art/scripts/separate-inks.mjs';
import { applyAmbientState } from '../skills/i484-svg-art/assets/ambient-adapter.mjs';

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
  const sample = fs.readFileSync(path.join(GALLERY_DIR, '01-colosseum.svg'), 'utf8');

  // Fallback swap keeps CSS variables live
  const themed = applyPalette(sample, 'deep-teal', { bake: false });
  assert.match(themed, /var\(--art-bg,\s*#3A8277\)/);
  assert.equal(lintSvg(themed, 'themed.svg').pass, true);

  // Baked mode removes CSS variables, @supports color-mix, grain CSS, and empty <style>
  const baked = applyPalette(sample, 'deep-teal', { bake: true, stripGrain: true });
  assert.doesNotMatch(baked, /var\(--art-/);
  assert.doesNotMatch(baked, /color-mix/);
  assert.doesNotMatch(baked, /feTurbulence/);
  assert.doesNotMatch(baked, /\.art-grain/);
  assert.doesNotMatch(baked, /<style>/);
  assert.match(baked, /#3A8277/);
  assert.equal(lintSvg(baked, 'baked.svg').pass, true);
});

test('namespaceSvgIds rewrites IDs and .{ns}-root safely without colliding unprefixed hyphenated IDs', () => {
  const sample = fs.readFileSync(path.join(GALLERY_DIR, '02-miyajima-torii.svg'), 'utf8');
  const namespaced = namespaceSvgIds(sample, 'hero2');
  assert.match(namespaced, /id="hero2-sea-clip"/);
  assert.match(namespaced, /url\(#hero2-sea-clip\)/);
  assert.match(namespaced, /href="#hero2-torii-group"/);
  assert.match(namespaced, /class="hero2-root"/);
  assert.match(namespaced, /\.hero2-root\b/);
  assert.doesNotMatch(namespaced, /\.miya-root\b/);
  assert.equal(lintSvg(namespaced, 'ns.svg').pass, true);

  // Unprefixed hyphenated IDs must not collide into the same target
  const unprefixed = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <defs><clipPath id="water-clip"/><clipPath id="arch-clip"/></defs>
    <g clip-path="url(#water-clip)"><rect clip-path="url(#arch-clip)"/></g>
  </svg>`;
  const renamed = namespaceSvgIds(unprefixed, 'p1');
  assert.match(renamed, /id="p1-water-clip"/);
  assert.match(renamed, /id="p1-arch-clip"/);
});

test('resolveTokens auto-derives shade colors from custom base tokens', () => {
  const tokens = resolveTokens({
    '--art-bg': '#F0ECE6',
    '--art-light': '#FAF7F2',
    '--art-1': '#E08090',
  });
  assert.equal(tokens['--art-1-shade'], darkenHex('#E08090', 0.15));
  assert.equal(STANDARD_PALETTE_KEYS.length, 4);
  assert.equal(PALETTE_KEYS.length, 7);
  assert.equal(resolveTokens('risograph')['--art-2-shade'], mixOklch('#E65245', '#050D26', 0.17));
});

test('lintSvg catches v2 hard errors (raw HEX, inverted use mask, generic root class, thick stroke, zero shade)', () => {
  const broken = `<svg xmlns="http://www.w3.org/2000/svg">
    <defs><filter id="grain"><feTurbulence baseFrequency="0.8"/></filter><mask id="m1"/></defs>
    <g class="art-root">
      <rect fill="var(--art-1)" stroke="#000000" stroke-width="5" filter="url(#missing)"/>
      <rect fill="#FF0000"/>
      <use href="#missing2" mask="url(#m1)" transform="translate(0, 100) scale(1, -0.5)"/>
      <text>bad</text>
    </g>
  </svg>`;
  const res = lintSvg(broken, 'broken.svg');
  assert.equal(res.pass, false);
  assert.ok(res.issues.some((i) => i.includes('viewBox')));
  assert.ok(res.issues.some((i) => i.includes('<text>')));
  assert.ok(res.issues.some((i) => i.includes('Disallowed stroke color')));
  assert.ok(res.issues.some((i) => i.includes('stroke-width')));
  assert.ok(res.issues.some((i) => i.includes('missing a fallback')));
  assert.ok(res.issues.some((i) => i.includes('zero -shade')));
  assert.ok(res.issues.some((i) => i.includes('Raw HEX fill="#FF0000"')));
  assert.ok(res.issues.some((i) => i.includes('Generic root class "art-root"')));
  assert.ok(res.issues.some((i) => i.includes('Direct mask="url(#...)" on inverted <use')));
  assert.ok(res.issues.some((i) => i.includes('Undefined url(#missing)')));
  assert.ok(res.issues.some((i) => i.includes('@media print')));
});

test('SSOT sync: palettes.md and token-contract.md match palettes.mjs and presets.mjs', () => {
  const palettesMd = fs.readFileSync(path.join(ROOT, 'skills/i484-svg-art/references/palettes.md'), 'utf8');
  assert.ok(palettesMd.includes(renderPalettesTable()), 'palettes.md table is out of sync with renderPalettesTable()');

  const tokenMd = fs.readFileSync(path.join(ROOT, 'skills/i484-svg-art/references/token-contract.md'), 'utf8');
  for (const preset of Object.values(PRESETS)) {
    assert.ok(tokenMd.includes(preset.viewBox), `token-contract.md missing preset viewBox "${preset.viewBox}"`);
  }
});

test('nested -shade fallback and per-artwork shade ratio extraction work with applyPalette', () => {
  const sample = fs.readFileSync(path.join(GALLERY_DIR, '01-colosseum.svg'), 'utf8');
  const ratios = extractShadeRatios(sample);
  assert.equal(ratios['--art-2'], 0.17);

  const baked = applyPalette(sample, 'warm-ivory', { bake: true });
  assert.doesNotMatch(baked, /var\(--/);
  assert.ok(baked.includes(darkenHex('#DA684E', 0.17)), 'baked SVG should use extracted 17% shade ratio');

  // Non-baked palette switch must preserve nested var(--art-N-shade, var(--_art-N-shade, #HEX)) without dangling "))"
  const themed = applyPalette(sample, 'deep-teal', { bake: false });
  assert.ok(themed.includes('var(--art-2-shade, var(--_art-2-shade, #'), 'nested shade var must be preserved when bake=false');
  assert.doesNotMatch(themed, /var\(--art-[a-z0-9-]+,\s*#[0-9a-fA-F]{6}\)\)/, 'must not leave dangling closing parenthesis');

  // Legacy shade pattern triggers lint warning
  const legacy = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><style>@supports (color: color-mix(in oklch, red, black)) { .x-root { --art-1-shade: color-mix(in oklch, var(--art-1, #E99DB4), black 15%); } }</style></defs><g class="x-root"><rect fill="var(--art-1-shade, #C17F93)"/></g></svg>`;
  const legacyRes = lintSvg(legacy, 'legacy.svg');
  assert.equal(legacyRes.pass, true);
  assert.ok(legacyRes.warnings.some((w) => w.includes('Legacy -shade')));
});

test('Phase 4: lintSvg catches style stroke, security/external refs, disallowed elements, and non-preset viewBox', () => {
  const base = (inner, vb = '0 0 1280 720') =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" role="img" aria-label="test"><defs><style>@supports (color: color-mix(in oklch, red, black)) { .x-root { --_art-1-shade: color-mix(in oklch, var(--art-1, #E99DB4), black 15%); } }</style></defs><g class="x-root"><rect width="100" height="100" fill="var(--art-1, #E99DB4)"/><rect width="100" height="100" fill="var(--art-1-shade, var(--_art-1-shade, #C17F93))"/>${inner}</g></svg>`;

  assert.equal(lintSvg(base('<rect style="stroke:#000;fill:var(--art-1,#E99DB4)"/>')).pass, false);
  assert.equal(lintSvg(base('<style>.bad { stroke: #111; }</style>')).pass, false);
  assert.equal(lintSvg(base('<use href="https://example.com/a.svg#x"/>')).pass, false);
  assert.equal(lintSvg(base('<image href="a.png" width="10" height="10"/>')).pass, false);
  assert.equal(lintSvg(base('<foreignObject width="10" height="10"/>')).pass, false);
  assert.equal(lintSvg(base('<rect onclick="alert(1)" fill="var(--art-1,#E99DB4)"/>')).pass, false);
  assert.equal(lintSvg(base('<style>@import url("https://example.com/x.css");</style>')).pass, false);
  assert.equal(lintSvg(base('<animate attributeName="x"/>')).pass, false);

  const customVb = lintSvg(base('', '0 0 500 500'), 'custom.svg');
  assert.equal(customVb.pass, true);
  assert.ok(customVb.warnings.some((w) => w.includes('Non-preset viewBox')));
  const customVbAllowed = lintSvg(base('', '0 0 500 500'), 'custom.svg', { allowCustomViewBox: true });
  assert.equal(customVbAllowed.warnings.some((w) => w.includes('Non-preset viewBox')), false);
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
  const out = execFileSync(process.execPath, [path.join(ROOT, 'skills/i484-svg-art/scripts/lint-svg.mjs'), ...files], { encoding: 'utf8' });
  assert.match(out, /\[PASS\] 01-colosseum\.svg/);
  assert.match(out, /\[PASS\] 05-neuschwanstein\.svg/);
});

test('portable skill folder executes lint-svg and bake-svg outside repository', () => {
  const tmpDir = fs.mkdtempSync('/tmp/i484-svg-art-portable-');
  try {
    const copiedSkill = path.join(tmpDir, 'i484-svg-art');
    fs.cpSync(path.join(ROOT, 'skills/i484-svg-art'), copiedSkill, { recursive: true });
    const sampleSvg = path.join(GALLERY_DIR, '03-matterhorn-lake.svg');
    const bakedOut = path.join(tmpDir, 'out.svg');

    const lintOut = execFileSync(
      process.execPath,
      [path.join(copiedSkill, 'scripts/lint-svg.mjs'), sampleSvg],
      { cwd: tmpDir, encoding: 'utf8' },
    );
    assert.match(lintOut, /\[PASS\] 03-matterhorn-lake\.svg/);

    execFileSync(
      process.execPath,
      [
        path.join(copiedSkill, 'scripts/bake-svg.mjs'),
        '--in', sampleSvg,
        '--out', bakedOut,
        '--palette', 'deep-teal',
        '--bake',
        '--ns', 'ext',
        '--strip-grain',
      ],
      { cwd: tmpDir, encoding: 'utf8' },
    );
    const bakedLint = execFileSync(
      process.execPath,
      [path.join(copiedSkill, 'scripts/lint-svg.mjs'), bakedOut],
      { cwd: tmpDir, encoding: 'utf8' },
    );
    assert.match(bakedLint, /\[PASS\] out\.svg/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 6: new-art.mjs generates lint-passing scaffolds for all 4 presets', () => {
  const tmpDir = fs.mkdtempSync('/tmp/i484-new-art-');
  try {
    for (const presetName of Object.keys(PRESETS)) {
      const outPath = path.join(tmpDir, `scaffold-${presetName.replace(':', '-')}.svg`);
      const ns = `sc${presetName.replace(/[^a-z0-9]/gi, '')}`;
      execFileSync(
        process.execPath,
        [path.join(ROOT, 'skills/i484-svg-art/scripts/new-art.mjs'), '--preset', presetName, '--ns', ns, '--out', outPath],
        { encoding: 'utf8' },
      );
      const src = fs.readFileSync(outPath, 'utf8');
      const res = lintSvg(src, path.basename(outPath));
      assert.equal(res.pass, true, `Preset ${presetName} scaffold failed lint: ${res.issues.join('; ')}`);
      assert.equal(res.warnings.length, 0, `Preset ${presetName} scaffold had warnings: ${res.warnings.join('; ')}`);
      assert.match(src, new RegExp(`viewBox="${PRESETS[presetName].viewBox}"`));
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('crop-svg.mjs rewrites viewBox cleanly for cover, extend, source, and rect modes', () => {
  const portrait = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 1280" width="960" height="1280" role="img" aria-label="portrait"><g class="p-root"><rect width="960" height="1280" fill="var(--art-bg, #F3EFE7)" /><rect class="art-grain" width="960" height="1280" /></g></svg>`;

  const covered = cropSvg(portrait, { preset: '16:9', fit: 'cover', focus: [0.5, 0.3] });
  assert.equal(covered.width, 1280);
  assert.equal(covered.height, 720);
  assert.equal(covered.viewBox, '0 114 960 540');
  assert.ok(covered.svg.includes('data-source-viewbox="0 0 960 1280"'));
  assert.ok(covered.svg.includes('data-crop-fit="cover"'));

  const extended = cropSvg(portrait, { preset: '16:9', fit: 'extend', focus: [0.5, 0.5] });
  assert.equal(extended.width, 1280);
  assert.equal(extended.height, 720);
  assert.ok(extended.svg.includes('data-crop-fit="extend"'));
  // Flat background rect should be expanded to match extended viewBox width (~2275.56)
  assert.match(extended.svg, /x="-657\.78" y="0" width="2275\.56" height="1280"[^>]*--art-bg/);

  const manual = cropSvg(portrait, { rect: '100,200,600,600', preset: 'square' });
  assert.equal(manual.viewBox, '100 200 600 600');
  assert.equal(manual.width, 800);
  assert.equal(manual.height, 800);

  const sourceMode = cropSvg(portrait, { fit: 'source' });
  assert.equal(sourceMode.viewBox, '0 0 960 1280');
  assert.equal(sourceMode.width, 960);
  assert.equal(sourceMode.height, 1280);

  // Re-crop preserves original data-source-viewbox provenance
  const recropped = cropSvg(covered.svg, { preset: 'ogp', fit: 'cover' });
  assert.equal(recropped.sourceViewBox, '0 0 960 1280');
  assert.ok(recropped.svg.includes('data-source-viewbox="0 0 960 1280"'));

  // Baked SVG extends flat HEX background rect on --fit extend
  const bakedPortrait = portrait.replace('var(--art-bg, #F3EFE7)', '#F3EFE7');
  const bakedExt = cropSvg(bakedPortrait, { preset: '16:9', fit: 'extend' });
  assert.match(bakedExt.svg, /width="2275\.56"[^>]*#F3EFE7/);

  // Zero/negative dimensions and out-of-range focus are rejected
  assert.throws(() => cropSvg(portrait, { viewbox: '0x720', fit: 'extend' }));
  assert.throws(() => cropSvg(portrait, { focus: [1.5, 0.5] }));
  assert.throws(() => cropSvg(portrait, { rect: { x: 0, y: 0, width: 0, height: 100 } }));
});

test('P2-2: svg-utils parseViewBox, parseViewBoxArg, updateRootSvgAttrs, stripGrainFromSvg, writeDataUrlPng', () => {
  // Ignores leading XML comments and nested <symbol viewBox>, supports single quotes & commas
  const tricky = `<!-- <svg viewBox="0 0 10 10"> --><svg xmlns="http://www.w3.org/2000/svg" viewBox='10, 20, 1.2e3, 800'><symbol viewBox="0 0 50 50"/></svg>`;
  const vb = parseViewBox(tricky, null);
  assert.deepEqual({ x: vb.x, y: vb.y, width: vb.width, height: vb.height }, { x: 10, y: 20, width: 1200, height: 800 });

  // Zero-area viewBox returns null when fallback is null
  assert.equal(parseViewBox('<svg viewBox="0 0 0 0"></svg>', null), null);

  // parseViewBoxArg rejects 0 dimensions
  assert.throws(() => parseViewBoxArg('0x720'));
  assert.throws(() => parseViewBoxArg('0x0'));
  assert.deepEqual(parseViewBoxArg('1280x960'), { width: 1280, height: 960 });

  // updateRootSvgAttrs skips comments and replaces existing single/double-quoted attrs without duplicates
  const updated = updateRootSvgAttrs(
    `<!-- <svg style="bad"> --><svg viewBox='0 0 100 100' style="old"><rect/></svg>`,
    { style: 'display:block', preserveAspectRatio: 'xMidYMid slice' },
  );
  assert.ok(updated.startsWith('<!-- <svg style="bad"> --><svg'));
  assert.equal((updated.match(/\bstyle=/g) || []).length, 2); // 1 in comment, 1 in root <svg>
  assert.match(updated, /style="display:block"/);

  // stripGrainFromSvg handles paired </rect> and preserves unrelated filters like wood-grain-tex
  const withGrainAndWood = `<svg><defs><filter id="my-grain"><feTurbulence/></filter><filter id="wood-grain-tex"><feTurbulence/></filter></defs><rect class="art-grain" filter="url(#my-grain)"></rect><rect filter="url(#wood-grain-tex)"/></svg>`;
  const stripped = stripGrainFromSvg(withGrainAndWood);
  assert.doesNotMatch(stripped, /id="my-grain"/);
  assert.doesNotMatch(stripped, /class="art-grain"/);
  assert.match(stripped, /id="wood-grain-tex"/);

  // writeDataUrlPng rejects non-PNG prefixes
  assert.throws(() => writeDataUrlPng('/tmp/should-not-write.png', 'data:image/jpeg;base64,AAAA'));
});

test('P2-2: palettes mixOklch non-red shift, NaN rejection, brace-balanced @supports, namespaceSvgIds edge cases, prototype safety', () => {
  // Cool blue-grey x blue-black stays cool (B >= R, never flips red-brown like #2D2427)
  const coolShade = mixOklch('#2B2C34', '#101118', 0.2);
  const r = parseInt(coolShade.slice(1, 3), 16);
  const b = parseInt(coolShade.slice(5, 7), 16);
  assert.ok(b >= r, `Expected cool blue-grey shade, got ${coolShade}`);

  // NaN ratio throws RangeError
  assert.throws(() => mixOklch('#2B2C34', '#101118', Number.NaN), RangeError);

  // Brace-balanced @supports removal preserves following .art-grain & @media print rules
  const multiStyle = `<svg><defs><style>@supports (color: color-mix(in oklch, red, black)) { .a-root { --_art-1-shade: color-mix(in oklch, var(--art-1, #E99DB4), #000 15%); } .b-root { color: red; } } .art-grain { opacity: 0.04; } @media print { .art-grain { display: none; } }</style></defs><g class="a-root"><rect fill="var(--art-1, #E99DB4)"/></g></svg>`;
  const baked = applyPalette(multiStyle, 'warm-ivory', { bake: true, stripGrain: false });
  assert.doesNotMatch(baked, /@supports/);
  assert.match(baked, /\.art-grain\s*\{\s*opacity:\s*0\.04;\s*\}/);
  assert.match(baked, /@media print\s*\{\s*\.art-grain\s*\{\s*display:\s*none;\s*\}\s*\}/);

  // extractShadeRatios handles 1st-arg % and 3-digit hex
  const ratios = extractShadeRatios(`/* comment */ --_art-2-shade: color-mix(in oklch, var(--art-2, #DA684E) 80%, #000);`);
  assert.equal(Number(ratios['--art-2'].toFixed(2)), 0.2);

  // namespaceSvgIds handles $-patterns, quoted url('#id'), multi-class, and rejects digit-leading / reserved ns
  const specialNs = `<svg><defs><clipPath id="a$&b"/></defs><g class="old-root is-dark" clip-path="url('#a$&b')"><style>.old-root { fill: red; }</style></g></svg>`;
  const renamed = namespaceSvgIds(specialNs, 'ns2');
  assert.ok(renamed.includes('id="ns2-a$&b"'));
  assert.ok(renamed.includes("url('#ns2-a$&b')"));
  assert.ok(renamed.includes('class="ns2-root is-dark"'));
  assert.throws(() => namespaceSvgIds(specialNs, '01-hero'));
  assert.throws(() => namespaceSvgIds(specialNs, 'art'));

  // Prototype-key safety & I484_UI_PIGMENTS catalog presence
  assert.throws(() => loadPaletteSpec('toString', fs));
  assert.throws(() => resolveTokens('constructor'));
  assert.throws(() => getPreset('toString'));
  assert.equal(Object.keys(I484_UI_PIGMENTS).length, 12);

  // Palette lightness invariants: --art-5 is always darker than --art-bg across all 7 palettes
  for (const pk of PALETTE_KEYS) {
    const t = PALETTES[pk].tokens;
    assert.ok(
      hexToOklabL(t['--art-5']) < hexToOklabL(t['--art-bg']),
      `Palette ${pk}: --art-5 (${t['--art-5']}) must be darker than --art-bg (${t['--art-bg']})`,
    );
  }
});

test('P2-2: lint-core catches malformed XML, single-quote XSS, dark stroke var, em stroke-width, mask HEX exemption, and new-art --viewbox/XML escape', () => {
  // Malformed XML (mismatched tag, "--" in comment, unescaped &)
  assert.equal(lintSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g></rect></svg>').pass, false);
  assert.equal(lintSvg('<!-- bad -- comment --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"></svg>').pass, false);
  assert.equal(lintSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" aria-label="A & B"></svg>').pass, false);

  // Single-quote XSS, /onload=, CSS external url(), dark stroke var, 2em stroke-width
  assert.equal(lintSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><use href='javascript:alert(1)'/></svg>`).pass, false);
  assert.equal(lintSvg(`<svg/onload=alert(1) xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"></svg>`).pass, false);
  assert.equal(lintSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><style>.x{background:url(https://evil.example/x.png)}</style></svg>`).pass, false);
  assert.equal(lintSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><line stroke="var(--art-light, #000000)"/></svg>`).pass, false);
  assert.equal(lintSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><line stroke="none" stroke-width="2em"/></svg>`).pass, false);

  // <mask> white/black HEX is exempt from raw HEX error; opacity > 0.75 triggers warning
  const maskSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" role="img" aria-label="ok"><defs><style>@supports (color: color-mix(in oklch, red, black)) { .m-root { --_art-1-shade: color-mix(in oklch, var(--art-1, #E99DB4), #000000 15%); } }</style><mask id="m-mask"><rect width="100" height="100" fill="#FFFFFF"/></mask></defs><g class="m-root" mask="url(#m-mask)"><rect width="100" height="100" fill="var(--art-1, #E99DB4)" opacity="0.85"/><rect width="100" height="100" fill="var(--art-1-shade, var(--_art-1-shade, #BC7E90))"/></g></svg>`;
  const maskRes = lintSvg(maskSvg);
  assert.equal(maskRes.pass, true, `Unexpected mask lint issues: ${maskRes.issues.join('; ')}`);
  assert.ok(maskRes.warnings.some((w) => w.includes('structural opacity')));

  // token-contract.md SSOT example HEX check (#BC7E90, not stale #C17F93)
  const tokenMd = fs.readFileSync(path.join(ROOT, 'skills/i484-svg-art/references/token-contract.md'), 'utf8');
  assert.ok(tokenMd.includes('#BC7E90'), 'token-contract.md should use OKLCH-accurate #BC7E90');
  assert.ok(!tokenMd.includes('#C17F93'), 'token-contract.md should not contain stale #C17F93');

  // new-art.mjs --viewbox & XML-escaped --label & digit-leading --ns rejection
  const tmpDir = fs.mkdtempSync('/tmp/i484-newart-p2-');
  try {
    const outSvg = path.join(tmpDir, 'custom.svg');
    execFileSync(process.execPath, [
      path.join(ROOT, 'skills/i484-svg-art/scripts/new-art.mjs'),
      '--viewbox', '960x1280', '--ns', 'm2', '--label', 'Sun & <Moon>', '--out', outSvg,
    ]);
    const src = fs.readFileSync(outSvg, 'utf8');
    assert.ok(src.includes('viewBox="0 0 960 1280"'));
    assert.ok(src.includes('aria-label="Sun &amp; &lt;Moon&gt;"'));
    assert.equal(lintSvg(src, 'custom.svg', { allowCustomViewBox: true }).pass, true);
    assert.throws(() => execFileSync(process.execPath, [
      path.join(ROOT, 'skills/i484-svg-art/scripts/new-art.mjs'),
      '--ns', '01-bad', '--out', path.join(tmpDir, 'bad.svg'),
    ], { stdio: 'pipe' }));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('M1: derivePaletteFromSeed enforces lightness separation and --art-5 darkest invariant, new-art --moods & data-depth lint', () => {
  // 1. Light background seed
  const lightPal = derivePaletteFromSeed('#1D4ED8', '#F6F4F0');
  const bgLLight = hexToOklabL(lightPal['--art-bg']);
  for (const tok of ['--art-1', '--art-2', '--art-3', '--art-4', '--art-5']) {
    assert.ok(Math.abs(hexToOklabL(lightPal[tok]) - bgLLight) >= 0.12, `Light seed ${tok} contrast too low`);
  }
  assert.ok(hexToOklabL(lightPal['--art-5']) < bgLLight, 'Light seed --art-5 must be darker than --art-bg');

  // 2. Dark background seed
  const darkPal = derivePaletteFromSeed('#E06B50', '#141418');
  const bgLDark = hexToOklabL(darkPal['--art-bg']);
  for (const tok of ['--art-1', '--art-2', '--art-3', '--art-4']) {
    assert.ok(Math.abs(hexToOklabL(darkPal[tok]) - bgLDark) >= 0.12, `Dark seed ${tok} contrast too low`);
  }
  assert.ok(hexToOklabL(darkPal['--art-5']) < bgLDark, 'Dark seed --art-5 must be darker than --art-bg');

  // 3. Achromatic seed fallback & invalid hex throws
  const monoPal = derivePaletteFromSeed('#808080', '#F6F4F0');
  assert.match(monoPal['--art-2'], /^#[0-9A-F]{6}$/);
  assert.throws(() => derivePaletteFromSeed('not-a-hex'));

  // 4. lint-core data-depth validation
  const badDepth = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" role="img" aria-label="d"><g data-depth="9"><rect width="10" height="10" fill="#123456"/></g></svg>`;
  assert.ok(lintSvg(badDepth).warnings.some((w) => w.includes('data-depth="9"')));

  // 5. new-art.mjs --moods emits data-depth="0..4" and .art-mood-night-only, and bake-svg --seed works
  const tmpDir = fs.mkdtempSync('/tmp/i484-m1-');
  try {
    const moodSvg = path.join(tmpDir, 'mood.svg');
    execFileSync(process.execPath, [
      path.join(ROOT, 'skills/i484-svg-art/scripts/new-art.mjs'),
      '--preset', '16:9', '--ns', 'm1', '--moods', '--out', moodSvg,
    ]);
    const src = fs.readFileSync(moodSvg, 'utf8');
    for (let d = 0; d <= 4; d++) assert.ok(src.includes(`data-depth="${d}"`));
    assert.ok(src.includes('art-mood-night-only'));
    const res = lintSvg(src, 'mood.svg');
    assert.equal(res.pass, true);
    assert.equal(res.warnings.length, 0, `Unexpected warnings: ${res.warnings.join('; ')}`);

    const seededOut = path.join(tmpDir, 'seeded.svg');
    execFileSync(process.execPath, [
      path.join(ROOT, 'skills/i484-svg-art/scripts/bake-svg.mjs'),
      '--in', moodSvg, '--out', seededOut, '--seed', '#1D4ED8', '--bg', '#141418',
    ]);
    const seededSrc = fs.readFileSync(seededOut, 'utf8');
    assert.ok(seededSrc.includes('#141418'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('M4: separate-inks.mjs (--mode riso & cut) and ambient-adapter.mjs (hours x 4 weathers)', () => {
  const tmpDir = fs.mkdtempSync('/tmp/i484-m4-');
  try {
    // 1. Risograph separation with crop marks & trapping on gallery/02-miyajima-torii.svg
    const sample = fs.readFileSync(path.join(GALLERY_DIR, '02-miyajima-torii.svg'), 'utf8');
    const risoDir = path.join(tmpDir, 'riso');
    const risoManifest = separateInks(sample, {
      outDir: risoDir,
      sourceName: '02-miyajima-torii.svg',
      mode: 'riso',
      cropMarks: true,
      trap: 0.5,
    });
    assert.equal(risoManifest.schemaVersion, 1);
    assert.equal(risoManifest.mode, 'riso');
    assert.ok(risoManifest.plates.length >= 3, 'Expected multiple separated ink plates');
    for (const p of risoManifest.plates) {
      const plateContent = fs.readFileSync(path.join(risoDir, p.file), 'utf8');
      assert.ok(plateContent.includes('id="crop-marks"'));
      assert.ok(plateContent.includes('stroke-width="0.5"'));
    }

    // 2. Cut separation by data-depth="0..4" on a new-art scaffold
    const scaffoldPath = path.join(tmpDir, 'depth.svg');
    execFileSync(process.execPath, [
      path.join(ROOT, 'skills/i484-svg-art/scripts/new-art.mjs'),
      '--preset', '16:9', '--ns', 'cut1', '--out', scaffoldPath,
    ]);
    const cutDir = path.join(tmpDir, 'cut');
    const cutManifest = separateInks(fs.readFileSync(scaffoldPath, 'utf8'), {
      outDir: cutDir,
      sourceName: 'depth.svg',
      mode: 'cut',
      strokeWidth: 0.5,
    });
    assert.equal(cutManifest.mode, 'cut');
    assert.ok(cutManifest.layers.length >= 3, 'Expected depth-separated cut layers');
    const layer3 = fs.readFileSync(path.join(cutDir, 'layer-3.svg'), 'utf8');
    assert.ok(layer3.includes('fill="none" stroke="#000000" stroke-width="0.5"'));

    // Invalid flag / mode exits non-zero
    assert.throws(() => execFileSync(process.execPath, [
      path.join(ROOT, 'skills/i484-svg-art/scripts/separate-inks.mjs'),
      '--unknown-flag',
    ], { stdio: 'pipe' }));

    // 3. ambient-adapter.mjs: 5 hours x 4 weathers all return valid 6-digit HEX tokens
    for (const hour of [0, 6, 12, 18, 23]) {
      for (const weather of ['clear', 'cloudy', 'rain', 'snow']) {
        const res = applyAmbientState(null, { hour, weather, progress: 0.5 });
        assert.ok(['morning', 'day', 'dusk', 'night'].includes(res.mood));
        for (const [k, v] of Object.entries(res.tokens)) {
          assert.match(v, /^#[0-9A-F]{6}$/, `Invalid HEX for hour=${hour} weather=${weather} ${k}: ${v}`);
        }
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
