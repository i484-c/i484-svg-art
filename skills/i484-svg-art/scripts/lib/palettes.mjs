export const PALETTES = {
  'warm-ivory': {
    label: 'Warm Ivory (Light)',
    tokens: {
      '--art-bg': '#F2ECE6',
      '--art-light': '#FAF7F2',
      '--art-light-shade': '#E1DAD0',
      '--art-1': '#E99DB4',
      '--art-1-shade': '#CE7E97',
      '--art-2': '#DA684E',
      '--art-2-shade': '#B94D35',
      '--art-3': '#E2AE55',
      '--art-3-shade': '#C48F39',
      '--art-4': '#8EAAB9',
      '--art-4-shade': '#6E8D9E',
      '--art-5': '#46877B',
      '--art-5-shade': '#316A60',
    },
  },
  'deep-teal': {
    label: 'Deep Teal (Dark)',
    tokens: {
      '--art-bg': '#3A8277',
      '--art-light': '#F4EFE8',
      '--art-light-shade': '#D7CFC3',
      '--art-1': '#EB9CB4',
      '--art-1-shade': '#CE7C96',
      '--art-2': '#E07156',
      '--art-2-shade': '#BF553C',
      '--art-3': '#E0AE56',
      '--art-3-shade': '#C18F3A',
      '--art-4': '#8CAAB9',
      '--art-4-shade': '#6B8B9D',
      '--art-5': '#2B685E',
      '--art-5-shade': '#1E5048',
    },
  },
  'pale-pink': {
    label: 'Pale Pink (Soft)',
    tokens: {
      '--art-bg': '#FBDCE9',
      '--art-light': '#FCF7F2',
      '--art-light-shade': '#E3D6CD',
      '--art-1': '#F0A4B8',
      '--art-1-shade': '#D5829A',
      '--art-2': '#DC6A4F',
      '--art-2-shade': '#BC5037',
      '--art-3': '#E0AC51',
      '--art-3-shade': '#C18E36',
      '--art-4': '#93B0C1',
      '--art-4-shade': '#7291A5',
      '--art-5': '#46887B',
      '--art-5-shade': '#316D61',
    },
  },
  'slate-blue': {
    label: 'Slate Blue (Mid)',
    tokens: {
      '--art-bg': '#9FB6D0',
      '--art-light': '#F6F2EC',
      '--art-light-shade': '#DCD5CB',
      '--art-1': '#E79FB6',
      '--art-1-shade': '#CA7F98',
      '--art-2': '#D1788C',
      '--art-2-shade': '#B35C70',
      '--art-3': '#E3B464',
      '--art-3-shade': '#C59648',
      '--art-4': '#C5D4DF',
      '--art-4-shade': '#A3B6C5',
      '--art-5': '#488278',
      '--art-5-shade': '#33665D',
    },
  },
};

