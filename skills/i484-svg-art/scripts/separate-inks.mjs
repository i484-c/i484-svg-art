#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseViewBox, stripGrainFromSvg } from './lib/svg-utils.mjs';

const SHAPE_TAG_RE = /<(rect|polygon|path|circle|ellipse|line)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi;

function buildCropMarksGroup(vb, pad) {
  const x0 = vb.x;
  const y0 = vb.y;
  const x1 = vb.x + vb.width;
  const y1 = vb.y + vb.height;
  const len = 16;
  const gap = 4;
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  return `<g id="crop-marks" fill="none" stroke="#000000" stroke-width="0.5">
    <!-- Top-left -->
    <line x1="${x0 - gap - len}" y1="${y0}" x2="${x0 - gap}" y2="${y0}" />
    <line x1="${x0}" y1="${y0 - gap - len}" x2="${x0}" y2="${y0 - gap}" />
    <!-- Top-right -->
    <line x1="${x1 + gap}" y1="${y0}" x2="${x1 + gap + len}" y2="${y0}" />
    <line x1="${x1}" y1="${y0 - gap - len}" x2="${x1}" y2="${y0 - gap}" />
    <!-- Bottom-left -->
    <line x1="${x0 - gap - len}" y1="${y1}" x2="${x0 - gap}" y2="${y1}" />
    <line x1="${x0}" y1="${y1 + gap}" x2="${x0}" y2="${y1 + gap + len}" />
    <!-- Bottom-right -->
    <line x1="${x1 + gap}" y1="${y1}" x2="${x1 + gap + len}" y2="${y1}" />
    <line x1="${x1}" y1="${y1 + gap}" x2="${x1}" y2="${y1 + gap + len}" />
    <!-- Registration crosses -->
    <circle cx="${mx}" cy="${y0 - pad / 2}" r="4" /><line x1="${mx - 6}" y1="${y0 - pad / 2}" x2="${mx + 6}" y2="${y0 - pad / 2}" /><line x1="${mx}" y1="${y0 - pad / 2 - 6}" x2="${mx}" y2="${y0 - pad / 2 + 6}" />
    <circle cx="${mx}" cy="${y1 + pad / 2}" r="4" /><line x1="${mx - 6}" y1="${y1 + pad / 2}" x2="${mx + 6}" y2="${y1 + pad / 2}" /><line x1="${mx}" y1="${y1 + pad / 2 - 6}" x2="${mx}" y2="${y1 + pad / 2 + 6}" />
  </g>`;
}

/**
 * Separate an i484-svg-art SVG into physical Risograph ink plates (`--mode riso`)
 * or laser/paper-cut depth layers (`--mode cut`).
 */
