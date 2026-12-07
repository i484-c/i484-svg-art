#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { applyPalette, derivePaletteFromSeed, loadPaletteSpec, namespaceSvgIds, PALETTE_KEYS } from './lib/palettes.mjs';

function parseArgs(argv) {
  const opts = {
    inFile: null,
    outFile: null,
    palette: 'warm-ivory',
    seed: null,
    bg: '#F6F4F0',
    bake: false,
    stripGrain: false,
    ns: null,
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
    else if (a === '--seed') opts.seed = nextVal();
    else if (a === '--bg') opts.bg = nextVal();
    else if (a === '--ns') opts.ns = nextVal();
    else if (a === '--bake') opts.bake = true;
    else if (a === '--no-bake') opts.bake = false;
    else if (a === '--strip-grain') opts.stripGrain = true;
    else if (a.startsWith('-')) throw new Error(`Unknown flag "${a}"`);
  }
  return opts;
}

let opts;
try {
  opts = parseArgs(process.argv.slice(2));
} catch (err) {
  console.error(err.message);
  process.exit(2);
}

if (!opts.inFile || !opts.outFile) {
  console.error(
    `Usage: node scripts/bake-svg.mjs --in <src.svg> --out <dest.svg> [--palette ${PALETTE_KEYS.join('|')}|ref-palette.json] [--bake] [--ns <prefix>] [--strip-grain]`,
  );
  process.exit(2);
}

let svg = fs.readFileSync(path.resolve(opts.inFile), 'utf8');
const paletteSpec = opts.seed
  ? derivePaletteFromSeed(opts.seed, opts.bg)
  : loadPaletteSpec(opts.palette, fs);
svg = applyPalette(svg, paletteSpec, { bake: opts.bake, stripGrain: opts.stripGrain });
if (opts.ns) {
  svg = namespaceSvgIds(svg, opts.ns);
}

const outPath = path.resolve(opts.outFile);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, svg, 'utf8');
console.log(`Wrote ${outPath} (palette=${opts.seed ? `seed:${opts.seed}` : opts.palette}, bake=${opts.bake}, stripGrain=${opts.stripGrain}${opts.ns ? `, ns=${opts.ns}` : ''})`);
