#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPreset, PRESETS } from './lib/presets.mjs';
import { findRootSvgTagRange, getTagAttr, parseViewBox, parseViewBoxArg, updateRootSvgAttrs } from './lib/svg-utils.mjs';

function normalizeFocus(focus) {
  if (focus === undefined || focus === null) return [0.5, 0.5];
  const parts = Array.isArray(focus)
    ? focus.map(Number)
    : String(focus).split(',').map((n) => Number(n.trim()));
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 1)) {
    throw new Error(`Invalid --focus "${focus}". Expected fx,fy in range 0..1 (e.g. 0.5,0.4).`);
  }
  return parts;
}

function normalizeRect(rect) {
  let obj;
  if (typeof rect === 'string') {
    const parts = rect.split(',').map((n) => Number(n.trim()));
    if (parts.length !== 4) {
      throw new Error(`Invalid --rect "${rect}". Expected x,y,w,h.`);
    }
    obj = { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
  } else if (rect && typeof rect === 'object') {
    obj = { x: Number(rect.x), y: Number(rect.y), width: Number(rect.width), height: Number(rect.height) };
  } else {
    throw new Error(`Invalid --rect "${rect}". Expected x,y,w,h.`);
  }
  if (
    !Number.isFinite(obj.x) ||
    !Number.isFinite(obj.y) ||
    !Number.isFinite(obj.width) ||
    !Number.isFinite(obj.height) ||
    obj.width <= 0 ||
    obj.height <= 0
  ) {
    throw new Error(`Invalid --rect "${JSON.stringify(rect)}". Width and height must be finite positive numbers.`);
  }
  return obj;
}

function normalizeTargetDim(dim) {
  const width = Number(dim?.width);
  const height = Number(dim?.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid target dimensions "${JSON.stringify(dim)}". Width and height must be positive numbers.`);
  }
  return { width: Math.round(width), height: Math.round(height) };
}

const fmt = (n) => Number(n.toFixed(2));

function rewriteRectGeometry(rectTag, nextVb) {
  const selfClosing = rectTag.endsWith('/>');
  const closeSuffix = selfClosing ? '/>' : rectTag.slice(rectTag.indexOf('>'));
  const openAttrs = rectTag.slice(5, selfClosing ? -2 : rectTag.indexOf('>'));
  const cleaned = openAttrs
    .replace(/\s*\bx\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    .replace(/\s*\by\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    .replace(/\s*\bwidth\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    .replace(/\s*\bheight\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
  return `<rect x="${nextVb.x}" y="${nextVb.y}" width="${nextVb.width}" height="${nextVb.height}"${cleaned}${closeSuffix}`;
}

/**
 * Rewrite an SVG's viewBox/width/height to crop or flat-extend a master SVG to a target output frame
 * without redrawing artwork geometry.
 */
export function cropSvg(svgSource, { preset = null, viewbox = null, fit = 'cover', focus = [0.5, 0.5], rect = null } = {}) {
  const srcVb = parseViewBox(svgSource, null);
  if (!srcVb) throw new Error('Source SVG is missing a valid viewBox attribute');
  const rootRange = findRootSvgTagRange(svgSource);
  const existingSourceVb = rootRange ? getTagAttr(rootRange.tag, 'data-source-viewbox') : null;
  const srcVbStr = `${srcVb.x} ${srcVb.y} ${srcVb.width} ${srcVb.height}`;
  const provenanceSourceVb = existingSourceVb || srcVbStr;

  let targetDim = normalizeTargetDim({ width: srcVb.width, height: srcVb.height });
  if (preset) {
    const p = getPreset(preset);
    targetDim = { width: p.width, height: p.height };
  } else if (viewbox) {
    targetDim = normalizeTargetDim(typeof viewbox === 'string' ? parseViewBoxArg(viewbox) : viewbox);
  }

  const [fx, fy] = normalizeFocus(focus);

  let nextVb;
  if (rect) {
    nextVb = normalizeRect(rect);
    if (!preset && !viewbox) {
      targetDim = normalizeTargetDim({ width: nextVb.width, height: nextVb.height });
    }
  } else if (fit === 'source') {
    nextVb = { x: srcVb.x, y: srcVb.y, width: srcVb.width, height: srcVb.height };
    targetDim = normalizeTargetDim({ width: srcVb.width, height: srcVb.height });
  } else {
    const srcRatio = srcVb.width / srcVb.height;
    const dstRatio = targetDim.width / targetDim.height;

    if (fit === 'cover') {
      let cw = srcVb.width;
      let ch = srcVb.height;
      if (srcRatio > dstRatio) {
        cw = srcVb.height * dstRatio;
      } else {
        ch = srcVb.width / dstRatio;
      }
      const cx = srcVb.x + srcVb.width * fx;
      const cy = srcVb.y + srcVb.height * fy;
      const x = Math.max(srcVb.x, Math.min(srcVb.x + srcVb.width - cw, cx - cw / 2));
      const y = Math.max(srcVb.y, Math.min(srcVb.y + srcVb.height - ch, cy - ch / 2));
      nextVb = { x: fmt(x), y: fmt(y), width: fmt(cw), height: fmt(ch) };
    } else if (fit === 'extend') {
      let cw = srcVb.width;
      let ch = srcVb.height;
      if (srcRatio > dstRatio) {
        ch = srcVb.width / dstRatio;
      } else {
        cw = srcVb.height * dstRatio;
      }
      const x = srcVb.x - (cw - srcVb.width) * fx;
      const y = srcVb.y - (ch - srcVb.height) * fy;
      nextVb = { x: fmt(x), y: fmt(y), width: fmt(cw), height: fmt(ch) };
    } else {
      throw new Error(`Invalid fit "${fit}". Use source, cover, or extend.`);
    }
  }

  const nextVbStr = `${nextVb.x} ${nextVb.y} ${nextVb.width} ${nextVb.height}`;
  const focusStr = `${fx},${fy}`;

  // Update root <svg> viewBox, width, height, and provenance data-* attributes safely
  let out = updateRootSvgAttrs(svgSource, {
    viewBox: nextVbStr,
    width: targetDim.width,
    height: targetDim.height,
    'data-source-viewbox': provenanceSourceVb,
    'data-crop-fit': rect ? 'rect' : fit,
    'data-crop-focus': focusStr,
  });

  // Expand background rect and .art-grain rect whenever nextVb extends outside srcVb (both --fit extend and out-of-bounds --rect)
  const extendsOutside =
    nextVb.x < srcVb.x ||
    nextVb.y < srcVb.y ||
    nextVb.x + nextVb.width > srcVb.x + srcVb.width ||
    nextVb.y + nextVb.height > srcVb.y + srcVb.height;

  if (extendsOutside) {
    let expandedBg = false;
    // 1. Tokenized --art-bg rect (self-closing or paired)
    out = out.replace(
      /<rect\b[^>]*\bfill=(?:"var\(\s*--art-bg\b[^"]*"|'var\(\s*--art-bg\b[^']*')[^>]*(?:\/>|>[\s\S]*?<\/rect>)/i,
      (full) => {
        expandedBg = true;
        return rewriteRectGeometry(full, nextVb);
      },
    );
    // 2. Fallback for baked SVGs: expand first canvas-filling rect outside <defs>
    if (!expandedBg) {
      const defsEnd = out.indexOf('</defs>');
      const searchStart = defsEnd !== -1 ? defsEnd + 7 : 0;
      const before = out.slice(0, searchStart);
      const after = out.slice(searchStart);
      const replaced = after.replace(
        /<rect\b[^>]*\bfill=(?:"#[0-9a-fA-F]{3,8}"|'#[0-9a-fA-F]{3,8}')[^>]*(?:\/>|>[\s\S]*?<\/rect>)/i,
        (full) => rewriteRectGeometry(full, nextVb),
      );
      out = before + replaced;
    }
    // 3. .art-grain rect (self-closing or paired)
    out = out.replace(
      /<rect\b[^>]*\bclass=(?:"[^"]*\bart-grain\b[^"]*"|'[^']*\bart-grain\b[^']*')[^>]*(?:\/>|>[\s\S]*?<\/rect>)/gi,
      (full) => rewriteRectGeometry(full, nextVb),
    );
  }

  return { svg: out, sourceViewBox: provenanceSourceVb, viewBox: nextVbStr, width: targetDim.width, height: targetDim.height };
}

function parseArgs(argv) {
  const opts = {
    inFile: null,
    outFile: null,
    preset: null,
    viewbox: null,
    fit: 'cover',
    focus: '0.5,0.5',
    rect: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for flag "${a}"`);
      return argv[++i];
    };
    if (a === '--in' || a === '-i') opts.inFile = nextVal();
    else if (a === '--out' || a === '-o') opts.outFile = nextVal();
    else if (a === '--preset') opts.preset = nextVal();
    else if (a === '--viewbox') opts.viewbox = nextVal();
    else if (a === '--fit') opts.fit = nextVal();
    else if (a === '--focus') opts.focus = nextVal();
    else if (a === '--rect') opts.rect = nextVal();
    else if (a.startsWith('-')) throw new Error(`Unknown flag "${a}"`);
  }
  return opts;
}

const isMain = process.argv[1] && fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.inFile || !opts.outFile) {
    console.error(
      `Usage: node crop-svg.mjs --in <master.svg> --out <dest.svg> [--preset ${Object.keys(PRESETS).join('|')} | --viewbox WxH] [--fit cover|extend|source] [--focus fx,fy] [--rect x,y,w,h]`,
    );
    process.exit(2);
  }
  const src = fs.readFileSync(path.resolve(opts.inFile), 'utf8');
  const res = cropSvg(src, {
    preset: opts.preset,
    viewbox: opts.viewbox,
    fit: opts.fit,
    focus: opts.focus,
    rect: opts.rect,
  });
  const outPath = path.resolve(opts.outFile);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, res.svg, 'utf8');
  console.log(`Cropped ${outPath} (source="${res.sourceViewBox}" -> viewBox="${res.viewBox}", ${res.width}x${res.height}, fit=${opts.rect ? 'rect' : opts.fit})`);
}
