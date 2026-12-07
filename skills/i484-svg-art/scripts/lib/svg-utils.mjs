import fs from 'node:fs';
import path from 'node:path';

/**
 * Parse the root <svg> viewBox attribute into numeric geometry.
 */
export function parseViewBox(svgSource, fallback = { x: 0, y: 0, width: 1280, height: 720 }) {
  const m = svgSource.match(/\bviewBox="\s*([0-9.-]+)\s+([0-9.-]+)\s+([0-9.]+)\s+([0-9.]+)\s*"/);
  if (!m) {
    if (fallback === null) return null;
    const width = fallback.width;
    const height = fallback.height;
    return { x: fallback.x ?? 0, y: fallback.y ?? 0, width, height, ratio: width / height, viewBox: `${fallback.x ?? 0} ${fallback.y ?? 0} ${width} ${height}` };
  }
  const x = parseFloat(m[1]);
  const y = parseFloat(m[2]);
  const width = parseFloat(m[3]) || 1280;
  const height = parseFloat(m[4]) || 720;
  return { x, y, width, height, ratio: width / height, viewBox: `${m[1]} ${m[2]} ${m[3]} ${m[4]}` };
}

/**
 * Parse a CLI dimension string like "1280x720" or "1200,630".
 */
export function parseViewBoxArg(str) {
  const m = str.trim().match(/^(\d+)\s*[x×,\s]\s*(\d+)$/i);
  if (!m) throw new Error(`Invalid --viewbox "${str}". Expected WxH (e.g. 1280x720).`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

/**
 * Read a local JPG/PNG/WebP image file into a base64 data URL.
 */
export function photoToDataUrl(photoPath) {
  const abs = path.resolve(photoPath);
  const ext = path.extname(abs).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return `data:${mime};base64,${fs.readFileSync(abs).toString('base64')}`;
}

/**
 * Extract the fallback RGB tuple of `--art-bg` from an SVG string (or null if absent).
 */
export function extractTargetBgRgb(svgSource) {
  const m = svgSource.match(/var\(\s*--art-bg\s*,\s*#([0-9a-fA-F]{6})\s*\)/);
  if (!m) return null;
  return [
    parseInt(m[1].slice(0, 2), 16),
    parseInt(m[1].slice(2, 4), 16),
    parseInt(m[1].slice(4, 6), 16),
  ];
}

/**
 * Decode a `data:image/png;base64,...` string and write it to disk.
 */
export function writeDataUrlPng(destPath, dataUrl) {
  const b64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, Buffer.from(b64, 'base64'));
}

/**
 * Escape HTML attribute delimiters for iframe srcdoc embedding.
 */
export function escapeHtmlAttr(str) {
  return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

/**
 * Wrap an SVG in an isolated iframe srcdoc (prevents CSS/ID collisions across multi-panel QA sheets).
 */
export function wrapSvgIframe(svgSource, { slice = false } = {}) {
  const extra = slice ? ' preserveAspectRatio="xMidYMid slice"' : '';
  const doc = `<!doctype html><html style="height:100%"><body style="margin:0;height:100%;overflow:hidden;background:transparent">${svgSource.replace(/<svg\b/, `<svg${extra} style="display:block;width:100%;height:100%"`)}</body></html>`;
  return `<iframe sandbox="allow-same-origin" srcdoc="${escapeHtmlAttr(doc)}" style="border:0;display:block;width:100%;height:100%"></iframe>`;
}

/**
 * Remove `.art-grain` rect, grain <filter>, and grain CSS rules cleanly from an SVG string.
 */
export function stripGrainFromSvg(svgSource) {
  return svgSource
    .replace(/\s*<rect[^>]*class="[^"]*art-grain[^"]*"[^>]*\/>\s*/g, '\n')
    .replace(/\s*<filter[^>]*id="[^"]*grain[^"]*"[\s\S]*?<\/filter>\s*/g, '\n')
    .replace(/\s*@media\s+print\s*\{\s*\.art-grain\s*\{[^}]*\}\s*\}/g, '')
    .replace(/\s*\.art-grain\s*\{[^}]*\}/g, '')
    .replace(/\s*<style>\s*<\/style>\s*/g, '\n');
}
