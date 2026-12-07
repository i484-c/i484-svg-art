#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { getPreset, PRESETS } from './lib/presets.mjs';
import { loadPlaywright } from './lib/playwright-loader.mjs';
import { parseViewBoxArg, photoToDataUrl, writeDataUrlPng } from './lib/svg-utils.mjs';

function parseArgs(argv) {
  const opts = {
    photo: null,
    outDir: '.ref-guide',
    preset: null,
    viewbox: null,
    fit: null,
    colors: 6,
    split: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for flag "${a}"`);
      return argv[++i];
    };
    if (a === '--photo' || a === '-i') opts.photo = nextVal();
    else if (a === '--out' || a === '-o') opts.outDir = nextVal();
    else if (a === '--preset') opts.preset = nextVal();
    else if (a === '--viewbox') opts.viewbox = nextVal();
    else if (a === '--fit') opts.fit = nextVal();
    else if (a === '--colors' || a === '-k') opts.colors = Number(nextVal());
    else if (a === '--split') opts.split = true;
    else if (a.startsWith('-')) throw new Error(`Unknown flag "${a}"`);
  }
  return opts;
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

    const result = await page.evaluate(
      async ({ dataUrl, explicitTarget: targetArg, fitMode, kColors }) => {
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
        function drawFitted(ctx, cw, ch, { drawHatch = false } = {}) {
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
            return { dx: 0, dy: 0, dw: cw, dh: ch };
          } else if (fitMode === 'extend') {
            // Fit inside and indicate flat-plane extension zones ONLY on visual gridCanvas (never analysis canvas)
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
            if (drawHatch) {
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
            }
            return { dx, dy, dw, dh };
          } else {
            ctx.drawImage(img, 0, 0, srcW, srcH, 0, 0, cw, ch);
            return { dx: 0, dy: 0, dw: cw, dh: ch };
          }
        }

        // 1. Downsampled analysis canvas (~160px on longer side) — analyze ONLY real photo pixels [dx, dy, dw, dh]
        const scale = 160 / Math.max(vbW, vbH);
        const aw = Math.max(32, Math.round(vbW * scale));
        const ah = Math.max(32, Math.round(vbH * scale));
        const aCanvas = document.createElement('canvas');
        aCanvas.width = aw;
        aCanvas.height = ah;
        const aCtx = aCanvas.getContext('2d');
        const photoBox = drawFitted(aCtx, aw, ah, { drawHatch: false });
        const aData = aCtx.getImageData(0, 0, aw, ah).data;
        const pX0 = Math.max(0, Math.min(aw - 1, Math.round(photoBox.dx)));
        const pY0 = Math.max(0, Math.min(ah - 1, Math.round(photoBox.dy)));
        const pX1 = Math.max(pX0 + 1, Math.min(aw, Math.round(photoBox.dx + photoBox.dw)));
        const pY1 = Math.max(pY0 + 1, Math.min(ah, Math.round(photoBox.dy + photoBox.dh)));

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
        const validMask = new Uint8Array(nPix);
        let validCount = 0;
        for (let y = pY0; y < pY1; y++) {
          for (let x = pX0; x < pX1; x++) {
            validMask[y * aw + x] = 1;
            validCount++;
          }
        }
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

        // Deterministic k-means++ seeding in OKLab (restricted to real photo pixels)
        // Seed 0: true median-luminance pixel in the upper-center band
        const centers = [];
        const pH = pY1 - pY0;
        const pW = pX1 - pX0;
        const topBandIndices = [];
        const tbY1 = Math.min(pY1, pY0 + Math.max(2, Math.floor(pH * 0.2)));
        const tbX0 = pX0 + Math.floor(pW * 0.2);
        const tbX1 = pX0 + Math.max(tbX0 - pX0 + 1, Math.floor(pW * 0.8));
        for (let y = pY0; y < tbY1; y++) {
          for (let x = tbX0; x < tbX1; x++) {
            topBandIndices.push(y * aw + x);
          }
        }
        topBandIndices.sort((i1, i2) => labs[i1 * 3] - labs[i2 * 3]);
        const seed0 = topBandIndices.length > 0 ? topBandIndices[Math.floor(topBandIndices.length / 2)] : pY0 * aw + pX0;
        centers.push([labs[seed0 * 3], labs[seed0 * 3 + 1], labs[seed0 * 3 + 2]]);

        // Deterministic Mulberry32 PRNG for true k-means++ D^2 weighted sampling (resilient to 1px outliers)
        let prngState = 0x1484c0de;
        const nextRand = () => {
          prngState = (prngState + 0x6d2b79f5) | 0;
          let t = Math.imul(prngState ^ (prngState >>> 15), 1 | prngState);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };

        const minDist = new Float32Array(nPix).fill(Infinity);
        for (let c = 1; c < kColors; c++) {
          const last = centers[c - 1];
          let sumD = 0;
          for (let i = 0; i < nPix; i++) {
            if (!validMask[i]) continue;
            const dL = labs[i * 3] - last[0];
            const da = labs[i * 3 + 1] - last[1];
            const db = labs[i * 3 + 2] - last[2];
            const d = dL * dL + da * da + db * db;
            if (d < minDist[i]) minDist[i] = d;
            sumD += minDist[i];
          }
          let chosenIdx = seed0;
          if (sumD > 0) {
            let target = nextRand() * sumD;
            for (let i = 0; i < nPix; i++) {
              if (!validMask[i]) continue;
              target -= minDist[i];
              if (target <= 0) {
                chosenIdx = i;
                break;
              }
            }
          }
          centers.push([labs[chosenIdx * 3], labs[chosenIdx * 3 + 1], labs[chosenIdx * 3 + 2]]);
        }

        const assign = new Uint8Array(nPix);
        for (let iter = 0; iter < 18; iter++) {
          const sums = Array.from({ length: kColors }, () => [0, 0, 0, 0]);
          let worstPix = seed0;
          let worstDist = -1;
          for (let i = 0; i < nPix; i++) {
            if (!validMask[i]) continue;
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
            if (bestD > worstDist) {
              worstDist = bestD;
              worstPix = i;
            }
            assign[i] = best;
            sums[best][0] += L;
            sums[best][1] += a;
            sums[best][2] += b;
            sums[best][3] += 1;
          }
          let maxDelta = 0;
          for (let c = 0; c < kColors; c++) {
            if (sums[c][3] > 0) {
              const nL = sums[c][0] / sums[c][3];
              const na = sums[c][1] / sums[c][3];
              const nb = sums[c][2] / sums[c][3];
              const delta = Math.hypot(nL - centers[c][0], na - centers[c][1], nb - centers[c][2]);
              if (delta > maxDelta) maxDelta = delta;
              centers[c][0] = nL;
              centers[c][1] = na;
              centers[c][2] = nb;
            } else {
              // Re-initialize empty cluster to highest-error pixel
              centers[c][0] = labs[worstPix * 3];
              centers[c][1] = labs[worstPix * 3 + 1];
              centers[c][2] = labs[worstPix * 3 + 2];
              maxDelta = 1;
            }
          }
          if (maxDelta < 1e-4) break;
        }

        // Cluster stats + bboxes in viewBox coordinates (real photo pixels only)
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
        for (let y = pY0; y < pY1; y++) {
          for (let x = pX0; x < pX1; x++) {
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
          areaRatio: Number((st.count / Math.max(1, validCount)).toFixed(3)),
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

        // 2. 3x3 Gaussian blur -> Sobel edge strength map + signed horizon candidate (real photo region only)
        const blur = new Float32Array(nPix);
        for (let y = pY0; y < pY1; y++) {
          for (let x = pX0; x < pX1; x++) {
            const xm = Math.max(pX0, x - 1);
            const xp = Math.min(pX1 - 1, x + 1);
            const ym = Math.max(pY0, y - 1);
            const yp = Math.min(pY1 - 1, y + 1);
            blur[y * aw + x] =
              (gray[ym * aw + xm] + 2 * gray[ym * aw + x] + gray[ym * aw + xp] +
                2 * gray[y * aw + xm] + 4 * gray[y * aw + x] + 2 * gray[y * aw + xp] +
                gray[yp * aw + xm] + 2 * gray[yp * aw + x] + gray[yp * aw + xp]) / 16;
          }
        }
        const edgeMag = new Float32Array(nPix);
        const rowSignedGy = new Float32Array(ah);
        let maxMag = 0.0001;
        for (let y = Math.max(1, pY0 + 1); y < Math.min(ah - 1, pY1 - 1); y++) {
          for (let x = Math.max(1, pX0 + 1); x < Math.min(aw - 1, pX1 - 1); x++) {
            const g00 = blur[(y - 1) * aw + (x - 1)];
            const g01 = blur[(y - 1) * aw + x];
            const g02 = blur[(y - 1) * aw + (x + 1)];
            const g10 = blur[y * aw + (x - 1)];
            const g12 = blur[y * aw + (x + 1)];
            const g20 = blur[(y + 1) * aw + (x - 1)];
            const g21 = blur[(y + 1) * aw + x];
            const g22 = blur[(y + 1) * aw + (x + 1)];
            const gx = -g00 + g02 - 2 * g10 + 2 * g12 - g20 + g22;
            const gy = -g00 - 2 * g01 - g02 + g20 + 2 * g21 + g22;
            const m = Math.hypot(gx, gy);
            edgeMag[y * aw + x] = m;
            if (m > maxMag) maxMag = m;
            rowSignedGy[y] += gy;
          }
        }
        let bestRow = pY0 + Math.round(pH * 0.65);
        let bestEnergy = -1;
        for (let y = pY0 + Math.floor(pH * 0.2); y <= pY0 + Math.floor(pH * 0.85); y++) {
          const avg3 =
            (Math.abs(rowSignedGy[Math.max(pY0, y - 1)]) +
              Math.abs(rowSignedGy[y]) +
              Math.abs(rowSignedGy[Math.min(pY1 - 1, y + 1)])) / 3;
          if (avg3 > bestEnergy) {
            bestEnergy = avg3;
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
          top: analyzeEdge(Array.from({ length: pX1 - pX0 }, (_, i) => [pX0 + i, pY0])),
          bottom: analyzeEdge(Array.from({ length: pX1 - pX0 }, (_, i) => [pX0 + i, pY1 - 1])),
          left: analyzeEdge(Array.from({ length: pY1 - pY0 }, (_, i) => [pX0, pY0 + i])),
          right: analyzeEdge(Array.from({ length: pY1 - pY0 }, (_, i) => [pX1 - 1, pY0 + i])),
        };

        // 4. Render coordinate-gridded full photo canvas (scaled to max 960px wide for sheet clarity)
        const mainW = vbW >= vbH ? 960 : Math.max(420, Math.round((720 * vbW) / vbH));
        const mainH = Math.round((mainW * vbH) / vbW);
        const gridCanvas = document.createElement('canvas');
        gridCanvas.width = mainW;
        gridCanvas.height = mainH;
        const gCtx = gridCanvas.getContext('2d');
        drawFitted(gCtx, mainW, mainH, { drawHatch: true });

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
        const skyBandH = Math.max(4, Math.floor(pH * 0.42));
        for (let y = pY0; y < Math.min(pY1, pY0 + skyBandH); y++) {
          for (let x = pX0; x < pX1; x++) {
            const idx = y * aw + x;
            const c = clusterLab[remap[assign[idx]]];
            // Include pixels in the same hue family (guard upper luminance so night streetlights don't pollute dark sky)
            const sameCool = bgLabTop.b <= 0.02 && c.b <= 0.04;
            const nearTop = Math.hypot(c.a - bgLabTop.a, c.b - bgLabTop.b) < 0.09;
            if (c.L >= bgLabTop.L - 0.05 && c.L <= bgLabTop.L + 0.25 && (sameCool || nearTop)) {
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

        const maxChroma = Math.max(...clusterLab.map((c) => c.C));
        const isMonochrome = maxChroma < 0.03;
        const pool = clusterLab.map((c, idx) => ({ ...c, idx })).filter((c) => c.idx !== bgIdx);
        const lerpLab = (x, y, t) => ({
          L: x.L * (1 - t) + y.L * t,
          a: x.a * (1 - t) + y.a * t,
          b: x.b * (1 - t) + y.b * t,
          C: Math.hypot(x.a * (1 - t) + y.a * t, x.b * (1 - t) + y.b * t),
        });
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

        let art1Hex, art2Hex, art3Hex, art4Hex, art5Hex, c5;
        const art5MinL = bgLab.L < 0.3 ? Math.max(0.1, bgLab.L - 0.05) : 0.25;

        if (isMonochrome) {
          // Monochrome / B&W photo: assign evenly spaced lightness steps across --art-1..5
          const monoSorted = [...clusterLab].sort((x, y) => x.L - y.L);
          const darkEnd = monoSorted[0];
          const lightEnd = monoSorted[monoSorted.length - 1];
          const sampleMono = (t) => lerpLab(darkEnd, lightEnd, t);
          c5 = sampleMono(0.05);
          art5Hex = tame(c5.L, c5.a, c5.b, 0.02, art5MinL, 0.42);
          const m4 = sampleMono(0.32);
          art4Hex = tame(m4.L, m4.a, m4.b, 0.02, 0.44, 0.62);
          const m2 = sampleMono(0.54);
          art2Hex = tame(m2.L, m2.a, m2.b, 0.02, 0.56, 0.72);
          const m3 = sampleMono(0.72);
          art3Hex = tame(m3.L, m3.a, m3.b, 0.02, 0.68, 0.82);
          const m1 = sampleMono(0.86);
          art1Hex = tame(m1.L, m1.a, m1.b, 0.02, 0.76, 0.89);
        } else {
          // --art-5: darkest anchor (foreground trees / deep water / ground)
          c5 = takeBest((c) => -c.L, { L: Math.max(0.14, bgLab.L - 0.2), a: bgLab.a * 0.4, b: bgLab.b * 0.4, C: bgLab.C * 0.4 });
          art5Hex = tame(c5.L, c5.a, c5.b, 0.11, art5MinL, 0.54);

          // --art-2: warmest / most chromatic focal accent (terracotta / torii / stone)
          const c2 = takeBest((c) => (c.a > 0 ? 1.5 : 0) + (c.b > 0 ? 0.8 : 0) + c.C * 8, lerpLab(c5, bgLab, 0.45));
          art2Hex = tame(c2.L, c2.a, c2.b, 0.15, 0.45, 0.74);

          // --art-4: coolest / blue-slate mid-tone (mountains / water / dome)
          const c4 = takeBest((c) => (c.b < 0 ? 1.4 : 0) + (c.a < 0 ? 0.7 : 0) - Math.abs(c.L - 0.62), lerpLab(c5, bgLab, 0.65));
          art4Hex = tame(c4.L, c4.a, c4.b, 0.11, 0.48, 0.76);

          // --art-3: warm-light / amber highlight
          const c3 = takeBest((c) => (c.b > 0 ? 1.2 : 0) + c.L + c.C * 3, lerpLab(c2, { L: 0.82, a: c2.a * 0.7, b: Math.max(0.03, c2.b) }, 0.45));
          art3Hex = tame(c3.L, c3.a, c3.b, 0.13, 0.58, 0.84);

          // --art-1: remaining mid-light soft accent (or harmonized blend)
          const c1 = takeBest((c) => c.L + c.C * 2, lerpLab(bgLab, c2, 0.35));
          art1Hex = tame(c1.L, c1.a, c1.b, 0.12, 0.62, 0.85);
        }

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
      { dataUrl: photoDataUrl, explicitTarget, fitMode: fit, kColors: opts.colors },
    );

    writeDataUrlPng(path.join(outDir, 'ref-guide-sheet.png'), result.sheetPng);
    if (opts.split) {
      writeDataUrlPng(path.join(outDir, 'ref-grid.png'), result.gridPng);
      writeDataUrlPng(path.join(outDir, 'ref-poster.png'), result.posterPng);
      writeDataUrlPng(path.join(outDir, 'ref-edges.png'), result.edgePng);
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