export function separateInks(svgSource, {
  outDir,
  sourceName = 'art.svg',
  mode = 'riso',
  shadeGray = '#404040',
  cropMarks = false,
  trap = 0,
  includeBg = false,
  strokeWidth = 0.5,
} = {}) {
  if (!['riso', 'cut'].includes(mode)) {
    throw new Error(`Invalid --mode "${mode}". Use riso or cut.`);
  }
  const vb = parseViewBox(svgSource, null);
  if (!vb) throw new Error('Source SVG is missing a valid viewBox');

  const absOut = path.resolve(outDir);
  fs.mkdirSync(absOut, { recursive: true });
  const cleaned = stripGrainFromSvg(svgSource).replace(/<defs\b[^>]*>[\s\S]*?<\/defs>/gi, '');

  const pad = cropMarks ? 24 : 0;
  const outVb = `${vb.x - pad} ${vb.y - pad} ${vb.width + pad * 2} ${vb.height + pad * 2}`;
  const outW = Math.round(vb.width + pad * 2);
  const outH = Math.round(vb.height + pad * 2);
  const marks = cropMarks ? `\n  ${buildCropMarksGroup(vb, pad)}` : '';

  if (mode === 'riso') {
    const tokenBuckets = new Map();
    const shadeCounts = new Map();

    for (const m of cleaned.matchAll(SHAPE_TAG_RE)) {
      const [full, tag, attrs] = m;
      const fillMatch = attrs.match(/\bfill\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      if (!fillMatch) continue;
      const fillVal = fillMatch[1] ?? fillMatch[2];
      const tokMatch = fillVal.match(/var\(\s*--(art-(?:bg|light|[1-5]))(-shade)?\b/i);
      if (!tokMatch) continue;
      const baseTok = tokMatch[1].toLowerCase();
      const isShade = Boolean(tokMatch[2]);
      if (baseTok === 'art-bg' && !includeBg) continue;

      if (!tokenBuckets.has(baseTok)) {
        tokenBuckets.set(baseTok, []);
        shadeCounts.set(baseTok, 0);
      }
      if (isShade) shadeCounts.set(baseTok, shadeCounts.get(baseTok) + 1);

      const plateFill = isShade ? shadeGray : '#000000';
      let nextAttrs = attrs
        .replace(/\bfill\s*=\s*(?:"[^"]*"|'[^']*')/gi, `fill="${plateFill}"`)
        .replace(/\s*\bstroke(?:-width|-linejoin)?\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
      if (trap > 0) {
        nextAttrs += ` stroke="#000000" stroke-width="${trap}" stroke-linejoin="round"`;
      }
      tokenBuckets.get(baseTok).push(`<${tag}${nextAttrs}/>`);
    }

    const plates = [];
    for (const [token, els] of tokenBuckets.entries()) {
      const file = `plate-${token}.svg`;
      const plateSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${outVb}" width="${outW}" height="${outH}">
  <g id="plate-${token}">
    ${els.join('\n    ')}
  </g>${marks}
</svg>\n`;
      fs.writeFileSync(path.join(absOut, file), plateSvg, 'utf8');
      plates.push({
        token: `--${token}`,
        file,
        elementCount: els.length,
        shadeElementCount: shadeCounts.get(token) || 0,
      });
    }

    const manifest = { schemaVersion: 1, mode: 'riso', source: sourceName, plates };
    fs.writeFileSync(path.join(absOut, 'plates-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    return manifest;
  }

  // --mode cut: separate by data-depth="0..4" (skip self-closing empty <g data-depth="1" />)
  const depthMatches = [...cleaned.matchAll(/<g\b[^>]*\bdata-depth\s*=\s*(?:"([0-4])"|'([0-4])')[^>]*?(?:\/>|>([\s\S]*?)<\/g>)/gi)];
  const layers = [];
  const toCutShape = (tag, attrs) => {
    const nextAttrs = attrs
      .replace(/\s*\bfill\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
      .replace(/\s*\bstroke(?:-width)?\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
    return `<${tag}${nextAttrs} fill="none" stroke="#000000" stroke-width="${strokeWidth}"/>`;
  };

  const frameRect = `<rect x="${vb.x}" y="${vb.y}" width="${vb.width}" height="${vb.height}" fill="none" stroke="#000000" stroke-width="${strokeWidth}" />`;

  if (depthMatches.length > 0) {
    const depthBuckets = new Map();
    for (const dm of depthMatches) {
      const d = dm[1] ?? dm[2];
      const body = dm[3] || '';
      if (!depthBuckets.has(d)) depthBuckets.set(d, []);
      for (const sm of body.matchAll(SHAPE_TAG_RE)) {
        depthBuckets.get(d).push(toCutShape(sm[1], sm[2]));
      }
    }
    for (const [d, els] of [...depthBuckets.entries()].sort((a, b) => Number(a[0]) - Number(b[0]))) {
      const file = `layer-${d}.svg`;
      const cutSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${outVb}" width="${outW}" height="${outH}">
  <g id="cut-layer-${d}">
    ${frameRect}
    ${els.join('\n    ')}
  </g>${marks}
</svg>\n`;
      fs.writeFileSync(path.join(absOut, file), cutSvg, 'utf8');
      layers.push({ depth: Number(d), file, elementCount: els.length });
    }
  } else {
    const allEls = [];
    for (const sm of cleaned.matchAll(SHAPE_TAG_RE)) {
      allEls.push(toCutShape(sm[1], sm[2]));
    }
    const file = 'layer-all.svg';
    const cutSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${outVb}" width="${outW}" height="${outH}">
  <g id="cut-layer-all">
    ${frameRect}
    ${allEls.join('\n    ')}
  </g>${marks}
</svg>\n`;
    fs.writeFileSync(path.join(absOut, file), cutSvg, 'utf8');
    layers.push({ depth: null, file, elementCount: allEls.length });
  }

  const manifest = { schemaVersion: 1, mode: 'cut', source: sourceName, layers };
  fs.writeFileSync(path.join(absOut, 'plates-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return manifest;
}

function parseArgs(argv) {
  const opts = {
    inFile: null,
    outDir: null,
    mode: 'riso',
    shadeGray: '#404040',
    cropMarks: false,
    trap: 0,
    includeBg: false,
    strokeWidth: 0.5,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for flag "${a}"`);
      return argv[++i];
    };
    if (a === '--in' || a === '-i') opts.inFile = nextVal();
    else if (a === '--out' || a === '-o') opts.outDir = nextVal();
    else if (a === '--mode') opts.mode = nextVal();
    else if (a === '--shade-gray') opts.shadeGray = nextVal();
    else if (a === '--crop-marks') opts.cropMarks = true;
    else if (a === '--include-bg') opts.includeBg = true;
    else if (a === '--trap') opts.trap = Number(nextVal());
    else if (a === '--stroke-width') opts.strokeWidth = Number(nextVal());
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
    console.error('Usage: node separate-inks.mjs --in <art.svg> --out <dir> --mode riso|cut [--shade-gray "#404040"] [--crop-marks] [--trap 0.5] [--stroke-width 0.5]');
    process.exit(2);
  }
  const src = fs.readFileSync(path.resolve(opts.inFile), 'utf8');
  const manifest = separateInks(src, {
    outDir: opts.outDir,
    sourceName: path.basename(opts.inFile),
    mode: opts.mode,
    shadeGray: opts.shadeGray,
    cropMarks: opts.cropMarks,
    trap: opts.trap,
    includeBg: opts.includeBg,
    strokeWidth: opts.strokeWidth,
  });
  console.log(JSON.stringify(manifest, null, 2));
}
