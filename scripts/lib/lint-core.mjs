const GENERIC_IDS = new Set(['grain', 'mask', 'clip', 'shadow', 'grad', 'gradient', 'filter', 'water']);

function isLightHexColor(value) {
  const m = value.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return false;
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  return r >= 0xd0 && g >= 0xd0 && b >= 0xd0;
}

/**
 * Structural & quality lint for standalone editorial-geo SVG files.
 */
export function lintSvg(svgSource, name = 'input.svg') {
  const issues = [];
  const warnings = [];

  if (!/<svg\b[^>]*\bviewBox="[^"]+"/.test(svgSource)) {
    issues.push('Missing viewBox attribute on <svg>');
  }
  if (!/<svg\b[^>]*\bxmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svgSource)) {
    issues.push('Missing xmlns="http://www.w3.org/2000/svg" on <svg>');
  }
  if (/<text[\s>]/.test(svgSource)) {
    issues.push('Contains <text> element (font dependency risk in standalone SVG)');
  }
  if (/<script[\s>]/.test(svgSource)) {
    issues.push('Contains <script> element (disallowed in static SVG art)');
  }

  // Disallowed dark/arbitrary strokes (only fine light/bg structural cables are allowed)
  const strokes = [...svgSource.matchAll(/\bstroke="([^"]+)"/g)].map((m) => m[1]);
  for (const s of strokes) {
    if (s !== 'none' && !s.includes('--art-light') && !s.includes('--art-bg') && !isLightHexColor(s)) {
      issues.push(`Disallowed stroke color "${s}" (use stroke-free filled shapes or fine --art-light structural lines)`);
    }
  }

  // Every var(--art-*) must carry a fallback color for standalone <img> / Figma / PDF compatibility
  const bareVars = [...svgSource.matchAll(/var\(\s*(--art-[a-z0-9-]+)\s*\)/g)].map((m) => m[1]);
  for (const v of bareVars) {
    issues.push(`CSS variable ${v} is missing a fallback HEX value`);
  }

  // Duplicate IDs & generic un-namespaced IDs
  const allIds = [...svgSource.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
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

  // Verify url(#id) and href="#id" targets exist
  for (const match of svgSource.matchAll(/url\(#([^)]+)\)/g)) {
    if (!seen.has(match[1])) {
      issues.push(`Undefined url(#${match[1]}) reference`);
    }
  }
  for (const match of svgSource.matchAll(/\b(?:xlink:)?href="#([^"]+)"/g)) {
    if (!seen.has(match[1])) {
      issues.push(`Undefined href="#${match[1]}" reference`);
    }
  }

  // Print safety check for feTurbulence paper grain
  if (svgSource.includes('feTurbulence') && !svgSource.includes('@media print')) {
    issues.push('Uses <feTurbulence> without @media print disable rule');
  }

  const byteSize = Buffer.byteLength(svgSource, 'utf8');
  const elementCount = (svgSource.match(/<(rect|polygon|path|circle|ellipse|line|use)\b/g) || []).length;

  if (byteSize > 32 * 1024) {
    warnings.push(`Large SVG (${(byteSize / 1024).toFixed(1)} KB > 32 KB); consider simplifying geometry`);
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
