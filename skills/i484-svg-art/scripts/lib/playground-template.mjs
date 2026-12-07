import { PALETTES } from './palettes.mjs';
import { escapeHtmlAttr } from './svg-utils.mjs';

/**
 * Generate a single self-contained HTML Playground (or multi-artwork Showcase) with zero external CDN dependencies.
 * Includes: 7 preset palettes, 4 moods, OS dark toggle, transition toggle, 1-Seed OKLCH live generator with OKLab ΔL badges,
 * Ambient (hour 0..24 + weather) tab, 5 real-world frame previews, data-depth toggles, stagger replay, and CVD simulation.
 */
export function buildPlaygroundHtml(artworks, { title = 'i484-svg-art Interactive Playground', isShowcase = false } = {}) {
  const palettesJson = JSON.stringify(
    Object.fromEntries(Object.entries(PALETTES).map(([k, v]) => [k, { label: v.label, tokens: v.tokens }])),
  );
  const artworksJson = JSON.stringify(
    artworks.map((a) => ({ name: a.name, svg: a.svg, viewBox: a.vb?.viewBox || '0 0 1280 720' })),
  );

  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtmlAttr(title)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  :root { --ui-bg: #f4f4f2; --ui-card: #ffffff; --ui-text: #18181b; --ui-muted: #52525b; --ui-border: #e4e4e7; }
  body.ui-dark { --ui-bg: #121215; --ui-card: #1c1c21; --ui-text: #f4f4f5; --ui-muted: #a1a1aa; --ui-border: #2e2e36; }
  body { background: var(--ui-bg); color: var(--ui-text); font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; padding: 20px; }
  .shell { max-width: 1440px; margin: 0 auto; display: grid; grid-template-columns: 340px 1fr; gap: 20px; align-items: start; }
  @media (max-width: 960px) { .shell { grid-template-columns: 1fr; } }
  .panel { background: var(--ui-card); border: 1px solid var(--ui-border); border-radius: 12px; padding: 16px; }
  h1 { font-size: 16px; font-weight: 700; margin-bottom: 12px; }
  h2 { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--ui-muted); margin: 14px 0 8px; }
  .btn-row { display: flex; flex-wrap: wrap; gap: 6px; }
  button { background: var(--ui-bg); color: var(--ui-text); border: 1px solid var(--ui-border); border-radius: 6px; padding: 5px 9px; font-size: 12px; cursor: pointer; }
  button.active { background: #18181b; color: #fff; border-color: #18181b; }
  body.ui-dark button.active { background: #f4f4f5; color: #18181b; border-color: #f4f4f5; }
  label.slider { display: flex; flex-direction: column; gap: 3px; font-size: 12px; margin-bottom: 8px; }
  input[type="range"] { width: 100%; }
  .swatches { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; margin-top: 8px; }
  .swatch { display: flex; align-items: center; gap: 6px; font-size: 11px; padding: 4px 6px; border-radius: 6px; border: 1px solid var(--ui-border); }
  .swatch .dot { width: 14px; height: 14px; border-radius: 4px; flex: none; border: 1px solid rgba(0,0,0,0.15); }
  .badge-warn { background: #fef3c7; color: #92400e; padding: 1px 4px; border-radius: 4px; font-weight: 600; margin-left: auto; }
  .stage-wrap { display: flex; flex-direction: column; gap: 14px; }
  .stage-frame { position: relative; overflow: hidden; border-radius: 10px; border: 1px solid var(--ui-border); background: #222; margin: 0 auto; transition: width 260ms ease, height 260ms ease; }
  .stage-frame.frame-hero { width: 100%; max-width: 960px; aspect-ratio: 16 / 9; }
  .stage-frame.frame-mobile { width: 320px; aspect-ratio: 9 / 16; }
  .stage-frame.frame-ogp { width: 100%; max-width: 840px; aspect-ratio: 1200 / 630; }
  .stage-frame.frame-card { width: 420px; aspect-ratio: 1 / 1; }
  .stage-frame.frame-thumb { width: 320px; aspect-ratio: 16 / 9; }
  .stage-frame svg { display: block; width: 100%; height: 100%; }
  .stage-frame.with-transitions :is(path, rect, polygon, circle, ellipse, line) { transition: fill 450ms cubic-bezier(0.22,1,0.36,1), opacity 450ms ease; }
  .hero-overlay { position: absolute; left: 32px; top: 28px; pointer-events: none; display: none; }
  .stage-frame.frame-hero .hero-overlay { display: block; }
  .hero-overlay .k { width: 110px; height: 10px; border-radius: 4px; background: rgba(20,20,20,0.45); margin-bottom: 10px; }
  .hero-overlay .t { width: 340px; height: 32px; border-radius: 6px; background: rgba(20,20,20,0.72); margin-bottom: 8px; }
  .hero-overlay .s { width: 220px; height: 16px; border-radius: 4px; background: rgba(20,20,20,0.42); }
  @keyframes pg-reveal { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
  .replaying [data-depth] { animation: pg-reveal 380ms cubic-bezier(0.22,1,0.36,1) both; }
  .replaying [data-depth="1"] { animation-delay: 80ms; }
  .replaying [data-depth="2"] { animation-delay: 160ms; }
  .replaying [data-depth="3"] { animation-delay: 240ms; }
  .replaying [data-depth="4"] { animation-delay: 320ms; }
</style>
</head>
<body>
  <!-- SVG Color Vision Deficiency Simulation Filters -->
  <svg width="0" height="0" style="position:absolute" aria-hidden="true">
    <defs>
      <filter id="cvd-protanopia"><feColorMatrix type="matrix" values="0.567,0.433,0,0,0 0.558,0.442,0,0,0 0,0.242,0.758,0,0 0,0,0,1,0"/></filter>
      <filter id="cvd-deuteranopia"><feColorMatrix type="matrix" values="0.625,0.375,0,0,0 0.7,0.3,0,0,0 0,0.3,0.7,0,0 0,0,0,1,0"/></filter>
      <filter id="cvd-tritanopia"><feColorMatrix type="matrix" values="0.95,0.05,0,0,0 0,0.433,0.567,0,0 0,0.475,0.525,0,0 0,0,0,1,0"/></filter>
    </defs>
  </svg>

  <div class="shell">
    <aside class="panel">
      <h1>${escapeHtmlAttr(title)}</h1>
      ${isShowcase ? '<h2>Artwork</h2><div id="artButtons" class="btn-row"></div>' : ''}

      <h2>Presets (7) &amp; Moods (4)</h2>
      <div id="paletteButtons" class="btn-row"></div>
      <div id="moodButtons" class="btn-row" style="margin-top:6px">
        <button data-mood-btn="morning">Morning</button>
        <button data-mood-btn="day">Day</button>
        <button data-mood-btn="dusk">Dusk</button>
        <button data-mood-btn="night">Night</button>
      </div>
      <div class="btn-row" style="margin-top:6px">
        <button id="btnUiDark">Toggle Dark UI</button>
        <button id="btnTrans" class="active">Transitions: ON</button>
      </div>

      <h2>1-Seed OKLCH Generator</h2>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        <input id="seedColor" type="color" value="#1D4ED8" />
        <span id="seedHexLabel">#1D4ED8</span>
      </div>
      <label class="slider">Hue (<span id="hueVal">264</span>°) <input id="seedHue" type="range" min="0" max="360" value="264" /></label>
      <label class="slider">Chroma Scale (<span id="chromaVal">1.0</span>) <input id="seedChroma" type="range" min="0.4" max="1.4" step="0.05" value="1.0" /></label>
      <label class="slider">Bg Lightness (<span id="bgLVal">0.95</span>) <input id="seedBgL" type="range" min="0.12" max="0.96" step="0.02" value="0.95" /></label>
      <div id="swatchList" class="swatches"></div>

      <h2>Ambient (Hour &amp; Weather)</h2>
      <label class="slider">Hour (<span id="hourVal">12.0</span>h) <input id="ambHour" type="range" min="0" max="23.9" step="0.25" value="12" /></label>
      <div id="weatherButtons" class="btn-row">
        <button data-weather="clear" class="active">Clear</button>
        <button data-weather="cloudy">Cloudy</button>
        <button data-weather="rain">Rain</button>
        <button data-weather="snow">Snow</button>
      </div>

      <h2>Frame &amp; Layers &amp; CVD</h2>
      <div id="frameButtons" class="btn-row">
        <button data-frame="hero" class="active">Hero 16:9</button>
        <button data-frame="mobile">Mobile 9:16</button>
        <button data-frame="ogp">OGP 1200×630</button>
        <button data-frame="card">Card 1:1</button>
        <button data-frame="thumb">Thumb 320px</button>
      </div>
      <div id="depthButtons" class="btn-row" style="margin-top:6px">
        <button data-depth-toggle="0" class="active">D0</button>
        <button data-depth-toggle="1" class="active">D1</button>
        <button data-depth-toggle="2" class="active">D2</button>
        <button data-depth-toggle="3" class="active">D3</button>
        <button data-depth-toggle="4" class="active">D4</button>
        <button id="btnReplay">Replay Reveal</button>
      </div>
      <div id="cvdButtons" class="btn-row" style="margin-top:6px">
        <button data-cvd="none" class="active">Normal</button>
        <button data-cvd="protanopia">Protan</button>
        <button data-cvd="deuteranopia">Deutan</button>
        <button data-cvd="tritanopia">Tritan</button>
      </div>
    </aside>

    <main class="stage-wrap">
      <div id="stage" class="stage-frame frame-hero with-transitions">
        <div id="svgMount" style="width:100%;height:100%"></div>
        <div class="hero-overlay"><div class="k"></div><div class="t"></div><div class="s"></div></div>
      </div>
    </main>
  </div>

<script>
(() => {
const PALETTES = ${palettesJson};
const ARTWORKS = ${artworksJson};

const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linToSrgb = (c) => { const cl = Math.max(0, Math.min(1, c)); return cl <= 0.0031308 ? 12.92 * cl : 1.055 * (cl ** (1 / 2.4)) - 0.055; };
function hexToLab(hex) {
  const h = hex.replace('#', '');
  const r = srgbToLin(parseInt(h.slice(0,2),16)/255), g = srgbToLin(parseInt(h.slice(2,4),16)/255), b = srgbToLin(parseInt(h.slice(4,6),16)/255);
  const l = Math.cbrt(0.4122214708*r + 0.5363325363*g + 0.0514459929*b);
  const m = Math.cbrt(0.2119034982*r + 0.6806995451*g + 0.1073969566*b);
  const s = Math.cbrt(0.0883024619*r + 0.2817188376*g + 0.6299787005*b);
  return [0.2104542553*l + 0.793617785*m - 0.0040720468*s, 1.9779984951*l - 2.428592205*m + 0.4505937099*s, 0.0259040371*l + 0.7827717662*m - 0.808675766*s];
}
function oklchToHex(L, C, H) {
  const Lc = Math.max(0, Math.min(1, L)), rad = (((H%360)+360)%360)*Math.PI/180, cosH = Math.cos(rad), sinH = Math.sin(rad);
  const toRgb = (ch) => {
    const a = ch*cosH, b = ch*sinH;
    const l = (Lc + 0.3963377774*a + 0.2158037573*b)**3, m = (Lc - 0.1055613458*a - 0.0638541728*b)**3, s = (Lc - 0.0894841775*a - 1.291485548*b)**3;
    return [+4.0767416621*l - 3.3077115913*m + 0.2309699292*s, -1.2684380046*l + 2.6097574011*m - 0.3413193965*s, -0.0041960863*l - 0.7034186147*m + 1.707614701*s];
  };
  let lo = 0, hi = Math.max(0, C), rgb = toRgb(hi);
  const ok = (x) => x[0]>=-1e-4 && x[0]<=1.0001 && x[1]>=-1e-4 && x[1]<=1.0001 && x[2]>=-1e-4 && x[2]<=1.0001;
  if (!ok(rgb)) { for (let i=0;i<14;i++){ const mid=(lo+hi)/2; const t=toRgb(mid); if(ok(t)){lo=mid;rgb=t;}else hi=mid; } rgb=toRgb(lo); }
  return '#' + rgb.map(c => Math.max(0,Math.min(255,Math.round(linToSrgb(c)*255))).toString(16).padStart(2,'0')).join('').toUpperCase();
}

const stage = document.getElementById('stage');
const mount = document.getElementById('svgMount');
const swatchList = document.getElementById('swatchList');
let currentWeather = 'clear';

function loadArtwork(idx) {
  const art = ARTWORKS[idx];
  mount.innerHTML = art.svg;
  const svg = mount.querySelector('svg');
  if (svg) { svg.setAttribute('preserveAspectRatio', 'xMidYMid slice'); svg.style.width = '100%'; svg.style.height = '100%'; }
}

function applyTokens(tokens) {
  for (const [k, v] of Object.entries(tokens)) {
    if (!k.endsWith('-shade')) stage.style.setProperty(k, v);
  }
  const bgL = hexToLab(tokens['--art-bg'] || '#F2ECE6')[0];
  swatchList.innerHTML = ['--art-bg','--art-light','--art-1','--art-2','--art-3','--art-4','--art-5','--art-shade-ink'].map((k) => {
    const hex = tokens[k] || '#000000';
    const dL = Math.abs(hexToLab(hex)[0] - bgL);
    const warn = k !== '--art-bg' && k !== '--art-shade-ink' && dL < 0.10 ? '<span class="badge-warn">ΔL ' + dL.toFixed(2) + '</span>' : '';
    return '<div class="swatch"><span class="dot" style="background:' + hex + '"></span><span>' + k.replace('--art-','') + ' ' + hex + '</span>' + warn + '</div>';
  }).join('');
}

function applySeedFromControls() {
  const H = Number(document.getElementById('seedHue').value);
  const cScale = Number(document.getElementById('seedChroma').value);
  const bgL = Number(document.getElementById('seedBgL').value);
  document.getElementById('hueVal').textContent = H;
  document.getElementById('chromaVal').textContent = cScale.toFixed(2);
  document.getElementById('bgLVal').textContent = bgL.toFixed(2);
  const Cbase = Math.max(0.06, Math.min(0.17, 0.13 * cScale));
  const isDark = bgL < 0.55;
  const bgHex = oklchToHex(bgL, isDark ? 0.03 : 0.012, (H + 170) % 360);
  const tokens = isDark ? {
    '--art-bg': bgHex,
    '--art-light': oklchToHex(0.92, Math.min(0.015, Cbase*0.12), H),
    '--art-1': oklchToHex(Math.max(0.70, bgL+0.20), Cbase*0.78, (H+32)%360),
    '--art-2': oklchToHex(Math.max(0.72, bgL+0.22), Cbase, H),
    '--art-3': oklchToHex(Math.max(0.81, bgL+0.28), Cbase*0.88, (H+305)%360),
    '--art-4': oklchToHex(Math.max(0.56, bgL+0.14), Cbase*0.50, (H+155)%360),
    '--art-5': oklchToHex(Math.max(0.07, bgL-0.11), Cbase*0.45, (H+175)%360),
    '--art-shade-ink': oklchToHex(0.06, Math.min(0.03, Cbase*0.25), (H+180)%360),
  } : {
    '--art-bg': bgHex,
    '--art-light': oklchToHex(0.975, Math.min(0.012, Cbase*0.10), H),
    '--art-1': oklchToHex(Math.min(0.75, bgL-0.14), Cbase*0.72, (H+32)%360),
    '--art-2': oklchToHex(Math.min(0.61, bgL-0.20), Cbase, H),
    '--art-3': oklchToHex(Math.min(0.79, bgL-0.14), Cbase*0.85, (H+305)%360),
    '--art-4': oklchToHex(Math.min(0.68, bgL-0.16), Cbase*0.45, (H+155)%360),
    '--art-5': oklchToHex(Math.max(0.24, Math.min(0.46, bgL-0.35)), Cbase*0.55, (H+175)%360),
    '--art-shade-ink': oklchToHex(0.10, Math.min(0.04, Cbase*0.30), (H+180)%360),
  };
  applyTokens(tokens);
}

// Populate artwork buttons if showcase
const artBtns = document.getElementById('artButtons');
if (artBtns) {
  ARTWORKS.forEach((a, i) => {
    const b = document.createElement('button');
    b.textContent = a.name;
    if (i === 0) b.classList.add('active');
    b.onclick = () => { artBtns.querySelectorAll('button').forEach(x=>x.classList.remove('active')); b.classList.add('active'); loadArtwork(i); };
    artBtns.appendChild(b);
  });
}

// Populate 7 palette buttons
const palBtns = document.getElementById('paletteButtons');
Object.entries(PALETTES).forEach(([k, p], idx) => {
  const b = document.createElement('button');
  b.textContent = k;
  if (idx === 0) b.classList.add('active');
  b.onclick = () => { palBtns.querySelectorAll('button').forEach(x=>x.classList.remove('active')); b.classList.add('active'); applyTokens(p.tokens); };
  palBtns.appendChild(b);
});

const moodMap = { morning: 'pale-pink', day: 'warm-ivory', dusk: 'twilight', night: 'midnight' };
document.querySelectorAll('[data-mood-btn]').forEach((b) => {
  b.onclick = () => {
    const m = b.getAttribute('data-mood-btn');
    stage.setAttribute('data-mood', m);
    applyTokens(PALETTES[moodMap[m]].tokens);
  };
});

document.getElementById('btnUiDark').onclick = () => document.body.classList.toggle('ui-dark');
document.getElementById('btnTrans').onclick = (e) => {
  const on = stage.classList.toggle('with-transitions');
  e.target.classList.toggle('active', on);
  e.target.textContent = 'Transitions: ' + (on ? 'ON' : 'OFF');
};

document.getElementById('seedColor').oninput = (e) => {
  const hex = e.target.value.toUpperCase();
  document.getElementById('seedHexLabel').textContent = hex;
  const [, a, b] = hexToLab(hex);
  const H = Math.round(((Math.atan2(b, a) * 180 / Math.PI) + 360) % 360);
  document.getElementById('seedHue').value = H;
  applySeedFromControls();
};
['seedHue', 'seedChroma', 'seedBgL'].forEach((id) => { document.getElementById(id).oninput = applySeedFromControls; });

function applyAmbient() {
  const h = Number(document.getElementById('ambHour').value);
  document.getElementById('hourVal').textContent = h.toFixed(1);
  const palKey = h >= 5 && h < 9 ? 'pale-pink' : h >= 9 && h < 16 ? 'warm-ivory' : h >= 16 && h < 20 ? 'twilight' : 'midnight';
  const base = { ...PALETTES[palKey].tokens };
  if (currentWeather !== 'clear') {
    const [L, a, b] = hexToLab(base['--art-bg']);
    const nextL = currentWeather === 'snow' ? Math.min(0.96, L + 0.08) : currentWeather === 'rain' ? Math.max(0.14, L - 0.06) : L;
    base['--art-bg'] = oklchToHex(nextL, Math.hypot(a, b) * 0.65, currentWeather === 'rain' || currentWeather === 'snow' ? 225 : ((Math.atan2(b, a)*180/Math.PI)+360)%360);
  }
  applyTokens(base);
}
document.getElementById('ambHour').oninput = applyAmbient;
document.querySelectorAll('[data-weather]').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('[data-weather]').forEach(x=>x.classList.remove('active'));
    b.classList.add('active');
    currentWeather = b.getAttribute('data-weather');
    applyAmbient();
  };
});

document.querySelectorAll('[data-frame]').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('[data-frame]').forEach(x=>x.classList.remove('active'));
    b.classList.add('active');
    stage.className = 'stage-frame frame-' + b.getAttribute('data-frame') + (document.getElementById('btnTrans').classList.contains('active') ? ' with-transitions' : '');
  };
});

document.querySelectorAll('[data-depth-toggle]').forEach((b) => {
  b.onclick = () => {
    const on = b.classList.toggle('active');
    const d = b.getAttribute('data-depth-toggle');
    mount.querySelectorAll('[data-depth="' + d + '"]').forEach((el) => { el.style.display = on ? '' : 'none'; });
  };
});

document.getElementById('btnReplay').onclick = () => {
  stage.classList.remove('replaying');
  void stage.offsetWidth;
  stage.classList.add('replaying');
};

document.querySelectorAll('[data-cvd]').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('[data-cvd]').forEach(x=>x.classList.remove('active'));
    b.classList.add('active');
    const mode = b.getAttribute('data-cvd');
    mount.style.filter = mode === 'none' ? '' : 'url(#cvd-' + mode + ')';
  };
});

loadArtwork(0);
applyTokens(PALETTES['warm-ivory'].tokens);
})();
</script>
</body>
</html>`;
}
