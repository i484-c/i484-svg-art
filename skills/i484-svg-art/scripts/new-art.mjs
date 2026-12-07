#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_SHADE_RATIOS, PALETTE_KEYS, loadPaletteSpec, resolveTokens } from './lib/palettes.mjs';
import { PRESETS, getPreset } from './lib/presets.mjs';

function parseArgs(argv) {
  const opts = {
    preset: '16:9',
    ns: null,
    outFile: null,
    palette: 'warm-ivory',
    label: 'Editorial geometric SVG artwork',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--preset') opts.preset = argv[++i];
    else if (a === '--ns') opts.ns = argv[++i];
    else if (a === '--out' || a === '-o') opts.outFile = argv[++i];
    else if (a === '--palette' || a === '-p') opts.palette = argv[++i];
    else if (a === '--label') opts.label = argv[++i];
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.ns || !opts.outFile) {
    console.error(
      `Usage: node new-art.mjs --preset ${Object.keys(PRESETS).join('|')} --ns <prefix> --out <dest.svg> [--palette ${PALETTE_KEYS.join('|')}] [--label "..."]`,
    );
    process.exit(2);
  }
  const ns = opts.ns.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!ns || ['art', 'svg', 'root'].includes(ns)) {
    console.error(`Invalid --ns "${opts.ns}". Use a short artwork-specific prefix (e.g. sky, arch, hero).`);
    process.exit(2);
  }

  const preset = getPreset(opts.preset);
  const tokens = resolveTokens(loadPaletteSpec(opts.palette, fs), DEFAULT_SHADE_RATIOS);

  const shadeInk = tokens['--art-shade-ink'] || '#000000';
  const supportsLines = Object.entries(DEFAULT_SHADE_RATIOS)
    .map(([baseKey, ratio]) => {
      const internalVar = baseKey.replace(/^--/, '--_') + '-shade';
      const pct = Math.round(ratio * 100);
      return `          ${internalVar}: color-mix(in oklch, var(${baseKey}, ${tokens[baseKey]}), var(--art-shade-ink, ${shadeInk}) ${pct}%);`;
    })
    .join('\n');

  const groundY = Math.round(preset.height * 0.75);
  const groundH = preset.height - groundY;
  const cx = Math.round(preset.width * 0.5);
  const blockW = Math.round(preset.width * 0.14);
  const blockH = Math.round(preset.height * 0.28);
  const blockY = groundY - blockH;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${preset.viewBox}" width="${preset.width}" height="${preset.height}" role="img" aria-label="${opts.label.replace(/"/g, '&quot;')}">
  <defs>
    <style>
      @supports (color: color-mix(in oklch, red, black)) {
        .${ns}-root {
${supportsLines}
        }
      }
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
    <!-- 1. Canvas background -->
    <rect width="${preset.width}" height="${preset.height}" fill="var(--art-bg, ${tokens['--art-bg']})" />

    <!-- 2. Replace placeholder 2-tone geometry with your artwork -->
    <g>
      <rect x="${cx - blockW}" y="${blockY}" width="${Math.round(blockW * 0.45)}" height="${blockH}" fill="var(--art-1-shade, var(--_art-1-shade, ${tokens['--art-1-shade']}))" />
      <rect x="${cx - blockW + Math.round(blockW * 0.45)}" y="${blockY}" width="${blockW - Math.round(blockW * 0.45)}" height="${blockH}" fill="var(--art-1, ${tokens['--art-1']})" />
      <rect x="0" y="${groundY}" width="${preset.width}" height="${groundH}" fill="var(--art-5, ${tokens['--art-5']})" />
    </g>

    <!-- 3. Opt-in subtle paper grain (auto-disabled on @media print) -->
    <rect class="art-grain" width="${preset.width}" height="${preset.height}" filter="url(#${ns}-grain)" />
  </g>
</svg>
`;

  const outPath = path.resolve(opts.outFile);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, svg, 'utf8');
  console.log(`Created scaffold ${outPath} (preset=${preset.name}, ns=${ns}, palette=${opts.palette})`);
}

main();
