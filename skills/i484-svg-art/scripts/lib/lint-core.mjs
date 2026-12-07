import { PRESETS } from './presets.mjs';
import { hexToOklabL } from './palettes.mjs';
import { parseViewBox } from './svg-utils.mjs';

const GENERIC_IDS = new Set(['grain', 'mask', 'clip', 'shadow', 'grad', 'gradient', 'filter', 'water']);
const GENERIC_ROOT_CLASSES = new Set(['art-root', 'svg-root', 'root']);
const PRESET_VIEWBOXES = new Set(Object.values(PRESETS).map((p) => p.viewBox));

export const ALLOWED_ELEMENTS = new Set([
  'svg',
  'defs',
  'style',
  'g',
  'rect',
  'polygon',
  'path',
  'circle',
  'ellipse',
  'line',
  'use',
  'clipPath',
  'mask',
  'linearGradient',
  'radialGradient',
  'stop',
  'filter',
  'feTurbulence',
  'feColorMatrix',
  'title',
  'desc',
]);

function expandHex(hex) {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return '#' + clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return '#' + clean;
  }
  return null;
}

function isLightHexColor(value) {
  const expanded = expandHex(value);
  if (!expanded) return false;
  try {
    return hexToOklabL(expanded) >= 0.85;
  } catch {
    return false;
  }
}

function isAllowedStrokeValue(value) {
  const s = value.trim();
  if (s === 'none' || s === 'transparent') return true;
  if (isLightHexColor(s)) return true;
  const vm = s.match(/^var\(\s*(--art-(?:light|bg))\s*,\s*(#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?)\s*\)$/);
  if (vm) {
    return isLightHexColor(vm[2]);
  }
  return false;
}

function isAllowedStrokeWidth(value) {
  const s = value.trim();
  const m = s.match(/^([0-9]+(?:\.[0-9]+)?)(?:px)?$/i);
  if (!m) return false;
  const w = parseFloat(m[1]);
  return Number.isFinite(w) && w >= 0 && w <= 3;
}

/**
 * Lightweight zero-dependency XML well-formedness validator for SVG files.
 */
function checkXmlWellFormed(svgSource, issues) {
  // 1. XML comments: "--" inside comment body or "--->" ending is illegal XML
  let pos = 0;
  while (pos < svgSource.length) {
    const start = svgSource.indexOf('<!--', pos);
    if (start === -1) break;
    const end = svgSource.indexOf('-->', start + 4);
    if (end === -1) {
      issues.push('Malformed XML: unclosed comment "<!--"');
      return;
    }
    const body = svgSource.slice(start + 4, end);
    if (body.includes('--') || body.endsWith('-')) {
      issues.push('Malformed XML: illegal "--" or "--->" inside XML comment (breaks standalone <img> SVG parsing)');
    }
    pos = end + 3;
  }

  // Strip comments and CDATA/PI for tag & entity scanning
  const stripped = svgSource
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '');

  // 2. Unescaped ampersands outside <style>
  const withoutStyle = stripped.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(withoutStyle)) {
    issues.push('Malformed XML: unescaped "&" entity found outside <style>');
  }

  // 3. Tag balance & attribute quote integrity
  const stack = [];
  let i = 0;
  const len = stripped.length;
  while (i < len) {
    const lt = stripped.indexOf('<', i);
    if (lt === -1) break;

    // Skip raw text inside <style>...</style>
    if (/^<style(?=[\s/>])/i.test(stripped.slice(lt))) {
      const openEnd = stripped.indexOf('>', lt);
      if (openEnd === -1) {
        issues.push('Malformed XML: unclosed <style> opening tag');
        return;
      }
      if (!stripped.slice(lt, openEnd + 1).endsWith('/>')) {
        const closeIdx = stripped.slice(openEnd + 1).search(/<\/style\s*>/i);
        if (closeIdx === -1) {
          issues.push('Malformed XML: unclosed <style> element');
          return;
        }
        const closeEnd = stripped.indexOf('>', openEnd + 1 + closeIdx);
        i = closeEnd + 1;
        continue;
      }
      i = openEnd + 1;
      continue;
    }

    // Find matching '>' respecting quotes
    let j = lt + 1;
    let quote = null;
    while (j < len) {
      const ch = stripped[j];
      if (quote) {
        if (ch === quote) quote = null;
      } else {
        if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '>') break;
        else if (ch === '<') {
          issues.push(`Malformed XML: unexpected "<" inside tag near "${stripped.slice(lt, lt + 30)}"`);
          return;
        }
      }
      j++;
    }
    if (j >= len || quote !== null) {
      issues.push(`Malformed XML: unclosed tag or attribute quote near "${stripped.slice(lt, lt + 30)}"`);
      return;
    }

    const token = stripped.slice(lt + 1, j).trim();
    if (token.startsWith('/')) {
      const closeName = token.slice(1).trim();
      if (stack.length === 0 || stack[stack.length - 1] !== closeName) {
        const expected = stack.length > 0 ? stack[stack.length - 1] : '(none)';
        issues.push(`Malformed XML: mismatched closing tag </${closeName}> (expected </${expected}>)`);
        return;
      }
      stack.pop();
    } else {
      const selfClosing = token.endsWith('/');
      const nameMatch = token.match(/^([a-zA-Z_][a-zA-Z0-9_.:-]*)/);
      if (!nameMatch) {
        issues.push(`Malformed XML: invalid tag name near "<${token.slice(0, 20)}>"`);
        return;
      }
      if (!selfClosing) {
        stack.push(nameMatch[1]);
      }
    }
    i = j + 1;
  }

  if (stack.length > 0) {
    issues.push(`Malformed XML: unclosed element(s) <${stack.join('>, <')}>`);
  }
}

