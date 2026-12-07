import { PRESETS } from './presets.mjs';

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

function isLightHexColor(value) {
  const m = value.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return false;
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  return r >= 0xd0 && g >= 0xd0 && b >= 0xd0;
}

function isAllowedStrokeValue(value) {
  const s = value.trim();
  return s === 'none' || s === 'transparent' || s.includes('--art-light') || s.includes('--art-bg') || isLightHexColor(s);
}

/**
 * Structural, security, and craft lint for standalone editorial-geo SVG files.
 */
export function lintSvg(svgSource, name = 'input.svg', { allowCustomViewBox = false } = {}) {
  const issues = [];
  const warnings = [];
  // 0. XML comment well-formedness check ("--" is illegal inside <!-- ... --> and breaks <img> SVG loading)
  for (const cm of svgSource.matchAll(/<!--([\s\S]*?)-->/g)) {
    if (cm[1].includes('--')) {
      issues.push('Invalid XML comment containing "--" (breaks standalone <img> SVG parsing)');
    }
  }
  const code = svgSource.replace(/<!--[\s\S]*?-->/g, '');
  const isTokenizedMaster = /var\(\s*--art-/.test(code);

  // 1. Required root attributes
  const vbMatch = code.match(/<svg\b[^>]*\bviewBox="([^"]+)"/);
  if (!vbMatch) {
    issues.push('Missing viewBox attribute on <svg>');
  } else if (!allowCustomViewBox && !PRESET_VIEWBOXES.has(vbMatch[1].trim())) {
    warnings.push(`Non-preset viewBox="${vbMatch[1]}" (pass --custom to suppress if intentional)`);
  }
  if (!/<svg\b[^>]*\bxmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(code)) {
    issues.push('Missing xmlns="http://www.w3.org/2000/svg" on <svg>');
  }
  if (!/<svg\b[^>]*\brole="img"/.test(code)) {
    warnings.push('Missing role="img" on <svg> for accessibility');
  }
  if (!/<svg\b[^>]*\baria-label="[^"]+"/.test(code)) {
    warnings.push('Missing aria-label on <svg> for accessibility');
  }

  // 2. Disallowed elements & element allowlist
  if (/<text[\s>]/.test(code)) {
    issues.push('Contains <text> element (font dependency risk in standalone SVG)');
  }
  if (/<script[\s>]/.test(code)) {
    issues.push('Contains <script> element (disallowed in static SVG art)');
  }
  if (/<image[\s>]/.test(code)) {
    issues.push('Contains <image> element (external/raster dependency disallowed)');
  }
  if (/<foreignObject[\s>]/.test(code)) {
    issues.push('Contains <foreignObject> element (disallowed in standalone SVG)');
  }
  for (const m of code.matchAll(/<([a-zA-Z][a-zA-Z0-9:-]*)(?=[\s/>])/g)) {
    const tag = m[1];
    if (!ALLOWED_ELEMENTS.has(tag) && !['text', 'script', 'image', 'foreignObject'].includes(tag)) {
      issues.push(`Disallowed SVG element <${tag}> (not in ALLOWED_ELEMENTS)`);
    }
  }

  // 3. Security & self-containment checks (on* attributes, @import, external href)
  for (const m of code.matchAll(/\s(on[a-zA-Z]+)\s*=/g)) {
    issues.push(`Disallowed event handler attribute "${m[1]}"`);
  }
  if (/@import\b/i.test(code)) {
    issues.push('Disallowed @import rule inside <style> (external dependency)');
  }
  for (const m of code.matchAll(/\b(?:xlink:)?href="([^"]+)"/g)) {
    if (!m[1].startsWith('#')) {
      issues.push(`Disallowed external href="${m[1]}" (only internal "#id" references are allowed)`);
    }
  }

  // 4. Stroke checks: attribute, inline style="stroke:...", and <style> block
  for (const m of code.matchAll(/\bstroke="([^"]+)"/g)) {
    if (!isAllowedStrokeValue(m[1])) {
      issues.push(`Disallowed stroke color "${m[1]}" (use stroke-free filled shapes or fine --art-light structural lines)`);
    }
  }
  for (const m of code.matchAll(/\bstyle="([^"]+)"/g)) {
    for (const sm of m[1].matchAll(/(?:^|;)\s*stroke\s*:\s*([^;]+)/gi)) {
      if (!isAllowedStrokeValue(sm[1])) {
        issues.push(`Disallowed inline style stroke "${sm[1].trim()}"`);
      }
    }
    for (const wm of m[1].matchAll(/(?:^|;)\s*stroke-width\s*:\s*([0-9.]+)/gi)) {
      if (parseFloat(wm[1]) > 3) {
        issues.push(`Disallowed inline style stroke-width "${wm[1]}" (> 3px)`);
      }
    }
  }
  for (const styleBlock of code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    for (const sm of styleBlock[1].matchAll(/(?:^|[;{\s])stroke\s*:\s*([^;}\n]+)/gi)) {
      if (!isAllowedStrokeValue(sm[1])) {
        issues.push(`Disallowed <style> stroke "${sm[1].trim()}"`);
      }
    }
    for (const wm of styleBlock[1].matchAll(/(?:^|[;{\s])stroke-width\s*:\s*([0-9.]+)/gi)) {
      if (parseFloat(wm[1]) > 3) {
        issues.push(`Disallowed <style> stroke-width "${wm[1]}" (> 3px)`);
      }
    }
  }
  for (const m of code.matchAll(/\bstroke-width="([^"]+)"/g)) {
    const w = parseFloat(m[1]);
    if (Number.isFinite(w) && w > 3) {
      issues.push(`Disallowed stroke-width="${m[1]}" (> 3px; strokes are only allowed for fine structural cables)`);
    }
  }

  // 5. CSS variable & shade checks
  const bareVars = [...code.matchAll(/var\(\s*(--_?art-[a-z0-9-]+)\s*\)/g)].map((m) => m[1]);
  for (const v of bareVars) {
    issues.push(`CSS variable ${v} is missing a fallback HEX value`);
  }
  for (const m of code.matchAll(/var\(\s*(--art-[a-z0-9-]+-shade)\s*,\s*var\(\s*(--_art-[a-z0-9-]+-shade)\s*(?:,\s*([^)]*))?\)\s*\)/g)) {
    const innerFallback = (m[3] || '').trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(innerFallback)) {
      issues.push(`Nested shade variable ${m[1]} is missing a valid 6-digit fallback HEX inside ${m[2]}`);
    }
  }
  const legacyShadeAttr = /var\(\s*--art-[a-z0-9-]+-shade\s*,\s*#[0-9a-fA-F]{3,8}\s*\)/.test(code);
  const legacySupportsOverride = /@supports[\s\S]*?--art-(?:light|[1-5])-shade\s*:\s*color-mix/.test(code);
  if (legacyShadeAttr || legacySupportsOverride) {
    warnings.push('Legacy -shade pattern detected; use --_art-*-shade in @supports and var(--art-*-shade, var(--_art-*-shade, #HEX)) so host -shade overrides take precedence');
  }

  if (isTokenizedMaster) {
    if (!/--art-[a-z0-9-]+-shade\b/.test(code)) {
      issues.push('Tokenized SVG uses zero -shade tokens (flat sticker without 2-tone depth)');
    }
    const withoutStops = code.replace(/<stop\b[^>]*>/g, '');
    for (const m of withoutStops.matchAll(/\bfill="(#[0-9a-fA-F]{3,8})"/g)) {
      issues.push(`Raw HEX fill="${m[1]}" in tokenized master SVG (use var(--art-*, ${m[1]}))`);
    }
  }

  // 6. Root class & inverted <use> mask checks
  for (const m of code.matchAll(/\bclass="([^"]+)"/g)) {
    for (const cls of m[1].split(/\s+/)) {
      if (GENERIC_ROOT_CLASSES.has(cls)) {
        issues.push(`Generic root class "${cls}" risks inline style collision (use artwork-specific .{ns}-root)`);
      }
    }
  }
  for (const m of code.matchAll(/<use\b[^>]*>/g)) {
    const tag = m[0];
    if (/\bmask="url\(#/.test(tag) && /scale\(\s*[^,)]+,\s*-/.test(tag)) {
      issues.push('Direct mask="url(#...)" on inverted <use transform="...scale(..., -...)"> hides reflection; wrap <use> in an outer <g mask="...">');
    }
  }

  // 7. ID uniqueness & internal reference integrity
  const allIds = [...code.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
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
  for (const match of code.matchAll(/url\(#([^)]+)\)/g)) {
    if (!seen.has(match[1])) {
      issues.push(`Undefined url(#${match[1]}) reference`);
    }
  }
  for (const match of code.matchAll(/\b(?:xlink:)?href="#([^"]+)"/g)) {
    if (!seen.has(match[1])) {
      issues.push(`Undefined href="#${match[1]}" reference`);
    }
  }

  // 8. Print safety for feTurbulence paper grain
  if (code.includes('feTurbulence') && !code.includes('@media print')) {
    issues.push('Uses <feTurbulence> without @media print disable rule');
  }

  // 9. Craft & size warnings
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