export const PALETTE_KEYS = Object.keys(PALETTES);

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(c) {
  const clamped = Math.max(0, Math.min(1, c));
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

/**
 * Darken a 6-digit hex color in OKLCH space to match CSS `color-mix(in oklch, hex, black ratio)`.
 * Zero external dependencies.
 */
export function darkenHex(hex, ratio = 0.16) {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`Invalid 6-digit hex color: ${hex}`);
  }
  const r = srgbToLinear(parseInt(clean.slice(0, 2), 16) / 255);
  const g = srgbToLinear(parseInt(clean.slice(2, 4), 16) / 255);
  const b = srgbToLinear(parseInt(clean.slice(4, 6), 16) / 255);

  // Linear sRGB -> OKLab
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bLab = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  // Mix toward black (L=0, C=0) in OKLCH: scales L and Chroma (thus a, bLab) by (1 - ratio)
  const k = Math.max(0, Math.min(1, 1 - ratio));
  const L2 = L * k;
  const a2 = a * k;
  const b2 = bLab * k;

  // OKLab -> Linear sRGB
  const l_ = (L2 + 0.3963377774 * a2 + 0.2158037573 * b2) ** 3;
  const m_ = (L2 - 0.1055613458 * a2 - 0.0638541728 * b2) ** 3;
  const s_ = (L2 - 0.0894841775 * a2 - 1.291485548 * b2) ** 3;

  const rOut = Math.round(linearToSrgb(+4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_) * 255);
  const gOut = Math.round(linearToSrgb(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_) * 255);
  const bOut = Math.round(linearToSrgb(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_) * 255);

  return (
    '#' +
    [rOut, gOut, bOut]
      .map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Expand base tokens (--art-bg, --art-light, --art-1..5) with automatic OKLCH -shade tokens when omitted.
 */
export function resolveTokens(baseOrPalette) {
  if (typeof baseOrPalette === 'string') {
    const entry = PALETTES[baseOrPalette];
    if (!entry) {
      throw new Error(`Unknown palette "${baseOrPalette}". Available: ${PALETTE_KEYS.join(', ')}`);
    }
    return { ...entry.tokens };
  }

  const tokens = { ...baseOrPalette };
  const shadePairs = [
    ['--art-light', '--art-light-shade', 0.12],
    ['--art-1', '--art-1-shade', 0.15],
    ['--art-2', '--art-2-shade', 0.17],
    ['--art-3', '--art-3-shade', 0.15],
    ['--art-4', '--art-4-shade', 0.18],
    ['--art-5', '--art-5-shade', 0.2],
  ];
  for (const [baseKey, shadeKey, ratio] of shadePairs) {
    if (tokens[baseKey] && !tokens[shadeKey]) {
      tokens[shadeKey] = darkenHex(tokens[baseKey], ratio);
    }
  }
  return tokens;
}

/**
 * Apply a palette or token map to an SVG string.
 * - bake: false -> updates fallback HEX inside var(--art-*, #HEX) while keeping CSS variables live
 * - bake: true  -> replaces var(--art-*, #HEX) with flat HEX and removes @supports color-mix block
 * - stripGrain: true -> removes grain rect, filter, .art-grain CSS, @media print grain rule, and empty <style>
 */
export function applyPalette(svgSource, paletteOrTokens, { bake = false, stripGrain = false } = {}) {
  const tokens = resolveTokens(paletteOrTokens);

  let out = svgSource.replace(/var\(\s*(--art-[a-z0-9-]+)\s*,\s*([^)]+)\)/g, (match, varName) => {
    const hex = tokens[varName];
    if (!hex) return match;
    return bake ? hex : `var(${varName}, ${hex})`;
  });

  if (bake) {
    out = out.replace(/\s*@supports\s*\([^{]*color-mix[^{]*\)\s*\{[\s\S]*?\}\s*\}/g, '');
  }

  if (stripGrain) {
    out = out
      .replace(/\s*<rect[^>]*class="[^"]*art-grain[^"]*"[^>]*\/>\s*/g, '\n')
      .replace(/\s*<filter[^>]*id="[^"]*grain[^"]*"[\s\S]*?<\/filter>\s*/g, '\n')
      .replace(/\s*@media\s+print\s*\{\s*\.art-grain\s*\{[^}]*\}\s*\}/g, '')
      .replace(/\s*\.art-grain\s*\{[^}]*\}/g, '');
  }

  // Remove empty <style> blocks left after bake + stripGrain
  out = out.replace(/\s*<style>\s*<\/style>\s*/g, '\n');

  return out;
}

/**
 * Safely rewrite all SVG id attributes, internal url(#id) / href="#id" references,
 * and .{old}-root scope classes using a 2-pass placeholder strategy with collision detection.
 */
export function namespaceSvgIds(svgSource, prefix) {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanPrefix) throw new Error('Namespace prefix must contain alphanumeric characters');

  const rootMatch = svgSource.match(/\bclass="([a-zA-Z0-9_-]+)-root"/);
  const oldPrefix = rootMatch ? rootMatch[1] : null;

  const ids = [...new Set([...svgSource.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))];
  const mapping = new Map();
  const targets = new Set();

  for (const id of ids) {
    const stripped = oldPrefix && id.startsWith(`${oldPrefix}-`) ? id.slice(oldPrefix.length + 1) : id;
    const nextId = `${cleanPrefix}-${stripped}`;
    if (targets.has(nextId)) {
      throw new Error(`Namespace collision: multiple IDs map to "${nextId}"`);
    }
    targets.add(nextId);
    mapping.set(id, nextId);
  }

  let out = svgSource;
  // Pass 1: replace with unique placeholders to prevent chained overwrites
  const placeholders = new Map();
  let idx = 0;
  for (const [oldId, nextId] of mapping.entries()) {
    if (oldId === nextId) continue;
    const token = `__NS_PLACEHOLDER_${idx++}__`;
    placeholders.set(token, nextId);
    const escaped = oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out
      .replace(new RegExp(`\\bid="${escaped}"`, 'g'), `id="${token}"`)
      .replace(new RegExp(`url\\(#${escaped}\\)`, 'g'), `url(#${token})`)
      .replace(new RegExp(`href="#${escaped}"`, 'g'), `href="#${token}"`);
  }

  // Pass 2: replace placeholders with final IDs
  for (const [token, nextId] of placeholders.entries()) {
    out = out.replaceAll(token, nextId);
  }

  // Also rewrite .{oldPrefix}-root class in both markup and <style>
  if (oldPrefix && oldPrefix !== cleanPrefix) {
    const escapedOld = oldPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out
      .replace(new RegExp(`\\bclass="${escapedOld}-root"`, 'g'), `class="${cleanPrefix}-root"`)
      .replace(new RegExp(`\\.${escapedOld}-root\\b`, 'g'), `.${cleanPrefix}-root`);
  }

  return out;
}
