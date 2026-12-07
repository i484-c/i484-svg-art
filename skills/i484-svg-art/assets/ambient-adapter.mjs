/**
 * i484-svg-art Ambient & Data-Driven State Adapter (Zero Dependencies, Browser & Node ESM)
 *
 * Smoothly interpolates `--art-*` tokens in OKLab space based on time-of-day (`hour` 0..23.99),
 * weather (`clear|cloudy|rain|snow`), optional `progress` (0..1), and optional brand `seed`.
 */

const KEYFRAMES = [
  {
    hour: 0,
    mood: 'night',
    tokens: {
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
  {
    hour: 6,
    mood: 'morning',
    tokens: {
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
  {
    hour: 12,
    mood: 'day',
    tokens: {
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
  {
    hour: 18,
    mood: 'dusk',
    tokens: {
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
  {
    hour: 23,
    mood: 'night',
    tokens: {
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
];

const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linToSrgb = (c) => {
  const cl = Math.max(0, Math.min(1, c));
  return cl <= 0.0031308 ? 12.92 * cl : 1.055 * cl ** (1 / 2.4) - 0.055;
};

function hexToLab(hex) {
  const h = hex.replace(/^#/, '');
  const r = srgbToLin(parseInt(h.slice(0, 2), 16) / 255);
  const g = srgbToLin(parseInt(h.slice(2, 4), 16) / 255);
  const b = srgbToLin(parseInt(h.slice(4, 6), 16) / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function labToHex(L, a, b) {
  const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const r = Math.round(linToSrgb(+4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_) * 255);
  const g = Math.round(linToSrgb(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_) * 255);
  const bl = Math.round(linToSrgb(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_) * 255);
  return (
    '#' +
    [r, g, bl]
      .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function applyWeatherToLab(lab, weather, isBg) {
  let [L, a, b] = lab;
  if (weather === 'cloudy') {
    a *= 0.72;
    b *= 0.72;
    if (isBg) L = L * 0.94 + 0.03;
  } else if (weather === 'rain') {
    const C = Math.hypot(a, b) * 0.6;
    const hRad = Math.atan2(b, a);
    const targetRad = (220 * Math.PI) / 180;
    let dh = targetRad - hRad;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    const nextH = hRad + dh * 0.15;
    a = C * Math.cos(nextH);
    b = C * Math.sin(nextH);
    if (isBg) L = Math.max(0.14, L - 0.05);
  } else if (weather === 'snow') {
    a *= 0.65;
    b = b * 0.65 - (isBg ? 0.025 : 0.01);
    if (isBg) L = Math.min(0.96, L + 0.08);
  }
  return [L, a, b];
}

/**
 * Compute ambient tokens and optionally apply them to a DOM element (`targetEl`).
 * @param {SVGElement | HTMLElement | null} targetEl
 * @param {{ hour?: number, weather?: 'clear'|'cloudy'|'rain'|'snow', progress?: number, seed?: string }} state
 * @returns {{ mood: string, tokens: Record<string, string> }}
 */
export function applyAmbientState(targetEl, state = {}) {
  const rawHour = Number.isFinite(state.hour) ? state.hour : 12;
  const hour = ((rawHour % 24) + 24) % 24;
  const weather = ['clear', 'cloudy', 'rain', 'snow'].includes(state.weather) ? state.weather : 'clear';

  // Find bracketing keyframes (wrap 23..24 -> 0)
  let k0 = KEYFRAMES[KEYFRAMES.length - 1];
  let k1 = KEYFRAMES[0];
  let span = 1;
  let t = 0;

  if (hour >= 23) {
    k0 = KEYFRAMES[4];
    k1 = KEYFRAMES[0];
    span = 1;
    t = hour - 23;
  } else {
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (hour >= KEYFRAMES[i].hour && hour <= KEYFRAMES[i + 1].hour) {
        k0 = KEYFRAMES[i];
        k1 = KEYFRAMES[i + 1];
        span = k1.hour - k0.hour || 1;
        t = (hour - k0.hour) / span;
        break;
      }
    }
  }

  const mood = hour >= 5 && hour < 9 ? 'morning' : hour >= 9 && hour < 16 ? 'day' : hour >= 16 && hour < 20 ? 'dusk' : 'night';
  const tokens = {};
  for (const key of Object.keys(k0.tokens)) {
    const lab0 = hexToLab(k0.tokens[key]);
    const lab1 = hexToLab(k1.tokens[key]);
    let interp = [
      lab0[0] * (1 - t) + lab1[0] * t,
      lab0[1] * (1 - t) + lab1[1] * t,
      lab0[2] * (1 - t) + lab1[2] * t,
    ];
    if (key !== '--art-shade-ink') {
      interp = applyWeatherToLab(interp, weather, key === '--art-bg');
    }
    tokens[key] = labToHex(interp[0], interp[1], interp[2]);
  }

  if (targetEl && targetEl.style) {
    for (const [k, v] of Object.entries(tokens)) {
      targetEl.style.setProperty(k, v);
    }
    if (typeof state.progress === 'number' && Number.isFinite(state.progress)) {
      targetEl.style.setProperty('--art-progress', String(Math.max(0, Math.min(1, state.progress))));
    }
    if (typeof targetEl.setAttribute === 'function') {
      targetEl.setAttribute('data-mood', mood);
      targetEl.setAttribute('data-weather', weather);
    }
  }

  return { mood, tokens };
}
