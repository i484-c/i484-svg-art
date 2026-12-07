import { stripGrainFromSvg } from './svg-utils.mjs';

export const DEFAULT_SHADE_RATIOS = {
  '--art-light': 0.12,
  '--art-1': 0.15,
  '--art-2': 0.17,
  '--art-3': 0.15,
  '--art-4': 0.18,
  '--art-5': 0.2,
};

const RESERVED_NS = new Set(['art', 'svg', 'root']);
const HEX6_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * `@ishibashi/i484-ui` 12 Clarified Matte Pigments reference catalog
 * (can be mapped to `--art-1`..`--art-5` via host CSS or `ref-palette.json`).
 */
export const I484_UI_PIGMENTS = {
  '--i484-shu': '#C23B2B',
  '--i484-enji': '#B0334B',
  '--i484-kaki': '#C9643B',
  '--i484-oudo': '#D6941E',
  '--i484-kihada': '#DFDF24',
  '--i484-wakakusa': '#6B9938',
  '--i484-fukamidori': '#22734E',
  '--i484-seiji': '#1F7578',
  '--i484-asagi': '#2C749E',
  '--i484-ai': '#255091',
  '--i484-fujizumi': '#5F518A',
  '--i484-haicha': '#6B6054',
};

const BASE_PALETTES = {
  'warm-ivory': {
    label: 'Warm Ivory (Light)',
    shortLabel: '明',
    base: {
      '--art-bg': '#F2ECE6',
      '--art-light': '#FAF7F2',
      '--art-1': '#E99DB4',
      '--art-2': '#DA684E',
      '--art-3': '#E2AE55',
      '--art-4': '#8EAAB9',
      '--art-5': '#46877B',
      '--art-shade-ink': '#000000',
    },
  },
  'deep-teal': {
    label: 'Deep Teal (Dark)',
    shortLabel: '暗',
    base: {
      '--art-bg': '#3A8277',
      '--art-light': '#F4EFE8',
      '--art-1': '#EB9CB4',
      '--art-2': '#EB8366',
      '--art-3': '#E0AE56',
      '--art-4': '#9BB9C9',
      '--art-5': '#1E524A',
      '--art-shade-ink': '#000000',
    },
  },
  'pale-pink': {
    label: 'Pale Pink (Soft)',
    shortLabel: 'ソフト',
    base: {
      '--art-bg': '#FBDCE9',
      '--art-light': '#FCF7F2',
      '--art-1': '#F0A4B8',
      '--art-2': '#DC6A4F',
      '--art-3': '#E0AC51',
      '--art-4': '#93B0C1',
      '--art-5': '#46887B',
      '--art-shade-ink': '#000000',
    },
  },
  'slate-blue': {
    label: 'Slate Blue (Mid)',
    shortLabel: '中明度',
    base: {
      '--art-bg': '#7B96B4',
      '--art-light': '#F6F2EC',
      '--art-1': '#EAA2B8',
      '--art-2': '#B9526A',
      '--art-3': '#E3B464',
      '--art-4': '#C5D4DF',
      '--art-5': '#3B6F67',
      '--art-shade-ink': '#000000',
    },
  },
  risograph: {
    label: 'Risograph (2-Ink)',
    shortLabel: '2色刷り',
    base: {
      '--art-bg': '#F7F3E8',
      '--art-light': '#FFFDF7',
      '--art-1': '#F29A8E',
      '--art-2': '#E65245',
      '--art-3': '#F0B65B',
      '--art-4': '#5A7EC2',
      '--art-5': '#2455B8',
      '--art-shade-ink': '#050D26',
    },
  },
  twilight: {
    label: 'Twilight (Dusk)',
    shortLabel: '夕方',
    base: {
      '--art-bg': '#352A4B',
      '--art-light': '#FBF0E4',
      '--art-1': '#E891A8',
      '--art-2': '#E36A52',
      '--art-3': '#F0B25A',
      '--art-4': '#8583B0',
      '--art-5': '#1D1530',
      '--art-shade-ink': '#080212',
    },
  },
  midnight: {
    label: 'Midnight (Night)',
    shortLabel: '夜',
    base: {
      '--art-bg': '#1F304A',
      '--art-light': '#F8F1E1',
      '--art-1': '#D88CA8',
      '--art-2': '#D96B52',
      '--art-3': '#ECC168',
      '--art-4': '#5B7EA3',
      '--art-5': '#0F1A2C',
      '--art-shade-ink': '#02050C',
    },
  },
};

