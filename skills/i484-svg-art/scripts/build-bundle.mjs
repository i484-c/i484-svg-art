#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { applyPalette, derivePaletteFromSeed, loadPaletteSpec, namespaceSvgIds, PALETTE_KEYS, resolveTokens } from './lib/palettes.mjs';
import { cropSvg } from './crop-svg.mjs';
import { parseViewBox } from './lib/svg-utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXPORT_PNG_SCRIPT = path.join(__dirname, 'export-png.mjs');

const MOBILE_RATIOS = {
  '4:5': { width: 800, height: 1000 },
  '9:16': { width: 720, height: 1280 },
};

/**
 * Multi-format bundle builder API (callable from CLI or Vite/Astro build hooks).
 * Emits: <ns>.desktop.svg, <ns>.mobile.svg, <ns>.ogp.png, <ns>.print.svg, manifest.json.
 */
export async function buildBundle({
  inFile,
  outDir,
  ns = 'art',
  focus = [0.5, 0.5],
  palette = null,
  seed = null,
  bg = '#F6F4F0',
  mobileRatio = '4:5',
  ogpScale = 2,
} = {}) {
  if (!inFile || !outDir) {
    throw new Error('buildBundle requires inFile and outDir');
  }
  if (!Object.hasOwn(MOBILE_RATIOS, mobileRatio)) {
    throw new Error(`Invalid --mobile-ratio "${mobileRatio}". Use 4:5 or 9:16.`);
  }
  if (![1, 2].includes(ogpScale)) {
    throw new Error(`Invalid --ogp-scale "${ogpScale}". Use 1 or 2.`);
  }

  const absIn = path.resolve(inFile);
  const absOut = path.resolve(outDir);
  fs.mkdirSync(absOut, { recursive: true });

  const rawSvg = fs.readFileSync(absIn, 'utf8');
  let paletteMode = 'source';
  let paletteName = 'source';
  let paletteTokens = null;

  if (seed) {
    paletteMode = 'seed';
    paletteName = seed;
    paletteTokens = derivePaletteFromSeed(seed, bg);
  } else if (palette) {
    const spec = loadPaletteSpec(palette, fs);
    paletteMode = typeof spec === 'string' ? 'preset' : 'json';
    paletteName = palette;
    paletteTokens = resolveTokens(spec);
  }

  const themed = paletteTokens ? applyPalette(rawSvg, paletteTokens, { bake: false, stripGrain: false }) : rawSvg;
  const nsSvg = namespaceSvgIds(themed, ns);

  // 1. Desktop 16:9 (theme-reactive)
  const desktopCrop = cropSvg(nsSvg, { preset: '16:9', fit: 'cover', focus });
  const desktopFile = `${ns}.desktop.svg`;
  fs.writeFileSync(path.join(absOut, desktopFile), desktopCrop.svg, 'utf8');

  // 2. Mobile 4:5 or 9:16 (theme-reactive)
  const mDim = MOBILE_RATIOS[mobileRatio];
  const mobileCrop = cropSvg(nsSvg, { viewbox: mDim, fit: 'cover', focus });
  const mobileFile = `${ns}.mobile.svg`;
  fs.writeFileSync(path.join(absOut, mobileFile), mobileCrop.svg, 'utf8');

  // 3. Print (baked HEX, grain stripped)
  const printSvg = paletteTokens
    ? applyPalette(nsSvg, paletteTokens, { bake: true, stripGrain: true })
    : applyPalette(nsSvg, 'warm-ivory', { bake: true, stripGrain: true });
  const printFile = `${ns}.print.svg`;
  fs.writeFileSync(path.join(absOut, printFile), printSvg, 'utf8');

  // 4. OGP PNG (1200x630 * ogpScale)
  const ogpFile = `${ns}.ogp.png`;
  const ogpOutPath = path.join(absOut, ogpFile);
  const ogpArgs = [
    EXPORT_PNG_SCRIPT,
    '--in',
    path.join(absOut, desktopFile),
    '--out',
    ogpOutPath,
    '--preset',
    'ogp',
    '--scale',
    String(ogpScale),
  ];
  execFileSync(process.execPath, ogpArgs, { stdio: 'pipe' });

  const focusArr = Array.isArray(focus) ? focus : String(focus).split(',').map((n) => Number(n.trim()));
  const manifest = {
    schemaVersion: 1,
    source: path.basename(absIn),
    namespace: ns,
    focus: focusArr,
    palette: {
      mode: paletteMode,
      name: paletteName,
      tokens: paletteTokens || {},
    },
    assets: {
      desktop: {
        file: desktopFile,
        viewBox: desktopCrop.viewBox,
        themeReactive: true,
      },
      mobile: {
        file: mobileFile,
        viewBox: mobileCrop.viewBox,
        themeReactive: true,
      },
      ogp: {
        file: ogpFile,
        width: 1200 * ogpScale,
        height: 630 * ogpScale,
      },
      print: {
        file: printFile,
        baked: true,
        grainStripped: true,
      },
    },
  };
  fs.writeFileSync(path.join(absOut, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return manifest;
}

function parseArgs(argv) {
  const opts = {
    inFile: null,
    outDir: null,
    ns: 'art',
    focus: '0.5,0.5',
    palette: null,
    seed: null,
    bg: '#F6F4F0',
    mobileRatio: '4:5',
    ogpScale: 2,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for flag "${a}"`);
      return argv[++i];
    };
    if (a === '--in' || a === '-i') opts.inFile = nextVal();
    else if (a === '--out' || a === '-o') opts.outDir = nextVal();
    else if (a === '--ns') opts.ns = nextVal();
    else if (a === '--focus') opts.focus = nextVal();
    else if (a === '--palette' || a === '-p') opts.palette = nextVal();
    else if (a === '--seed') opts.seed = nextVal();
    else if (a === '--bg') opts.bg = nextVal();
    else if (a === '--mobile-ratio') opts.mobileRatio = nextVal();
    else if (a === '--ogp-scale') opts.ogpScale = Number(nextVal());
    else if (a.startsWith('-')) throw new Error(`Unknown flag "${a}"`);
  }
  return opts;
}

const isMain = process.argv[1] && fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }
  if (!opts.inFile || !opts.outDir) {
    console.error(
      `Usage: node build-bundle.mjs --in <art.svg> --out <dir> --ns <prefix> [--focus fx,fy] [--palette ${PALETTE_KEYS.join('|')} | --seed "#HEX" --bg "#HEX"] [--mobile-ratio 4:5|9:16] [--ogp-scale 1|2]`,
    );
    process.exit(2);
  }
  buildBundle(opts)
    .then((manifest) => {
      console.log(JSON.stringify(manifest, null, 2));
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
