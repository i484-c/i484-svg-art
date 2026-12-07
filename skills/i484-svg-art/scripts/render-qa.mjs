#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { PALETTES, STANDARD_PALETTE_KEYS, applyPalette, extractShadeRatios, hexToOklabL, resolveTokens } from './lib/palettes.mjs';
import { lintSvg } from './lib/lint-core.mjs';
import { loadPlaywright } from './lib/playwright-loader.mjs';
import { analyzeCraftAndAdjacency, analyzePhotoMatch } from './lib/qa-vision.mjs';
import { buildPlaygroundHtml } from './lib/playground-template.mjs';
import { escapeHtmlAttr, extractTargetBgRgb, parseViewBox, photoToDataUrl, wrapSvgIframe, writeDataUrlPng } from './lib/svg-utils.mjs';

function parseArgs(argv) {
  const opts = {
    outDir: '.qa-output',
    photo: null,
    fit: 'cover',
    strictVision: false,
    single: false,
    context: false,
    playground: false,
    showcase: false,
    allowCustomViewBox: false,
    palettes: STANDARD_PALETTE_KEYS,
    thumbPalettes: STANDARD_PALETTE_KEYS,
    minNegativeSpace: null,
    safeArea: null,
    maxSafeAreaInk: 0.15,
    minContrastL: 0.1,
    files: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for flag "${a}"`);
      return argv[++i];
    };
    if (a === '--out' || a === '-o') opts.outDir = nextVal();
    else if (a === '--photo') opts.photo = nextVal();
    else if (a === '--fit') opts.fit = nextVal();
    else if (a === '--strict-vision') opts.strictVision = true;
    else if (a === '--no-strict-vision') opts.strictVision = false;
    else if (a === '--single') opts.single = true;
    else if (a === '--context') opts.context = true;
    else if (a === '--playground') opts.playground = true;
    else if (a === '--showcase') opts.showcase = true;
    else if (a === '--custom') opts.allowCustomViewBox = true;
    else if (a === '--palettes') opts.palettes = nextVal().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--thumb-palettes') {
      const val = nextVal();
      opts.thumbPalettes = val === '2' ? ['warm-ivory', 'deep-teal'] : val === 'all' ? STANDARD_PALETTE_KEYS : val.split(',').map((s) => s.trim());
    } else if (a === '--min-negative-space') opts.minNegativeSpace = Number(nextVal());
    else if (a === '--safe-area') opts.safeArea = nextVal();
    else if (a === '--max-safe-area-ink') opts.maxSafeAreaInk = Number(nextVal());
    else if (a === '--min-contrast-l') opts.minContrastL = Number(nextVal());
    else if (a.startsWith('-')) throw new Error(`Unknown flag "${a}"`);
    else opts.files.push(a);
  }
  if (!['cover', 'source', 'extend'].includes(opts.fit)) {
    throw new Error(`Invalid --fit "${opts.fit}". Use cover, source, or extend.`);
  }
  return opts;
}

function resolveSafeAreaRect(spec, w, h) {
  if (!spec) return null;
  if (spec === 'left') return { x: 0, y: 0, w: Math.round(w * 0.4), h };
  if (spec === 'right') return { x: Math.round(w * 0.6), y: 0, w: Math.round(w * 0.4), h };
  if (spec === 'top') return { x: 0, y: 0, w, h: Math.round(h * 0.35) };
  const parts = spec.split(',').map((n) => Number(n.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error(`Invalid --safe-area "${spec}". Use left|right|top or x,y,w,h (ratios 0..1 or pixels).`);
  }
  const [rx, ry, rw, rh] = parts;
  const isNormalized = parts.every((n) => n >= 0 && n <= 1);
  return isNormalized
    ? { x: Math.round(rx * w), y: Math.round(ry * h), w: Math.round(rw * w), h: Math.round(rh * h) }
    : { x: Math.round(rx), y: Math.round(ry), w: Math.round(rw), h: Math.round(rh) };
}

function buildContextPreviewHtml(svgSource, name) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #f2f1ed; padding: 24px; font-family: system-ui, -apple-system, sans-serif; color: #1f1f1d; width: 1520px; }
  h1 { font-size: 16px; font-weight: 700; margin-bottom: 16px; }
  .section-label { font-size: 12px; font-weight: 600; color: #555; margin-bottom: 6px; }
  .top-row { display: grid; grid-template-columns: 720px 210px 510px; gap: 20px; margin-bottom: 24px; align-items: start; }
  .bottom-row { display: grid; grid-template-columns: 720px 720px; gap: 20px; align-items: start; }
  .card { background: #fff; padding: 12px; border-radius: 10px; box-shadow: 0 2px 10px rgba(0,0,0,0.06); }
  .frame { position: relative; overflow: hidden; border-radius: 6px; background: #ddd; }
  /* 1440x900 desktop hero scaled 0.48x -> 691x432 */
  .hero-desktop { width: 691px; height: 432px; }
  .hero-desktop .inner { width: 1440px; height: 900px; transform: scale(0.48); transform-origin: 0 0; }
  /* 390x844 mobile hero scaled 0.48x -> 187x405 */
  .hero-mobile { width: 187px; height: 405px; }
  .hero-mobile .inner { width: 390px; height: 844px; transform: scale(0.48); transform-origin: 0 0; }
  /* OGP 500px preview (500x262) */
  .ogp-small { width: 486px; height: 255px; }
  /* OGP full aspect (1200x630 scaled 0.58x -> 696x365) */
  .ogp-full { width: 696px; height: 365px; }
  .ogp-full .inner { width: 1200px; height: 630px; transform: scale(0.58); transform-origin: 0 0; }
  /* Slide 16:9 with dummy title overlay (1280x720 scaled 0.54x -> 691x389) */
  .slide-frame { width: 691px; height: 389px; }
  .slide-frame .inner { width: 1280px; height: 720px; transform: scale(0.54); transform-origin: 0 0; position: relative; }
  .dummy-title-box {
    position: absolute; left: 68px; top: 56px; width: 520px;
    pointer-events: none;
  }
  .dummy-kicker { width: 140px; height: 14px; border-radius: 4px; background: rgba(20, 20, 20, 0.45); margin-bottom: 14px; }
  .dummy-h1 { width: 480px; height: 44px; border-radius: 6px; background: rgba(20, 20, 20, 0.72); margin-bottom: 12px; }
  .dummy-sub { width: 340px; height: 22px; border-radius: 4px; background: rgba(20, 20, 20, 0.42); }
</style>
</head>
<body>
  <h1>Context Preview: ${escapeHtmlAttr(name)}</h1>
  <div class="top-row">
    <div class="card">
      <div class="section-label">Web Hero — Desktop (1440×900, xMidYMid slice)</div>
      <div class="frame hero-desktop"><div class="inner">${wrapSvgIframe(svgSource, { slice: true })}</div></div>
    </div>
    <div class="card">
      <div class="section-label">Web Hero — Mobile (390×844)</div>
      <div class="frame hero-mobile"><div class="inner">${wrapSvgIframe(svgSource, { slice: true })}</div></div>
    </div>
    <div class="card">
      <div class="section-label">OGP Card — Small (~500px wide)</div>
      <div class="frame ogp-small">${wrapSvgIframe(svgSource, { slice: true })}</div>
    </div>
  </div>
  <div class="bottom-row">
    <div class="card">
      <div class="section-label">OGP Card — Full Ratio (1200×630)</div>
      <div class="frame ogp-full"><div class="inner">${wrapSvgIframe(svgSource, { slice: true })}</div></div>
    </div>
    <div class="card">
      <div class="section-label">Slide Frame — 16:9 (1280×720 + dummy title overlay)</div>
      <div class="frame slide-frame">
        <div class="inner">
          ${wrapSvgIframe(svgSource)}
          <div class="dummy-title-box">
            <div class="dummy-kicker"></div>
            <div class="dummy-h1"></div>
            <div class="dummy-sub"></div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildFourPanelHtml(svgSource, palettes, panelW, panelH, photoDataUrl = null, fit = 'cover') {
  const activePalettes = photoDataUrl ? palettes.slice(0, 3) : palettes.slice(0, 4);
  const imgFit = fit === 'cover' ? 'cover' : 'contain';
  const svgPanels = activePalettes
    .map((key) => `<div class="panel">${wrapSvgIframe(applyPalette(svgSource, key, { bake: false }))}</div>`)
    .join('\n');

  const photoPanel = photoDataUrl
    ? `<div class="panel"><img src="${photoDataUrl}" alt="Reference photo" /><span class="tag">SOURCE PHOTO</span></div>`
    : '';

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #ffffff; padding: 12px; }
  .grid { display: grid; grid-template-columns: ${panelW}px ${panelW}px; gap: 12px; }
  .panel { width: ${panelW}px; height: ${panelH}px; overflow: hidden; position: relative; background: #1e1e1c; }
  .panel img { display: block; width: 100%; height: 100%; object-fit: ${imgFit}; }
  .tag {
    position: absolute; left: 12px; top: 12px;
    background: rgba(20, 20, 20, 0.72); color: #fff;
    font: 600 12px/1 system-ui, sans-serif; padding: 6px 10px; border-radius: 999px;
    letter-spacing: 0.04em;
  }
</style>
</head>
<body>
  <div class="grid">${photoPanel}${svgPanels}</div>
</body>
</html>`;
}

function buildSingleCompareHtml(svgSource, panelW, panelH, photoDataUrl = null, fit = 'cover') {
  const imgFit = fit === 'cover' ? 'cover' : 'contain';
  const panels = photoDataUrl
    ? `<div class="panel"><img src="${photoDataUrl}" alt="Reference photo" /><span class="tag">SOURCE PHOTO</span></div>
       <div class="panel">${wrapSvgIframe(svgSource)}</div>`
    : `<div class="panel">${wrapSvgIframe(svgSource)}</div>`;
  const cols = photoDataUrl ? `${panelW}px ${panelW}px` : `${panelW}px`;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #ffffff; padding: 12px; }
  .grid { display: grid; grid-template-columns: ${cols}; gap: 12px; }
  .panel { width: ${panelW}px; height: ${panelH}px; overflow: hidden; position: relative; background: #1e1e1c; }
  .panel img { display: block; width: 100%; height: 100%; object-fit: ${imgFit}; }
  .tag {
    position: absolute; left: 12px; top: 12px;
    background: rgba(20, 20, 20, 0.72); color: #fff;
    font: 600 12px/1 system-ui, sans-serif; padding: 6px 10px; border-radius: 999px;
    letter-spacing: 0.04em;
  }
</style>
</head>
<body>
  <div class="grid">${panels}</div>
</body>
</html>`;
}

function buildThumbGridHtml(entries, thumbPalettes) {
  const cols = thumbPalettes.length;
  const totalW = cols * 320 + (cols - 1) * 16;
  const rows = entries
    .map(({ svg, vb }) => {
      const h = Math.max(90, Math.round(320 / vb.ratio));
      const cells = thumbPalettes
        .map((pk) => `<div class="thumb" style="height:${h}px">${wrapSvgIframe(applyPalette(svg, pk, { bake: false }))}</div>`)
        .join('');
      return `<div class="row">${cells}</div>`;
    })
    .join('\n');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #f4f4f2; padding: 20px; }
  .wrap { display: flex; flex-direction: column; gap: 16px; width: ${totalW}px; }
  .row { display: grid; grid-template-columns: repeat(${cols}, 320px); gap: 16px; }
  .thumb { width: 320px; border-radius: 6px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }
</style>
</head>
<body><div class="wrap">${rows}</div></body>
</html>`;
}

function checkPaletteContrast(svgSource, name, palettes, minContrastL) {
  const usedTokens = new Set();
  for (const m of svgSource.matchAll(/var\(\s*(--art-(?:light|[1-5])(?:-shade)?)\b/g)) {
    usedTokens.add(m[1]);
  }
  const ratios = extractShadeRatios(svgSource);
  const warnings = [];
  for (const pk of palettes) {
    const tokens = resolveTokens(pk, ratios);
    const bgL = hexToOklabL(tokens['--art-bg']);
    for (const tok of usedTokens) {
      if (!tokens[tok]) continue;
      const tokL = hexToOklabL(tokens[tok]);
      const deltaL = Math.abs(tokL - bgL);
      if (deltaL < minContrastL) {
        warnings.push({
          name,
          palette: pk,
          token: tok,
          deltaL: Number(deltaL.toFixed(3)),
          threshold: minContrastL,
        });
      }
    }
  }
  return warnings;
}

async function computeCanvasMetrics(page, svgSource, vb, safeAreaSpec) {
  const sampleW = 320;
  const sampleH = Math.max(60, Math.round(sampleW / vb.ratio));
  const safeRect = resolveSafeAreaRect(safeAreaSpec, sampleW, sampleH);
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgSource)}`;
  const targetBg = extractTargetBgRgb(svgSource);

  return page.evaluate(
    async ({ url, w, h, bg, safe }) => {
      const img = new Image();
      img.src = url;
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('Failed to load SVG into <img>'));
      });
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      const bgR = bg ? bg[0] : data[0];
      const bgG = bg ? bg[1] : data[1];
      const bgB = bg ? bg[2] : data[2];
      const tol = 18;
      let bgCount = 0;
      const quadInk = [0, 0, 0, 0];
      const quadTot = [0, 0, 0, 0];
      let safeInk = 0;
      let safeTot = 0;
      const halfW = w / 2;
      const halfH = h / 2;

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const isBg =
            Math.abs(data[i] - bgR) <= tol &&
            Math.abs(data[i + 1] - bgG) <= tol &&
            Math.abs(data[i + 2] - bgB) <= tol;
          const q = (y >= halfH ? 2 : 0) + (x >= halfW ? 1 : 0);
          quadTot[q]++;
          if (isBg) bgCount++;
          else quadInk[q]++;

          if (safe && x >= safe.x && x < safe.x + safe.w && y >= safe.y && y < safe.y + safe.h) {
            safeTot++;
            if (!isBg) safeInk++;
          }
        }
      }
      return {
        imgStandaloneOk: img.complete && img.naturalWidth > 0,
        negativeSpaceRatio: Number((bgCount / (w * h)).toFixed(3)),
        quadrantInkDensity: quadInk.map((c, idx) => Number((c / quadTot[idx]).toFixed(3))),
        safeAreaInkDensity: safe && safeTot > 0 ? Number((safeInk / safeTot).toFixed(3)) : null,
      };
    },
    { url: dataUrl, w: sampleW, h: sampleH, bg: targetBg, safe: safeRect },
  );
}

async function verifyParentThemeReactivity(page, svgSource) {
  const overrideTokens = PALETTES['deep-teal'].tokens;
  const cssVars = Object.entries(overrideTokens)
    .filter(([k]) => !k.endsWith('-shade'))
    .map(([k, v]) => `${k}: ${v};`)
    .join(' ');

  // Compare rendered shade RGB before vs after parent base override
  await page.setContent(`<!doctype html><html><body style="margin:0"><div class="host">${svgSource}</div></body></html>`, { waitUntil: 'load' });
  const defaultShade = await page.evaluate(() => {
    const el = document.querySelector('svg g[class$="-root"] [fill*="-shade"]');
    return el ? getComputedStyle(el).fill : null;
  });

  await page.setContent(
    `<!doctype html><html><body style="margin:0"><div class="host" style="${cssVars}">${svgSource}</div></body></html>`,
    { waitUntil: 'load' },
  );
  const overridden = await page.evaluate(() => {
    const svg = document.querySelector('svg');
    const bgRect = svg?.querySelector('[fill*="--art-bg"]');
    const shadeEl = svg?.querySelector('g[class$="-root"] [fill*="-shade"]');
    return {
      bgFill: bgRect ? getComputedStyle(bgRect).fill : null,
      shadeFill: shadeEl ? getComputedStyle(shadeEl).fill : null,
      bgMatchesDeepTeal: bgRect ? getComputedStyle(bgRect).fill === 'rgb(58, 130, 119)' : false,
    };
  });

  const hasShadeElements = overridden.shadeFill !== null;
  const shadeTracksHost = !hasShadeElements || (overridden.shadeFill !== defaultShade && overridden.shadeFill.startsWith('oklch('));
  return { ...overridden, shadeTracksHost };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.minNegativeSpace === null) {
    // Do not penalize tight close-ups / strict crop fidelity when comparing against a reference photo
    opts.minNegativeSpace = opts.photo ? 0 : 0.3;
  }
  if (opts.files.length === 0) {
    console.error(
      'Usage: node render-qa.mjs [--out <dir>] [--photo <ref.jpg>] [--single] [--custom] [--palettes p1,p2,p3,p4] [--thumb-palettes all|2] [--min-negative-space 0.3] [--safe-area left|right|top|x,y,w,h] [--max-safe-area-ink 0.15] [--min-contrast-l 0.1] <file.svg...>',
    );
    process.exit(2);
  }

  const outDir = path.resolve(opts.outDir);
  fs.mkdirSync(outDir, { recursive: true });

  const photoDataUrl = opts.photo ? photoToDataUrl(opts.photo) : null;

  const entries = opts.files.map((file) => {
    const abs = path.resolve(file);
    const svg = fs.readFileSync(abs, 'utf8');
    const name = path.basename(file, '.svg');
    return {
      name,
      file: abs,
      svg,
      vb: parseViewBox(svg),
      lint: lintSvg(svg, path.basename(file), { allowCustomViewBox: opts.allowCustomViewBox }),
    };
  });

  if (opts.playground || opts.showcase) {
    const generated = [];
    if (opts.playground) {
      for (const entry of entries) {
        const dest = path.join(outDir, `${entry.name}-playground.html`);
        fs.writeFileSync(dest, buildPlaygroundHtml([entry], { title: `${entry.name} — i484-svg-art Playground`, isShowcase: false }), 'utf8');
        generated.push(dest);
      }
    }
    if (opts.showcase) {
      const dest = path.join(outDir, 'index.html');
      fs.writeFileSync(dest, buildPlaygroundHtml(entries, { title: 'i484-svg-art Interactive Showcase', isShowcase: true }), 'utf8');
      generated.push(dest);
    }
    console.log(JSON.stringify({ mode: opts.showcase ? 'showcase' : 'playground', generated }, null, 2));
    return;
  }

  const chromium = loadPlaywright();
  const browser = await chromium.launch();
  const cleanup = async () => {
    try { await browser.close(); } catch { /* ignore */ }
  };
  const onSignal = () => { cleanup().finally(() => process.exit(130)); };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  const printChecks = [];
  const metrics = [];
  const themeChecks = [];
  const contrastWarnings = [];
  const photoChecks = [];

  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 920 }, deviceScaleFactor: 1 });

    // 1. Isolated iframe comparison sheets
    for (const entry of entries) {
      const panelW = opts.single && !photoDataUrl ? Math.min(1280, Math.round(entry.vb.width)) : 782;
      const panelH = Math.max(160, Math.round(panelW / entry.vb.ratio));
      if (opts.single) {
        const vw = photoDataUrl ? panelW * 2 + 36 : panelW + 24;
        const vh = panelH + 24;
        await page.setViewportSize({ width: vw, height: vh });
        await page.setContent(buildSingleCompareHtml(entry.svg, panelW, panelH, photoDataUrl, opts.fit), { waitUntil: 'load', timeout: 30000 });
        await page.screenshot({ path: path.join(outDir, `${entry.name}-sheet.png`), clip: { x: 0, y: 0, width: vw, height: vh }, timeout: 30000 });
      } else {
        const vw = panelW * 2 + 36;
        const vh = panelH * 2 + 36;
        await page.setViewportSize({ width: vw, height: vh });
        await page.setContent(buildFourPanelHtml(entry.svg, opts.palettes, panelW, panelH, photoDataUrl, opts.fit), { waitUntil: 'load', timeout: 30000 });
        await page.screenshot({ path: path.join(outDir, `${entry.name}-sheet.png`), clip: { x: 0, y: 0, width: vw, height: vh }, timeout: 30000 });
      }
    }

    // 2. 320px thumbnail grid (all 4 palettes by default)
    const thumbW = opts.thumbPalettes.length * 320 + (opts.thumbPalettes.length - 1) * 16 + 40;
    await page.setViewportSize({ width: thumbW, height: 600 });
    await page.setContent(buildThumbGridHtml(entries, opts.thumbPalettes), { waitUntil: 'load', timeout: 30000 });
    await page.screenshot({ path: path.join(outDir, 'thumbnails-check.png'), fullPage: true, timeout: 30000 });

    // 3. Quantitative metrics, safe-area gate, craft/sliver-gap & adjacency checks, photo overlay QA, theme reactivity, OKLab contrast
    await page.setViewportSize({ width: 1280, height: 720 });
    for (const entry of entries) {
      const xmlWellFormedOk = await page.evaluate((src) => {
        const doc = new DOMParser().parseFromString(src, 'image/svg+xml');
        return !doc.querySelector('parsererror');
      }, entry.svg);
      const m = await computeCanvasMetrics(page, entry.svg, entry.vb, opts.safeArea);
      const craft = await analyzeCraftAndAdjacency(page, entry.svg, entry.vb, opts.minContrastL);
      const negativeSpacePass = m.negativeSpaceRatio >= opts.minNegativeSpace;
      const safeAreaPass = m.safeAreaInkDensity === null || m.safeAreaInkDensity <= opts.maxSafeAreaInk;
      metrics.push({ name: entry.name, xmlWellFormedOk, ...m, ...craft, negativeSpacePass, safeAreaPass });

      if (photoDataUrl) {
        const pm = await analyzePhotoMatch(page, entry.svg, photoDataUrl, entry.vb, { fit: opts.fit });
        photoChecks.push({ name: entry.name, ...pm.metrics });
        writeDataUrlPng(path.join(outDir, `${entry.name}-overlay.png`), pm.overlayPng);
      }

      const tc = await verifyParentThemeReactivity(page, entry.svg);
      themeChecks.push({ name: entry.name, ...tc });

      contrastWarnings.push(...checkPaletteContrast(entry.svg, entry.name, opts.palettes, opts.minContrastL));
    }

    // 4. @media print check & print screenshot for ALL input files
    await page.emulateMedia({ media: 'print' });
    for (const entry of entries) {
      const pw = Math.max(1, Math.round(entry.vb.width));
      const ph = Math.max(1, Math.round(entry.vb.height));
      await page.setViewportSize({ width: pw, height: ph });
      await page.setContent(
        `<!doctype html><html><body style="margin:0">${applyPalette(entry.svg, 'deep-teal', { bake: false })}</body></html>`,
        { waitUntil: 'load', timeout: 30000 },
      );
      const grainDisplay = await page.evaluate(() => {
        const el = document.querySelector('.art-grain');
        return el ? getComputedStyle(el).display : 'none';
      });
      printChecks.push({ name: entry.name, grainDisplay });
      await page.screenshot({ path: path.join(outDir, `${entry.name}-print.png`), clip: { x: 0, y: 0, width: pw, height: ph }, timeout: 30000 });
    }

    // 5. Real-world context preview (--context): desktop/mobile hero, OGP full/small, 16:9 slide overlay
    if (opts.context) {
      await page.emulateMedia({ media: 'screen' });
      await page.setViewportSize({ width: 1520, height: 980 });
      for (const entry of entries) {
        await page.setContent(buildContextPreviewHtml(entry.svg, entry.name), { waitUntil: 'load', timeout: 30000 });
        await page.screenshot({ path: path.join(outDir, `${entry.name}-context.png`), fullPage: true, timeout: 30000 });
      }
    }
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
    await cleanup();
  }

  const visionGatesPass =
    !opts.strictVision ||
    (metrics.every((m) => m.sliverGapCount === 0) &&
      photoChecks.every(
        (p) =>
          (p.missingMassRegions?.length ?? 0) === 0 &&
          Object.values(p.edgeBoundary || {}).every((eb) => eb.match),
      ));

  const report = {
    thresholds: {
      minNegativeSpace: opts.minNegativeSpace,
      safeArea: opts.safeArea,
      maxSafeAreaInk: opts.maxSafeAreaInk,
      minContrastL: opts.minContrastL,
      fit: opts.fit,
      strictVision: opts.strictVision,
    },
    lint: entries.map((e) => e.lint),
    metrics,
    photoChecks,
    themeChecks,
    contrastWarnings,
    printChecks,
    allPassed:
      entries.every((e) => e.lint.pass) &&
      metrics.every((m) => m.xmlWellFormedOk && m.imgStandaloneOk && m.negativeSpacePass && m.safeAreaPass) &&
      themeChecks.every((t) => t.bgMatchesDeepTeal && t.shadeTracksHost) &&
      printChecks.every((p) => p.grainDisplay === 'none') &&
      visionGatesPass,
  };
  fs.writeFileSync(path.join(outDir, 'qa-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));

  if (!report.allPassed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
