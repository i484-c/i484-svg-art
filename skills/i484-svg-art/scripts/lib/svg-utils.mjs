import fs from 'node:fs';
import path from 'node:path';

const NUM_RE = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?';
const VIEWBOX_4NUM_RE = new RegExp(`^\\s*(${NUM_RE})(?:\\s*,\\s*|\\s+)(${NUM_RE})(?:\\s*,\\s*|\\s+)(${NUM_RE})(?:\\s*,\\s*|\\s+)(${NUM_RE})\\s*$`);

/**
 * Find the exact start/end character range of the root <svg ...> opening tag,
 * skipping any leading XML comments, processing instructions, or DOCTYPE declarations.
 */
export function findRootSvgTagRange(svgSource) {
  let i = 0;
  const len = svgSource.length;
  while (i < len) {
    // Skip whitespace
    while (i < len && /\s/.test(svgSource[i])) i++;
    if (svgSource.startsWith('<!--', i)) {
      const end = svgSource.indexOf('-->', i + 4);
      if (end === -1) return null;
      i = end + 3;
      continue;
    }
    if (svgSource.startsWith('<?', i)) {
      const end = svgSource.indexOf('?>', i + 2);
      if (end === -1) return null;
      i = end + 2;
      continue;
    }
    if (svgSource.startsWith('<!', i)) {
      const end = svgSource.indexOf('>', i + 2);
      if (end === -1) return null;
      i = end + 1;
      continue;
    }
    break;
  }

  // Locate <svg ...> from current offset (also works if wrapped in HTML fragment when scanning after comments)
  const rest = svgSource.slice(i);
  const m = rest.match(/<svg(?:\s[^>]*)?>/i);
  if (!m) return null;
  // Make sure the matched <svg> is not inside a comment
  let pos = i;
  while (pos < len) {
    const commentIdx = svgSource.indexOf('<!--', pos);
    const svgMatch = svgSource.slice(pos).match(/<svg(?:\s[^>]*)?>/i);
    if (!svgMatch) return null;
    const svgIdx = pos + svgMatch.index;
    if (commentIdx !== -1 && commentIdx < svgIdx) {
      const commentEnd = svgSource.indexOf('-->', commentIdx + 4);
      if (commentEnd === -1) return null;
      pos = commentEnd + 3;
      continue;
    }
    return { start: svgIdx, end: svgIdx + svgMatch[0].length, tag: svgMatch[0] };
  }
  return null;
}

/**
 * Read a single attribute value from an opening tag string (supports single and double quotes).
 */
export function getTagAttr(tag, attrName) {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = tag.match(new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  if (!m) return null;
  return m[1] !== undefined ? m[1] : m[2];
}

/**
 * Update attributes on the root <svg> opening tag without matching comments or creating duplicates.
 * Pass `null` or `undefined` as a value to remove that attribute.
 */
export function updateRootSvgAttrs(svgSource, attrs) {
  const range = findRootSvgTagRange(svgSource);
  if (!range) return svgSource;
  const selfClosing = range.tag.endsWith('/>');
  let inner = range.tag.slice(4, selfClosing ? -2 : -1);

  for (const [key, val] of Object.entries(attrs)) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    inner = inner.replace(new RegExp(`\\s+${escaped}\\s*=\\s*(?:"[^"]*"|'[^']*')`, 'gi'), '');
    if (val !== null && val !== undefined) {
      inner += ` ${key}="${escapeHtmlAttr(String(val))}"`;
    }
  }

  const nextTag = `<svg${inner}${selfClosing ? '/>' : '>'}`;
  return svgSource.slice(0, range.start) + nextTag + svgSource.slice(range.end);
}

/**
 * Parse the root <svg> viewBox attribute into numeric geometry.
 * Ignores XML comments and nested <symbol viewBox>; validates finite numbers and positive width/height.
 */
export function parseViewBox(svgSource, fallback = { x: 0, y: 0, width: 1280, height: 720 }) {
  const range = findRootSvgTagRange(svgSource);
  const rawVb = range ? getTagAttr(range.tag, 'viewBox') : null;
  if (rawVb !== null) {
    const m = rawVb.match(VIEWBOX_4NUM_RE);
    if (m) {
      const x = Number(m[1]);
      const y = Number(m[2]);
      const width = Number(m[3]);
      const height = Number(m[4]);
      if (
        Number.isFinite(x) &&
        Number.isFinite(y) &&
        Number.isFinite(width) &&
        Number.isFinite(height) &&
        width > 0 &&
        height > 0
      ) {
        return { x, y, width, height, ratio: width / height, viewBox: `${m[1]} ${m[2]} ${m[3]} ${m[4]}` };
      }
    }
  }
  if (fallback === null) return null;
  const x = fallback.x ?? 0;
  const y = fallback.y ?? 0;
  const width = fallback.width;
  const height = fallback.height;
  return { x, y, width, height, ratio: width / height, viewBox: `${x} ${y} ${width} ${height}` };
}

