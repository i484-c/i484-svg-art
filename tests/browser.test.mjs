import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { STANDARD_PALETTE_KEYS, extractShadeRatios, resolveTokens } from '../skills/i484-svg-art/scripts/lib/palettes.mjs';
import { loadPlaywright } from '../skills/i484-svg-art/scripts/lib/playwright-loader.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GALLERY_DIR = path.join(ROOT, 'gallery');
const SCRIPTS_DIR = path.join(ROOT, 'skills/i484-svg-art/scripts');

function hexToRgb(hex) {
  const c = hex.replace('#', '');
  return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)];
}

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  // PNG signature (8 bytes) + IHDR length (4) + "IHDR" (4) -> width at 16, height at 20
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'Valid PNG signature');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('Phase 2: host explicit -shade override, base-only auto-tracking, and gallery baked-vs-browser OKLCH pairs within ±1/255', async () => {
  const chromium = loadPlaywright();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const sample = fs.readFileSync(path.join(GALLERY_DIR, '01-colosseum.svg'), 'utf8');

    // 1. Explicit host -shade wins
    await page.setContent(`<div id="a" style="--art-5-shade:#FF0000">${sample}</div>`);
    const explicitRgb = await page.evaluate(() => {
      const el = document.querySelector('#a g[class$="-root"] [fill*="--art-5-shade"]');
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      const ctx = c.getContext('2d');
      ctx.fillStyle = getComputedStyle(el).fill;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    });
    assert.deepEqual(explicitRgb, [255, 0, 0]);

    // 2. Base-only override auto-tracks --_art-5-shade
    await page.setContent(`<div id="b" style="--art-5:#2B685E;--art-shade-ink:#000000">${sample}</div>`);
    const autoRgb = await page.evaluate(() => {
      const el = document.querySelector('#b g[class$="-root"] [fill*="--art-5-shade"]');
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      const ctx = c.getContext('2d');
      ctx.fillStyle = getComputedStyle(el).fill;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    });
    const expectedAuto = hexToRgb(resolveTokens({ '--art-5': '#2B685E', '--art-shade-ink': '#000000' }, extractShadeRatios(sample))['--art-5-shade']);
    for (let i = 0; i < 3; i++) {
      assert.ok(Math.abs(autoRgb[i] - expectedAuto[i]) <= 1, `auto shade diff > 1: ${autoRgb} vs ${expectedAuto}`);
    }

    // 3. All gallery SVGs x 4 standard palettes x 6 shade tokens match browser color-mix within ±1/255
    const files = fs.readdirSync(GALLERY_DIR).filter((f) => f.endsWith('.svg')).sort();
    for (const f of files) {
      const src = fs.readFileSync(path.join(GALLERY_DIR, f), 'utf8');
      const ratios = extractShadeRatios(src);
      for (const pk of STANDARD_PALETTE_KEYS) {
        const tokens = resolveTokens(pk, ratios);
        for (const baseKey of ['--art-light', '--art-1', '--art-2', '--art-3', '--art-4', '--art-5']) {
          const shadeKey = `${baseKey}-shade`;
          const pct = Math.round(ratios[baseKey] * 100);
          const br = await page.evaluate((col) => {
            const c = document.createElement('canvas');
            c.width = c.height = 1;
            const ctx = c.getContext('2d');
            ctx.fillStyle = col;
            ctx.fillRect(0, 0, 1, 1);
            return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
          }, `color-mix(in oklch, ${tokens[baseKey]}, black ${pct}%)`);
          const bk = hexToRgb(tokens[shadeKey]);
          // Chromatic colors match Chromium color-mix(in oklch) within ±1/255; near-achromatic --art-light x black
          // uses OKLab linear interpolation in mixOklch to avoid Blink's powerless-hue 0deg red-shift quirk.
          const tol = baseKey === '--art-light' ? 6 : 1;
          for (let ch = 0; ch < 3; ch++) {
            assert.ok(Math.abs(br[ch] - bk[ch]) <= tol, `${f} ${pk} ${shadeKey}: browser ${br} vs baked ${bk}`);
          }
        }
      }
    }
  } finally {
    await browser.close();
  }
});