export const STANDARD_PALETTE_KEYS = ['warm-ivory', 'deep-teal', 'pale-pink', 'slate-blue'];

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(c) {
  const clamped = Math.max(0, Math.min(1, c));
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

function hexToOklab(hex) {
  if (typeof hex !== 'string') {
    throw new Error(`Invalid 6-digit hex color: ${hex}`);
  }
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`Invalid 6-digit hex color: ${hex}`);
  }
  const r = srgbToLinear(parseInt(clean.slice(0, 2), 16) / 255);
  const g = srgbToLinear(parseInt(clean.slice(2, 4), 16) / 255);
  const b = srgbToLinear(parseInt(clean.slice(4, 6), 16) / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/**
 * Mix two 6-digit hex colors in OKLCH space (shorter hue arc, matching CSS `color-mix(in oklch, base, ink ratio)`).
 * Matches Chromium's powerless-hue handling (C < 0.02) and uses OKLab linear interpolation when both inputs are near-achromatic
 * so blue-grey shadows never flip to red-brown. Zero external dependencies.
 */
export function mixOklch(baseHex, inkHex = '#000000', ratio = 0.16) {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) {
    throw new RangeError(`Invalid mix ratio: ${ratio}`);
  }
  const [L1, a1, b1] = hexToOklab(baseHex);
  const [L2, a2, b2] = hexToOklab(inkHex);
  const t = Math.max(0, Math.min(1, ratio));
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);

  const L = L1 * (1 - t) + L2 * t;
  const C = C1 * (1 - t) + C2 * t;

  // Match Chromium Blink's OKLCH powerless-hue threshold (C < 0.02)
  const p1 = C1 < 0.02;
  const p2 = C2 < 0.02;
  let aOut;
  let bOut;
  if (p1 && p2) {
    // Interpolate linearly in OKLab to preserve subtle cool/warm tint without forcing hue=0deg (red-magenta)
    aOut = a1 * (1 - t) + a2 * t;
    bOut = b1 * (1 - t) + b2 * t;
  } else if (p2) {
    const h1 = Math.atan2(b1, a1);
    aOut = C * Math.cos(h1);
    bOut = C * Math.sin(h1);
  } else if (p1) {
    const h2 = Math.atan2(b2, a2);
    aOut = C * Math.cos(h2);
    bOut = C * Math.sin(h2);
  } else {
    let h1 = (Math.atan2(b1, a1) * 180) / Math.PI;
    let h2 = (Math.atan2(b2, a2) * 180) / Math.PI;
    if (h1 < 0) h1 += 360;
    if (h2 < 0) h2 += 360;
    let dh = h2 - h1;
    if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
    const hRad = (((h1 + dh * t + 360) % 360) * Math.PI) / 180;
    aOut = C * Math.cos(hRad);
    bOut = C * Math.sin(hRad);
  }

  const l_ = (L + 0.3963377774 * aOut + 0.2158037573 * bOut) ** 3;
  const m_ = (L - 0.1055613458 * aOut - 0.0638541728 * bOut) ** 3;
  const s_ = (L - 0.0894841775 * aOut - 1.291485548 * bOut) ** 3;

  const rOut = Math.round(linearToSrgb(+4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_) * 255);
  const gOut = Math.round(linearToSrgb(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_) * 255);
  const bOutRgb = Math.round(linearToSrgb(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_) * 255);

  return (
    '#' +
    [rOut, gOut, bOutRgb]
      .map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Darken a 6-digit hex color in OKLCH space to match CSS `color-mix(in oklch, hex, black ratio)`.
 * Zero external dependencies.
 */
export function darkenHex(hex, ratio = 0.16) {
  return mixOklch(hex, '#000000', ratio);
}

/**
 * Compute OKLab lightness L (0..1) of a 6-digit hex color (used for contrast checks).
 */
export function hexToOklabL(hex) {
  return hexToOklab(hex)[0];
}

function oklabToLinearSrgb(L, a, b) {
  const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    +4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

function isInSrgbGamut(rgb) {
  return rgb[0] >= -1e-4 && rgb[0] <= 1 + 1e-4 && rgb[1] >= -1e-4 && rgb[1] <= 1 + 1e-4 && rgb[2] >= -1e-4 && rgb[2] <= 1 + 1e-4;
}

/**
 * Convert OKLCH (L in 0..1, C >= 0, H in degrees) to a 6-digit sRGB HEX color,
 * clamping chroma via binary search when outside sRGB gamut to preserve L and H.
 */
export function oklchToHex(L, C, H) {
  const Lc = Math.max(0, Math.min(1, L));
  const hRad = (((H % 360) + 360) % 360) * (Math.PI / 180);
  const cosH = Math.cos(hRad);
  const sinH = Math.sin(hRad);
  let lo = 0;
  let hi = Math.max(0, C);
  let rgb = oklabToLinearSrgb(Lc, hi * cosH, hi * sinH);
  if (!isInSrgbGamut(rgb)) {
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) * 0.5;
      const testRgb = oklabToLinearSrgb(Lc, mid * cosH, mid * sinH);
      if (isInSrgbGamut(testRgb)) {
        lo = mid;
        rgb = testRgb;
      } else {
        hi = mid;
      }
    }
    rgb = oklabToLinearSrgb(Lc, lo * cosH, lo * sinH);
  }
  return (
    '#' +
    rgb
      .map((c) => Math.max(0, Math.min(255, Math.round(linearToSrgb(c) * 255))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

const HARMONY_OFFSETS = {
  editorial: { h1: 32, h3: 305, h4: 155, h5: 175 },
  analogous: { h1: 24, h3: 336, h4: 48, h5: 180 },
  triad: { h1: 120, h3: 240, h4: 150, h5: 180 },
};

/**
 * Derive a complete editorial 7-token + shade palette from a single brand seed HEX and background HEX.
 * Enforces lightness separation against `--art-bg` and guarantees `--art-5` is always darker than `--art-bg`.
 */
export function derivePaletteFromSeed(seedHex, bgHex = '#F6F4F0', { chromaScale = 1.0, harmony = 'editorial' } = {}) {
  const [, as, bs] = hexToOklab(seedHex);
  const [bgL] = hexToOklab(bgHex);
  const offsets = Object.hasOwn(HARMONY_OFFSETS, harmony) ? HARMONY_OFFSETS[harmony] : HARMONY_OFFSETS.editorial;

  const Cs = Math.hypot(as, bs);
  const Hs = Cs < 1e-4 ? 220 : ((Math.atan2(bs, as) * 180) / Math.PI + 360) % 360;
  const Cbase = Cs < 0.02 ? 0.03 : Math.max(0.06, Math.min(0.17, Cs * chromaScale));
  const isDark = bgL < 0.55;

  let base;
  if (!isDark) {
    const l1 = Math.min(0.75, bgL - 0.14);
    const l3 = Math.min(0.79, bgL - 0.14);
    const l4 = Math.min(0.68, bgL - 0.16);
    const l5 = Math.max(0.24, Math.min(0.46, bgL - 0.35));
    base = {
      '--art-bg': bgHex.trim().toUpperCase(),
      '--art-light': oklchToHex(0.975, Math.min(0.012, Cbase * 0.1), Hs),
      '--art-1': oklchToHex(l1, Cbase * 0.72, (Hs + offsets.h1) % 360),
      '--art-2': oklchToHex(Math.min(0.61, bgL - 0.2), Cbase * 1.0, Hs),
      '--art-3': oklchToHex(l3, Cbase * 0.85, (Hs + offsets.h3) % 360),
      '--art-4': oklchToHex(l4, Cbase * 0.45, (Hs + offsets.h4) % 360),
      '--art-5': oklchToHex(l5, Cbase * 0.55, (Hs + offsets.h5) % 360),
      '--art-shade-ink': oklchToHex(0.1, Math.min(0.04, Cbase * 0.3), (Hs + 180) % 360),
    };
  } else {
    const l4 = Math.max(0.56, bgL + 0.14);
    const l5 = Math.max(0.07, bgL - 0.11);
    base = {
      '--art-bg': bgHex.trim().toUpperCase(),
      '--art-light': oklchToHex(0.92, Math.min(0.015, Cbase * 0.12), Hs),
      '--art-1': oklchToHex(Math.max(0.7, bgL + 0.2), Cbase * 0.78, (Hs + offsets.h1) % 360),
      '--art-2': oklchToHex(Math.max(0.72, bgL + 0.22), Cbase * 1.0, Hs),
      '--art-3': oklchToHex(Math.max(0.81, bgL + 0.28), Cbase * 0.88, (Hs + offsets.h3) % 360),
      '--art-4': oklchToHex(l4, Cbase * 0.5, (Hs + offsets.h4) % 360),
      '--art-5': oklchToHex(l5, Cbase * 0.45, (Hs + offsets.h5) % 360),
      '--art-shade-ink': oklchToHex(0.06, Math.min(0.03, Cbase * 0.25), (Hs + 180) % 360),
    };
  }

  return buildPaletteTokens(base, DEFAULT_SHADE_RATIOS);
}

function validateTokenMap(map) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) {
    throw new Error('Palette token map must be a plain object');
  }
  const clean = {};
  for (const [k, v] of Object.entries(map)) {
    if (!/^--(?:art|i484)-[a-z0-9-]+$/i.test(k)) {
      throw new Error(`Invalid palette token key "${k}"`);
    }
    if (typeof v !== 'string' || !HEX6_RE.test(v.trim())) {
      throw new Error(`Invalid palette token value for "${k}": "${v}" (expected 6-digit #RRGGBB)`);
    }
    clean[k] = v.trim().toUpperCase();
  }
  return clean;
}

function buildPaletteTokens(base, ratios = DEFAULT_SHADE_RATIOS) {
  const tokens = validateTokenMap(base);
  const shadeInk = tokens['--art-shade-ink'] || '#000000';
  tokens['--art-shade-ink'] = shadeInk;
  for (const [baseKey, defaultRatio] of Object.entries(DEFAULT_SHADE_RATIOS)) {
    const shadeKey = `${baseKey}-shade`;
    if (tokens[baseKey] && !tokens[shadeKey]) {
      const ratio = ratios[baseKey] ?? defaultRatio;
      tokens[shadeKey] = mixOklch(tokens[baseKey], shadeInk, ratio);
    }
  }
  return tokens;
}

export const PALETTES = Object.fromEntries(
  Object.entries(BASE_PALETTES).map(([key, def]) => [
    key,
    {
      label: def.label,
      shortLabel: def.shortLabel,
      tokens: buildPaletteTokens(def.base, DEFAULT_SHADE_RATIOS),
    },
  ]),
);

export const PALETTE_KEYS = Object.keys(PALETTES);

/**
 * Split a comma-separated argument list at top-level parentheses depth 0.
 */
function splitTopLevelCommas(str) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(str.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(str.slice(start).trim());
  return parts;
}

/**
 * Extract per-artwork shade darken ratios from `@supports (... color-mix ...)` block.
 * Strips CSS comments, supports both `--_art-N-shade` and legacy `--art-N-shade`,
 * 3/6-digit HEX, and percentages on either the 1st (base) or 2nd (ink) color-mix argument.
 */
export function extractShadeRatios(svgSource) {
  const ratios = { ...DEFAULT_SHADE_RATIOS };
  const cleaned = svgSource.replace(/\/\*[\s\S]*?\*\//g, '');
  const declRe = /--_?(art-(?:light|[1-5]))-shade\s*:\s*color-mix\(/g;
  let m;
  while ((m = declRe.exec(cleaned)) !== null) {
    const baseKey = `--${m[1]}`;
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    while (i < cleaned.length && depth > 0) {
      if (cleaned[i] === '(') depth++;
      else if (cleaned[i] === ')') depth--;
      i++;
    }
    if (depth !== 0) continue;
    const inner = cleaned.slice(start, i - 1);
    const args = splitTopLevelCommas(inner);
    if (args.length < 3) continue;
    const arg1 = args[1];
    const arg2 = args[2];
    const pct2 = arg2.match(/(?:black|var\(\s*--art-shade-ink[^)]*\)|#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?)\s+([0-9.]+)%\s*$/i);
    if (pct2) {
      const pct = parseFloat(pct2[1]);
      if (Number.isFinite(pct) && pct >= 0 && pct <= 100) {
        ratios[baseKey] = pct / 100;
      }
      continue;
    }
    const pct1 = arg1.match(/([0-9.]+)%\s*$/);
    if (pct1) {
      const pct = parseFloat(pct1[1]);
      if (Number.isFinite(pct) && pct >= 0 && pct <= 100) {
        ratios[baseKey] = (100 - pct) / 100;
      }
    }
  }
  return ratios;
}

/**
 * Resolve a palette argument that may be either a named palette key
 * (e.g. "warm-ivory", "risograph") or a path to a JSON token file (e.g. ".ref-guide/ref-palette.json").
 */
export function loadPaletteSpec(paletteArg, fsModule = null) {
  if (!paletteArg) return 'warm-ivory';
  if (typeof paletteArg === 'object') return validateTokenMap(paletteArg);
  if (typeof paletteArg === 'string' && Object.hasOwn(PALETTES, paletteArg)) return paletteArg;
  if (fsModule && typeof paletteArg === 'string') {
    let isFile = false;
    try {
      isFile = fsModule.statSync(paletteArg).isFile();
    } catch {
      isFile = false;
    }
    if (isFile) {
      const raw = JSON.parse(fsModule.readFileSync(paletteArg, 'utf8'));
      const tokenObj = raw?.suggestedPalette || raw?.tokens || raw;
      return validateTokenMap(tokenObj);
    }
  }
  throw new Error(`Unknown palette "${paletteArg}". Available: ${PALETTE_KEYS.join(', ')} (or path to a valid JSON token file)`);
}

/**
 * Expand base tokens (--art-bg, --art-light, --art-1..5) with automatic OKLCH -shade tokens.
 * Optional `ratios` overrides per-token darken ratios (e.g. extracted from an artwork's @supports block).
 */
export function resolveTokens(baseOrPalette, ratios = DEFAULT_SHADE_RATIOS) {
  if (typeof baseOrPalette === 'string') {
    if (!Object.hasOwn(BASE_PALETTES, baseOrPalette)) {
      throw new Error(`Unknown palette "${baseOrPalette}". Available: ${PALETTE_KEYS.join(', ')}`);
    }
    return buildPaletteTokens(BASE_PALETTES[baseOrPalette].base, ratios);
  }
  return buildPaletteTokens(baseOrPalette, ratios);
}

/**
 * Remove `@supports (... color-mix ...) { ... }` blocks using a brace-depth counter
 * so nested/multi-selector blocks never swallow subsequent CSS rules.
 */
function stripColorMixSupportsBlocks(svgSource) {
  const re = /@supports\s*\(/g;
  let out = '';
  let lastIdx = 0;
  let m;
  while ((m = re.exec(svgSource)) !== null) {
    const start = m.index;
    // Find the matching ')' of @supports(...)
    let pDepth = 1;
    let i = start + m[0].length;
    while (i < svgSource.length && pDepth > 0) {
      if (svgSource[i] === '(') pDepth++;
      else if (svgSource[i] === ')') pDepth--;
      i++;
    }
    const cond = svgSource.slice(start, i);
    if (!/color-mix/i.test(cond)) continue;
    // Advance to '{'
    while (i < svgSource.length && /\s/.test(svgSource[i])) i++;
    if (svgSource[i] !== '{') continue;
    let bDepth = 1;
    i++;
    while (i < svgSource.length && bDepth > 0) {
      if (svgSource[i] === '{') bDepth++;
      else if (svgSource[i] === '}') bDepth--;
      i++;
    }
    // Trim leading whitespace before @supports on the same line
    let trimStart = start;
    while (trimStart > lastIdx && /[ \t\r\n]/.test(svgSource[trimStart - 1])) trimStart--;
    out += svgSource.slice(lastIdx, trimStart);
    lastIdx = i;
    re.lastIndex = i;
  }
  out += svgSource.slice(lastIdx);
  return out;
}

/**
 * Rewrite all `var(--art-*, ...)` calls (including nested `var(--art-N-shade, var(--_art-N-shade, #HEX))`)
 * using balanced parenthesis scanning.
 */
function rewriteArtVarCalls(svgSource, tokens, bake) {
  let out = '';
  let i = 0;
  const len = svgSource.length;
  while (i < len) {
    const idx = svgSource.indexOf('var(', i);
    if (idx === -1) {
      out += svgSource.slice(i);
      break;
    }
    out += svgSource.slice(i, idx);
    let depth = 1;
    let j = idx + 4;
    while (j < len && depth > 0) {
      if (svgSource[j] === '(') depth++;
      else if (svgSource[j] === ')') depth--;
      j++;
    }
    if (depth !== 0) {
      out += svgSource.slice(idx);
      break;
    }
    const call = svgSource.slice(idx, j);
    const inner = svgSource.slice(idx + 4, j - 1);
    const parts = splitTopLevelCommas(inner);
    const varName = parts[0];

    if (parts.length >= 2 && /^--art-[a-z0-9-]+$/i.test(varName) && Object.hasOwn(tokens, varName)) {
      const hex = tokens[varName];
      const fallbackPart = parts.slice(1).join(', ').trim();
      const nestedMatch = fallbackPart.match(/^var\(\s*(--_art-[a-z0-9-]+-shade)\s*,/i);
      if (nestedMatch) {
        out += bake ? hex : `var(${varName}, var(${nestedMatch[1]}, ${hex}))`;
      } else {
        out += bake ? hex : `var(${varName}, ${hex})`;
      }
    } else {
      out += call;
    }
    i = j;
  }
  return out;
}

/**
 * Apply a palette or token map to an SVG string.
 * Supports both nested `var(--art-N-shade, var(--_art-N-shade, #HEX))` and flat `var(--art-N, #HEX)`.
 * Uses the artwork's own `@supports` color-mix percentages so baked HEX matches browser rendering within ±1/255.
 */
export function applyPalette(svgSource, paletteOrTokens, { bake = false, stripGrain = false } = {}) {
  const ratios = extractShadeRatios(svgSource);
  const tokens = resolveTokens(paletteOrTokens, ratios);

  let out = rewriteArtVarCalls(svgSource, tokens, bake);

  // When applying a colored-shade-ink palette to an SVG that still uses literal `black P%`, upgrade to `var(--art-shade-ink, #INK) P%`
  if (!bake && tokens['--art-shade-ink'] && tokens['--art-shade-ink'] !== '#000000') {
    out = out.replace(
      /(color-mix\(\s*in\s+oklch\s*,\s*var\([^)]+\)\s*,\s*)black(\s+[0-9.]+%\s*\))/g,
      `$1var(--art-shade-ink, ${tokens['--art-shade-ink']})$2`,
    );
  }

  if (bake) {
    out = stripColorMixSupportsBlocks(out);
  }

  if (stripGrain) {
    out = stripGrainFromSvg(out);
  } else {
    // Remove empty <style> blocks left after bake
    out = out.replace(/\s*<style\b[^>]*>\s*<\/style>\s*/g, '\n');
  }

  return out;
}

/**
 * Safely rewrite all SVG id attributes, internal url(#id) / href="#id" references,
 * and .{old}-root scope classes using a 2-pass placeholder strategy with collision detection.
 */
export function namespaceSvgIds(svgSource, prefix) {
  if (typeof prefix !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(prefix) || RESERVED_NS.has(prefix.toLowerCase())) {
    throw new Error(`Invalid namespace prefix "${prefix}". Must start with a letter, use [a-zA-Z0-9_-], and not be reserved (art, svg, root).`);
  }
  const cleanPrefix = prefix;

  const rootMatch = svgSource.match(/\bclass\s*=\s*(?:"[^"]*\b([a-zA-Z][a-zA-Z0-9_-]*)-root\b[^"]*"|'[^']*\b([a-zA-Z][a-zA-Z0-9_-]*)-root\b[^']*')/);
  const oldPrefix = rootMatch ? (rootMatch[1] || rootMatch[2]) : null;

  const ids = [...new Set([...svgSource.matchAll(/\bid\s*=\s*(?:"([^"]+)"|'([^']+)')/g)].map((m) => m[1] ?? m[2]))];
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
  const placeholders = new Map();
  let idx = 0;
  for (const [oldId, nextId] of mapping.entries()) {
    if (oldId === nextId) continue;
    const token = `__NS_PLACEHOLDER_${idx++}__`;
    placeholders.set(token, nextId);
    const escaped = oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out
      .replace(new RegExp(`(\\bid\\s*=\\s*)(["'])${escaped}\\2`, 'g'), (_, p1, q) => `${p1}${q}${token}${q}`)
      .replace(new RegExp(`url\\(\\s*(["']?)#${escaped}\\1\\s*\\)`, 'g'), (_, q) => `url(${q}#${token}${q})`)
      .replace(new RegExp(`(\\b(?:xlink:)?href\\s*=\\s*)(["'])#${escaped}\\2`, 'g'), (_, p1, q) => `${p1}${q}#${token}${q}`);
  }

  for (const [token, nextId] of placeholders.entries()) {
    out = out.replaceAll(token, () => nextId);
  }

  if (oldPrefix && oldPrefix !== cleanPrefix) {
    const escapedOld = oldPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out
      .replace(
        new RegExp(`(\\bclass\\s*=\\s*)(["'])([^"']*)\\2`, 'g'),
        (_, p1, q, clsList) => `${p1}${q}${clsList.replace(new RegExp(`\\b${escapedOld}-root\\b`, 'g'), () => `${cleanPrefix}-root`)}${q}`,
      )
      .replace(new RegExp(`\\.${escapedOld}-root\\b`, 'g'), () => `.${cleanPrefix}-root`);
  }

  return out;
}

/**
 * Generate the Markdown palette reference table from `PALETTES` (single source of truth).
 */
export function renderPalettesTable(keys = PALETTE_KEYS) {
  const headerCols = keys.map((k) => `\`${k}\`（${PALETTES[k].shortLabel}）`);
  const lines = [
    `| トークン | ${headerCols.join(' | ')} |`,
    `|---|${keys.map(() => '---').join('|')}|`,
    `| \`--art-bg\` | ${keys.map((k) => `\`${PALETTES[k].tokens['--art-bg']}\``).join(' | ')} |`,
    `| \`--art-shade-ink\` | ${keys.map((k) => `\`${PALETTES[k].tokens['--art-shade-ink']}\``).join(' | ')} |`,
  ];
  for (const [baseKey, ratio] of Object.entries(DEFAULT_SHADE_RATIOS)) {
    const pct = Math.round(ratio * 100);
    const shadeKey = `${baseKey}-shade`;
    const cells = keys.map(
      (k) => `\`${PALETTES[k].tokens[baseKey]}\` / \`${PALETTES[k].tokens[shadeKey]}\``,
    );
    lines.push(`| \`${baseKey}\` / \`shade\` (${pct}%) | ${cells.join(' | ')} |`);
  }
  return lines.join('\n');
}
