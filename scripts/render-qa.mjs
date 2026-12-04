#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PALETTE_KEYS, applyPalette } from './lib/palettes.mjs';
import { lintSvg } from './lib/lint-core.mjs';

const require = createRequire(import.meta.url);

function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_MODULE,
    'playwright-chromium',
    'playwright',
    'playwright-core',
  ].filter(Boolean);

  for (const mod of candidates) {
    try {
      const pw = require(mod);
      if (pw?.chromium) return pw.chromium;
    } catch {
      // try next candidate
    }
  }
  throw new Error(
    'Playwright is not installed. Run "npm install" inside i484-svg-art or set PLAYWRIGHT_MODULE to a playwright-chromium / playwright module path.',
  );
}

function parseArgs(argv) {
  const opts = {
    outDir: '.qa-output',
    photo: null,
    single: false,
    palettes: PALETTE_KEYS,
    files: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' || a === '-o') opts.outDir = argv[++i];
    else if (a === '--photo') opts.photo = argv[++i];
    else if (a === '--single') opts.single = true;
    else if (a === '--palettes') opts.palettes = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    else if (!a.startsWith('--')) opts.files.push(a);
  }
  return opts;
}

function buildSingleCompareHtml(svgSource, photoDataUrl = null) {
  const panels = photoDataUrl
    ? `<div class="panel"><img src="${photoDataUrl}" alt="Reference photo" /><span class="tag">SOURCE PHOTO</span></div>
       <div class="panel">${svgSource}</div>`
    : `<div class="panel single">${svgSource}</div>`;
  const cols = photoDataUrl ? '1fr 1fr' : '1fr';
  const width = photoDataUrl ? 1576 : 1280;
  const height = photoDataUrl ? 440 : 720;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #ffffff; padding: 12px; }
  .grid { display: grid; grid-template-columns: ${cols}; gap: 12px; width: ${width}px; }
  .panel { width: ${photoDataUrl ? 782 : 1280}px; height: ${height}px; overflow: hidden; position: relative; background: #eee; }
  .panel img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .panel svg { display: block; width: 100%; height: 100%; }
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

function buildFourPanelHtml(svgSource, palettes, photoDataUrl = null) {
  const activePalettes = photoDataUrl ? palettes.slice(0, 3) : palettes.slice(0, 4);
  const svgPanels = activePalettes
    .map((key) => `<div class="panel">${applyPalette(svgSource, key, { bake: false })}</div>`)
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
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; width: 1576px; }
  .panel { width: 782px; height: 440px; overflow: hidden; position: relative; background: #eee; }
  .panel img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .panel svg { display: block; width: 100%; height: 100%; }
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

function buildThumbGridHtml(entries) {
  const rows = entries
    .map(
      ({ svg }) => `
      <div class="row">
        <div class="thumb">${applyPalette(svg, 'warm-ivory', { bake: false })}</div>
        <div class="thumb">${applyPalette(svg, 'deep-teal', { bake: false })}</div>
      </div>`,
    )
    .join('\n');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #f4f4f2; padding: 20px; }
  .wrap { display: flex; flex-direction: column; gap: 16px; width: 656px; }
  .row { display: grid; grid-template-columns: 320px 320px; gap: 16px; }
  .thumb { width: 320px; height: 180px; border-radius: 6px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }
  .thumb svg { display: block; width: 100%; height: 100%; }
</style>
</head>
<body><div class="wrap">${rows}</div></body>
</html>`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.files.length === 0) {
    console.error('Usage: node scripts/render-qa.mjs [--out <dir>] [--photo <ref.jpg>] [--palettes p1,p2,p3,p4] <file.svg...>');
    process.exit(2);
  }

  const outDir = path.resolve(opts.outDir);
  fs.mkdirSync(outDir, { recursive: true });

  let photoDataUrl = null;
  if (opts.photo) {
    const photoPath = path.resolve(opts.photo);
    const ext = path.extname(photoPath).toLowerCase() === '.png' ? 'image/png' : 'image/jpeg';
    photoDataUrl = `data:${ext};base64,${fs.readFileSync(photoPath).toString('base64')}`;
  }

  const entries = opts.files.map((file) => {
    const abs = path.resolve(file);
    const svg = fs.readFileSync(abs, 'utf8');
    const name = path.basename(file, '.svg');
    return { name, file: abs, svg, lint: lintSvg(svg, path.basename(file)) };
  });

  const chromium = loadPlaywright();
  const browser = await chromium.launch();
  const printChecks = [];

  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 920 }, deviceScaleFactor: 1 });

    // 1. 2x2 palette comparison (or 1:1 single comparison when --single is set)
    for (const entry of entries) {
      if (opts.single) {
        const vw = photoDataUrl ? 1600 : 1304;
        const vh = photoDataUrl ? 464 : 744;
        await page.setViewportSize({ width: vw, height: vh });
        await page.setContent(buildSingleCompareHtml(entry.svg, photoDataUrl), { waitUntil: 'load' });
        await page.screenshot({
          path: path.join(outDir, `${entry.name}-sheet.png`),
          clip: { x: 0, y: 0, width: vw, height: vh },
        });
      } else {
        await page.setViewportSize({ width: 1600, height: 920 });
        await page.setContent(buildFourPanelHtml(entry.svg, opts.palettes, photoDataUrl), { waitUntil: 'load' });
        await page.screenshot({
          path: path.join(outDir, `${entry.name}-sheet.png`),
          clip: { x: 0, y: 0, width: 1600, height: 916 },
        });
      }
    }

    // 2. 320px thumbnail check
    await page.setViewportSize({ width: 700, height: Math.max(240, entries.length * 196 + 40) });
    await page.setContent(buildThumbGridHtml(entries), { waitUntil: 'load' });
    await page.screenshot({
      path: path.join(outDir, 'thumbnails-check.png'),
      fullPage: true,
    });

    // 3. @media print check on first SVG
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.emulateMedia({ media: 'print' });
    const first = entries[0];
    await page.setContent(
      `<!doctype html><html><body style="margin:0">${applyPalette(first.svg, 'deep-teal', { bake: false })}</body></html>`,
      { waitUntil: 'load' },
    );
    const grainDisplay = await page.evaluate(() => {
      const el = document.querySelector('.art-grain');
      return el ? getComputedStyle(el).display : 'none';
    });
    printChecks.push({ name: first.name, grainDisplay });
    await page.screenshot({
      path: path.join(outDir, `${first.name}-print.png`),
      clip: { x: 0, y: 0, width: 1280, height: 720 },
    });
  } finally {
    await browser.close();
  }

  const report = {
    lint: entries.map((e) => e.lint),
    printChecks,
    allPassed: entries.every((e) => e.lint.pass) && printChecks.every((p) => p.grainDisplay === 'none'),
  };
  fs.writeFileSync(path.join(outDir, 'qa-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));

  if (!report.allPassed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