function detectCircularUse(code, issues) {
  const groupDefs = new Map();
  // Map id -> referenced #id inside <g id="...">...</g> or <use id="..." href="#...">
  for (const m of code.matchAll(/<use\b[^>]*>/gi)) {
    const tag = m[0];
    const idm = tag.match(/\bid\s*=\s*(?:"([^"]+)"|'([^']+)')/);
    const hm = tag.match(/\b(?:xlink:)?href\s*=\s*(?:"#([^"]+)"|'#([^']+)')/);
    if (idm && hm) {
      const id = idm[1] ?? idm[2];
      const target = hm[1] ?? hm[2];
      if (!groupDefs.has(id)) groupDefs.set(id, new Set());
      groupDefs.get(id).add(target);
    }
  }
  for (const m of code.matchAll(/<g\b[^>]*\bid\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>([\s\S]*?)<\/g>/gi)) {
    const id = m[1] ?? m[2];
    const body = m[3];
    for (const um of body.matchAll(/<use\b[^>]*\b(?:xlink:)?href\s*=\s*(?:"#([^"]+)"|'#([^']+)')/gi)) {
      const target = um[1] ?? um[2];
      if (!groupDefs.has(id)) groupDefs.set(id, new Set());
      groupDefs.get(id).add(target);
    }
  }
  const visited = new Set();
  const stack = new Set();
  const dfs = (node) => {
    if (stack.has(node)) {
      issues.push(`Circular <use> reference detected involving "#${node}"`);
      return;
    }
    if (visited.has(node)) return;
    visited.add(node);
    stack.add(node);
    for (const next of groupDefs.get(node) || []) {
      dfs(next);
    }
    stack.delete(node);
  };
  for (const id of groupDefs.keys()) dfs(id);
}

/**
 * Structural, security, XML, and craft lint for standalone editorial-geo SVG files.
 */
