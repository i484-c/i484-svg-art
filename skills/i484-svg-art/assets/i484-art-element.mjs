/**
 * <i484-art> Light DOM Web Component (Zero Dependencies)
 *
 * Renders editorial geometric SVGs in Light DOM (no Shadow DOM) so parent CSS variables,
 * art-moods.css, art-seed-theme.css, art-motion.css, View Transitions, and @media print work seamlessly.
 */

const svgFetchCache = new Map();
let instanceCounter = 0;

function parseVb(str) {
  if (!str) return null;
  const parts = str.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n)) || parts[2] <= 0 || parts[3] <= 0) {
    return null;
  }
  return { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
}

function parseFocusAttr(str) {
  if (!str) return [0.5, 0.5];
  const parts = str.split(',').map((n) => Number(n.trim()));
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) return [0.5, 0.5];
  return [Math.max(0, Math.min(1, parts[0])), Math.max(0, Math.min(1, parts[1]))];
}

function sanitizeAndPrefixSvg(rawSvg, prefix) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawSvg, 'image/svg+xml');
  if (doc.querySelector('parsererror')) return null;
  const svgEl = doc.documentElement;
  if (!svgEl || svgEl.tagName.toLowerCase() !== 'svg') return null;

  // Strip disallowed executable elements
  for (const bad of svgEl.querySelectorAll('script, foreignObject')) {
    bad.remove();
  }

  // Strip on* event handlers & javascript: hrefs
  const allEls = [svgEl, ...svgEl.querySelectorAll('*')];
  const idMap = new Map();
  for (const el of allEls) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
      } else if ((name === 'href' || name === 'xlink:href') && /^\s*javascript:/i.test(attr.value)) {
        el.removeAttribute(attr.name);
      }
    }
    const oldId = el.getAttribute('id');
    if (oldId) {
      const nextId = `${prefix}${oldId}`;
      idMap.set(oldId, nextId);
      el.setAttribute('id', nextId);
    }
  }

  // Rewrite internal #id references across attributes and <style> blocks
  if (idMap.size > 0) {
    for (const el of allEls) {
      for (const attr of [...el.attributes]) {
        let val = attr.value;
        if (!val.includes('#')) continue;
        if (attr.name === 'href' || attr.name === 'xlink:href') {
          const ref = val.slice(1);
          if (idMap.has(ref)) el.setAttribute(attr.name, `#${idMap.get(ref)}`);
        } else if (val.includes('url(')) {
          val = val.replace(/url\(\s*(['"]?)#([^)'"\s]+)\1\s*\)/g, (m, q, id) =>
            idMap.has(id) ? `url(${q}#${idMap.get(id)}${q})` : m,
          );
          el.setAttribute(attr.name, val);
        }
      }
      if (el.tagName.toLowerCase() === 'style' && el.textContent) {
        el.textContent = el.textContent.replace(/url\(\s*(['"]?)#([^)'"\s]+)\1\s*\)/g, (m, q, id) =>
          idMap.has(id) ? `url(${q}#${idMap.get(id)}${q})` : m,
        );
      }
    }
  }

  svgEl.setAttribute('width', '100%');
  svgEl.setAttribute('height', '100%');
  svgEl.style.display = 'block';
  return document.importNode(svgEl, true);
}

export class I484ArtElement extends HTMLElement {
  static get observedAttributes() {
    return ['src', 'mood', 'seed', 'bg', 'focus', 'focus-group', 'fit', 'parallax', 'interactive', 'reveal'];
  }

  constructor() {
    super();
    this._instPrefix = `i484-inst-${++instanceCounter}-`;
    this._origVb = null;
    this._svgEl = null;
    this._ro = null;
    this._loadedSrc = null;
  }

  connectedCallback() {
    if (!this.style.display) this.style.display = 'block';
    this._applyStateAttrs();
    this._setupResizeObserver();

    // Support SSR / Astro pre-inlined <svg> child
    const existingSvg = this.querySelector(':scope > svg');
    if (existingSvg && !this.getAttribute('src')) {
      this._attachSvgElement(existingSvg);
    } else if (this.getAttribute('src')) {
      this._loadSrc(this.getAttribute('src'));
    }
  }

  disconnectedCallback() {
    if (this._ro) {
      this._ro.disconnect();
      this._ro = null;
    }
  }

  attributeChangedCallback(name, oldVal, newVal) {
    if (oldVal === newVal) return;
    if (name === 'src' && newVal) {
      this._loadSrc(newVal);
      return;
    }
    this._applyStateAttrs();
    if (name === 'focus' || name === 'fit') {
      this._updateResponsiveViewBox();
    }
  }

  async _loadSrc(url) {
    if (this._loadedSrc === url && this._svgEl) return;
    this._loadedSrc = url;
    try {
      let promise = svgFetchCache.get(url);
      if (!promise) {
        promise = fetch(url).then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.text();
        });
        svgFetchCache.set(url, promise);
      }
      const raw = await promise;
      if (this._loadedSrc !== url) return;
      const cleanSvg = sanitizeAndPrefixSvg(raw, this._instPrefix);
      if (!cleanSvg) return;
      this.replaceChildren(cleanSvg);
      this._attachSvgElement(cleanSvg);
    } catch (err) {
      svgFetchCache.delete(url);
      this.dispatchEvent(new CustomEvent('i484-art-error', { detail: { url, error: err } }));
    }
  }

  _attachSvgElement(svgEl) {
    // Sanitize even pre-inlined SSR SVG if needed
    const raw = svgEl.outerHTML;
    if (raw.includes('<script') || raw.includes('<foreignObject') || !svgEl.dataset.i484Mounted) {
      const clean = sanitizeAndPrefixSvg(raw, this._instPrefix);
      if (clean) {
        clean.dataset.i484Mounted = '1';
        svgEl.replaceWith(clean);
        svgEl = clean;
      }
    }
    this._svgEl = svgEl;
    this._origVb = parseVb(svgEl.getAttribute('viewBox')) || { x: 0, y: 0, w: 1280, h: 720 };
    svgEl.setAttribute('width', '100%');
    svgEl.setAttribute('height', '100%');
    svgEl.style.display = 'block';
    this._applyFocusGroup();
    this._updateResponsiveViewBox();
  }

  _applyStateAttrs() {
    const mood = this.getAttribute('mood');
    if (mood) this.setAttribute('data-mood', mood);
    else this.removeAttribute('data-mood');

    const seed = this.getAttribute('seed');
    if (seed) {
      this.classList.add('art-seed-theme');
      this.style.setProperty('--art-seed', seed);
    } else {
      this.classList.remove('art-seed-theme');
      this.style.removeProperty('--art-seed');
    }

    const bg = this.getAttribute('bg');
    if (bg) this.style.setProperty('--art-bg', bg);
    else this.style.removeProperty('--art-bg');

    this.classList.toggle('art-parallax', this.hasAttribute('parallax'));
    this.classList.toggle('art-interactive', this.hasAttribute('interactive'));
    this.classList.toggle('art-reveal', this.hasAttribute('reveal'));

    this._applyFocusGroup();
  }

  _applyFocusGroup() {
    const fg = this.getAttribute('focus-group');
    if (fg !== null) this.setAttribute('data-focus-group', fg);
    else this.removeAttribute('data-focus-group');

    if (!this._svgEl) return;
    const active = fg && fg !== '*';
    for (const g of this._svgEl.querySelectorAll('[data-group]')) {
      g.classList.toggle('is-art-focused', Boolean(active && g.getAttribute('data-group') === fg));
    }
  }

  _setupResizeObserver() {
    if (this._ro || typeof ResizeObserver === 'undefined') return;
    this._ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          this._updateResponsiveViewBox(width, height);
        }
      }
    });
    this._ro.observe(this);
  }

  _updateResponsiveViewBox(cw, ch) {
    if (!this._svgEl || !this._origVb) return;
    const rect = cw && ch ? { width: cw, height: ch } : this.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const fit = this.getAttribute('fit') || 'cover';
    const { x: ox, y: oy, w: ow, h: oh } = this._origVb;

    if (fit !== 'cover') {
      this._svgEl.setAttribute('viewBox', `${ox} ${oy} ${ow} ${oh}`);
      this._svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      return;
    }

    const srcRatio = ow / oh;
    const dstRatio = rect.width / rect.height;
    const [fx, fy] = parseFocusAttr(this.getAttribute('focus'));
    let nw = ow;
    let nh = oh;
    if (srcRatio > dstRatio) {
      nw = oh * dstRatio;
    } else {
      nh = ow / dstRatio;
    }
    const cx = ox + ow * fx;
    const cy = oy + oh * fy;
    const nx = Math.max(ox, Math.min(ox + ow - nw, cx - nw / 2));
    const ny = Math.max(oy, Math.min(oy + oh - nh, cy - nh / 2));
    const fmt = (n) => Number(n.toFixed(2));
    this._svgEl.setAttribute('viewBox', `${fmt(nx)} ${fmt(ny)} ${fmt(nw)} ${fmt(nh)}`);
    this._svgEl.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('i484-art')) {
  customElements.define('i484-art', I484ArtElement);
}
