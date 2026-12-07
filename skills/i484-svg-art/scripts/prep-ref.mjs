#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { getPreset, PRESETS } from './lib/presets.mjs';
import { loadPlaywright } from './lib/playwright-loader.mjs';

function parseArgs(argv) {
  const opts = {
    photo: null,
    outDir: '.ref-guide',
    preset: null,
    viewbox: null,
    fit: null,
    colors: 6,
    vpLeft: null,
    vpRight: null,
    split: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--photo' || a === '-i') opts.photo = argv[++i];
    else if (a === '--out' || a === '-o') opts.outDir = argv[++i];
    else if (a === '--preset') opts.preset = argv[++i];
    else if (a === '--viewbox') opts.viewbox = argv[++i];
    else if (a === '--fit') opts.fit = argv[++i];
    else if (a === '--colors' || a === '-k') opts.colors = Number(argv[++i]);
    else if (a === '--vp-left') opts.vpLeft = argv[++i];
    else if (a === '--vp-right') opts.vpRight = argv[++i];
    else if (a === '--split') opts.split = true;
  }
  return opts;
}

function parsePointArg(str) {
  if (!str) return null;
  const parts = str.split(',').map((n) => Number(n.trim()));
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error(`Invalid vanishing point "${str}". Expected x,y (e.g. -720,1480).`);
  }
  return { x: parts[0], y: parts[1] };
}

