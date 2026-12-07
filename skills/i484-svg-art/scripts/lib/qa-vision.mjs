/**
 * Playwright Canvas visual analysis helpers for render-qa.mjs:
 * 1. Photo x SVG semi-transparent overlay, Sobel edge F1, luminance correlation, 4-edge agreement, and cell diff hints
 * 2. Sliver-gap detection (tiny 1-3px disconnected background islands)
 * 3. Actually-adjacent color contrast warnings (boundary-length weighted OKLab deltaL)
 */

import { extractTargetBgRgb, stripGrainFromSvg } from './svg-utils.mjs';

function stripCanvasBgForAlphaMask(svgSource) {
  let out = stripGrainFromSvg(svgSource);
  // Remove only the first canvas-filling --art-bg rect so the remaining artwork renders over transparent alpha
  out = out.replace(
    /<rect\b[^>]*\bfill=(?:"var\(\s*--art-bg\b[^"]*"|'var\(\s*--art-bg\b[^']*')[^>]*(?:\/>|>[\s\S]*?<\/rect>)/i,
    '',
  );
  return out;
}

export async function analyzePhotoMatch(page, svgSource, photoDataUrl, vb, { fit = 'cover' } = {}) {
  const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgSource)}`;
  const fgSvgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(stripCanvasBgForAlphaMask(svgSource))}`;
  const targetBg = extractTargetBgRgb(svgSource);
  return page.evaluate(
    async ({ svgUrl, fgSvgUrl, photoUrl, vbW, vbH, bg, fitMode }) => {
      const loadImg = (src) =>
        new Promise((resolve, reject) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = () => reject(new Error('Failed to load image for overlay analysis'));
          im.src = src;
        });

      const [photoImg, svgImg, fgSvgImg] = await Promise.all([loadImg(photoUrl), loadImg(svgUrl), loadImg(fgSvgUrl)]);

      function drawPhotoFitted(ctx, cw, ch) {
        const srcW = photoImg.naturalWidth;
        const srcH = photoImg.naturalHeight;
        const srcRatio = srcW / srcH;
        const dstRatio = cw / ch;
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
          ctx.drawImage(photoImg, sx, sy, sw, sh, 0, 0, cw, ch);
        } else if (fitMode === 'extend') {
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
          ctx.drawImage(photoImg, 0, 0, srcW, srcH, dx, dy, dw, dh);
        } else {
          ctx.drawImage(photoImg, 0, 0, srcW, srcH, 0, 0, cw, ch);
        }
      }

      // 1. Analysis buffers (~160px on longer side)
      const scale = 160 / Math.max(vbW, vbH);
      const aw = Math.max(32, Math.round(vbW * scale));
      const ah = Math.max(32, Math.round(vbH * scale));
      const nPix = aw * ah;

      const pCan = document.createElement('canvas');
      pCan.width = aw;
      pCan.height = ah;
      const pCtx = pCan.getContext('2d');
      drawPhotoFitted(pCtx, aw, ah);
      const pData = pCtx.getImageData(0, 0, aw, ah).data;

      const sCan = document.createElement('canvas');
      sCan.width = aw;
      sCan.height = ah;
      const sCtx = sCan.getContext('2d');
      sCtx.drawImage(svgImg, 0, 0, aw, ah);
      const sData = sCtx.getImageData(0, 0, aw, ah).data;

      const fgCan = document.createElement('canvas');
      fgCan.width = aw;
      fgCan.height = ah;
      const fgCtx = fgCan.getContext('2d');
      fgCtx.drawImage(fgSvgImg, 0, 0, aw, ah);
      const fgData = fgCtx.getImageData(0, 0, aw, ah).data;

      const toLuma = (data) => {
        const out = new Float32Array(nPix);
        for (let i = 0; i < nPix; i++) {
          out[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
        }
        return out;
      };
      const pLuma = toLuma(pData);
      const sLuma = toLuma(sData);

      // Pearson correlation of luminance (Notan structure similarity)
      let meanP = 0;
      let meanS = 0;
      for (let i = 0; i < nPix; i++) {
        meanP += pLuma[i];
        meanS += sLuma[i];
      }
      meanP /= nPix;
      meanS /= nPix;
      let cov = 0;
      let varP = 0;
      let varS = 0;
      for (let i = 0; i < nPix; i++) {
        const dp = pLuma[i] - meanP;
        const ds = sLuma[i] - meanS;
        cov += dp * ds;
        varP += dp * dp;
        varS += ds * ds;
      }
      const luminanceCorr = varP > 0 && varS > 0 ? Number((cov / Math.sqrt(varP * varS)).toFixed(3)) : 0;

      // Sobel edge maps
      const sobel = (luma) => {
        const mag = new Float32Array(nPix);
        let maxM = 0.0001;
        for (let y = 1; y < ah - 1; y++) {
          for (let x = 1; x < aw - 1; x++) {
            const gx =
              -luma[(y - 1) * aw + (x - 1)] +
              luma[(y - 1) * aw + (x + 1)] -
              2 * luma[y * aw + (x - 1)] +
              2 * luma[y * aw + (x + 1)] -
              luma[(y + 1) * aw + (x - 1)] +
              luma[(y + 1) * aw + (x + 1)];
            const gy =
              -luma[(y - 1) * aw + (x - 1)] -
              2 * luma[(y - 1) * aw + x] -
              luma[(y - 1) * aw + (x + 1)] +
              luma[(y + 1) * aw + (x - 1)] +
              2 * luma[(y + 1) * aw + x] +
              luma[(y + 1) * aw + (x + 1)];
            const m = Math.hypot(gx, gy);
            mag[y * aw + x] = m;
            if (m > maxM) maxM = m;
          }
        }
        const bin = new Uint8Array(nPix);
        const thr = maxM * 0.22;
        for (let i = 0; i < nPix; i++) {
          if (mag[i] >= thr) bin[i] = 1;
        }
        return bin;
      };
      const pEdge = sobel(pLuma);
      const sEdge = sobel(sLuma);

      // Edge F1 with 2px tolerance radius + 4x3 cell diff hints
      const hasNear = (bin, cx, cy, rad) => {
        for (let dy = -rad; dy <= rad; dy++) {
          const y = cy + dy;
          if (y < 0 || y >= ah) continue;
          for (let dx = -rad; dx <= rad; dx++) {
            const x = cx + dx;
            if (x < 0 || x >= aw) continue;
            if (bin[y * aw + x]) return true;
          }
        }
        return false;
      };

      let pTotal = 0;
      let pMatched = 0;
      let sTotal = 0;
      let sMatched = 0;
      const cols = 4;
      const rows = 3;
      const cellMissP = new Int32Array(cols * rows);
      const cellExtraS = new Int32Array(cols * rows);

      const diffCan = document.createElement('canvas');
      diffCan.width = aw;
      diffCan.height = ah;
      const dCtx = diffCan.getContext('2d');
      const dImg = dCtx.createImageData(aw, ah);

      for (let y = 0; y < ah; y++) {
        for (let x = 0; x < aw; x++) {
          const i = y * aw + x;
          const cIdx = Math.min(rows - 1, Math.floor((y / ah) * rows)) * cols + Math.min(cols - 1, Math.floor((x / aw) * cols));
          let r = 24;
          let g = 26;
          let b = 30;
          const pe = pEdge[i] === 1;
          const se = sEdge[i] === 1;
          if (pe) {
            pTotal++;
            if (hasNear(sEdge, x, y, 2)) {
              pMatched++;
              r = 78;
              g = 210;
              b = 130;
            } else {
              cellMissP[cIdx]++;
              r = 235;
              g = 84;
              b = 76;
            }
          }
          if (se) {
            sTotal++;
            if (hasNear(pEdge, x, y, 2)) {
              sMatched++;
              if (!pe) {
                r = 78;
                g = 210;
                b = 130;
              }
            } else {
              cellExtraS[cIdx]++;
              if (!pe) {
                r = 80;
                g = 196;
                b = 232;
              }
            }
          }
          dImg.data[i * 4] = r;
          dImg.data[i * 4 + 1] = g;
          dImg.data[i * 4 + 2] = b;
          dImg.data[i * 4 + 3] = 255;
        }
      }
      dCtx.putImageData(dImg, 0, 0);

      const recall = pTotal > 0 ? pMatched / pTotal : 0;
      const precision = sTotal > 0 ? sMatched / sTotal : 0;
      const edgeF1 = recall + precision > 0 ? Number(((2 * recall * precision) / (recall + precision)).toFixed(3)) : 0;

      const colNames = ['A', 'B', 'C', 'D'];
      const diffHints = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c;
          const miss = cellMissP[idx];
          const extra = cellExtraS[idx];
          if (miss > 12 || extra > 12) {
            diffHints.push({
              cell: `${colNames[c]}${r + 1}`,
              photoEdgesMissingInSvg: miss,
              extraSvgEdges: extra,
            });
          }
        }
      }
      diffHints.sort((a, b) => b.photoEdgesMissingInSvg + b.extraSvgEdges - (a.photoEdgesMissingInSvg + a.extraSvgEdges));

      // 4-edge boundary bleed-crop agreement check
      const edgeTransitionCount = (data, coords) => {
        let transitions = 0;
        for (let k = 1; k < coords.length; k++) {
          const [x0, y0] = coords[k - 1];
          const [x1, y1] = coords[k];
          const i0 = (y0 * aw + x0) * 4;
          const i1 = (y1 * aw + x1) * 4;
          const d = Math.abs(data[i0] - data[i1]) + Math.abs(data[i0 + 1] - data[i1 + 1]) + Math.abs(data[i0 + 2] - data[i1 + 2]);
          if (d > 65) transitions++;
        }
        return transitions;
      };
      const edgeCoords = {
        top: Array.from({ length: aw }, (_, x) => [x, 0]),
        bottom: Array.from({ length: aw }, (_, x) => [x, ah - 1]),
        left: Array.from({ length: ah }, (_, y) => [0, y]),
        right: Array.from({ length: ah }, (_, y) => [aw - 1, y]),
      };
      const edgeBoundary = {};
      for (const side of ['top', 'bottom', 'left', 'right']) {
        const photoHasBleed = edgeTransitionCount(pData, edgeCoords[side]) >= 2;
        const svgHasBleed = edgeTransitionCount(sData, edgeCoords[side]) >= 2;
        edgeBoundary[side] = {
          photoHasBleed,
          svgHasBleed,
          match: photoHasBleed === svgHasBleed,
        };
      }

      // 1b. Sky-mask IoU & Missing-Mass Void Detection (catches detached/floating gaps where photo has solid subject but SVG has --art-bg sky)
      // Photo sky mask: flood-fill from top border pixels similar to top-edge median color
      const topR = [];
      const topG = [];
      const topB = [];
      for (let x = 0; x < aw; x++) {
        topR.push(pData[x * 4]);
        topG.push(pData[x * 4 + 1]);
        topB.push(pData[x * 4 + 2]);
      }
      topR.sort((a, b) => a - b);
      topG.sort((a, b) => a - b);
      topB.sort((a, b) => a - b);
      const skyRefR = topR[Math.floor(aw / 2)];
      const skyRefG = topG[Math.floor(aw / 2)];
      const skyRefB = topB[Math.floor(aw / 2)];

      const pSky = new Uint8Array(nPix);
      const skyQueue = new Int32Array(nPix);
      let sqHead = 0;
      let sqTail = 0;
      const isPhotoSkyPix = (idx) => {
        const d =
          Math.abs(pData[idx * 4] - skyRefR) +
          Math.abs(pData[idx * 4 + 1] - skyRefG) +
          Math.abs(pData[idx * 4 + 2] - skyRefB);
        return d <= 165;
      };
      for (let x = 0; x < aw; x++) {
        if (isPhotoSkyPix(x) && pEdge[x] === 0) {
          pSky[x] = 1;
          skyQueue[sqTail++] = x;
        }
      }
      while (sqHead < sqTail) {
        const cur = skyQueue[sqHead++];
        const cx = cur % aw;
        const nbs = [cur - 1, cur + 1, cur - aw, cur + aw];
        for (const nb of nbs) {
          if (nb < 0 || nb >= nPix || pSky[nb]) continue;
          const nx = nb % aw;
          if (Math.abs(nx - cx) > 1) continue;
          // Glide across smooth sky gradients, stop dead at strong Sobel silhouette edges
          const stepD =
            Math.abs(pData[nb * 4] - pData[cur * 4]) +
            Math.abs(pData[nb * 4 + 1] - pData[cur * 4 + 1]) +
            Math.abs(pData[nb * 4 + 2] - pData[cur * 4 + 2]);
          if (pEdge[nb] === 0 && stepD <= 24 && isPhotoSkyPix(nb)) {
            pSky[nb] = 1;
            skyQueue[sqTail++] = nb;
          }
        }
      }

      // Use alpha channel of background-stripped SVG for sky/foreground separation (immune to gradient sky & paper grain)
      const sSky = new Uint8Array(nPix);
      let skyInter = 0;
      let skyUnion = 0;
      const missingMask = new Uint8Array(nPix);
      let missingCount = 0;
      for (let i = 0; i < nPix; i++) {
        const isSvgBg = fgData[i * 4 + 3] <= 16;
        if (isSvgBg) sSky[i] = 1;
        if (pSky[i] && sSky[i]) skyInter++;
        if (pSky[i] || sSky[i]) skyUnion++;
        // Missing mass: photo has solid non-sky subject, but SVG left empty background
        if (!pSky[i] && sSky[i]) {
          missingMask[i] = 1;
          missingCount++;
        }
      }
      const skyIoU = skyUnion > 0 ? Number((skyInter / skyUnion).toFixed(3)) : 1;
      const missingMassRatio = Number((missingCount / nPix).toFixed(3));

      // Find contiguous missing-mass regions (>= 0.4% of canvas area)
      const mmVis = new Uint8Array(nPix);
      const mmQ = new Int32Array(nPix);
      const missingMassRegions = [];
      const minRegionPx = Math.max(12, Math.round(nPix * 0.004));
      for (let start = 0; start < nPix; start++) {
        if (!missingMask[start] || mmVis[start]) continue;
        let h = 0;
        let t = 0;
        mmQ[t++] = start;
        mmVis[start] = 1;
        let minX = aw;
        let maxX = 0;
        let minY = ah;
        let maxY = 0;
        while (h < t) {
          const cur = mmQ[h++];
          const cx = cur % aw;
          const cy = (cur - cx) / aw;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;
          for (const nb of [cur - 1, cur + 1, cur - aw, cur + aw]) {
            if (nb < 0 || nb >= nPix || mmVis[nb] || !missingMask[nb]) continue;
            if (Math.abs((nb % aw) - cx) > 1) continue;
            mmVis[nb] = 1;
            mmQ[t++] = nb;
          }
        }
        if (t >= minRegionPx) {
          const midX = (minX + maxX) / 2;
          const midY = (minY + maxY) / 2;
          const cc = Math.min(cols - 1, Math.floor((midX / aw) * cols));
          const rr = Math.min(rows - 1, Math.floor((midY / ah) * rows));
          missingMassRegions.push({
            cell: `${colNames[cc]}${rr + 1}`,
            areaRatio: Number((t / nPix).toFixed(3)),
            bbox: {
              x: Math.round((minX / aw) * vbW),
              y: Math.round((minY / ah) * vbH),
              w: Math.round(((maxX - minX + 1) / aw) * vbW),
              h: Math.round(((maxY - minY + 1) / ah) * vbH),
            },
          });
        }
      }
      missingMassRegions.sort((a, b) => b.areaRatio - a.areaRatio);

      // 2. Render 2-panel visual overlay sheet (Left: Photo + 48% SVG overlay, Right: Edge Diff Heatmap)
      const panelW = 720;
      const panelH = Math.max(180, Math.round((panelW * vbH) / vbW));
      const pad = 16;
      const headerH = 28;
      const sheetW = pad * 3 + panelW * 2;
      const sheetH = headerH + pad * 2 + panelH;
      const sheet = document.createElement('canvas');
      sheet.width = sheetW;
      sheet.height = sheetH;
      const ctx = sheet.getContext('2d');
      ctx.fillStyle = '#181816';
      ctx.fillRect(0, 0, sheetW, sheetH);

      ctx.fillStyle = '#f2efe8';
      ctx.font = '700 13px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `Photo x SVG Overlay QA — edgeF1=${edgeF1}, skyIoU=${skyIoU}, missingMass=${missingMassRegions.length} (Yellow box = missing subject mass)`,
        pad,
        19,
      );

      // Left panel: photo + 48% SVG overlay
      ctx.save();
      ctx.translate(pad, headerH + pad);
      drawPhotoFitted(ctx, panelW, panelH);
      ctx.globalAlpha = 0.48;
      ctx.drawImage(svgImg, 0, 0, panelW, panelH);
      ctx.globalAlpha = 1;
      // 4x3 cell grid
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      for (let c = 1; c < cols; c++) {
        ctx.beginPath();
        ctx.moveTo((panelW / cols) * c, 0);
        ctx.lineTo((panelW / cols) * c, panelH);
        ctx.stroke();
      }
      for (let r = 1; r < rows; r++) {
        ctx.beginPath();
        ctx.moveTo(0, (panelH / rows) * r);
        ctx.lineTo(panelW, (panelH / rows) * r);
        ctx.stroke();
      }
      ctx.font = '700 11px ui-monospace, Menlo, monospace';
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = 'rgba(15,15,15,0.65)';
          ctx.fillRect((panelW / cols) * c + 4, (panelH / rows) * r + 4, 22, 16);
          ctx.fillStyle = '#fff';
          ctx.fillText(`${colNames[c]}${r + 1}`, (panelW / cols) * c + 8, (panelH / rows) * r + 15);
        }
      }
      // Highlight missing-mass void boxes in bright amber-yellow on left overlay panel
      ctx.strokeStyle = '#ffcb2e';
      ctx.lineWidth = 2.5;
      for (const reg of missingMassRegions.slice(0, 5)) {
        const rx = (reg.bbox.x / vbW) * panelW;
        const ry = (reg.bbox.y / vbH) * panelH;
        const rw = (reg.bbox.w / vbW) * panelW;
        const rh = (reg.bbox.h / vbH) * panelH;
        ctx.strokeRect(rx, ry, rw, rh);
      }
      ctx.restore();

      // Right panel: edge diff heatmap
      ctx.save();
      ctx.translate(pad * 2 + panelW, headerH + pad);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(diffCan, 0, 0, panelW, panelH);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      for (let c = 1; c < cols; c++) {
        ctx.beginPath();
        ctx.moveTo((panelW / cols) * c, 0);
        ctx.lineTo((panelW / cols) * c, panelH);
        ctx.stroke();
      }
      for (let r = 1; r < rows; r++) {
        ctx.beginPath();
        ctx.moveTo(0, (panelH / rows) * r);
        ctx.lineTo(panelW, (panelH / rows) * r);
        ctx.stroke();
      }
      // Highlight missing-mass void boxes in bright amber-yellow on left overlay panel
      ctx.strokeStyle = '#ffcb2e';
      ctx.lineWidth = 2.5;
      for (const reg of missingMassRegions.slice(0, 5)) {
        const rx = (reg.bbox.x / vbW) * panelW;
        const ry = (reg.bbox.y / vbH) * panelH;
        const rw = (reg.bbox.w / vbW) * panelW;
        const rh = (reg.bbox.h / vbH) * panelH;
        ctx.strokeRect(rx, ry, rw, rh);
      }
      ctx.restore();

      return {
        metrics: {
          edgeF1,
          skyIoU,
          luminanceCorr,
          missingMassRatio,
          missingMassRegions: missingMassRegions.slice(0, 5),
          edgeBoundary,
          topDiffHints: diffHints.slice(0, 3),
        },
        overlayPng: sheet.toDataURL('image/png'),
      };
    },
    { svgUrl: svgDataUrl, fgSvgUrl: fgSvgDataUrl, photoUrl: photoDataUrl, vbW: vb.width, vbH: vb.height, bg: targetBg, fitMode: fit },
  );
}

