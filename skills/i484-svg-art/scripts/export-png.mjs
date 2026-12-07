#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { applyPalette, loadPaletteSpec, PALETTE_KEYS } from './lib/palettes.mjs';
import { PRESETS, getPreset } from './lib/presets.mjs';
import { loadPlaywright } from './lib/playwright-loader.mjs';
import { extractRootSvgDimensions, parseViewBox, stripGrainFromSvg, updateRootSvgAttrs } from './lib/svg-utils.mjs';

function parseArgs(argv) {
  const opts = {
    inFile: null,
    outFile: null,
    palette: null,
    scale: 1,
    preset: null,
    grain: true,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for flag "${a}"`);
      return argv[++i];
    };
    if (a === '--in' || a === '-i') opts.inFile = nextVal();
    else if (a === '--out' || a === '-o') opts.outFile = nextVal();
    else if (a === '--palette' || a === '-p') opts.palette = nextVal();
    else if (a === '--scale' || a === '-s') opts.scale = Number(nextVal());
    else if (a === '--preset') opts.preset = nextVal();
    else if (a === '--no-grain') opts.grain = false;
    else if (a === '--grain') opts.grain = true;
    else if (a.startsWith('--grain=')) opts.grain = a.slice('--grain='.length) !== 'false';
    else if (a.startsWith('-')) throw new Error(`Unknown flag "${a}"`);
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.inFile || !opts.outFile) {
    console.error(
      `Usage: node export-png.mjs --in <src.svg> --out <dest.png> [--preset ${Object.keys(PRESETS).join('|')}] [--palette ${PALETTE_KEYS.join('|')}] [--scale 1|2] [--no-grain]`,
    );
    process.exit(2);
  }
  if (![1, 2].includes(opts.scale)) {
    console.error(`Invalid --scale "${opts.scale}". Use 1 or 2.`);
    process.exit(2);
  }

  let svg = fs.readFileSync(path.resolve(opts.inFile), 'utf8');
  const vb = parseViewBox(svg, null);
  const rootDim = extractRootSvgDimensions(svg);

  // Prefer explicit root <svg width height> (e.g. from crop-svg --fit cover/extend) over raw viewBox
  let width = Math.max(1, Math.round(rootDim?.width ?? vb?.width ?? 1280));
  let height = Math.max(1, Math.round(rootDim?.height ?? vb?.height ?? 720));

  if (opts.preset) {
    const preset = getPreset(opts.preset);
    width = preset.width;
    height = preset.height;
    if (vb && (Math.round(vb.width) !== preset.width || Math.round(vb.height) !== preset.height)) {
      console.warn(
        `WARN: SVG viewBox (${vb.width}x${vb.height}) does not match preset "${opts.preset}" (${preset.width}x${preset.height}); rendering with center slice crop.`,
      );
    }
  }

  if (opts.palette) {
    svg = applyPalette(svg, loadPaletteSpec(opts.palette, fs), { bake: false, stripGrain: !opts.grain });
  } else if (!opts.grain) {
    svg = stripGrainFromSvg(svg);
  }

  const styledSvg = updateRootSvgAttrs(svg, {
    preserveAspectRatio: 'xMidYMid slice',
    style: 'display:block;width:100%;height:100%',
  });
  const html = `<!doctype html><html><body style="margin:0;overflow:hidden;width:${width}px;height:${height}px">${styledSvg}</body></html>`;

  const chromium = loadPlaywright();
  const browser = await chromium.launch();
  const cleanup = async () => {
    try { await browser.close(); } catch { /* ignore */ }
  };
  const onSignal = () => { cleanup().finally(() => process.exit(130)); };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: opts.scale,
    });
    await page.setContent(html, { waitUntil: 'load', timeout: 30000 });
    const outPath = path.resolve(opts.outFile);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    await page.screenshot({ path: outPath, clip: { x: 0, y: 0, width, height }, timeout: 30000 });
    console.log(
      `Exported ${outPath} (${width * opts.scale}x${height * opts.scale}px, scale=${opts.scale}x, grain=${opts.grain}${opts.palette ? `, palette=${opts.palette}` : ''})`,
    );
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
    await cleanup();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