export function lintSvg(svgSource, name = 'input.svg', { allowCustomViewBox = false } = {}) {
  const issues = [];
  const warnings = [];

  // 0. XML well-formedness check
  checkXmlWellFormed(svgSource, issues);

  const code = svgSource.replace(/<!--[\s\S]*?-->/g, '');
  const isTokenizedMaster = /var\(\s*--art-/.test(code);

  // 1. Required root attributes (uses shared comment-safe parseViewBox)
  const vb = parseViewBox(svgSource, null);
  if (!vb) {
    issues.push('Missing or invalid viewBox attribute on root <svg>');
  } else if (!allowCustomViewBox && !PRESET_VIEWBOXES.has(vb.viewBox.trim())) {
    warnings.push(`Non-preset viewBox="${vb.viewBox}" (pass --custom to suppress if intentional)`);
  }
  if (!/<svg\b[^>]*\bxmlns\s*=\s*(?:"http:\/\/www\.w3\.org\/2000\/svg"|'http:\/\/www\.w3\.org\/2000\/svg')/i.test(code)) {
    issues.push('Missing xmlns="http://www.w3.org/2000/svg" on <svg>');
  }
  if (!/<svg\b[^>]*\brole\s*=\s*(?:"img"|'img')/i.test(code)) {
    warnings.push('Missing role="img" on <svg> for accessibility');
  }
  if (!/<svg\b[^>]*\baria-label\s*=\s*(?:"[^"]+"|'[^']+')/i.test(code)) {
    warnings.push('Missing aria-label on <svg> for accessibility');
  }

  // 2. Disallowed elements & element allowlist
  if (/<text[\s/>]/i.test(code)) {
    issues.push('Contains <text> element (font dependency risk in standalone SVG)');
  }
  if (/<script[\s/>]/i.test(code)) {
    issues.push('Contains <script> element (disallowed in static SVG art)');
  }
  if (/<image[\s/>]/i.test(code)) {
    issues.push('Contains <image> element (external/raster dependency disallowed)');
  }
  if (/<foreignObject[\s/>]/i.test(code)) {
    issues.push('Contains <foreignObject> element (disallowed in standalone SVG)');
  }
  for (const m of code.matchAll(/<([a-zA-Z][a-zA-Z0-9:-]*)(?=[\s/>])/g)) {
    const tag = m[1];
    if (!ALLOWED_ELEMENTS.has(tag) && !['text', 'script', 'image', 'foreignObject'].includes(tag)) {
      issues.push(`Disallowed SVG element <${tag}> (not in ALLOWED_ELEMENTS)`);
    }
  }

  // 3. Security & self-containment checks (on* attributes, @import, external href, external CSS url())
  for (const m of code.matchAll(/[\s/"'](on[a-z]+)\s*=/gi)) {
    issues.push(`Disallowed event handler attribute "${m[1]}"`);
  }
  for (const styleBlock of code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const css = styleBlock[1].replace(/\/\*[\s\S]*?\*\//g, '');
    if (/@import\b/i.test(css)) {
      issues.push('Disallowed @import rule inside <style> (external dependency)');
    }
    for (const um of css.matchAll(/url\(\s*(?!["']?#)([^)]+)\)/gi)) {
      issues.push(`Disallowed external CSS url(${um[1].trim()}) inside <style>`);
    }
  }
  for (const m of code.matchAll(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const css = (m[1] ?? m[2]).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const um of css.matchAll(/url\(\s*(?!["']?#)([^)]+)\)/gi)) {
      issues.push(`Disallowed external inline style url(${um[1].trim()})`);
    }
  }
  for (const m of code.matchAll(/\b(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const val = (m[1] ?? m[2]).trim();
    if (!val.startsWith('#')) {
      issues.push(`Disallowed external href="${val}" (only internal "#id" references are allowed)`);
    }
  }

  // 4. Stroke & stroke-width checks: attribute (single/double quotes), inline style, and <style> (comment-stripped)
  for (const m of code.matchAll(/\bstroke\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const val = m[1] ?? m[2];
    if (!isAllowedStrokeValue(val)) {
      issues.push(`Disallowed stroke color "${val}" (use stroke-free filled shapes or fine light --art-light structural lines)`);
    }
  }
  for (const m of code.matchAll(/\bstroke-width\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const val = m[1] ?? m[2];
    if (!isAllowedStrokeWidth(val)) {
      issues.push(`Disallowed stroke-width="${val}" (must be unitless or px <= 3)`);
    }
  }
  for (const m of code.matchAll(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const css = (m[1] ?? m[2]).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const sm of css.matchAll(/(?:^|;)\s*stroke\s*:\s*([^;]+)/gi)) {
      if (!isAllowedStrokeValue(sm[1])) {
        issues.push(`Disallowed inline style stroke "${sm[1].trim()}"`);
      }
    }
    for (const wm of css.matchAll(/(?:^|;)\s*stroke-width\s*:\s*([^;]+)/gi)) {
      if (!isAllowedStrokeWidth(wm[1])) {
        issues.push(`Disallowed inline style stroke-width "${wm[1].trim()}" (must be unitless or px <= 3)`);
      }
    }
    if (isTokenizedMaster) {
      for (const fm of css.matchAll(/(?:^|;)\s*fill\s*:\s*(#[0-9a-fA-F]{3,8})\b/gi)) {
        issues.push(`Raw HEX inline style fill:${fm[1]} in tokenized master SVG`);
      }
    }
  }
  for (const styleBlock of code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const css = styleBlock[1].replace(/\/\*[\s\S]*?\*\//g, '');
    for (const sm of css.matchAll(/(?:^|[;{\s])stroke\s*:\s*([^;}\n]+)/gi)) {
      if (!isAllowedStrokeValue(sm[1])) {
        issues.push(`Disallowed <style> stroke "${sm[1].trim()}"`);
      }
    }
    for (const wm of css.matchAll(/(?:^|[;{\s])stroke-width\s*:\s*([^;}\n]+)/gi)) {
      if (!isAllowedStrokeWidth(wm[1])) {
        issues.push(`Disallowed <style> stroke-width "${wm[1].trim()}" (must be unitless or px <= 3)`);
      }
    }
  }

  // 5. CSS variable, shade, and raw HEX checks
  for (const m of code.matchAll(/var\(\s*(--_?art-[a-z0-9-]+)\s*(?:,\s*)?\)/g)) {
    issues.push(`CSS variable ${m[1]} is missing a fallback HEX value`);
  }
  const usedInternalShades = new Set();
  for (const m of code.matchAll(/var\(\s*(--art-([a-z0-9-]+)-shade)\s*,\s*var\(\s*(--_art-([a-z0-9-]+)-shade)\s*(?:,\s*([^)]*))?\)\s*\)/g)) {
    usedInternalShades.add(m[3]);
    if (m[2] !== m[4]) {
      issues.push(`Mismatched nested shade token pair: ${m[1]} falls back to ${m[3]}`);
    }
    const innerFallback = (m[5] || '').trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(innerFallback)) {
      issues.push(`Nested shade variable ${m[1]} is missing a valid 6-digit fallback HEX inside ${m[3]}`);
    }
  }
  const legacyShadeAttr = /var\(\s*--art-[a-z0-9-]+-shade\s*,\s*#[0-9a-fA-F]{3,8}\s*\)/.test(code);
  const legacySupportsOverride = /@supports[\s\S]*?--art-(?:light|[1-5])-shade\s*:\s*color-mix/.test(code);
  if (legacyShadeAttr || legacySupportsOverride) {
    warnings.push('Legacy -shade pattern detected; use --_art-*-shade in @supports and var(--art-*-shade, var(--_art-*-shade, #HEX)) so host -shade overrides take precedence');
  }

  const allCss = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
    .map((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, ''))
    .join('\n');

  if (isTokenizedMaster) {
    if (!/--art-[a-z0-9-]+-shade\b/.test(code)) {
      issues.push('Tokenized SVG uses zero -shade tokens (flat sticker without 2-tone depth)');
    }
    // Exclude <stop>, <mask>...</mask>, and <clipPath>...</clipPath> from raw HEX check (masks require #FFF/#000)
    const withoutMaskClipStop = code
      .replace(/<mask\b[^>]*>[\s\S]*?<\/mask>/gi, '')
      .replace(/<clipPath\b[^>]*>[\s\S]*?<\/clipPath>/gi, '')
      .replace(/<stop\b[^>]*>/gi, '');
    for (const m of withoutMaskClipStop.matchAll(/\bfill\s*=\s*(?:"(#[0-9a-fA-F]{3,8})"|'(#[0-9a-fA-F]{3,8})')/gi)) {
      const hex = m[1] ?? m[2];
      issues.push(`Raw HEX fill="${hex}" in tokenized master SVG (use var(--art-*, ${hex}))`);
    }

    // Verify all used --_art-*-shade variables are declared in <style>
    for (const internalVar of usedInternalShades) {
      const escaped = internalVar.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (!new RegExp(`${escaped}\\s*:`).test(allCss)) {
        issues.push(`Used internal shade variable ${internalVar} is not defined in <style> @supports block`);
      }
    }

    // Verify --art-shade-ink fallback HEX consistency across the SVG
    const shadeInkHexes = new Set(
      [...code.matchAll(/var\(\s*--art-shade-ink\s*,\s*(#[0-9a-fA-F]{3,8})\s*\)/gi)].map((m) => m[1].toUpperCase()),
    );
    if (shadeInkHexes.size > 1) {
      issues.push(`Inconsistent --art-shade-ink fallback HEX values: ${[...shadeInkHexes].join(', ')}`);
    }

    // Check --art-bg vs --art-light collision / ultra-low contrast (WARN)
    const bgHexMatch = code.match(/var\(\s*--art-bg\s*,\s*(#[0-9a-fA-F]{6})\s*\)/i);
    const lightHexMatch = code.match(/var\(\s*--art-light\s*,\s*(#[0-9a-fA-F]{6})\s*\)/i);
    if (bgHexMatch && lightHexMatch) {
      const bgH = bgHexMatch[1].toUpperCase();
      const lightH = lightHexMatch[1].toUpperCase();
      const deltaL = Math.abs(hexToOklabL(bgH) - hexToOklabL(lightH));
      if (bgH === lightH || deltaL < 0.03) {
        warnings.push(`--art-bg (${bgH}) and --art-light (${lightH}) collide or have ultra-low lightness delta (ΔL=${deltaL.toFixed(3)} < 0.03)`);
      }
    }
  }

  // 6. Root class consistency & inverted <use> mask checks
  const markupRootClasses = new Set();
  for (const m of code.matchAll(/\bclass\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)) {
    const val = m[1] ?? m[2];
    for (const cls of val.split(/\s+/)) {
      if (GENERIC_ROOT_CLASSES.has(cls)) {
        issues.push(`Generic root class "${cls}" risks inline style collision (use artwork-specific .{ns}-root)`);
      }
      if (/^[a-zA-Z][a-zA-Z0-9_-]*-root$/.test(cls) && !GENERIC_ROOT_CLASSES.has(cls)) {
        markupRootClasses.add(cls);
      }
    }
  }
  const styleRootClasses = new Set(
    [...allCss.matchAll(/\.([a-zA-Z][a-zA-Z0-9_-]*-root)\b/g)]
      .map((m) => m[1])
      .filter((c) => !GENERIC_ROOT_CLASSES.has(c)),
  );
  if (isTokenizedMaster && /@supports/.test(allCss)) {
    if (markupRootClasses.size === 0) {
      issues.push('Tokenized SVG with @supports is missing an artwork-specific class="{ns}-root" on a root <g>');
    }
    for (const cls of styleRootClasses) {
      if (!markupRootClasses.has(cls)) {
        issues.push(`<style> selector ".${cls}" does not match any element class in markup`);
      }
    }
    for (const cls of markupRootClasses) {
      if (styleRootClasses.size > 0 && !styleRootClasses.has(cls)) {
        issues.push(`Markup root class "${cls}" has no matching ".${cls}" selector in <style>`);
      }
    }
  }

  for (const m of code.matchAll(/<use\b[^>]*>/gi)) {
    const tag = m[0];
    if (/\bmask\s*=\s*(?:"url\(#|'url\(#)/i.test(tag) && /scale\(\s*[^,)]+,\s*-/.test(tag)) {
      issues.push('Direct mask="url(#...)" on inverted <use transform="...scale(..., -...)"> hides reflection; wrap <use> in an outer <g mask="...">');
    }
  }

  // 7. ID uniqueness, internal reference integrity, orphan <defs> IDs, circular <use>
  const allIds = [...code.matchAll(/\bid\s*=\s*(?:"([^"]+)"|'([^']+)')/g)].map((m) => m[1] ?? m[2]);
  const seen = new Set();
  for (const id of allIds) {
    if (seen.has(id)) {
      issues.push(`Duplicate id="${id}"`);
    }
    seen.add(id);
    if (GENERIC_IDS.has(id)) {
      warnings.push(`Un-namespaced generic id="${id}" (prefix with artwork namespace to avoid inline collisions)`);
    }
  }
  const referencedIds = new Set();
  for (const match of code.matchAll(/url\(\s*["']?#([^)"'\s]+)["']?\s*\)/g)) {
    referencedIds.add(match[1]);
    if (!seen.has(match[1])) {
      issues.push(`Undefined url(#${match[1]}) reference`);
    }
  }
  for (const match of code.matchAll(/\b(?:xlink:)?href\s*=\s*(?:"#([^"]+)"|'#([^']+)')/gi)) {
    const refId = match[1] ?? match[2];
    referencedIds.add(refId);
    if (!seen.has(refId)) {
      issues.push(`Undefined href="#${refId}" reference`);
    }
  }
  for (const dm of code.matchAll(/<defs\b[^>]*>([\s\S]*?)<\/defs>/gi)) {
    for (const im of dm[1].matchAll(/\bid\s*=\s*(?:"([^"]+)"|'([^']+)')/g)) {
      const defId = im[1] ?? im[2];
      if (!referencedIds.has(defId)) {
        warnings.push(`Unused <defs> id="${defId}" is never referenced`);
      }
    }
  }
  detectCircularUse(code, issues);

  // 8. Print safety for feTurbulence paper grain
  if (/feTurbulence/i.test(code)) {
    const printBlocks = [...allCss.matchAll(/@media\s+print\s*\{([\s\S]*?)\}\s*\}/gi)].map((m) => m[1]);
    const hasGrainPrintDisable = printBlocks.some(
      (b) => /\.art-grain\b[\s\S]*?(?:display\s*:\s*none|filter\s*:\s*none)/i.test(b),
    );
    if (!hasGrainPrintDisable) {
      issues.push('Uses <feTurbulence> without @media print rule disabling .art-grain (display: none or filter: none)');
    }
  }

  // 9. Degenerate geometry, NaN/Infinity coordinates, structural opacity > 0.75, small-window rect spam
  for (const m of code.matchAll(/\b(?:d|points|x|y|x1|y1|x2|y2|width|height|cx|cy|r|rx|ry|transform)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const val = m[1] ?? m[2];
    if (/\b(?:NaN|Infinity)\b/.test(val)) {
      issues.push(`Degenerate coordinate containing NaN/Infinity: "${val.slice(0, 40)}"`);
    }
  }
  const withoutDefs = code.replace(/<defs\b[^>]*>[\s\S]*?<\/defs>/gi, '');
  let smallWindowRectCount = 0;
  for (const rm of withoutDefs.matchAll(/<rect\b[^>]*>/gi)) {
    const tag = rm[0];
    const wm = tag.match(/\bwidth\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const hm = tag.match(/\bheight\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const w = wm ? parseFloat(wm[1] ?? wm[2]) : NaN;
    const h = hm ? parseFloat(hm[1] ?? hm[2]) : NaN;
    if ((Number.isFinite(w) && w <= 0) || (Number.isFinite(h) && h <= 0)) {
      issues.push(`Zero/negative area <rect> detected (width=${w}, height=${h})`);
    }
    if (Number.isFinite(w) && Number.isFinite(h) && w <= 16 && h <= 24) {
      smallWindowRectCount++;
    }
  }
  if (smallWindowRectCount >= 12) {
    warnings.push(`High count of small window-like <rect> elements (${smallWindowRectCount} rects <= 16x24); prefer architectural shadow planes/arches`);
  }

  const withoutMaskClipStopForOpacity = code
    .replace(/<mask\b[^>]*>[\s\S]*?<\/mask>/gi, '')
    .replace(/<clipPath\b[^>]*>[\s\S]*?<\/clipPath>/gi, '')
    .replace(/<stop\b[^>]*>/gi, '');
  let highOpacityCount = 0;
  for (const om of withoutMaskClipStopForOpacity.matchAll(/\b(?:fill-)?opacity\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)) {
    const val = parseFloat(om[1] ?? om[2]);
    if (Number.isFinite(val) && val > 0.75 && val < 1) {
      highOpacityCount++;
    }
  }
  if (highOpacityCount > 0) {
    warnings.push(`Found ${highOpacityCount} element(s) with structural opacity in (0.75, 1.0); prefer opaque 2-tone fill planes`);
  }

  // 9b. Semantic data-depth contract check (must be integer 0..4 when present)
  for (const dm of code.matchAll(/\bdata-depth\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const val = (dm[1] ?? dm[2]).trim();
    if (!/^[0-4]$/.test(val)) {
      warnings.push(`Invalid data-depth="${val}" (expected integer 0..4)`);
    }
  }

  // 10. Craft & size warnings
  const byteSize = Buffer.byteLength(svgSource, 'utf8');
  const shapeMatches = code.match(/<(rect|polygon|path|circle|ellipse|line|use)\b/g) || [];
  const elementCount = shapeMatches.length;
  const circleCount = (code.match(/<circle\b/g) || []).length;

  if (elementCount > 0 && circleCount / elementCount > 0.25) {
    warnings.push(`High <circle> ratio (${circleCount}/${elementCount} > 25%); check for clip-art blob vegetation`);
  }
  if (byteSize > 48 * 1024) {
    warnings.push(`Large SVG (${(byteSize / 1024).toFixed(1)} KB > 48 KB); consider simplifying geometry`);
  }

  return {
    name,
    pass: issues.length === 0,
    issues,
    warnings,
    byteSize,
    elementCount,
  };
}