/**
 * Extract explicit positive numeric width/height attributes from the root <svg> tag (supports plain numbers or px).
 */
export function extractRootSvgDimensions(svgSource) {
  const range = findRootSvgTagRange(svgSource);
  if (!range) return null;
  const rawW = getTagAttr(range.tag, 'width');
  const rawH = getTagAttr(range.tag, 'height');
  if (!rawW || !rawH) return null;
  const mw = rawW.trim().match(/^(\d+(?:\.\d+)?)(?:px)?$/i);
  const mh = rawH.trim().match(/^(\d+(?:\.\d+)?)(?:px)?$/i);
  if (!mw || !mh) return null;
  const width = Number(mw[1]);
  const height = Number(mh[1]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  return { width, height };
}

/**
 * Parse a CLI dimension string like "1280x720" or "1200,630".
 */
export function parseViewBoxArg(str) {
  if (typeof str !== 'string') {
    throw new Error(`Invalid --viewbox "${str}". Expected WxH (e.g. 1280x720).`);
  }
  const m = str.trim().match(/^(\d+)\s*[x×,\s]\s*(\d+)$/i);
  if (!m) throw new Error(`Invalid --viewbox "${str}". Expected WxH (e.g. 1280x720).`);
  const width = Number(m[1]);
  const height = Number(m[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid --viewbox "${str}". Width and height must be positive integers.`);
  }
  return { width, height };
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
  const prefix = 'data:image/png;base64,';
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) {
    throw new Error('Invalid PNG data URL: expected "data:image/png;base64," prefix');
  }
  const b64 = dataUrl.slice(prefix.length);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, Buffer.from(b64, 'base64'));
}

/**
 * Escape XML/HTML special characters for safe attribute or text embedding.
 */
export function escapeHtmlAttr(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Wrap an SVG in an isolated iframe srcdoc (prevents CSS/ID collisions across multi-panel QA sheets).
 */
export function wrapSvgIframe(svgSource, { slice = false } = {}) {
  const attrs = { style: 'display:block;width:100%;height:100%' };
  if (slice) attrs.preserveAspectRatio = 'xMidYMid slice';
  const styled = updateRootSvgAttrs(svgSource, attrs);
  const doc = `<!doctype html><html style="height:100%"><body style="margin:0;height:100%;overflow:hidden;background:transparent">${styled}</body></html>`;
  return `<iframe sandbox="allow-same-origin" srcdoc="${escapeHtmlAttr(doc)}" style="border:0;display:block;width:100%;height:100%"></iframe>`;
}

/**
 * Remove `.art-grain` rect (self-closing or paired), ONLY the <filter> IDs referenced by those grain rects,
 * and `.art-grain` CSS rules cleanly from an SVG string.
 */
export function stripGrainFromSvg(svgSource) {
  const grainRectRe = /\s*<rect\b([^>]*\bclass=(?:"[^"]*\bart-grain\b[^"]*"|'[^']*\bart-grain\b[^']*')[^>]*)(?:\/>|>[\s\S]*?<\/rect>)\s*/gi;
  const grainFilterIds = new Set();

  let out = svgSource.replace(grainRectRe, (_full, attrs) => {
    const fm = attrs.match(/\bfilter\s*=\s*(?:"url\(\s*['"]?#([^)'"]+)['"]?\s*\)"|'url\(\s*["']?#([^)'"]+)["']?\s*\)')/i);
    if (fm) {
      grainFilterIds.add(fm[1] || fm[2]);
    }
    return '\n';
  });

  for (const id of grainFilterIds) {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\s*<filter\\b[^>]*\\bid=(?:"${escaped}"|'${escaped}')[^>]*>[\\s\\S]*?<\\/filter>\\s*`, 'g'), '\n');
  }

  return out
    .replace(/\s*@media\s+print\s*\{\s*\.art-grain\s*\{[^}]*\}\s*\}/g, '')
    .replace(/\s*\.art-grain\s*\{[^}]*\}/g, '')
    .replace(/\s*<style\b[^>]*>\s*<\/style>\s*/g, '\n');
}
