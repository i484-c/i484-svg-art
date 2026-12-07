#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_SHADE_RATIOS, PALETTE_KEYS, loadPaletteSpec, resolveTokens } from './lib/palettes.mjs';
import { PRESETS, getPreset } from './lib/presets.mjs';
import { escapeHtmlAttr, parseViewBoxArg } from './lib/svg-utils.mjs';

const RESERVED_NS = new Set(['art', 'svg', 'root']);

function parseArgs(argv) {
  const opts = {
    preset: null,
    viewbox: null,
    guide: null,
    ns: null,
    outFile: null,
    palette: null,
    moods: false,
    label: 'Editorial geometric SVG artwork',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for flag "${a}"`);
      return argv[++i];
    };
    if (a === '--preset') opts.preset = nextVal();
    else if (a === '--viewbox') opts.viewbox = nextVal();
    else if (a === '--guide') opts.guide = nextVal();
    else if (a === '--ns') opts.ns = nextVal();
    else if (a === '--out' || a === '-o') opts.outFile = nextVal();
    else if (a === '--palette' || a === '-p') opts.palette = nextVal();
    else if (a === '--moods') opts.moods = true;
    else if (a === '--label') opts.label = nextVal();
    else if (a.startsWith('-')) throw new Error(`Unknown flag "${a}"`);
  }
  return opts;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }
  if (!opts.ns || !opts.outFile) {
    console.error(
      `Usage: node new-art.mjs [--preset ${Object.keys(PRESETS).join('|')} | --viewbox WxH | --guide ref-guide.json] --ns <prefix> --out <dest.svg> [--palette ${PALETTE_KEYS.join('|')}|ref-palette.json] [--label "..."]`,
    );
    process.exit(2);
  }

  const ns = opts.ns.trim();
  if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(ns) || RESERVED_NS.has(ns.toLowerCase())) {
    console.error(`Invalid --ns "${opts.ns}". Must start with a letter, use [a-zA-Z0-9_-], and not be reserved (art, svg, root).`);
    process.exit(2);
  }

  let width;
  let height;
  let viewBox;
  let frameName;
  let guidePalette = null;

  if (opts.guide) {
    const guideData = JSON.parse(fs.readFileSync(path.resolve(opts.guide), 'utf8'));
    if (guideData?.target?.width && guideData?.target?.height) {
      width = Math.round(Number(guideData.target.width));
      height = Math.round(Number(guideData.target.height));
      viewBox = guideData.target.viewBox || `0 0 ${width} ${height}`;
      frameName = `guide:${width}x${height}`;
    }
    if (guideData?.suggestedPalette) {
      guidePalette = guideData.suggestedPalette;
    }
  }

  if (opts.viewbox) {
    const dim = parseViewBoxArg(opts.viewbox);
    width = dim.width;
    height = dim.height;
    viewBox = `0 0 ${width} ${height}`;
    frameName = `${width}x${height}`;
  } else if (opts.preset || !width) {
    const preset = getPreset(opts.preset || '16:9');
    width = preset.width;
    height = preset.height;
    viewBox = preset.viewBox;
    frameName = preset.name;
  }

  const paletteSource = opts.palette
    ? loadPaletteSpec(opts.palette, fs)
    : (guidePalette ? loadPaletteSpec(guidePalette, fs) : 'warm-ivory');
  const tokens = resolveTokens(paletteSource, DEFAULT_SHADE_RATIOS);

  const shadeInk = tokens['--art-shade-ink'] || '#000000';
  const supportsLines = Object.entries(DEFAULT_SHADE_RATIOS)
    .map(([baseKey, ratio]) => {
      const internalVar = baseKey.replace(/^--/, '--_') + '-shade';
      const pct = Math.round(ratio * 100);
      return `          ${internalVar}: color-mix(in oklch, var(${baseKey}, ${tokens[baseKey]}), var(--art-shade-ink, ${shadeInk}) ${pct}%);`;
    })
    .join('\n');

  const groundY = Math.round(height * 0.75);
  const groundH = height - groundY;
  const cx = Math.round(width * 0.5);
  const blockW = Math.round(width * 0.14);
  const blockH = Math.round(height * 0.28);
  const blockY = groundY - blockH;

  const moodCss = opts.moods
    ? `
      .art-mood-night-only { opacity: 0; pointer-events: none; }
      [data-mood="night"] .art-mood-night-only { opacity: 1; }
      .art-mood-day-only { opacity: 1; }
      [data-mood="night"] .art-mood-day-only { opacity: 0; }`
    : '';
  const moodNightEl = opts.moods
    ? `\n      <circle class="art-mood-night-only" cx="${Math.round(width * 0.82)}" cy="${Math.round(height * 0.18)}" r="${Math.max(12, Math.round(height * 0.035))}" fill="var(--art-light, ${tokens['--art-light']})" />`
    : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${width}" height="${height}" role="img" aria-label="${escapeHtmlAttr(opts.label)}">
  <defs>
    <style>
      @supports (color: color-mix(in oklch, red, black)) {
        .${ns}-root {
${supportsLines}
        }
      }${moodCss}
      .art-grain {
        opacity: 0.045;
        mix-blend-mode: multiply;
        pointer-events: none;
      }
      @media print {
        .art-grain { display: none; }
      }
    </style>

    <filter id="${ns}-grain" x="0%" y="0%" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.82" numOctaves="3" stitchTiles="stitch" />
      <feColorMatrix type="saturate" values="0" />
    </filter>
  </defs>

  <g class="${ns}-root">
    <!-- Depth 0: Sky / Canvas background -->
    <g data-depth="0">
      <rect width="${width}" height="${height}" fill="var(--art-bg, ${tokens['--art-bg']})" />${moodNightEl}
    </g>

    <!-- Depth 1: Distant silhouettes -->
    <g data-depth="1" />

    <!-- Depth 2: Midground structures -->
    <g data-depth="2" />

    <!-- Depth 3: Primary focal subject (replace placeholder 2-tone geometry) -->
    <g data-depth="3" data-group="subject">
      <rect x="${cx - blockW}" y="${blockY}" width="${blockW}" height="${blockH}" fill="var(--art-1-shade, var(--_art-1-shade, ${tokens['--art-1-shade']}))" />
      <rect x="${cx - blockW + Math.round(blockW * 0.45)}" y="${blockY}" width="${blockW - Math.round(blockW * 0.45)}" height="${blockH}" fill="var(--art-1, ${tokens['--art-1']})" />
    </g>

    <!-- Depth 4: Foreground ground / landing / reflection -->
    <g data-depth="4" data-group="ground">
      <rect x="0" y="${groundY}" width="${width}" height="${groundH}" fill="var(--art-5, ${tokens['--art-5']})" />
    </g>

    <!-- Opt-in subtle paper grain (auto-disabled on @media print) -->
    <rect class="art-grain" width="${width}" height="${height}" filter="url(#${ns}-grain)" />
  </g>
</svg>
`;

  const outPath = path.resolve(opts.outFile);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, svg, 'utf8');
  console.log(`Created scaffold ${outPath} (frame=${frameName}, ns=${ns}, palette=${opts.palette || (guidePalette ? 'guide' : 'warm-ivory')})`);
}

main();