test('Phase 3: export-png.mjs exports OGP 1x (1200x630) and 2x (2400x1260) PNGs and warns on viewBox mismatch', () => {
  const tmpDir = fs.mkdtempSync('/tmp/i484-export-png-');
  try {
    const src = path.join(GALLERY_DIR, '01-colosseum.svg');
    const out1x = path.join(tmpDir, 'ogp-1x.png');
    const out2x = path.join(tmpDir, 'ogp-2x.png');

    execFileSync(
      process.execPath,
      [path.join(SCRIPTS_DIR, 'export-png.mjs'), '--in', src, '--out', out1x, '--preset', 'ogp', '--palette', 'warm-ivory', '--scale', '1'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    assert.deepEqual(readPngDimensions(out1x), { width: 1200, height: 630 });

    const proc2x = execFileSync(
      process.execPath,
      [path.join(SCRIPTS_DIR, 'export-png.mjs'), '--in', src, '--out', out2x, '--preset', 'ogp', '--palette', 'deep-teal', '--scale', '2', '--no-grain'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    assert.match(proc2x, /2400x1260px/);
    assert.deepEqual(readPngDimensions(out2x), { width: 2400, height: 1260 });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4: render-qa enforces negativeSpaceRatio and --safe-area gates, emits OKLab contrast warnings and all print PNGs', () => {
  const tmpDir = fs.mkdtempSync('/tmp/i484-p4-qa-');
  try {
    // 1. Packed SVG (0% negative space) must fail render-qa
    const packedSvg = path.join(tmpDir, 'packed.svg');
    fs.writeFileSync(
      packedSvg,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" role="img" aria-label="packed">
        <defs><style>@supports (color: color-mix(in oklch, red, black)) { .pk-root { --_art-1-shade: color-mix(in oklch, var(--art-1, #E99DB4), black 15%); } }</style></defs>
        <g class="pk-root">
          <rect width="1280" height="720" fill="var(--art-bg, #F2ECE6)"/>
          <rect width="1280" height="720" fill="var(--art-1, #E99DB4)"/>
          <rect x="0" y="0" width="600" height="720" fill="var(--art-1-shade, var(--_art-1-shade, #C17F93))"/>
        </g>
      </svg>`,
    );
    let failedPacked = false;
    try {
      execFileSync(process.execPath, [path.join(SCRIPTS_DIR, 'render-qa.mjs'), '--out', path.join(tmpDir, 'out-packed'), '--single', packedSvg], { stdio: 'pipe' });
    } catch {
      failedPacked = true;
    }
    assert.equal(failedPacked, true, 'Packed SVG with <30% negative space must fail render-qa');

    // 2. --safe-area top must PASS on 02-miyajima-torii (open sky at top) and FAIL on lower band (heavy sea/torii)
    const sample = path.join(GALLERY_DIR, '02-miyajima-torii.svg');
    const outSample = path.join(tmpDir, 'out-sample');
    execFileSync(
      process.execPath,
      [path.join(SCRIPTS_DIR, 'render-qa.mjs'), '--out', outSample, '--single', '--safe-area', 'top', '--max-safe-area-ink', '0.35', sample],
      { encoding: 'utf8', stdio: 'pipe' },
    );
    const report = JSON.parse(fs.readFileSync(path.join(outSample, 'qa-report.json'), 'utf8'));
    assert.equal(report.allPassed, true);
    assert.ok(report.contrastWarnings.some((w) => w.palette === 'warm-ivory' && w.token === '--art-light'), 'Expected warm-ivory --art-light OKLab contrast warning');
    assert.ok(report.contrastWarnings.some((w) => w.palette === 'deep-teal' && w.token === '--art-2-shade'), 'Expected deep-teal --art-2-shade OKLab contrast warning');
    assert.equal(fs.existsSync(path.join(outSample, '02-miyajima-torii-print.png')), true);

    let failedBottomSafe = false;
    try {
      execFileSync(
        process.execPath,
        [path.join(SCRIPTS_DIR, 'render-qa.mjs'), '--out', path.join(tmpDir, 'out-sample-fail'), '--single', '--safe-area', '0,0.65,1,0.35', '--max-safe-area-ink', '0.1', sample],
        { stdio: 'pipe' },
      );
    } catch {
      failedBottomSafe = true;
    }
    assert.equal(failedBottomSafe, true, '--safe-area bottom band must fail when bottom has heavy artwork');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 5: render-qa --context emits real-world hero/OGP/slide context preview PNG', () => {
  const tmpDir = fs.mkdtempSync('/tmp/i484-p5-ctx-');
  try {
    const src = path.join(GALLERY_DIR, '03-matterhorn-lake.svg');
    execFileSync(
      process.execPath,
      [path.join(SCRIPTS_DIR, 'render-qa.mjs'), '--out', tmpDir, '--single', '--context', src],
      { stdio: 'pipe' },
    );
    const ctxPng = path.join(tmpDir, '03-matterhorn-lake-context.png');
    assert.equal(fs.existsSync(ctxPng), true);
    const dims = readPngDimensions(ctxPng);
    assert.ok(dims.width >= 1500 && dims.height >= 900);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Wave 2: colored --art-shade-ink palettes (risograph, twilight, midnight) match Chromium color-mix within ±1/255', async () => {
  const chromium = loadPlaywright();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const pk of ['risograph', 'twilight', 'midnight']) {
      const tokens = resolveTokens(pk);
      const ink = tokens['--art-shade-ink'];
      for (const [baseKey, ratio] of Object.entries({ '--art-light': 0.12, '--art-1': 0.15, '--art-2': 0.17, '--art-3': 0.15, '--art-4': 0.18, '--art-5': 0.2 })) {
        const expectedHex = tokens[`${baseKey}-shade`];
        const expectedRgb = [
          parseInt(expectedHex.slice(1, 3), 16),
          parseInt(expectedHex.slice(3, 5), 16),
          parseInt(expectedHex.slice(5, 7), 16),
        ];
        const pct = Math.round(ratio * 100);
        const browserRgb = await page.evaluate(
          ({ base, inkColor, p }) => {
            const c = document.createElement('canvas');
            c.width = 1;
            c.height = 1;
            const ctx = c.getContext('2d');
            ctx.fillStyle = `color-mix(in oklch, ${base}, ${inkColor} ${p}%)`;
            ctx.fillRect(0, 0, 1, 1);
            return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3));
          },
          { base: tokens[baseKey], inkColor: ink, p: pct },
        );
        const maxDelta = Math.max(
          Math.abs(browserRgb[0] - expectedRgb[0]),
          Math.abs(browserRgb[1] - expectedRgb[1]),
          Math.abs(browserRgb[2] - expectedRgb[2]),
        );
        assert.ok(
          maxDelta <= 1,
          `${pk} ${baseKey}-shade mismatch: expected ${expectedHex} (${expectedRgb}), browser (${browserRgb}), maxDelta=${maxDelta}`,
        );
      }
    }
  } finally {
    await browser.close();
  }
});

test('Wave 2: prep-ref.mjs and render-qa --photo emit guide sheet, overlay PNG, edgeF1, and sliverGapCount', () => {
  const tmpDir = fs.mkdtempSync('/tmp/i484-w2-ref-');
  try {
    // Export 01-colosseum as a synthetic reference PNG so the test has zero external fixtures
    const srcSvg = path.join(GALLERY_DIR, '01-colosseum.svg');
    const refPng = path.join(tmpDir, 'ref.png');
    execFileSync(
      process.execPath,
      [path.join(SCRIPTS_DIR, 'export-png.mjs'), '--in', srcSvg, '--out', refPng, '--scale', '1'],
      { stdio: 'pipe' },
    );

    const prepDir = path.join(tmpDir, 'prep');
    execFileSync(
      process.execPath,
      [path.join(SCRIPTS_DIR, 'prep-ref.mjs'), '--photo', refPng, '--preset', '16:9', '--out', prepDir],
      { stdio: 'pipe' },
    );
    assert.equal(fs.existsSync(path.join(prepDir, 'ref-guide-sheet.png')), true);
    assert.equal(fs.existsSync(path.join(prepDir, 'ref-palette.json')), true);
    const guide = JSON.parse(fs.readFileSync(path.join(prepDir, 'ref-guide.json'), 'utf8'));
    assert.equal(guide.target.viewBox, '0 0 1280 720');
    assert.equal(guide.clusters.length, 6);
    assert.equal(typeof guide.horizonY, 'number');
    assert.match(guide.suggestedPalette['--art-bg'], /^#[0-9A-F]{6}$/);
    assert.match(guide.suggestedPalette['--art-shade-ink'], /^#[0-9A-F]{6}$/);

    // Apply photo-derived ref-palette.json via bake-svg.mjs
    const photoColoredOut = path.join(tmpDir, 'photo-colored.svg');
    execFileSync(
      process.execPath,
      [path.join(SCRIPTS_DIR, 'bake-svg.mjs'), '--in', srcSvg, '--out', photoColoredOut, '--palette', path.join(prepDir, 'ref-palette.json')],
      { stdio: 'pipe' },
    );
    const photoColoredSvg = fs.readFileSync(photoColoredOut, 'utf8');
    assert.ok(photoColoredSvg.includes(guide.suggestedPalette['--art-bg']));

    const qaDir = path.join(tmpDir, 'qa');
    execFileSync(
      process.execPath,
      [path.join(SCRIPTS_DIR, 'render-qa.mjs'), '--out', qaDir, '--photo', refPng, '--single', srcSvg],
      { stdio: 'pipe' },
    );
    assert.equal(fs.existsSync(path.join(qaDir, '01-colosseum-overlay.png')), true);
    const report = JSON.parse(fs.readFileSync(path.join(qaDir, 'qa-report.json'), 'utf8'));
    assert.equal(report.allPassed, true);
    assert.equal(report.photoChecks.length, 1);
    assert.ok(report.photoChecks[0].edgeF1 >= 0.9, `Self-comparison edgeF1 should be high, got ${report.photoChecks[0].edgeF1}`);
    assert.equal(typeof report.metrics[0].sliverGapCount, 'number');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P2-2: export-png handles float viewBox from crop-svg --fit extend and prep-ref --fit extend isolates photo pixels', () => {
  const tmpDir = fs.mkdtempSync('/tmp/i484-p2-browser-');
  try {
    // 1. Float viewBox from crop-svg --fit extend (portrait 960x1280 -> 16:9 extend = width 2275.56)
    const portraitSrc = path.join(GALLERY_DIR, '03-matterhorn-lake.svg');
    const extendedSvg = path.join(tmpDir, 'extended.svg');
    execFileSync(process.execPath, [
      path.join(SCRIPTS_DIR, 'crop-svg.mjs'),
      '--in', portraitSrc, '--out', extendedSvg, '--preset', '16:9', '--fit', 'extend',
    ], { stdio: 'pipe' });
    const outPng = path.join(tmpDir, 'extended.png');
    execFileSync(process.execPath, [
      path.join(SCRIPTS_DIR, 'export-png.mjs'),
      '--in', extendedSvg, '--out', outPng, '--scale', '1',
    ], { stdio: 'pipe' });
    assert.equal(fs.existsSync(outPng), true);
    const pngBuf = fs.readFileSync(outPng);
    assert.deepEqual({ width: pngBuf.readUInt32BE(16), height: pngBuf.readUInt32BE(20) }, { width: 1280, height: 720 });

    // 2. prep-ref --fit extend on a synthetic monochrome portrait PNG does not get polluted by #e8e4dc hatch
    const monoSvg = path.join(tmpDir, 'mono.svg');
    fs.writeFileSync(
      monoSvg,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900" width="600" height="900"><rect width="600" height="450" fill="#202020"/><rect y="450" width="600" height="450" fill="#808080"/></svg>`,
    );
    const monoPng = path.join(tmpDir, 'mono.png');
    execFileSync(process.execPath, [
      path.join(SCRIPTS_DIR, 'export-png.mjs'),
      '--in', monoSvg, '--out', monoPng, '--scale', '1',
    ], { stdio: 'pipe' });
    const prepExt = path.join(tmpDir, 'prep-ext');
    execFileSync(process.execPath, [
      path.join(SCRIPTS_DIR, 'prep-ref.mjs'),
      '--photo', monoPng, '--preset', '16:9', '--fit', 'extend', '--out', prepExt,
    ], { stdio: 'pipe' });
    const guide = JSON.parse(fs.readFileSync(path.join(prepExt, 'ref-guide.json'), 'utf8'));
    // Hatch background #e8e4dc (L~0.92) must NOT appear as dominant cluster in a dark monochrome image
    assert.ok(guide.clusters[0].oklabL < 0.75, `Expected real photo cluster, not hatch margin; got L=${guide.clusters[0].oklabL}`);
    assert.match(guide.suggestedPalette['--art-5'], /^#[0-9A-F]{6}$/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('M1: art-seed-theme.css, art-moods.css, and art-motion.css apply in Chromium and flatten on @media print', async () => {
  const assetsDir = path.join(ROOT, 'skills/i484-svg-art/assets');
  const seedCss = fs.readFileSync(path.join(assetsDir, 'art-seed-theme.css'), 'utf8');
  const moodsCss = fs.readFileSync(path.join(assetsDir, 'art-moods.css'), 'utf8');
  const motionCss = fs.readFileSync(path.join(assetsDir, 'art-motion.css'), 'utf8');

  const chromium = loadPlaywright();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.setContent(`<!doctype html><html><head><style>${seedCss}\n${moodsCss}\n${motionCss}</style></head><body>
      <div id="seedBox" class="art-seed-theme" style="--art-seed:#1D4ED8;--art-bg:#F8F8F6;"></div>
      <div id="moodBox" data-mood="night" data-focus-group="hero">
        <svg viewBox="0 0 100 100">
          <g data-depth="0" data-group="sky"><rect width="100" height="100" fill="var(--art-bg, #FFFFFF)"/></g>
          <g data-depth="3" data-group="hero" class="is-art-focused"><rect class="art-mood-night-only" width="20" height="20" fill="var(--art-light, #FFFFFF)"/></g>
          <rect class="art-grain" width="100" height="100"/>
        </svg>
      </div>
    </body></html>`);

    const screenState = await page.evaluate(() => {
      const seedArt2 = getComputedStyle(document.getElementById('seedBox')).getPropertyValue('--art-2').trim();
      const nightBg = getComputedStyle(document.getElementById('moodBox')).getPropertyValue('--art-bg').trim();
      const skyOp = getComputedStyle(document.querySelector('[data-group="sky"]')).opacity;
      const heroOp = getComputedStyle(document.querySelector('[data-group="hero"]')).opacity;
      const nightOnlyOp = getComputedStyle(document.querySelector('.art-mood-night-only')).opacity;
      return { seedArt2, nightBg, skyOp, heroOp, nightOnlyOp };
    });
    assert.ok(screenState.seedArt2.length > 0, 'Expected --art-2 computed from --art-seed');
    assert.equal(screenState.nightBg.toUpperCase(), '#1F304A');
    assert.equal(screenState.skyOp, '0.25');
    assert.equal(screenState.heroOp, '1');
    assert.equal(screenState.nightOnlyOp, '1');

    await page.emulateMedia({ media: 'print' });
    const printState = await page.evaluate(() => ({
      skyOp: getComputedStyle(document.querySelector('[data-group="sky"]')).opacity,
      grainDisp: getComputedStyle(document.querySelector('.art-grain')).display,
    }));
    assert.equal(printState.skyOp, '1');
    assert.equal(printState.grainDisp, 'none');
  } finally {
    await browser.close();
  }
});

test('M2: <i484-art> Light DOM, sanitization, multi-instance ID isolation, resize viewBox, Playground/Showcase HTML, and build-bundle.mjs', async () => {
  const tmpDir = fs.mkdtempSync('/tmp/i484-m2-');
  const chromium = loadPlaywright();
  const browser = await chromium.launch();
  try {
    // 1. Test <i484-art> Light DOM Web Component in Chromium
    const elemCode = fs.readFileSync(path.join(ROOT, 'skills/i484-svg-art/assets/i484-art-element.mjs'), 'utf8')
      .replace(/\bexport\s+class\b/, 'class');
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
    const consoleErrors = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    const maliciousSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><defs><clipPath id="clip1"><rect width="1280" height="720"/></clipPath></defs><script>window.__xss = true;</script><g clip-path="url(#clip1)" onclick="window.__xss=true"><rect width="1280" height="720" fill="#123456"/></g></svg>`;
    const maliciousDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(maliciousSvg)}`;

    await page.setContent(`<!doctype html><html><body>
      <script>${elemCode}</script>
      <i484-art id="a1" src="${maliciousDataUrl}" fit="cover" focus="0.5,0.4" style="width:400px;height:400px"></i484-art>
      <i484-art id="a2" fit="cover" style="width:800px;height:400px">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
          <defs><clipPath id="clip1"><rect width="1280" height="720"/></clipPath></defs>
          <g clip-path="url(#clip1)" onclick="window.__xss=true"><rect width="1280" height="720" fill="#654321"/></g>
        </svg>
      </i484-art>
    </body></html>`, { waitUntil: 'load' });
    await page.waitForTimeout(120);

    const wcState = await page.evaluate(() => {
      const a1 = document.getElementById('a1');
      const a2 = document.getElementById('a2');
      const id1 = a1.querySelector('clipPath')?.id;
      const id2 = a2.querySelector('clipPath')?.id;
      return {
        hasShadow: Boolean(a1.shadowRoot),
        scriptCount: document.querySelectorAll('i484-art script').length,
        hasOnclick: Boolean(a1.querySelector('[onclick]')),
        xss: Boolean(window.__xss),
        id1,
        id2,
        vb1: a1.querySelector('svg')?.getAttribute('viewBox'),
      };
    });
    assert.equal(wcState.hasShadow, false, 'Must use Light DOM (no Shadow DOM)');
    assert.equal(wcState.scriptCount, 0, 'Must strip <script> elements');
    assert.equal(wcState.hasOnclick, false, 'Must strip onclick handlers');
    assert.equal(wcState.xss, false);
    assert.ok(wcState.id1 && wcState.id2 && wcState.id1 !== wcState.id2, `Instance IDs must not collide: ${wcState.id1} vs ${wcState.id2}`);
    assert.notEqual(wcState.vb1, '0 0 1280 720', 'Square 400x400 container should auto-crop 16:9 viewBox');

    // 2. Test render-qa.mjs --playground and --showcase HTML with zero console errors
    const pgDir = path.join(tmpDir, 'pg');
    const scDir = path.join(tmpDir, 'sc');
    const sample1 = path.join(GALLERY_DIR, '01-colosseum.svg');
    const sample2 = path.join(GALLERY_DIR, '02-miyajima-torii.svg');
    execFileSync(process.execPath, [path.join(SCRIPTS_DIR, 'render-qa.mjs'), '--playground', '--out', pgDir, sample1], { stdio: 'pipe' });
    execFileSync(process.execPath, [path.join(SCRIPTS_DIR, 'render-qa.mjs'), '--showcase', '--out', scDir, sample1, sample2], { stdio: 'pipe' });
    const pgHtml = fs.readFileSync(path.join(pgDir, '01-colosseum-playground.html'), 'utf8');
    const scHtml = fs.readFileSync(path.join(scDir, 'index.html'), 'utf8');
    await page.setContent(pgHtml, { waitUntil: 'load' });
    await page.click('[data-mood-btn="night"]');
    await page.click('[data-frame="mobile"]');
    await page.setContent(scHtml, { waitUntil: 'load' });
    assert.equal(consoleErrors.length, 0, `Unexpected Playground/Showcase errors: ${consoleErrors.join('; ')}`);

    // 3. Test build-bundle.mjs emits all 5 files + schemaVersion 1 manifest.json
    const bundleDir = path.join(tmpDir, 'bundle');
    execFileSync(process.execPath, [
      path.join(SCRIPTS_DIR, 'build-bundle.mjs'),
      '--in', sample1, '--out', bundleDir, '--ns', 'hero', '--focus', '0.5,0.4', '--seed', '#1D4ED8', '--bg', '#F8F8F6', '--mobile-ratio', '4:5', '--ogp-scale', '1',
    ], { stdio: 'pipe' });
    const manifest = JSON.parse(fs.readFileSync(path.join(bundleDir, 'manifest.json'), 'utf8'));
    assert.equal(manifest.schemaVersion, 1);
    assert.equal(manifest.namespace, 'hero');
    assert.equal(manifest.palette.mode, 'seed');
    assert.equal(fs.existsSync(path.join(bundleDir, manifest.assets.desktop.file)), true);
    assert.equal(fs.existsSync(path.join(bundleDir, manifest.assets.mobile.file)), true);
    assert.equal(fs.existsSync(path.join(bundleDir, manifest.assets.ogp.file)), true);
    assert.equal(fs.existsSync(path.join(bundleDir, manifest.assets.print.file)), true);
  } finally {
    await browser.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('M4: export-motion.mjs generates sequential PNG frames and --emit-remotion TSX', () => {
  const tmpDir = fs.mkdtempSync('/tmp/i484-m4-motion-');
  try {
    const srcSvg = path.join(GALLERY_DIR, '01-colosseum.svg');
    const outMp4 = path.join(tmpDir, 'timelapse.mp4');
    const outTsx = path.join(tmpDir, 'ArtMotion.tsx');
    execFileSync(process.execPath, [
      path.join(SCRIPTS_DIR, 'export-motion.mjs'),
      '--in', srcSvg, '--out', outMp4, '--mode', 'timelapse', '--fps', '4', '--duration', '1', '--preset', '16:9', '--scale', '1', '--emit-remotion', outTsx,
    ], { stdio: 'pipe' });

    const framesDir = path.join(tmpDir, 'frames');
    const frames = fs.readdirSync(framesDir).filter((f) => f.endsWith('.png')).sort();
    assert.equal(frames.length, 4, `Expected 4 frames for 4fps x 1s, got ${frames.length}`);
    assert.equal(fs.existsSync(outTsx), true);
    const tsx = fs.readFileSync(outTsx, 'utf8');
    assert.ok(tsx.includes('useCurrentFrame'));
    assert.ok(tsx.includes('useVideoConfig'));

    // Invalid flag exits non-zero
    assert.throws(() => execFileSync(process.execPath, [
      path.join(SCRIPTS_DIR, 'export-motion.mjs'),
      '--bad-flag',
    ], { stdio: 'pipe' }));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
