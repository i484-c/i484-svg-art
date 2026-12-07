/**
 * Pure zero-dependency 2-point perspective projection helpers for oblique / low-angle color-block SVG art.
 *
 * Important camera geometry note:
 * - For ground-level upward (low-angle) shots (e.g., pagodas, towers), the true eye-level horizon `vp.y`
 *   lies BELOW the bottom edge of the viewBox (e.g., y = height * 1.15..1.35) so all tiers remain above eye level.
 * - For eye-level horizontal shots, `vp.y` lies inside the frame near the landscape horizon.
 */

export function towardVP(point, vp, dx) {
  const totalDx = vp.x - point.x;
  if (Math.abs(totalDx) < 1e-6) return { x: point.x + dx, y: point.y };
  const t = dx / totalDx;
  return {
    x: Number((point.x + dx).toFixed(2)),
    y: Number((point.y + (vp.y - point.y) * t).toFixed(2)),
  };
}

export function formatPoints(points) {
  return points.map((p) => `${Number(p.x.toFixed(1))},${Number(p.y.toFixed(1))}`).join(' ');
}

/**
 * Project a 3-plane 2-point-perspective overhanging roof + recessed 2-face wall core
 * (top roof slopes, corner-diagonal split underside soffit, recessed walls, and cast shadow).
 */
export function projectCornerOverhang({
  cornerX,
  apexY,
  eaveCornerY,
  leftEaveDx,
  rightEaveDx,
  wallInsetL,
  wallInsetR,
  wallH,
  vpL,
  vpR,
  apexOffsetX = 40,
  wallOffsetX = 26,
  wallDropY = 32,
  eaveCurlL = 0,
  eaveCurlR = 0,
  fasciaH = 8,
  castShadowRatio = 0.42,
}) {
  const E0 = { x: cornerX, y: eaveCornerY };
  const ELRaw = towardVP(E0, vpL, leftEaveDx);
  const ERRaw = towardVP(E0, vpR, rightEaveDx);
  const EL = { x: ELRaw.x, y: Number((ELRaw.y - eaveCurlL).toFixed(2)) };
  const ER = { x: ERRaw.x, y: Number((ERRaw.y - eaveCurlR).toFixed(2)) };

  const A0 = { x: cornerX + apexOffsetX, y: apexY };
  const AL = towardVP(A0, vpL, wallInsetL * 0.45);
  const AR = towardVP(A0, vpR, wallInsetR * 0.55);

  const W0 = { x: cornerX + wallOffsetX, y: eaveCornerY + wallDropY };
  const WL = towardVP(W0, vpL, wallInsetL);
  const WR = towardVP(W0, vpR, wallInsetR);

  const WB0 = { x: W0.x, y: W0.y + wallH };
  const WBL = towardVP(WB0, vpL, wallInsetL);
  const WBR = towardVP(WB0, vpR, wallInsetR);

  const CS0 = { x: W0.x, y: W0.y + wallH * castShadowRatio };
  const CSL = towardVP(CS0, vpL, wallInsetL);
  const CSR = towardVP(CS0, vpR, wallInsetR);

  const E0b = { x: E0.x, y: E0.y + fasciaH };
  const ELb = { x: EL.x, y: EL.y + Math.max(1, fasciaH - 1) };
  const ERb = { x: ER.x, y: ER.y + Math.max(1, fasciaH - 1) };

  return {
    roofLeft: [A0, AL, EL, E0],
    roofRight: [A0, AR, ER, E0],
    soffitLeft: [E0b, ELb, WL, W0],
    soffitRight: [E0b, ERb, WR, W0],
    wallLeft: [W0, WL, WBL, WB0],
    wallRight: [W0, WR, WBR, WB0],
    castShadowLeft: [W0, WL, CSL, CS0],
    castShadowRight: [W0, WR, CSR, CS0],
    fasciaLeft: [E0, EL, ELb, E0b],
    fasciaRight: [E0, ER, ERb, E0b],
  };
}
