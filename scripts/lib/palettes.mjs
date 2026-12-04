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

/**
 * Darken a 6-digit hex color by a ratio (0..1) in sRGB space for shade fallbacks.
 */
export function darkenHex(hex, ratio = 0.16) {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`Invalid 6-digit hex color: ${hex}`);
  }
  const factor = Math.max(0, Math.min(1, 1 - ratio));
  const r = Math.round(parseInt(clean.slice(0, 2), 16) * factor);
  const g = Math.round(parseInt(clean.slice(2, 4), 16) * factor);
  const b = Math.round(parseInt(clean.slice(4, 6), 16) * factor);
  return (
    '#' +
    [r, g, b]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Expand base tokens (--art-bg, --art-light, --art-1..5) with automatic -shade tokens when omitted.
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
      .replace(/\s*<filter[^>]*id="[^"]*grain[^"]*"[\s\S]*?<\/filter>\s*/g, '\n');
  }

  return out;
}

/**
 * Rewrite all SVG id attributes and internal url(#id) / href="#id" references with a unique prefix.
 */
export function namespaceSvgIds(svgSource, prefix) {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanPrefix) throw new Error('Namespace prefix must contain alphanumeric characters');

  const ids = [...new Set([...svgSource.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))];
  let out = svgSource;
  for (const id of ids) {
    const stripped = id.replace(/^[a-zA-Z0-9]+-/, '');
    const nextId = `${cleanPrefix}-${stripped}`;
    if (nextId === id) continue;
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out
      .replace(new RegExp(`\\bid="${escaped}"`, 'g'), `id="${nextId}"`)
      .replace(new RegExp(`url\\(#${escaped}\\)`, 'g'), `url(#${nextId})`)
      .replace(new RegExp(`href="#${escaped}"`, 'g'), `href="#${nextId}"`);
  }
  return out;
}
