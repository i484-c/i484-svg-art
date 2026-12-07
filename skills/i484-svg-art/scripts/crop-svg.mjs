#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPreset, PRESETS } from './lib/presets.mjs';

function parseViewBox(svgSource) {
  const m = svgSource.match(/\bviewBox="\s*([0-9.-]+)\s+([0-9.-]+)\s+([0-9.]+)\s+([0-9.]+)\s*"/);
  if (!m) throw new Error('Source SVG is missing a valid viewBox attribute');
  return {
    x: parseFloat(m[1]),
    y: parseFloat(m[2]),
    width: parseFloat(m[3]),
    height: parseFloat(m[4]),
  };
}

function parseViewBoxArg(str) {
  const m = str.trim().match(/^(\d+)\s*[x×,\s]\s*(\d+)$/i);
  if (!m) throw new Error(`Invalid --viewbox "${str}". Expected WxH (e.g. 1200x630).`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

function parseFocus(str) {
  if (!str) return [0.5, 0.5];
  const parts = str.split(',').map((n) => Number(n.trim()));
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 1)) {
    throw new Error(`Invalid --focus "${str}". Expected fx,fy in range 0..1 (e.g. 0.5,0.4).`);
  }
  return parts;
}

function parseRect(str) {
  const parts = str.split(',').map((n) => Number(n.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n)) || parts[2] <= 0 || parts[3] <= 0) {
    throw new Error(`Invalid --rect "${str}". Expected x,y,w,h.`);
  }
  return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
}

const fmt = (n) => Number(n.toFixed(2));

/**
 * Rewrite an SVG's viewBox/width/height to crop or flat-extend a master SVG to a target output frame
 * without redrawing artwork geometry.
 */
export function cropSvg(svgSource, { preset = null, viewbox = null, fit = 'cover', focus = [0.5, 0.5], rect = null } = {}) {
  const srcVb = parseViewBox(svgSource);
  const srcVbStr = `${srcVb.x} ${srcVb.y} ${srcVb.width} ${srcVb.height}`;

  let targetDim = { width: Math.round(srcVb.width), height: Math.round(srcVb.height) };
  if (preset) {
    const p = getPreset(preset);
    targetDim = { width: p.width, height: p.height };
  } else if (viewbox) {
    targetDim = typeof viewbox === 'string' ? parseViewBoxArg(viewbox) : viewbox;
  }

  let nextVb;
  if (rect) {
    nextVb = typeof rect === 'string' ? parseRect(rect) : rect;
    if (!preset && !viewbox) {
      targetDim = { width: Math.round(nextVb.width), height: Math.round(nextVb.height) };
    }
  } else if (fit === 'source') {
    nextVb = { ...srcVb };
    targetDim = { width: Math.round(srcVb.width), height: Math.round(srcVb.height) };
  } else {
    const srcRatio = srcVb.width / srcVb.height;
    const dstRatio = targetDim.width / targetDim.height;
    const [fx, fy] = Array.isArray(focus) ? focus : parseFocus(focus);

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
  const focusStr = Array.isArray(focus) ? focus.join(',') : String(focus);

  // Update root <svg> viewBox, width, height, and provenance data-* attributes
  let out = svgSource.replace(/<svg\b([^>]*)>/, (full, attrs) => {
    let a = attrs
      .replace(/\s*\bviewBox="[^"]*"/, '')
      .replace(/\s*\bwidth="[^"]*"/, '')
      .replace(/\s*\bheight="[^"]*"/, '')
      .replace(/\s*\bdata-source-viewbox="[^"]*"/, '')
      .replace(/\s*\bdata-crop-fit="[^"]*"/, '')
      .replace(/\s*\bdata-crop-focus="[^"]*"/, '');
    a += ` viewBox="${nextVbStr}" width="${targetDim.width}" height="${targetDim.height}"`;
    a += ` data-source-viewbox="${srcVbStr}" data-crop-fit="${rect ? 'rect' : fit}" data-crop-focus="${focusStr}"`;
    return `<svg${a}>`;
  });

  // For --fit extend, expand flat canvas background rect and .art-grain rect to cover expanded viewBox
  if (fit === 'extend' && !rect) {
    out = out.replace(
      /<rect\b([^>]*\bfill="var\(--art-bg,[^"]*"[^>]*)\/>/,
      (full, attrs) => {
        const cleaned = attrs
          .replace(/\s*\bx="[^"]*"/g, '')
          .replace(/\s*\by="[^"]*"/g, '')
          .replace(/\s*\bwidth="[^"]*"/g, '')
          .replace(/\s*\bheight="[^"]*"/g, '');
        return `<rect x="${nextVb.x}" y="${nextVb.y}" width="${nextVb.width}" height="${nextVb.height}"${cleaned}/>`;
      },
    );
    out = out.replace(
      /<rect\b([^>]*\bclass="[^"]*art-grain[^"]*"[^>]*)\/>/,
      (full, attrs) => {
        const cleaned = attrs
          .replace(/\s*\bx="[^"]*"/g, '')
          .replace(/\s*\by="[^"]*"/g, '')
          .replace(/\s*\bwidth="[^"]*"/g, '')
          .replace(/\s*\bheight="[^"]*"/g, '');
        return `<rect x="${nextVb.x}" y="${nextVb.y}" width="${nextVb.width}" height="${nextVb.height}"${cleaned}/>`;
      },
    );
  }

  return { svg: out, sourceViewBox: srcVbStr, viewBox: nextVbStr, width: targetDim.width, height: targetDim.height };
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
    if (a === '--in' || a === '-i') opts.inFile = argv[++i];
    else if (a === '--out' || a === '-o') opts.outFile = argv[++i];
    else if (a === '--preset') opts.preset = argv[++i];
    else if (a === '--viewbox') opts.viewbox = argv[++i];
    else if (a === '--fit') opts.fit = argv[++i];
    else if (a === '--focus') opts.focus = argv[++i];
    else if (a === '--rect') opts.rect = argv[++i];
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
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
    focus: parseFocus(opts.focus),
    rect: opts.rect,
  });
  const outPath = path.resolve(opts.outFile);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, res.svg, 'utf8');
  console.log(`Cropped ${outPath} (source="${res.sourceViewBox}" -> viewBox="${res.viewBox}", ${res.width}x${res.height}, fit=${opts.rect ? 'rect' : opts.fit})`);
}
