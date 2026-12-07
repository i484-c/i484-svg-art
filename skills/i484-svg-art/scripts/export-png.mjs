#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { applyPalette, loadPaletteSpec, PALETTE_KEYS } from './lib/palettes.mjs';
import { PRESETS, getPreset } from './lib/presets.mjs';
import { loadPlaywright } from './lib/playwright-loader.mjs';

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
    if (a === '--in' || a === '-i') opts.inFile = argv[++i];
    else if (a === '--out' || a === '-o') opts.outFile = argv[++i];
    else if (a === '--palette' || a === '-p') opts.palette = argv[++i];
    else if (a === '--scale' || a === '-s') opts.scale = Number(argv[++i]);
    else if (a === '--preset') opts.preset = argv[++i];
    else if (a === '--no-grain') opts.grain = false;
    else if (a === '--grain') opts.grain = true;
    else if (a.startsWith('--grain=')) opts.grain = a.slice('--grain='.length) !== 'false';
  }
  return opts;
}

function parseViewBox(svgSource) {
  const m = svgSource.match(/\bviewBox="\s*([0-9.-]+)\s+([0-9.-]+)\s+([0-9.]+)\s+([0-9.]+)\s*"/);
  if (!m) return null;
  return {
    width: Math.round(parseFloat(m[3])),
    height: Math.round(parseFloat(m[4])),
    viewBox: `${m[1]} ${m[2]} ${m[3]} ${m[4]}`,
  };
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
  const vb = parseViewBox(svg);

  let width = vb?.width ?? 1280;
  let height = vb?.height ?? 720;
  if (opts.preset) {
    const preset = getPreset(opts.preset);
    width = preset.width;
    height = preset.height;
    if (vb && (vb.width !== preset.width || vb.height !== preset.height)) {
      console.warn(
        `WARN: SVG viewBox (${vb.width}x${vb.height}) does not match preset "${opts.preset}" (${preset.width}x${preset.height}); rendering with center slice crop.`,
      );
    }
  }

  if (opts.palette) {
    svg = applyPalette(svg, loadPaletteSpec(opts.palette, fs), { bake: false, stripGrain: !opts.grain });
  } else if (!opts.grain) {
    svg = svg
      .replace(/\s*<rect[^>]*class="[^"]*art-grain[^"]*"[^>]*\/>\s*/g, '\n')
      .replace(/\s*<filter[^>]*id="[^"]*grain[^"]*"[\s\S]*?<\/filter>\s*/g, '\n');
  }

  const styledSvg = svg.replace(
    /<svg\b/,
    '<svg preserveAspectRatio="xMidYMid slice" style="display:block;width:100%;height:100%"',
  );
  const html = `<!doctype html><html><body style="margin:0;overflow:hidden;width:${width}px;height:${height}px">${styledSvg}</body></html>`;

  const chromium = loadPlaywright();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: opts.scale,
    });
    await page.setContent(html, { waitUntil: 'load' });
    const outPath = path.resolve(opts.outFile);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    await page.screenshot({ path: outPath, clip: { x: 0, y: 0, width, height } });
    console.log(
      `Exported ${outPath} (${width * opts.scale}x${height * opts.scale}px, scale=${opts.scale}x, grain=${opts.grain}${opts.palette ? `, palette=${opts.palette}` : ''})`,
    );
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