/**
 * Detect tiny 1-3px disconnected background-colored sliver gaps (arch/join leaks)
 * and compute boundary-weighted adjacent-color OKLab deltaL warnings.
 */
export async function analyzeCraftAndAdjacency(page, svgSource, vb, minContrastL = 0.08) {
  const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgSource)}`;
  const targetBg = extractTargetBgRgb(svgSource);

  return page.evaluate(
    async ({ url, w, h, vbX, vbY, vbW, vbH, bg, minDeltaL }) => {
      const img = new Image();
      img.src = url;
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('Failed to load SVG for craft analysis'));
      });
      const can = document.createElement('canvas');
      can.width = w;
      can.height = h;
      const ctx = can.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      const bgR = bg ? bg[0] : data[0];
      const bgG = bg ? bg[1] : data[1];
      const bgB = bg ? bg[2] : data[2];
      const tol = 18;

      const isBg = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) {
        if (
          Math.abs(data[i * 4] - bgR) <= tol &&
          Math.abs(data[i * 4 + 1] - bgG) <= tol &&
          Math.abs(data[i * 4 + 2] - bgB) <= tol
        ) {
          isBg[i] = 1;
        }
      }

      // BFS connected components on bg pixels to find tiny disconnected sliver islands
      const visited = new Uint8Array(w * h);
      const queue = new Int32Array(w * h);
      let sliverGapCount = 0;
      const sliverSamples = [];

      for (let start = 0; start < w * h; start++) {
        if (!isBg[start] || visited[start]) continue;
        let head = 0;
        let tail = 0;
        queue[tail++] = start;
        visited[start] = 1;
        let touchesBorder = false;
        let minX = w;
        let maxX = 0;
        let minY = h;
        let maxY = 0;

        while (head < tail) {
          const cur = queue[head++];
          const cx = cur % w;
          const cy = (cur - cx) / w;
          if (cx === 0 || cy === 0 || cx === w - 1 || cy === h - 1) touchesBorder = true;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;

          const neighbors = [cur - 1, cur + 1, cur - w, cur + w];
          for (const nb of neighbors) {
            if (nb < 0 || nb >= w * h || visited[nb] || !isBg[nb]) continue;
            const nx = nb % w;
            if (Math.abs(nx - cx) > 1) continue;
            visited[nb] = 1;
            queue[tail++] = nb;
          }
        }
        const area = tail;
        const bw = maxX - minX + 1;
        const bh = maxY - minY + 1;
        // Sliver gap: thin background crack (min dimension <= 3px, area 2..120px, including long join seams or narrow border cracks)
        if (area >= 2 && area <= 120 && Math.min(bw, bh) <= 3 && (!touchesBorder || area <= 48)) {
          sliverGapCount++;
          if (sliverSamples.length < 5) {
            sliverSamples.push({
              x: Math.round(vbX + (minX / w) * vbW),
              y: Math.round(vbY + (minY / h) * vbH),
              w: Math.max(1, Math.round((bw / w) * vbW)),
              h: Math.max(1, Math.round((bh / h) * vbH)),
              area,
            });
          }
        }
      }

      // Adjacent-pixel contrast (quantize RGB to 16-step buckets to ignore AA gradients)
      const srgbToLin = (v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      const rgbToL = (r, g, b) => {
        const rl = srgbToLin(r);
        const gl = srgbToLin(g);
        const bl = srgbToLin(b);
        const l = Math.cbrt(0.4122214708 * rl + 0.5363325363 * gl + 0.0514459929 * bl);
        const m = Math.cbrt(0.2119034982 * rl + 0.6806995451 * gl + 0.1073969566 * bl);
        const s = Math.cbrt(0.0883024619 * rl + 0.2817188376 * gl + 0.6299787005 * bl);
        return 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
      };
      const qKey = (i) => {
        const r = (data[i * 4] >> 4) << 4;
        const g = (data[i * 4 + 1] >> 4) << 4;
        const b = (data[i * 4 + 2] >> 4) << 4;
        return `${r},${g},${b}`;
      };
      const pairs = new Map();
      // Sample every 2px for speed
      for (let y = 0; y < h - 2; y += 2) {
        for (let x = 0; x < w - 2; x += 2) {
          const i = y * w + x;
          const k0 = qKey(i);
          for (const j of [i + 2, i + w * 2]) {
            const k1 = qKey(j);
            if (k0 === k1) continue;
            const pairKey = k0 < k1 ? `${k0}|${k1}` : `${k1}|${k0}`;
            pairs.set(pairKey, (pairs.get(pairKey) || 0) + 1);
          }
        }
      }
      const lowContrastBoundaries = [];
      for (const [pk, count] of pairs.entries()) {
        if (count < 25) continue; // ignore short/isolated touches
        const [aStr, bStr] = pk.split('|');
        const [r1, g1, b1] = aStr.split(',').map(Number);
        const [r2, g2, b2] = bStr.split(',').map(Number);
        // Ignore near-identical shades from paper grain
        if (Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2) < 48) continue;
        const dL = Math.abs(rgbToL(r1, g1, b1) - rgbToL(r2, g2, b2));
        if (dL < minDeltaL) {
          lowContrastBoundaries.push({
            colorA: `#${[r1, g1, b1].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`,
            colorB: `#${[r2, g2, b2].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`,
            boundarySamples: count,
            deltaL: Number(dL.toFixed(3)),
          });
        }
      }
      lowContrastBoundaries.sort((a, b) => b.boundarySamples - a.boundarySamples);

      return {
        sliverGapCount,
        sliverSamples,
        adjacentLowContrastCount: lowContrastBoundaries.length,
        adjacentLowContrastTop: lowContrastBoundaries.slice(0, 3),
      };
    },
    { url: svgDataUrl, w: 640, h: Math.max(120, Math.round(640 / vb.ratio)), vbX: vb.x, vbY: vb.y, vbW: vb.width, vbH: vb.height, bg: targetBg, minDeltaL: minContrastL },
  );
}
