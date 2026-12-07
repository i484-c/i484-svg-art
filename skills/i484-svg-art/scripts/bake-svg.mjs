#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { applyPalette, loadPaletteSpec, namespaceSvgIds, PALETTE_KEYS } from './lib/palettes.mjs';

function parseArgs(argv) {
  const opts = {
    inFile: null,
    outFile: null,
    palette: 'warm-ivory',
    bake: false,
    stripGrain: false,
    ns: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--in' || a === '-i') opts.inFile = argv[++i];
    else if (a === '--out' || a === '-o') opts.outFile = argv[++i];
    else if (a === '--palette' || a === '-p') opts.palette = argv[++i];
    else if (a === '--ns') opts.ns = argv[++i];
    else if (a === '--bake') opts.bake = true;
    else if (a === '--strip-grain') opts.stripGrain = true;
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
if (!opts.inFile || !opts.outFile) {
  console.error(
    `Usage: node scripts/bake-svg.mjs --in <src.svg> --out <dest.svg> [--palette ${PALETTE_KEYS.join('|')}] [--bake] [--ns <prefix>] [--strip-grain]`,
  );
  process.exit(2);
}

let svg = fs.readFileSync(path.resolve(opts.inFile), 'utf8');
const paletteSpec = loadPaletteSpec(opts.palette, fs);
svg = applyPalette(svg, paletteSpec, { bake: opts.bake, stripGrain: opts.stripGrain });
if (opts.ns) {
  svg = namespaceSvgIds(svg, opts.ns);
}

const outPath = path.resolve(opts.outFile);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, svg, 'utf8');
console.log(`Wrote ${outPath} (palette=${opts.palette}, bake=${opts.bake}, stripGrain=${opts.stripGrain}${opts.ns ? `, ns=${opts.ns}` : ''})`);