function parseViewBoxArg(str) {
  const m = str.trim().match(/^(\d+)\s*[x×,\s]\s*(\d+)$/i);
  if (!m) throw new Error(`Invalid --viewbox "${str}". Expected WxH (e.g. 1280x720).`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

function photoToDataUrl(photoPath) {
  const ext = path.extname(photoPath).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return `data:${mime};base64,${fs.readFileSync(photoPath).toString('base64')}`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.photo) {
    console.error(
      `Usage: node prep-ref.mjs --photo <ref.jpg|png|webp> [--out <dir>] [--preset ${Object.keys(PRESETS).join('|')} | --viewbox WxH] [--fit source|cover|extend] [--colors 5..7] [--split]`,
    );
    process.exit(2);
  }
  if (!Number.isInteger(opts.colors) || opts.colors < 3 || opts.colors > 10) {
    console.error('Invalid --colors value. Use an integer between 3 and 10 (recommended: 5..7).');
    process.exit(2);
  }

  const photoPath = path.resolve(opts.photo);
  const outDir = path.resolve(opts.outDir);
  fs.mkdirSync(outDir, { recursive: true });
  const photoDataUrl = photoToDataUrl(photoPath);

  let explicitTarget = null;
  if (opts.preset) {
    const p = getPreset(opts.preset);
    explicitTarget = { width: p.width, height: p.height };
  } else if (opts.viewbox) {
    explicitTarget = parseViewBoxArg(opts.viewbox);
  }

  const fit = opts.fit || (explicitTarget ? 'cover' : 'source');
  if (!['source', 'cover', 'extend'].includes(fit)) {
    console.error(`Invalid --fit "${fit}". Use source, cover, or extend.`);
    process.exit(2);
  }

  const chromium = loadPlaywright();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1680, height: 1000 }, deviceScaleFactor: 1 });
    await page.setContent('<!doctype html><html><body style="margin:0;background:#181816"></body></html>', { waitUntil: 'load' });

    const vpLeft = parsePointArg(opts.vpLeft);
    const vpRight = parsePointArg(opts.vpRight);
    const result = await page.evaluate(
      async ({ dataUrl, explicitTarget: targetArg, fitMode, kColors, vpL, vpR }) => {
        const img = new Image();
        img.src = dataUrl;
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = () => reject(new Error('Failed to load reference photo'));
        });

        const srcW = img.naturalWidth;
        const srcH = img.naturalHeight;
        let vbW;
        let vbH;
        if (!targetArg || fitMode === 'source') {
          if (srcW >= srcH) {
            vbW = 1280;
            vbH = Math.max(160, Math.round((1280 * srcH) / srcW / 2) * 2);
          } else {
            vbH = 1280;
            vbW = Math.max(160, Math.round((1280 * srcW) / srcH / 2) * 2);
          }
        } else {
          vbW = targetArg.width;
          vbH = targetArg.height;
        }

        // Helper: draw photo into target rect using fitMode
        function drawFitted(ctx, cw, ch) {
          const srcRatio = srcW / srcH;
          const dstRatio = cw / ch;
          ctx.fillStyle = '#e8e4dc';
          ctx.fillRect(0, 0, cw, ch);
          if (fitMode === 'cover') {
            let sx = 0;
            let sy = 0;
            let sw = srcW;
            let sh = srcH;
            if (srcRatio > dstRatio) {
              sw = srcH * dstRatio;
              sx = (srcW - sw) / 2;
            } else {
              sh = srcW / dstRatio;
              sy = (srcH - sh) / 2;
            }
            ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
          } else if (fitMode === 'extend') {
            // Fit inside and sample edge strips to indicate flat-plane extension zones
            let dw = cw;
            let dh = ch;
            let dx = 0;
            let dy = 0;
            if (srcRatio > dstRatio) {
              dh = cw / srcRatio;
              dy = (ch - dh) / 2;
            } else {
              dw = ch * srcRatio;
              dx = (cw - dw) / 2;
            }
            ctx.drawImage(img, 0, 0, srcW, srcH, dx, dy, dw, dh);
            // Hatch extension margins subtly
            ctx.save();
            ctx.fillStyle = 'rgba(20, 20, 20, 0.35)';
            if (dx > 0) {
              ctx.fillRect(0, 0, dx, ch);
              ctx.fillRect(dx + dw, 0, cw - (dx + dw), ch);
            }
            if (dy > 0) {
              ctx.fillRect(0, 0, cw, dy);
              ctx.fillRect(0, dy + dh, cw, ch - (dy + dh));
            }
            ctx.restore();
          } else {
            ctx.drawImage(img, 0, 0, srcW, srcH, 0, 0, cw, ch);
          }
        }

        // 1. Downsampled analysis canvas (~160px on longer side)
        const scale = 160 / Math.max(vbW, vbH);
        const aw = Math.max(32, Math.round(vbW * scale));
        const ah = Math.max(32, Math.round(vbH * scale));
        const aCanvas = document.createElement('canvas');
        aCanvas.width = aw;
        aCanvas.height = ah;
        const aCtx = aCanvas.getContext('2d');
        drawFitted(aCtx, aw, ah);
        const aData = aCtx.getImageData(0, 0, aw, ah).data;

        // sRGB [0..255] -> OKLab [L, a, b]
        const srgbToLin = (v) => {
          const c = v / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        const linToSrgb = (v) => {
          const c = Math.max(0, Math.min(1, v));
          return Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
        };
        function rgbToOklab(r, g, b) {
          const rl = srgbToLin(r);
          const gl = srgbToLin(g);
          const bl = srgbToLin(b);
          const l = Math.cbrt(0.4122214708 * rl + 0.5363325363 * gl + 0.0514459929 * bl);
          const m = Math.cbrt(0.2119034982 * rl + 0.6806995451 * gl + 0.1073969566 * bl);
          const s = Math.cbrt(0.0883024619 * rl + 0.2817188376 * gl + 0.6299787005 * bl);
          return [
            0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
          ];
        }
        function oklabToHex(L, a, b) {
          const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
          const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
          const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
          const r = linToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
          const g = linToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
          const bl = linToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
          return `#${[r, g, bl].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
        }

        const nPix = aw * ah;
        const labs = new Float32Array(nPix * 3);
        const gray = new Float32Array(nPix);
        for (let i = 0; i < nPix; i++) {
          const r = aData[i * 4];
          const g = aData[i * 4 + 1];
          const b = aData[i * 4 + 2];
          const [L, a, bb] = rgbToOklab(r, g, b);
          labs[i * 3] = L;
          labs[i * 3 + 1] = a;
          labs[i * 3 + 2] = bb;
          gray[i] = L;
        }

        // Deterministic k-means++ seeding in OKLab
        const centers = [];
        // Seed 0: median-luminance pixel at top-center (usually sky/bg)
        const seed0 = Math.min(nPix - 1, Math.floor(ah * 0.1) * aw + Math.floor(aw * 0.5));
        centers.push([labs[seed0 * 3], labs[seed0 * 3 + 1], labs[seed0 * 3 + 2]]);
        const minDist = new Float32Array(nPix).fill(Infinity);
        for (let c = 1; c < kColors; c++) {
          const last = centers[c - 1];
          let farthestIdx = 0;
          let farthestDist = -1;
          for (let i = 0; i < nPix; i++) {
            const dL = labs[i * 3] - last[0];
            const da = labs[i * 3 + 1] - last[1];
            const db = labs[i * 3 + 2] - last[2];
            const d = dL * dL + da * da + db * db;
            if (d < minDist[i]) minDist[i] = d;
            if (minDist[i] > farthestDist) {
              farthestDist = minDist[i];
              farthestIdx = i;
            }
          }
          centers.push([labs[farthestIdx * 3], labs[farthestIdx * 3 + 1], labs[farthestIdx * 3 + 2]]);
        }

        const assign = new Uint8Array(nPix);
        for (let iter = 0; iter < 14; iter++) {
          const sums = Array.from({ length: kColors }, () => [0, 0, 0, 0]);
          for (let i = 0; i < nPix; i++) {
            const L = labs[i * 3];
            const a = labs[i * 3 + 1];
            const b = labs[i * 3 + 2];
            let best = 0;
            let bestD = Infinity;
            for (let c = 0; c < kColors; c++) {
              const dL = L - centers[c][0];
              const da = a - centers[c][1];
              const db = b - centers[c][2];
              const d = dL * dL + da * da + db * db;
              if (d < bestD) {
                bestD = d;
                best = c;
              }
            }
            assign[i] = best;
            sums[best][0] += L;
            sums[best][1] += a;
            sums[best][2] += b;
            sums[best][3] += 1;
          }
          for (let c = 0; c < kColors; c++) {
            if (sums[c][3] > 0) {
              centers[c][0] = sums[c][0] / sums[c][3];
              centers[c][1] = sums[c][1] / sums[c][3];
              centers[c][2] = sums[c][2] / sums[c][3];
            }
          }
        }

        // Cluster stats + bboxes in viewBox coordinates
        const stats = Array.from({ length: kColors }, (_, idx) => ({
          rawIdx: idx,
          hex: oklabToHex(centers[idx][0], centers[idx][1], centers[idx][2]),
          oklabL: Number(centers[idx][0].toFixed(3)),
          count: 0,
          minX: aw,
          minY: ah,
          maxX: 0,
          maxY: 0,
        }));
        for (let y = 0; y < ah; y++) {
          for (let x = 0; x < aw; x++) {
            const st = stats[assign[y * aw + x]];
            st.count++;
            if (x < st.minX) st.minX = x;
            if (x > st.maxX) st.maxX = x;
            if (y < st.minY) st.minY = y;
            if (y > st.maxY) st.maxY = y;
          }
        }
        const sorted = [...stats].sort((a, b) => b.count - a.count);
        const remap = new Uint8Array(kColors);
        sorted.forEach((st, newIdx) => {
          remap[st.rawIdx] = newIdx;
        });

        const clusters = sorted.map((st, idx) => ({
          index: idx,
          hex: st.hex,
          oklabL: st.oklabL,
          areaRatio: Number((st.count / nPix).toFixed(3)),
          bbox:
            st.count > 0
              ? {
                  x: Math.round((st.minX / aw) * vbW),
                  y: Math.round((st.minY / ah) * vbH),
                  w: Math.round(((st.maxX - st.minX + 1) / aw) * vbW),
                  h: Math.round(((st.maxY - st.minY + 1) / ah) * vbH),
                }
              : null,
        }));

        // Render posterized image
        const posterCanvas = document.createElement('canvas');
        posterCanvas.width = aw;
        posterCanvas.height = ah;
        const pCtx = posterCanvas.getContext('2d');
        const pImg = pCtx.createImageData(aw, ah);
        const clusterRgb = clusters.map((c) => [
          parseInt(c.hex.slice(1, 3), 16),
          parseInt(c.hex.slice(3, 5), 16),
          parseInt(c.hex.slice(5, 7), 16),
        ]);
        for (let i = 0; i < nPix; i++) {
          const rgb = clusterRgb[remap[assign[i]]];
          pImg.data[i * 4] = rgb[0];
          pImg.data[i * 4 + 1] = rgb[1];
          pImg.data[i * 4 + 2] = rgb[2];
          pImg.data[i * 4 + 3] = 255;
        }
        pCtx.putImageData(pImg, 0, 0);

        // 2. Sobel edge strength map + horizon candidate
        const edgeMag = new Float32Array(nPix);
        const rowHorizEnergy = new Float32Array(ah);
        let maxMag = 0.0001;
        for (let y = 1; y < ah - 1; y++) {
          for (let x = 1; x < aw - 1; x++) {
            const g00 = gray[(y - 1) * aw + (x - 1)];
            const g01 = gray[(y - 1) * aw + x];
            const g02 = gray[(y - 1) * aw + (x + 1)];
            const g10 = gray[y * aw + (x - 1)];
            const g12 = gray[y * aw + (x + 1)];
            const g20 = gray[(y + 1) * aw + (x - 1)];
            const g21 = gray[(y + 1) * aw + x];
            const g22 = gray[(y + 1) * aw + (x + 1)];
            const gx = -g00 + g02 - 2 * g10 + 2 * g12 - g20 + g22;
            const gy = -g00 - 2 * g01 - g02 + g20 + 2 * g21 + g22;
            const m = Math.hypot(gx, gy);
            edgeMag[y * aw + x] = m;
            if (m > maxMag) maxMag = m;
            rowHorizEnergy[y] += Math.abs(gy);
          }
        }
        let bestRow = Math.round(ah * 0.65);
        let bestEnergy = -1;
        for (let y = Math.floor(ah * 0.2); y <= Math.floor(ah * 0.85); y++) {
          if (rowHorizEnergy[y] > bestEnergy) {
            bestEnergy = rowHorizEnergy[y];
            bestRow = y;
          }
        }
        const horizonY = Math.round((bestRow / ah) * vbH);

        const edgeCanvas = document.createElement('canvas');
        edgeCanvas.width = aw;
        edgeCanvas.height = ah;
        const eCtx = edgeCanvas.getContext('2d');
        const eImg = eCtx.createImageData(aw, ah);
        for (let i = 0; i < nPix; i++) {
          const norm = Math.min(1, (edgeMag[i] / maxMag) * 2.2);
          eImg.data[i * 4] = Math.round(24 + norm * 231);
          eImg.data[i * 4 + 1] = Math.round(28 + norm * 192);
          eImg.data[i * 4 + 2] = Math.round(34 + norm * 120);
          eImg.data[i * 4 + 3] = 255;
        }
        eCtx.putImageData(eImg, 0, 0);

        // 3. 4-edge boundary summary (cluster transitions along 1px strips)
        function analyzeEdge(coords) {
          const counts = new Array(kColors).fill(0);
          let transitions = 0;
          let prev = -1;
          for (const [x, y] of coords) {
            const c = remap[assign[y * aw + x]];
            counts[c]++;
            if (prev !== -1 && prev !== c) transitions++;
            prev = c;
          }
          const dominantCluster = counts.indexOf(Math.max(...counts));
          const distinctClusters = counts.filter((n) => n >= Math.max(2, coords.length * 0.05)).length;
          return {
            dominantCluster,
            dominantHex: clusters[dominantCluster].hex,
            distinctClusters,
            transitions,
            hasBleedCrop: distinctClusters > 1 || transitions >= 2,
          };
        }
        const edges = {
          top: analyzeEdge(Array.from({ length: aw }, (_, x) => [x, 0])),
          bottom: analyzeEdge(Array.from({ length: aw }, (_, x) => [x, ah - 1])),
          left: analyzeEdge(Array.from({ length: ah }, (_, y) => [0, y])),
          right: analyzeEdge(Array.from({ length: ah }, (_, y) => [aw - 1, y])),
        };

        // 4. Render coordinate-gridded full photo canvas (scaled to max 960px wide for sheet clarity)
        const mainW = vbW >= vbH ? 960 : Math.max(420, Math.round((720 * vbW) / vbH));
        const mainH = Math.round((mainW * vbH) / vbW);
        const gridCanvas = document.createElement('canvas');
        gridCanvas.width = mainW;
        gridCanvas.height = mainH;
        const gCtx = gridCanvas.getContext('2d');
        drawFitted(gCtx, mainW, mainH);

        const sx = mainW / vbW;
        const sy = mainH / vbH;
        // Minor grid (40 units)
        gCtx.lineWidth = 1;
        gCtx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        for (let x = 40; x < vbW; x += 40) {
          if (x % 80 === 0) continue;
          gCtx.beginPath();
          gCtx.moveTo(x * sx, 0);
          gCtx.lineTo(x * sx, mainH);
          gCtx.stroke();
        }
        for (let y = 40; y < vbH; y += 40) {
          if (y % 80 === 0) continue;
          gCtx.beginPath();
          gCtx.moveTo(0, y * sy);
          gCtx.lineTo(mainW, y * sy);
          gCtx.stroke();
        }
        // Major grid (80 units)
        gCtx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        for (let x = 80; x < vbW; x += 80) {
          gCtx.beginPath();
          gCtx.moveTo(x * sx, 0);
          gCtx.lineTo(x * sx, mainH);
          gCtx.stroke();
        }
        for (let y = 80; y < vbH; y += 80) {
          gCtx.beginPath();
          gCtx.moveTo(0, y * sy);
          gCtx.lineTo(mainW, y * sy);
          gCtx.stroke();
        }
        // Horizon candidate line
        gCtx.save();
        gCtx.setLineDash([8, 6]);
        gCtx.lineWidth = 2;
        gCtx.strokeStyle = 'rgba(255, 210, 64, 0.9)';
        gCtx.beginPath();
        gCtx.moveTo(0, horizonY * sy);
        gCtx.lineTo(mainW, horizonY * sy);
        gCtx.stroke();
        gCtx.restore();

        // Optional 2-point perspective guide rays (--vp-left / --vp-right)
        const drawVpRays = (vp, color) => {
          if (!vp) return;
          gCtx.save();
          gCtx.strokeStyle = color;
          gCtx.lineWidth = 1.25;
          gCtx.setLineDash([5, 5]);
          for (let i = 1; i <= 7; i++) {
            const targetY = (vbH * i) / 8;
            const targetX = vp.x < vbW / 2 ? vbW : 0;
            gCtx.beginPath();
            gCtx.moveTo(vp.x * sx, vp.y * sy);
            gCtx.lineTo(targetX * sx, targetY * sy);
            gCtx.stroke();
          }
          gCtx.restore();
        };
        drawVpRays(vpL, 'rgba(255, 130, 180, 0.72)');
        drawVpRays(vpR, 'rgba(110, 220, 255, 0.72)');

        // Axis labels on all 4 edges
        gCtx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const drawLabel = (text, lx, ly) => {
          const tw = gCtx.measureText(text).width + 6;
          gCtx.fillStyle = 'rgba(15, 15, 15, 0.72)';
          gCtx.fillRect(lx - tw / 2, ly - 7, tw, 13);
          gCtx.fillStyle = '#fff';
          gCtx.textAlign = 'center';
          gCtx.textBaseline = 'middle';
          gCtx.fillText(text, lx, ly);
        };
        for (let x = 80; x < vbW; x += 160) {
          drawLabel(String(x), x * sx, 10);
          drawLabel(String(x), x * sx, mainH - 10);
        }
        for (let y = 80; y < vbH; y += 160) {
          drawLabel(String(y), 18, y * sy);
          drawLabel(String(y), mainW - 18, y * sy);
        }

        // 5. Auto-derive an editorial --art-* palette from OKLab clusters (photo-derived palette)
        const tame = (L, a, b, maxC = 0.14, minL = 0.12, maxL = 0.96) => {
          const C = Math.hypot(a, b);
          const scaleC = C > maxC ? maxC / C : 1;
          const Lc = Math.max(minL, Math.min(maxL, L));
          return oklabToHex(Lc, a * scaleC, b * scaleC);
        };
        const clusterLab = sorted.map((st) => {
          const [L, a, b] = centers[st.rawIdx];
          const C = Math.hypot(a, b);
          let hue = (Math.atan2(b, a) * 180) / Math.PI;
          if (hue < 0) hue += 360;
          return { L, a, b, C, hue, hex: st.hex };
        });

        // --art-bg: sample from the whole upper sky band (top 35% pixels close to top-edge hue)
        // so polarized daytime skies don't collapse to dark zenith navy
        const bgIdx = edges.top.dominantCluster;
        const bgLabTop = clusterLab[bgIdx];
        let skyL = 0;
        let skyA = 0;
        let skyB = 0;
        let skyN = 0;
        const skyBandH = Math.max(4, Math.floor(ah * 0.42));
        for (let y = 0; y < skyBandH; y++) {
          for (let x = 0; x < aw; x++) {
            const idx = y * aw + x;
            const c = clusterLab[remap[assign[idx]]];
            // Include pixels in the same hue family (or brighter sky gradient) as the top edge
            const sameCool = bgLabTop.b <= 0.02 && c.b <= 0.04;
            const nearTop = Math.hypot(c.a - bgLabTop.a, c.b - bgLabTop.b) < 0.09;
            if (c.L >= bgLabTop.L - 0.05 && (sameCool || nearTop)) {
              skyL += labs[idx * 3];
              skyA += labs[idx * 3 + 1];
              skyB += labs[idx * 3 + 2];
              skyN++;
            }
          }
        }
        const bgLab =
          skyN > 0
            ? { L: skyL / skyN, a: skyA / skyN, b: skyB / skyN }
            : bgLabTop;
        const bgHex = tame(bgLab.L, bgLab.a, bgLab.b, 0.11, 0.18, 0.95);

        // --art-light: luminous off-white harmonized with photo sky
        const brightest = [...clusterLab].sort((x, y) => y.L - x.L)[0];
        const lightHex =
          brightest.L >= 0.82
            ? tame(brightest.L, brightest.a, brightest.b, 0.024, 0.91, 0.97)
            : oklabToHex(0.965, bgLab.a * 0.12, bgLab.b * 0.12);

        const pool = clusterLab.map((c, idx) => ({ ...c, idx })).filter((c) => c.idx !== bgIdx);
        const takeBest = (scoreFn, fallback) => {
          if (pool.length === 0) return fallback;
          let bestI = 0;
          let bestS = -Infinity;
          for (let i = 0; i < pool.length; i++) {
            const s = scoreFn(pool[i]);
            if (s > bestS) {
              bestS = s;
              bestI = i;
            }
          }
          return pool.splice(bestI, 1)[0];
        };

        // --art-5: darkest anchor (foreground trees / deep water / ground)
        const c5 = takeBest((c) => -c.L, bgLab);
        const art5Hex = tame(c5.L, c5.a, c5.b, 0.11, 0.25, 0.54);

        // --art-2: warmest / most chromatic focal accent (terracotta / torii / stone)
        const c2 = takeBest((c) => (c.a > 0 ? 1.5 : 0) + (c.b > 0 ? 0.8 : 0) + c.C * 8, c5);
        const art2Hex = tame(c2.L, c2.a, c2.b, 0.15, 0.45, 0.74);

        // --art-4: coolest / blue-slate mid-tone (mountains / water / dome)
        const c4 = takeBest((c) => (c.b < 0 ? 1.4 : 0) + (c.a < 0 ? 0.7 : 0) - Math.abs(c.L - 0.62), bgLab);
        const art4Hex = tame(c4.L, c4.a, c4.b, 0.11, 0.48, 0.76);

        // --art-3: warm-light / amber highlight
        const c3 = takeBest((c) => (c.b > 0 ? 1.2 : 0) + c.L + c.C * 3, c2);
        const art3Hex = tame(c3.L, c3.a, c3.b, 0.13, 0.58, 0.84);

        // --art-1: remaining mid-light soft accent (or harmonized blend)
        const c1 = takeBest((c) => c.L + c.C * 2, {
          L: (bgLab.L + c2.L) / 2,
          a: c2.a * 0.6,
          b: c2.b * 0.4,
          C: c2.C * 0.6,
        });
        const art1Hex = tame(c1.L, c1.a, c1.b, 0.12, 0.62, 0.85);

        // --art-shade-ink: colored shadow ink from the photo's darkest chromatic cluster
        const chromatic = [...clusterLab].filter((c) => c.C >= 0.03).sort((x, y) => x.L - y.L);
        const inkSrc = chromatic[0] || c5;
        const shadeInkHex = tame(0.18, inkSrc.a, inkSrc.b, 0.085, 0.14, 0.24);

        const suggestedPalette = {
          '--art-bg': bgHex,
          '--art-light': lightHex,
          '--art-1': art1Hex,
          '--art-2': art2Hex,
          '--art-3': art3Hex,
          '--art-4': art4Hex,
          '--art-5': art5Hex,
          '--art-shade-ink': shadeInkHex,
        };

        // Compose 3-panel guide sheet + bottom photo-derived palette swatch strip
        const sideW = 460;
        const sideH = Math.round((sideW * vbH) / vbW);
        const pad = 16;
        const headerH = 32;
        const swatchH = 62;
        const sheetW = pad + mainW + pad + sideW + pad;
        const bodyH = Math.max(mainH, sideH * 2 + pad);
        const sheetH = headerH + pad + bodyH + pad + swatchH + pad;
        const sheet = document.createElement('canvas');
        sheet.width = sheetW;
        sheet.height = sheetH;
        const sCtx = sheet.getContext('2d');
        sCtx.fillStyle = '#181816';
        sCtx.fillRect(0, 0, sheetW, sheetH);

        sCtx.fillStyle = '#f2efe8';
        sCtx.font = '700 14px system-ui, -apple-system, sans-serif';
        sCtx.fillText(
          `Reference Guide — source ${srcW}x${srcH} -> viewBox 0 0 ${vbW} ${vbH} (fit=${fitMode}, horizon≈y:${horizonY})`,
          pad,
          22,
        );

        sCtx.drawImage(gridCanvas, pad, headerH + pad);
        sCtx.imageSmoothingEnabled = false;
        sCtx.drawImage(posterCanvas, pad + mainW + pad, headerH + pad, sideW, sideH);
        sCtx.drawImage(edgeCanvas, pad + mainW + pad, headerH + pad + sideH + pad, sideW, sideH);

        // Draw photo-derived palette swatch bar at bottom
        const swatchY = headerH + pad + bodyH + pad;
        const entries = Object.entries(suggestedPalette);
        const swW = Math.floor((sheetW - pad * 2 - (entries.length - 1) * 8) / entries.length);
        entries.forEach(([tok, hex], idx) => {
          const sxPos = pad + idx * (swW + 8);
          sCtx.fillStyle = hex;
          sCtx.fillRect(sxPos, swatchY, swW, 38);
          sCtx.strokeStyle = 'rgba(255,255,255,0.18)';
          sCtx.strokeRect(sxPos, swatchY, swW, 38);
          sCtx.fillStyle = '#d8d4cc';
          sCtx.font = '600 10px ui-monospace, Menlo, monospace';
          sCtx.fillText(`${tok.replace('--art-', '')} ${hex}`, sxPos, swatchY + 53);
        });

        const drawTag = (text, tx, ty) => {
          sCtx.font = '700 11px system-ui, sans-serif';
          const tw = sCtx.measureText(text).width + 14;
          sCtx.fillStyle = 'rgba(16, 16, 16, 0.78)';
          sCtx.fillRect(tx, ty, tw, 20);
          sCtx.fillStyle = '#fff';
          sCtx.fillText(text, tx + 7, ty + 14);
        };
        drawTag(`GRID 80/40 (viewBox ${vbW}x${vbH})`, pad + 42, headerH + pad + 24);
        drawTag(`OKLAB POSTER (${kColors} COLORS)`, pad + mainW + pad + 8, headerH + pad + 8);
        drawTag(`SOBEL EDGES (horizon≈${horizonY})`, pad + mainW + pad + 8, headerH + pad + sideH + pad + 8);

        return {
          guideJson: {
            source: { width: srcW, height: srcH, aspectRatio: Number((srcW / srcH).toFixed(4)) },
            target: { width: vbW, height: vbH, viewBox: `0 0 ${vbW} ${vbH}`, fit: fitMode },
            horizonY,
            clusters,
            edges,
            suggestedPalette,
          },
          sheetPng: sheet.toDataURL('image/png'),
          gridPng: gridCanvas.toDataURL('image/png'),
          posterPng: posterCanvas.toDataURL('image/png'),
          edgePng: edgeCanvas.toDataURL('image/png'),
        };
      },
      { dataUrl: photoDataUrl, explicitTarget, fitMode: fit, kColors: opts.colors, vpL: vpLeft, vpR: vpRight },
    );

    const writeDataUrl = (dest, dataUrl) => {
      const b64 = dataUrl.replace(/^data:image\/png;base64,/, '');
      fs.writeFileSync(dest, Buffer.from(b64, 'base64'));
    };

    writeDataUrl(path.join(outDir, 'ref-guide-sheet.png'), result.sheetPng);
    if (opts.split) {
      writeDataUrl(path.join(outDir, 'ref-grid.png'), result.gridPng);
      writeDataUrl(path.join(outDir, 'ref-poster.png'), result.posterPng);
      writeDataUrl(path.join(outDir, 'ref-edges.png'), result.edgePng);
    }
    fs.writeFileSync(path.join(outDir, 'ref-guide.json'), JSON.stringify(result.guideJson, null, 2));
    fs.writeFileSync(path.join(outDir, 'ref-palette.json'), JSON.stringify(result.guideJson.suggestedPalette, null, 2));
    console.log(JSON.stringify(result.guideJson, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
