// mazeGenerators.js
// Clipper2D boolean geometry pipeline, watertight 3D extrusion,
// binary Z-up STL export (handles indexed & non-indexed geometries),
// and binary STL manifold/watertightness validator.

import * as THREE from 'three';
import { generateRectMazeGraph } from './mazeAlgorithms.js?v=18';
import { buildCanonicalQrUrl, generateQrMatrix } from './qrCode.js?v=18';

const CLIPPER_SCALE = 1000; // 1 micron integer precision in ClipperLib
const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const MAZE_STATIC_SPECS = {
  wallHeightMm: 3.0,
  wallThicknessMm: 1.2,
  outerWallExtraMm: 0.4,
  baseHeightMm: 1.4,
  markerRaiseMm: 0.8,
  wallJoin: 'round',
  ballClearanceMm: 0.22,
  qrBottomDebossDepthMm: 0.48,
  qrBottomInlayHeightMm: 0.20,
  qrSideExtraWestMm: 1.00,
  qrSideEtchDepthMm: 0.55,
  qrSideInlayThicknessMm: 0.20,
  startDivotDepthMm: 0.50
};

/* ============================================================================
 * Print-in-Place Captive Ball & 45-Degree Retaining Lip
 * ============================================================================ */

/**
 * minChannelMm: narrowest passage the ball must roll through (sizes the ball).
 * maxChannelMm: widest corridor the ball can sit in (sizes the lip so the ball can never lift out).
 */
export function computeCaptiveBallMetrics(minChannelMm, maxChannelMm, wallHeightMm, cfg = {}) {
  const twoSided = Boolean(cfg.twoSided);
  const Wmin = Math.max(3.4, Number(minChannelMm) || 6.0);
  const Wmax = Math.max(Wmin, Number(maxChannelMm) || Wmin);
  const zGap = clampNum(Number(cfg.ballClearanceMm) || 0.22, 0.16, 0.40);
  // Slightly larger ball (tighter radial clearance) while leaving generous room in 2-sided square chutes
  const radClear = twoSided ? Math.max(0.45, zGap * 2.0) : Math.max(0.35, zGap * 1.65);
  const ballDiameterMm = Number(
    clampNum(Wmin - 2 * radClear, 2.6, Math.min(twoSided ? 10.6 : 11.6, Wmin - 2 * radClear)).toFixed(2)
  );
  const R = ballDiameterMm * 0.5;
  // Pole-to-flat-base height when the print-in-place ball tumbles sideways (0.82R + 0.988R)
  const minBallHeightMm = Number((1.808 * R).toFixed(2));
  const portalHoleWidthMm = twoSided
    ? Number((Wmin - 0.08).toFixed(2))
    : null;
  const portalHoleDiameterMm = portalHoleWidthMm;

  // Constant-width centerline top slot (never balloons at L-corners, T-junctions, or 4-way crossings)
  const targetSlot = Math.min(Wmin * 0.48, minBallHeightMm * 0.58, 5.0);
  const slotWidthMm = Number(clampNum(targetSlot, 2.0, Math.max(2.0, minBallHeightMm - 1.15)).toFixed(2));
  const maxSlotWidthMm = slotWidthMm;

  // 45-deg stepped expansion from narrow centerline slot to full corridor (covers diagonal corner span)
  const K = 8;
  const straightOverhangMm = Number(Math.max(0.65, (Wmax - slotWidthMm) * 0.5).toFixed(2));
  const diagOverhangMm = Number(Math.max(straightOverhangMm, Wmax * Math.SQRT1_2 - slotWidthMm * 0.5).toFixed(2));
  const step = diagOverhangMm / K;

  const lipClearanceMm = Math.max(0.30, zGap * 1.35);
  const yCenterOffset = zGap + 0.82 * R;
  const lipTopZOffsetMm = Number(
    (yCenterOffset + Math.SQRT2 * (R + lipClearanceMm) - slotWidthMm * 0.5 + step).toFixed(2)
  );
  const lipStartOffsetMm = Number(Math.max(0.45, lipTopZOffsetMm - diagOverhangMm).toFixed(2));
  // 0.80 mm top retaining rim (4 layers @ 0.2 mm) backed by the 45-deg wedge resists flexing while saving material
  const lipTopRimMm = 0.80;
  const minWallHeightMm = Number((lipTopZOffsetMm + lipTopRimMm).toFixed(2));
  const effectiveWallHeightMm = Number(Math.max(Number(wallHeightMm) || 3.0, minWallHeightMm).toFixed(2));

  return {
    ballDiameterMm,
    ballRadiusMm: R,
    minBallHeightMm,
    portalHoleWidthMm,
    portalHoleDiameterMm,
    zGapMm: zGap,
    radialClearanceMm: Number(((Wmin - ballDiameterMm) * 0.5).toFixed(2)),
    lipOverhangMm: straightOverhangMm,
    diagOverhangMm,
    slotWidthMm,
    maxSlotWidthMm,
    retentionOverlapMm: Number((minBallHeightMm - slotWidthMm).toFixed(2)),
    lipStartOffsetMm,
    lipTopZOffsetMm,
    lipTopRimMm,
    lipTiers: K,
    minWallHeightMm,
    effectiveWallHeightMm
  };
}

/**
 * Watertight print-in-place ball: flat release pad + 45-deg support-free cone into a sphere + dome cap.
 * Three.js Y-up: (X = x2D, Y = height, Z = -y2D).
 */
export function buildCaptiveBallGeometry(cx2D, cy2D, baseHeightMm, ballMetrics) {
  const bx = cx2D;
  const bz = -cy2D;
  const R = ballMetrics.ballRadiusMm;
  const yBot = baseHeightMm + ballMetrics.zGapMm;
  const yCenter = yBot + 0.82 * R;

  const profile = [];
  const rPad = (0.70710678 - (0.82 - 0.70710678)) * R;
  profile.push({ y: yBot, r: rPad });
  const y45 = yCenter - 0.70710678 * R;
  const r45 = 0.70710678 * R;
  profile.push({ y: (yBot + y45) * 0.5, r: (rPad + r45) * 0.5 });
  const phiStart = -Math.PI * 0.25;
  const phiEnd = Math.PI * 0.44;
  const latSteps = 14;
  for (let k = 0; k <= latSteps; k++) {
    const phi = phiStart + ((phiEnd - phiStart) * k) / latSteps;
    profile.push({ y: yCenter + R * Math.sin(phi), r: Math.max(0.08 * R, R * Math.cos(phi)) });
  }
  const yTop = yCenter + 0.988 * R;

  const segs = 28;
  const rings = profile.map(({ y, r }) => {
    const ring = [];
    for (let j = 0; j < segs; j++) {
      const th = (j / segs) * Math.PI * 2;
      ring.push([bx + r * Math.cos(th), y, bz - r * Math.sin(th)]);
    }
    return ring;
  });

  const positions = [];
  const pushTri = (a, b, c) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    for (let j = 0; j < segs; j++) {
      const jn = (j + 1) % segs;
      pushTri(r0[j], r0[jn], r1[jn]);
      pushTri(r0[j], r1[jn], r1[j]);
    }
  }
  const botCenter = [bx, yBot, bz];
  const first = rings[0];
  for (let j = 0; j < segs; j++) pushTri(botCenter, first[(j + 1) % segs], first[j]);
  const topPole = [bx, yTop, bz];
  const last = rings[rings.length - 1];
  for (let j = 0; j < segs; j++) pushTri(topPole, last[j], last[(j + 1) % segs]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

function concatNonIndexedGeometries(geos) {
  const valid = geos.filter(Boolean);
  if (!valid.length) return null;
  if (valid.length === 1) return valid[0];
  let total = 0;
  for (const g of valid) total += g.attributes.position.array.length;
  const merged = new Float32Array(total);
  let off = 0;
  for (const g of valid) {
    merged.set(g.attributes.position.array, off);
    off += g.attributes.position.array.length;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(merged, 3));
  out.computeVertexNormals();
  out.computeBoundingBox();
  return out;
}

/* ============================================================================
 * 2D Polygon & Clipper Utilities (mm in float, microns in Clipper)
 * ============================================================================ */

function toClipperPath(pts) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const X = Math.round(pts[i].x * CLIPPER_SCALE);
    const Y = Math.round(pts[i].y * CLIPPER_SCALE);
    if (out.length === 0 || out[out.length - 1].X !== X || out[out.length - 1].Y !== Y) {
      out.push({ X, Y });
    }
  }
  if (out.length > 1 && out[0].X === out[out.length - 1].X && out[0].Y === out[out.length - 1].Y) {
    out.pop();
  }
  return out;
}

function toClipperPaths(polys) {
  const out = [];
  for (let i = 0; i < polys.length; i++) {
    const cp = toClipperPath(polys[i]);
    if (cp.length >= 3) out.push(cp);
  }
  return out;
}

function signedArea2D(pts) {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

function pointToSegmentDist2D(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-10) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq));
  return Math.hypot(p.x - (a.x + t * abx), p.y - (a.y + t * aby));
}

function cleanContour2D(pts, minDist = 0.005, chordTol = 0.006) {
  if (!pts || pts.length < 3) return [];
  const dedup = [];
  const minDistSq = minDist * minDist;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (dedup.length === 0) {
      dedup.push(p);
    } else {
      const prev = dedup[dedup.length - 1];
      const dx = p.x - prev.x;
      const dy = p.y - prev.y;
      if (dx * dx + dy * dy >= minDistSq) dedup.push(p);
    }
  }
  while (dedup.length > 1) {
    const first = dedup[0];
    const last = dedup[dedup.length - 1];
    if ((first.x - last.x) ** 2 + (first.y - last.y) ** 2 < minDistSq) dedup.pop();
    else break;
  }
  if (dedup.length < 3) return [];

  const kept = [dedup[0]];
  let skipped = [];
  const m = dedup.length;
  for (let i = 1; i < m; i++) {
    const anchor = kept[kept.length - 1];
    const curr = dedup[i];
    const next = dedup[(i + 1) % m];
    const vx1 = curr.x - anchor.x;
    const vy1 = curr.y - anchor.y;
    const vx2 = next.x - curr.x;
    const vy2 = next.y - curr.y;

    let canSkip =
      vx1 * vx2 + vy1 * vy2 > 0 &&
      pointToSegmentDist2D(curr, anchor, next) <= chordTol;

    if (canSkip && skipped.length > 0) {
      for (let s = 0; s < skipped.length; s++) {
        if (pointToSegmentDist2D(skipped[s], anchor, next) > chordTol) {
          canSkip = false;
          break;
        }
      }
    }

    if (canSkip && kept.length + (m - 1 - i) >= 3) {
      skipped.push(curr);
    } else {
      kept.push(curr);
      skipped = [];
    }
  }
  // Also eliminate collinear seam vertices at the loop wrap-around (index 0 and last)
  // so THREE.ShapeUtils.triangulateShape (earcut) and side-wall loops share identical edges.
  let removedSeam = true;
  while (removedSeam && kept.length > 3) {
    removedSeam = false;
    for (const idx of [kept.length - 1, 0]) {
      if (kept.length <= 3) break;
      const prev = kept[(idx - 1 + kept.length) % kept.length];
      const curr = kept[idx];
      const next = kept[(idx + 1) % kept.length];
      const vx1 = curr.x - prev.x;
      const vy1 = curr.y - prev.y;
      const vx2 = next.x - curr.x;
      const vy2 = next.y - curr.y;
      if (vx1 * vx2 + vy1 * vy2 > 0 && pointToSegmentDist2D(curr, prev, next) <= chordTol) {
        kept.splice(idx, 1);
        removedSeam = true;
      }
    }
  }
  return kept.length >= 3 ? kept : dedup;
}

function fromClipperPath(cPath) {
  const pts = [];
  for (let i = 0; i < cPath.length; i++) {
    pts.push({ x: cPath[i].X / CLIPPER_SCALE, y: cPath[i].Y / CLIPPER_SCALE });
  }
  return cleanContour2D(pts, 0.01, 0.008);
}

function clipperExecuteTree(clipType, subjPaths, clipPaths = null, fillType = null) {
  const CL = window.ClipperLib;
  const ft = fillType !== null ? fillType : CL.PolyFillType.pftNonZero;
  const c = new CL.Clipper();
  if (subjPaths && subjPaths.length) c.AddPaths(subjPaths, CL.PolyType.ptSubject, true);
  if (clipPaths && clipPaths.length) c.AddPaths(clipPaths, CL.PolyType.ptClip, true);
  const tree = new CL.PolyTree();
  c.Execute(clipType, tree, ft, ft);
  return tree;
}

function clipperExecutePaths(clipType, subjPaths, clipPaths = null, fillType = null) {
  const CL = window.ClipperLib;
  if (!subjPaths || subjPaths.length === 0) {
    if (clipType === CL.ClipType.ctUnion && clipPaths && clipPaths.length) {
      return clipperExecutePaths(CL.ClipType.ctUnion, clipPaths, null, fillType);
    }
    return [];
  }
  if ((clipType === CL.ClipType.ctDifference || clipType === CL.ClipType.ctUnion) && (!clipPaths || clipPaths.length === 0)) {
    if (clipType === CL.ClipType.ctDifference) return subjPaths;
  }
  if (clipType === CL.ClipType.ctIntersection && (!clipPaths || clipPaths.length === 0)) {
    return [];
  }
  const ft = fillType !== null ? fillType : CL.PolyFillType.pftNonZero;
  const c = new CL.Clipper();
  c.AddPaths(subjPaths, CL.PolyType.ptSubject, true);
  if (clipPaths && clipPaths.length) c.AddPaths(clipPaths, CL.PolyType.ptClip, true);
  const out = new CL.Paths();
  c.Execute(clipType, out, ft, ft);
  return out;
}

function clipperOffsetPaths(cPaths, deltaMm, joinType = null, miterLimit = 2.25) {
  const CL = window.ClipperLib;
  if (!cPaths || cPaths.length === 0) return [];
  if (Math.abs(deltaMm) < 1e-4) return cPaths;
  const normInput = clipperExecutePaths(CL.ClipType.ctUnion, cPaths, null, CL.PolyFillType.pftNonZero);
  if (!normInput.length) return [];
  const jt = joinType !== null ? joinType : (deltaMm > 0 ? CL.JoinType.jtRound : CL.JoinType.jtMiter);
  const co = new CL.ClipperOffset(miterLimit, 0.04 * CLIPPER_SCALE);
  co.AddPaths(normInput, jt, CL.EndType.etClosedPolygon);
  const res = new CL.Paths();
  co.Execute(res, deltaMm * CLIPPER_SCALE);
  return clipperExecutePaths(CL.ClipType.ctUnion, res, null, CL.PolyFillType.pftPositive);
}

function extractIslandsFromPolyTree(polyTree) {
  const CL = window.ClipperLib;
  const islands = [];

  function visitOuterNode(outerNode) {
    const outerCPath = outerNode.Contour();
    if (!outerCPath || outerCPath.length < 3) return;
    const outerPts = fromClipperPath(outerCPath);
    if (outerPts.length < 3) return;

    const cPaths = [outerCPath];
    const holesPts = [];
    let netArea = Math.abs(CL.Clipper.Area(outerCPath)) / (CLIPPER_SCALE * CLIPPER_SCALE);

    const holeNodes = outerNode.Childs();
    for (let i = 0; i < holeNodes.length; i++) {
      const hNode = holeNodes[i];
      const hCPath = hNode.Contour();
      if (hCPath && hCPath.length >= 3) {
        cPaths.push(hCPath);
        const hPts = fromClipperPath(hCPath);
        if (hPts.length >= 3) holesPts.push(hPts);
        netArea -= Math.abs(CL.Clipper.Area(hCPath)) / (CLIPPER_SCALE * CLIPPER_SCALE);
      }
      const nestedOuters = hNode.Childs();
      for (let j = 0; j < nestedOuters.length; j++) visitOuterNode(nestedOuters[j]);
    }

    islands.push({ cPaths, outerPts, holesPts, area: Math.max(0.001, netArea) });
  }

  const topNodes = polyTree.Childs();
  for (let i = 0; i < topNodes.length; i++) visitOuterNode(topNodes[i]);
  return islands;
}

/* ============================================================================
 * 2D Primitive Polygon Builders (strictly CCW in mm)
 * ============================================================================ */

function makeRectPoly(x0, y0, x1, y1) {
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 }
  ];
}

function makeRoundedRectPoly(x0, y0, x1, y1, radius, cornerSegs = 6) {
  const w = x1 - x0;
  const h = y1 - y0;
  const r = Math.min(Math.max(0, radius), w * 0.45, h * 0.45);
  if (r < 0.05) return makeRectPoly(x0, y0, x1, y1);
  const pts = [];
  const corners = [
    { cx: x1 - r, cy: y0 + r, a0: -Math.PI * 0.5, a1: 0 },
    { cx: x1 - r, cy: y1 - r, a0: 0, a1: Math.PI * 0.5 },
    { cx: x0 + r, cy: y1 - r, a0: Math.PI * 0.5, a1: Math.PI },
    { cx: x0 + r, cy: y0 + r, a0: Math.PI, a1: Math.PI * 1.5 }
  ];
  for (const c of corners) {
    for (let i = 0; i <= cornerSegs; i++) {
      const a = c.a0 + ((c.a1 - c.a0) * i) / cornerSegs;
      pts.push({ x: c.cx + r * Math.cos(a), y: c.cy + r * Math.sin(a) });
    }
  }
  return pts;
}

function makeSouthRoundedRectPoly(x0, y0, x1, y1, radius, cornerSegs = 6) {
  const r = Math.max(0, Math.min(radius, (x1 - x0) * 0.48, (y1 - y0) * 0.48));
  if (r < 0.05) return makeRectPoly(x0, y0, x1, y1);
  const pts = [];
  // CCW starting from South-West corner arc, ending with flat straight North edge (x1,y1)->(x0,y1)
  for (let i = 0; i <= cornerSegs; i++) {
    const a = Math.PI + (Math.PI * 0.5 * i) / cornerSegs;
    pts.push({ x: x0 + r + r * Math.cos(a), y: y0 + r + r * Math.sin(a) });
  }
  for (let i = 0; i <= cornerSegs; i++) {
    const a = -Math.PI * 0.5 + (Math.PI * 0.5 * i) / cornerSegs;
    pts.push({ x: x1 - r + r * Math.cos(a), y: y0 + r + r * Math.sin(a) });
  }
  pts.push({ x: x1, y: y1 });
  pts.push({ x: x0, y: y1 });
  return pts;
}

function buildSmoothCorbelGeometry(topPoly, botPoly, zTop, zBot) {
  if (!topPoly || !botPoly || topPoly.length < 3 || topPoly.length !== botPoly.length || zTop - zBot < 1e-4) {
    return null;
  }
  const M = topPoly.length;
  const top3 = topPoly.map((p) => [p.x, zTop, -p.y]);
  const bot3 = botPoly.map((p) => [p.x, zBot, -p.y]);
  const positions = [];
  const pushTri = (a, b, c) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  // Top cap (+Y outward) & Bottom cap (-Y outward)
  for (let i = 1; i < M - 1; i++) {
    pushTri(top3[0], top3[i], top3[i + 1]);
    pushTri(bot3[0], bot3[i + 1], bot3[i]);
  }
  // Continuous sloped side loft (outward normals)
  for (let i = 0; i < M; i++) {
    const inext = (i + 1) % M;
    pushTri(bot3[i], bot3[inext], top3[inext]);
    pushTri(bot3[i], top3[inext], top3[i]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

function makeCirclePoly(cx, cy, r, segs = 96) {
  const pts = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return pts;
}

function makeThickSegmentPoly(x0, y0, x1, y1, thickness, round = true, capSegs = 10) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  const hw = thickness * 0.5;
  if (len < 1e-4) return makeCirclePoly(x0, y0, hw, 12);

  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  if (!round) {
    return [
      { x: x0 - ux * hw - nx * hw, y: y0 - uy * hw - ny * hw },
      { x: x1 + ux * hw - nx * hw, y: y1 + uy * hw - ny * hw },
      { x: x1 + ux * hw + nx * hw, y: y1 + uy * hw + ny * hw },
      { x: x0 - ux * hw + nx * hw, y: y0 - uy * hw + ny * hw }
    ];
  }

  const baseAngle = Math.atan2(ny, nx);
  const pts = [];
  // Semicircle at end (x1, y1): sweep from baseAngle - PI to baseAngle
  for (let i = 0; i <= capSegs; i++) {
    const a = baseAngle - Math.PI + (Math.PI * i) / capSegs;
    pts.push({ x: x1 + hw * Math.cos(a), y: y1 + hw * Math.sin(a) });
  }
  // Semicircle at start (x0, y0): sweep from baseAngle to baseAngle + PI
  for (let i = 0; i <= capSegs; i++) {
    const a = baseAngle + (Math.PI * i) / capSegs;
    pts.push({ x: x0 + hw * Math.cos(a), y: y0 + hw * Math.sin(a) });
  }
  return pts;
}

function makeStarPoly(cx, cy, rOuter, rInner, points = 5, startAngle = Math.PI * 0.5) {
  const pts = [];
  const total = points * 2;
  for (let i = 0; i < total; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const a = startAngle + (i * Math.PI) / points;
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return pts;
}

function makeBlockArrowPoly(cx, cy, length, headW, shaftW, angleRad) {
  const ux = Math.cos(angleRad);
  const uy = Math.sin(angleRad);
  const nx = -uy;
  const ny = ux;
  const pt = (along, side) => ({
    x: cx + along * ux + side * nx,
    y: cy + along * uy + side * ny
  });
  const halfL = length * 0.5;
  const neckAlong = -length * 0.04;
  const hw = headW * 0.5;
  const sw = shaftW * 0.5;
  const poly = [
    pt(halfL, 0),
    pt(neckAlong, hw),
    pt(neckAlong, sw),
    pt(-halfL, sw),
    pt(-halfL, -sw),
    pt(neckAlong, -sw),
    pt(neckAlong, -hw)
  ];
  if (signedArea2D(poly) < 0) poly.reverse();
  return poly;
}

/* ============================================================================
 * Watertight 3D Extrusion from Clipper PolyTree (Three.js Y-up Space)
 * 2D (x, y) -> Three.js (X = x, Y = height, Z = -y)
 * STL Export (x, -z, y) -> Slicer Z-up (x, y_2d, height)
 * ============================================================================ */

function extrudePolyTreeToGeometry(polyTree, yBottom, yTop) {
  if (!polyTree || yTop - yBottom < 1e-4) return null;
  const islands = extractIslandsFromPolyTree(polyTree);
  if (!islands.length) return null;

  const positions = [];
  const pushTri = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  };

  for (let idx = 0; idx < islands.length; idx++) {
    const isl = islands[idx];
    const outer = [...isl.outerPts];
    if (outer.length < 3) continue;
    if (signedArea2D(outer) < 0) outer.reverse();

    const holes = [];
    for (let h = 0; h < isl.holesPts.length; h++) {
      if (isl.holesPts[h].length < 3) continue;
      const holeCopy = [...isl.holesPts[h]];
      if (signedArea2D(holeCopy) > 0) holeCopy.reverse();
      holes.push(holeCopy);
    }

    const contourV2 = outer.map((p) => new THREE.Vector2(p.x, p.y));
    const holesV2 = holes.map((h) => h.map((p) => new THREE.Vector2(p.x, p.y)));
    const tris = THREE.ShapeUtils.triangulateShape(contourV2, holesV2);
    if (!tris || !tris.length) continue;

    const allPts = [...outer];
    for (let h = 0; h < holes.length; h++) allPts.push(...holes[h]);

    // Derive side-wall edges directly from the unmatched directed edges of earcut's actual triangles
    // so collinear T-junctions or earcut point filtering can NEVER produce open half-edges.
    const dirEdgeCount = new Map();
    const bumpEdge = (u, v) => {
      const k = `${u}|${v}`;
      dirEdgeCount.set(k, (dirEdgeCount.get(k) || 0) + 1);
    };

    for (let t = 0; t < tris.length; t++) {
      const [i0, i1, i2] = tris[t];
      const p0 = allPts[i0];
      const p1 = allPts[i1];
      const p2 = allPts[i2];
      const cross2D = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
      if (Math.abs(cross2D) < 1e-10) continue;
      const ia = i0;
      const ib = cross2D > 0 ? i1 : i2;
      const ic = cross2D > 0 ? i2 : i1;
      const a = allPts[ia];
      const b = allPts[ib];
      const c = allPts[ic];

      // Top face (+Y normal)
      pushTri(a.x, yTop, -a.y, b.x, yTop, -b.y, c.x, yTop, -c.y);
      // Bottom face (-Y normal)
      pushTri(a.x, yBottom, -a.y, c.x, yBottom, -c.y, b.x, yBottom, -b.y);

      bumpEdge(ia, ib);
      bumpEdge(ib, ic);
      bumpEdge(ic, ia);
    }

    for (const [key, cnt] of dirEdgeCount.entries()) {
      const sep = key.indexOf('|');
      const u = Number(key.slice(0, sep));
      const v = Number(key.slice(sep + 1));
      const rev = dirEdgeCount.get(`${v}|${u}`) || 0;
      const net = cnt - rev;
      if (net <= 0) continue;
      const p0 = allPts[u];
      const p1 = allPts[v];
      const x0 = p0.x, z0 = -p0.y;
      const x1 = p1.x, z1 = -p1.y;
      for (let copy = 0; copy < net; copy++) {
        pushTri(x0, yBottom, z0, x1, yBottom, z1, x1, yTop, z1);
        pushTri(x0, yBottom, z0, x1, yTop, z1, x0, yTop, z0);
      }
    }
  }

  if (!positions.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

/**
 * Watertight 3D extrusion along Three.js X axis from Clipper PolyTree in (u=y2D, v=z2D) -> (X=x, Y=v, Z=-u).
 * Used for vertical QR codes etched into the West (-X) outer wall of 2-sided mazes.
 */
function extrudePolyTreeAlongX(polyTree, xMin, xMax) {
  if (!polyTree || xMax - xMin < 1e-4) return null;
  const islands = extractIslandsFromPolyTree(polyTree);
  if (!islands.length) return null;

  const positions = [];
  const pushTri = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  };

  for (let idx = 0; idx < islands.length; idx++) {
    const isl = islands[idx];
    const outer = [...isl.outerPts];
    if (outer.length < 3) continue;
    if (signedArea2D(outer) < 0) outer.reverse();

    const holes = [];
    for (let h = 0; h < isl.holesPts.length; h++) {
      if (isl.holesPts[h].length < 3) continue;
      const holeCopy = [...isl.holesPts[h]];
      if (signedArea2D(holeCopy) > 0) holeCopy.reverse();
      holes.push(holeCopy);
    }

    const contourV2 = outer.map((p) => new THREE.Vector2(p.x, p.y));
    const holesV2 = holes.map((h) => h.map((p) => new THREE.Vector2(p.x, p.y)));
    const tris = THREE.ShapeUtils.triangulateShape(contourV2, holesV2);
    if (!tris || !tris.length) continue;

    const allPts = [...outer];
    for (let h = 0; h < holes.length; h++) allPts.push(...holes[h]);

    const dirEdgeCount = new Map();
    const bumpEdge = (u, v) => {
      const k = `${u}|${v}`;
      dirEdgeCount.set(k, (dirEdgeCount.get(k) || 0) + 1);
    };

    for (let t = 0; t < tris.length; t++) {
      const [i0, i1, i2] = tris[t];
      const p0 = allPts[i0];
      const p1 = allPts[i1];
      const p2 = allPts[i2];
      const cross2D = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
      if (Math.abs(cross2D) < 1e-10) continue;
      const ia = i0;
      const ib = cross2D > 0 ? i1 : i2;
      const ic = cross2D > 0 ? i2 : i1;
      const a = allPts[ia];
      const b = allPts[ib];
      const c = allPts[ic];

      // +X face (xMax)
      pushTri(xMax, a.y, -a.x, xMax, b.y, -b.x, xMax, c.y, -c.x);
      // -X face (xMin)
      pushTri(xMin, a.y, -a.x, xMin, c.y, -c.x, xMin, b.y, -b.x);

      bumpEdge(ia, ib);
      bumpEdge(ib, ic);
      bumpEdge(ic, ia);
    }

    for (const [key, cnt] of dirEdgeCount.entries()) {
      const sep = key.indexOf('|');
      const u = Number(key.slice(0, sep));
      const v = Number(key.slice(sep + 1));
      const rev = dirEdgeCount.get(`${v}|${u}`) || 0;
      const net = cnt - rev;
      if (net <= 0) continue;
      const p0 = allPts[u];
      const p1 = allPts[v];
      for (let copy = 0; copy < net; copy++) {
        pushTri(xMin, p0.y, -p0.x, xMin, p1.y, -p1.x, xMax, p1.y, -p1.x);
        pushTri(xMin, p0.y, -p0.x, xMax, p1.y, -p1.x, xMax, p0.y, -p0.x);
      }
    }
  }

  if (!positions.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

/* ============================================================================
 * Master Maze 3D Model Builder
 * ============================================================================ */

function buildCenterlineSlotPaths(corridorPaths, openEdges, ballMetrics, starSpec = null) {
  const CL = window.ClipperLib;
  const slotPolys = [];
  if (openEdges && openEdges.length) {
    for (let i = 0; i < openEdges.length; i++) {
      const e = openEdges[i];
      slotPolys.push(makeThickSegmentPoly(e.x0, e.y0, e.x1, e.y1, ballMetrics.slotWidthMm, true, 8));
    }
  }
  if (starSpec && starSpec.chamberCenter) {
    const { chamberCenter, chamberWidthMm, chamberDepthMm, chamberDoorPos } = starSpec;
    const sCham = Math.min(chamberWidthMm, chamberDepthMm);
    const rStarOuter = Math.max(2.0, sCham * 0.48);
    const rStarInner = Math.min(
      ballMetrics.minBallHeightMm * 0.34,
      Math.max(rStarOuter * 0.44, Math.min(rStarOuter * 0.52, ballMetrics.slotWidthMm * 0.48))
    );
    slotPolys.push(makeStarPoly(chamberCenter.x, chamberCenter.y, rStarOuter, rStarInner, 5, Math.PI * 0.5));
    if (chamberDoorPos) {
      const dx = chamberDoorPos.x - chamberCenter.x;
      const dy = chamberDoorPos.y - chamberCenter.y;
      const dLen = Math.hypot(dx, dy) || 1;
      const stopDist = Math.min(dLen * 0.4, rStarOuter * 0.42);
      const tx = chamberCenter.x + (dx / dLen) * stopDist;
      const ty = chamberCenter.y + (dy / dLen) * stopDist;
      const connW = Math.min(ballMetrics.slotWidthMm, Math.max(1.8, rStarInner * 1.85));
      slotPolys.push(makeThickSegmentPoly(chamberDoorPos.x, chamberDoorPos.y, tx, ty, connW, true, 8));
    }
  }
  if (!slotPolys.length) return [];
  const raw = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(slotPolys));
  return clipperExecutePaths(CL.ClipType.ctIntersection, raw, corridorPaths);
}

function buildCenterlineWallAndLipGeo({
  wallPaths,
  corridorPaths,
  slotPaths,
  baseTopZ,
  wallH,
  ballMetrics,
  inverted = false
}) {
  const CL = window.ClipperLib;
  const K = ballMetrics.lipTiers || 7;
  const maxOverhang = ballMetrics.diagOverhangMm;
  const step = maxOverhang / K;
  const zOverlap = 0.03;
  const sink = 0.06;
  const zTopLip = ballMetrics.lipTopZOffsetMm;
  const zLipStart = Math.max(0.4, zTopLip - maxOverhang);
  const tierGeos = [];
  const wallTree = clipperExecuteTree(CL.ClipType.ctUnion, wallPaths);

  if (!inverted) {
    const baseGeo = extrudePolyTreeToGeometry(wallTree, Math.max(0.02, baseTopZ - sink), baseTopZ + zLipStart + step);
    if (baseGeo) tierGeos.push(baseGeo);
    for (let k = 1; k <= K; k++) {
      const expand = (K - k) * step;
      const openSlotK = expand > 0.01
        ? clipperExecutePaths(CL.ClipType.ctIntersection, clipperOffsetPaths(slotPaths, expand, CL.JoinType.jtRound), corridorPaths)
        : slotPaths;
      const lipBandK = clipperExecutePaths(CL.ClipType.ctDifference, corridorPaths, openSlotK);
      const tierPathsK = clipperExecutePaths(CL.ClipType.ctUnion, wallPaths, lipBandK);
      const zBot = baseTopZ + zLipStart + step * (k - 1) - zOverlap;
      const zTop = k < K ? (baseTopZ + zLipStart + step * k) : (baseTopZ + wallH);
      const tierTreeK = clipperExecuteTree(CL.ClipType.ctUnion, tierPathsK);
      const tGeo = extrudePolyTreeToGeometry(tierTreeK, zBot, zTop);
      if (tGeo) tierGeos.push(tGeo);
    }
  } else {
    const baseGeo = extrudePolyTreeToGeometry(wallTree, Math.max(0.02, wallH - (zLipStart + step)), wallH + sink);
    if (baseGeo) tierGeos.push(baseGeo);
    for (let k = 1; k <= K; k++) {
      const expand = (K - k) * step;
      const openSlotK = expand > 0.01
        ? clipperExecutePaths(CL.ClipType.ctIntersection, clipperOffsetPaths(slotPaths, expand, CL.JoinType.jtRound), corridorPaths)
        : slotPaths;
      const lipBandK = clipperExecutePaths(CL.ClipType.ctDifference, corridorPaths, openSlotK);
      const tierPathsK = clipperExecutePaths(CL.ClipType.ctUnion, wallPaths, lipBandK);
      const tierTreeK = clipperExecuteTree(CL.ClipType.ctUnion, tierPathsK);
      const zBot = k === K ? 0 : Math.max(0.02, wallH - (zLipStart + step * k));
      const zTop = (k === K ? (wallH - (zLipStart + step * (K - 1))) : (wallH - (zLipStart + step * (k - 1)))) + zOverlap;
      const tGeo = extrudePolyTreeToGeometry(tierTreeK, zBot, zTop);
      if (tGeo) tierGeos.push(tGeo);
    }
  }

  return concatNonIndexedGeometries(tierGeos);
}

export function buildMazePrintModel(cfg = {}) {
  const CL = window.ClipperLib;
  if (!CL) throw new Error('ClipperLib is not loaded.');

  const roundJoins = true;
  const twoSided = Boolean(cfg.twoSided);
  const captiveBall = Boolean(cfg.captiveBall || twoSided);
  const portalCount = Math.min(6, Math.max(1, Math.round(Number(cfg.portalCount) || 1)));
  const sizeMm = Math.round(clampNum(cfg.sizeMm ?? cfg.widthMm ?? 120, 50, 210));
  const qrEnabled = Boolean(cfg.qrCode);

  const T = MAZE_STATIC_SPECS.wallThicknessMm;
  const T_out = T + MAZE_STATIC_SPECS.outerWallExtraMm;
  const baseH = MAZE_STATIC_SPECS.baseHeightMm;
  const rawWallH = MAZE_STATIC_SPECS.wallHeightMm;
  const markerRaise = MAZE_STATIC_SPECS.markerRaiseMm;
  const ballClearanceMm = MAZE_STATIC_SPECS.ballClearanceMm;
  const qrBotDeboss = MAZE_STATIC_SPECS.qrBottomDebossDepthMm;
  const qrBotInlay = MAZE_STATIC_SPECS.qrBottomInlayHeightMm;
  const qrSideExtra = MAZE_STATIC_SPECS.qrSideExtraWestMm;
  const qrSideEtch = MAZE_STATIC_SPECS.qrSideEtchDepthMm;
  const qrSideInlayThick = MAZE_STATIC_SPECS.qrSideInlayThicknessMm;
  const divotDepth = MAZE_STATIC_SPECS.startDivotDepthMm;
  const sink = 0.06;

  const graph = generateRectMazeGraph({
    cols: cfg.complexity,
    rows: null,
    sizeMm,
    wallThicknessMm: T,
    outerWallExtraMm: MAZE_STATIC_SPECS.outerWallExtraMm,
    entrancePos: cfg.entrancePos,
    seed: cfg.seed,
    captiveBall,
    twoSided,
    portalCount
  });

  const S = graph.sizeMm ?? sizeMm;
  const W = S;
  const D = S;

  // Compute ball metrics and wall height early so vertical 2-sided QR sizing knows exact totalH
  const maxChannelMm = Math.max(graph.channelWidthMm, graph.channelW_x, graph.channelW_y);
  const ballMetrics = captiveBall
    ? computeCaptiveBallMetrics(graph.channelWidthMm, maxChannelMm, rawWallH, { ballClearanceMm, twoSided })
    : null;
  const wallH = ballMetrics ? ballMetrics.effectiveWallHeightMm : rawWallH;
  const totalH = twoSided ? (2 * wallH + baseH) : (baseH + wallH);

  // Hybrid QR: 1-sided -> debossed flat on bottom face (z = 0); 2-sided -> etched vertically on West (-X) side wall
  let qrData = null;
  let qrMetrics = null;
  let qrExtraWestMm = 0;
  let coreExtraWest = 0;
  let qrBottomDarkPaths = [];
  let qrSideFasciaGeo = null;
  let qrSideInlayGeo = null;

  const rCorner = Math.min(3.5, Math.max(0.6, T_out * 0.75));

  if (qrEnabled) {
    const qrUrl = cfg.qrUrl || buildCanonicalQrUrl({ ...cfg, sizeMm: S, qrCode: true }, cfg.seed);
    qrData = generateQrMatrix(qrUrl);
    const N = qrData.count;

    if (!twoSided) {
      qrExtraWestMm = 0;
      const maxBottomSpan = Math.min(S - 10.0, 56.0);
      const modMm = Number(clampNum((maxBottomSpan - 4.8) / N, 0.85, 1.50).toFixed(3));
      const quietMm = Number(Math.max(2.4, modMm * 2.0).toFixed(2));
      const qrMatrixSpanMm = Number((N * modMm).toFixed(3));
      // Viewed from below (z < 0, +y2D UP, -x2D RIGHT): col 0 is at +x2D, row 0 is at +y2D (non-mirrored!)
      const qrXRight = qrMatrixSpanMm * 0.5;
      const qrYTop = qrMatrixSpanMm * 0.5;
      const darkPolys = [];
      for (let r = 0; r < N; r++) {
        const row = qrData.modules[r];
        const y1 = qrYTop - r * modMm;
        const y0 = y1 - modMm;
        for (let c = 0; c < N; c++) {
          if (!row[c]) continue;
          const x1 = qrXRight - c * modMm;
          darkPolys.push(makeRectPoly(x1 - modMm, y0, x1, y1));
        }
      }
      const unionDark = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(darkPolys));
      // Tiny -0.015 mm miter inset splits diagonal-only checkerboard pinches
      const splitDark = clipperOffsetPaths(unionDark, -0.015, CL.JoinType.jtMiter);
      const safeBottomZone = clipperOffsetPaths(
        toClipperPaths([makeRoundedRectPoly(-W * 0.5, -D * 0.5, W * 0.5, D * 0.5, rCorner, 6)]),
        -2.5,
        CL.JoinType.jtMiter
      );
      qrBottomDarkPaths = clipperExecutePaths(CL.ClipType.ctIntersection, splitDark, safeBottomZone);

      qrMetrics = {
        placement: 'bottom',
        url: qrData.url,
        version: qrData.version,
        ecc: qrData.ecc,
        moduleCount: N,
        moduleMm: modMm,
        quietMm,
        matrixSpanMm: qrMatrixSpanMm,
        wallWidthMm: T_out,
        extraWestMm: 0,
        debossDepthMm: qrBotDeboss,
        physicalRecessMm: Number((qrBotDeboss - qrBotInlay).toFixed(2))
      };
    } else {
      qrExtraWestMm = qrSideExtra;
      coreExtraWest = Number(Math.max(0, qrExtraWestMm - qrSideEtch).toFixed(2));
      const xFace = -S * 0.5 - qrExtraWestMm;
      const xRecess = -S * 0.5 - coreExtraWest;
      const marginZ = 0.80;
      const availZ = Math.max(12, totalH - 2 * marginZ);
      const modMm = Number(Math.min(0.85, availZ / N).toFixed(4));
      const qrSpan = Number((N * modMm).toFixed(3));
      const zCenter = totalH * 0.5;
      // Facing West (-X) wall from -X toward +X: UP = +z, RIGHT = -y2D (col 0 at +y2D, row 0 at +z)
      const uLeft = qrSpan * 0.5;
      const vTop = zCenter + qrSpan * 0.5;
      const darkPolys = [];
      for (let r = 0; r < N; r++) {
        const row = qrData.modules[r];
        const v1 = vTop - r * modMm;
        const v0 = v1 - modMm;
        for (let c = 0; c < N; c++) {
          if (!row[c]) continue;
          const u1 = uLeft - c * modMm;
          darkPolys.push(makeRectPoly(u1 - modMm, v0, u1, v1));
        }
      }
      const unionDark = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(darkPolys));
      const splitDark = clipperOffsetPaths(unionDark, -0.012, CL.JoinType.jtMiter);
      const fasciaRectPaths = toClipperPaths([makeRectPoly(-S * 0.5 + rCorner + 0.15, 0, S * 0.5 - rCorner - 0.15, totalH)]);
      const qrSideDarkPaths = clipperExecutePaths(CL.ClipType.ctIntersection, splitDark, clipperOffsetPaths(fasciaRectPaths, -0.25, CL.JoinType.jtMiter));
      const fasciaPaths = clipperExecutePaths(CL.ClipType.ctDifference, fasciaRectPaths, qrSideDarkPaths);

      qrSideFasciaGeo = extrudePolyTreeAlongX(clipperExecuteTree(CL.ClipType.ctUnion, fasciaPaths), xFace, xRecess + sink);
      qrSideInlayGeo = qrSideDarkPaths.length
        ? extrudePolyTreeAlongX(
            clipperExecuteTree(CL.ClipType.ctUnion, qrSideDarkPaths),
            xRecess - Math.max(0.05, qrSideInlayThick - sink),
            xRecess + sink
          )
        : null;

      qrMetrics = {
        placement: 'side_vertical',
        url: qrData.url,
        version: qrData.version,
        ecc: qrData.ecc,
        moduleCount: N,
        moduleMm: Number(modMm.toFixed(2)),
        quietMm: marginZ,
        matrixSpanMm: Number(qrSpan.toFixed(2)),
        wallWidthMm: Number((T_out + qrExtraWestMm).toFixed(2)),
        extraWestMm: qrExtraWestMm,
        debossDepthMm: qrSideEtch,
        physicalRecessMm: Number((qrSideEtch - (qrSideInlayThick - sink)).toFixed(2))
      };
    }
  }

  const outerMinX_core = -S * 0.5 - coreExtraWest;
  const outerMaxX = S * 0.5;
  const outerMinY = -S * 0.5;
  const outerMaxY = S * 0.5;
  graph.outerMinX = -S * 0.5 - qrExtraWestMm;
  graph.outerMaxX = outerMaxX;
  graph.qrExtraWestMm = qrExtraWestMm;
  graph.totalWidthMm = Number((S + qrExtraWestMm).toFixed(2));

  // Keep outer corner fillet strictly < T_out so outer tangent vertices never share Y with innerPoly (avoids earcut collinear hole-bridge T-junctions)
  const outerPoly = makeRoundedRectPoly(outerMinX_core, outerMinY, outerMaxX, outerMaxY, rCorner, 6);
  const innerPoly = makeRectPoly(-W * 0.5 + T_out, -D * 0.5 + T_out, W * 0.5 - T_out, D * 0.5 - T_out);

  let basePaths = toClipperPaths([outerPoly]);
  const outerFrame = clipperExecutePaths(
    CL.ClipType.ctDifference,
    toClipperPaths([outerPoly]),
    toClipperPaths([innerPoly])
  );

  const doorCutouts = [
    makeRectPoly(
      graph.entranceDoorway.x,
      graph.entranceDoorway.y,
      graph.entranceDoorway.x + graph.entranceDoorway.w,
      graph.entranceDoorway.y + graph.entranceDoorway.h
    )
  ];

  const wallPolys = [];
  for (let i = 0; i < graph.wallSegments.length; i++) {
    const seg = graph.wallSegments[i];
    wallPolys.push(makeThickSegmentPoly(seg.x0, seg.y0, seg.x1, seg.y1, seg.thickness, roundJoins, 8));
  }

  const interiorWalls = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(wallPolys));
  const combinedWalls = clipperExecutePaths(CL.ClipType.ctUnion, outerFrame, interiorWalls);
  // Captive ball: keep the outer perimeter closed so the ball can never roll out of the maze
  let wallPaths = captiveBall
    ? combinedWalls
    : clipperExecutePaths(CL.ClipType.ctDifference, combinedWalls, toClipperPaths(doorCutouts));

  let wallPathsB = [];
  let playableAreaPaths = toClipperPaths([innerPoly]);
  const playableAreaPathsB = toClipperPaths([innerPoly]);
  if (twoSided && graph.wallSegmentsB) {
    const wallPolysB = graph.wallSegmentsB.map((seg) =>
      makeThickSegmentPoly(seg.x0, seg.y0, seg.x1, seg.y1, seg.thickness, roundJoins, 8)
    );
    const interiorWallsB = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(wallPolysB));
    wallPathsB = clipperExecutePaths(CL.ClipType.ctUnion, outerFrame, interiorWallsB);
  }

  const rawMarkerPolys = [];
  let southTabPoly = null;
  let divotOuterPaths = [];
  let divotInnerPaths = [];
  let openEdgesA = graph.openEdges;

  const entDoorW = graph.entranceDoorway.w;
  const entCx = graph.entranceDoorway.cx;

  if (!captiveBall) {
    // Sleek tapered chevron entrance porch (minimal material) + centered block arrow
    const entTabW = Math.max(5.8, Math.min(9.6, entDoorW + Math.min(T_out * 1.4, 2.4)));
    const entTabDepth = Math.max(5.0, Math.min(6.0, entTabW * 0.68));
    const tipHalfW = Math.max(1.9, entTabW * 0.30);
    const baseHalfW = Math.min(entTabW * 0.5, entCx - (-W * 0.5), (W * 0.5) - entCx);
    southTabPoly = [
      { x: entCx - baseHalfW, y: -D * 0.5 + T_out + 0.5 },
      { x: entCx - baseHalfW, y: -D * 0.5 - entTabDepth * 0.42 },
      { x: entCx - tipHalfW, y: -D * 0.5 - entTabDepth },
      { x: entCx + tipHalfW, y: -D * 0.5 - entTabDepth },
      { x: entCx + baseHalfW, y: -D * 0.5 - entTabDepth * 0.42 },
      { x: entCx + baseHalfW, y: -D * 0.5 + T_out + 0.5 }
    ];
    if (signedArea2D(southTabPoly) < 0) southTabPoly.reverse();
    graph.southTabProtrusionMm = Number(entTabDepth.toFixed(2));
    graph.southTabHalfWidthMm = Number(baseHalfW.toFixed(2));
    graph.startPocket = null;

    basePaths = clipperExecutePaths(CL.ClipType.ctUnion, basePaths, toClipperPaths([southTabPoly]));
    const entArrowLen = Math.min(entTabDepth - 1.4, 4.0);
    const entArrowHeadW = Math.max(2.4, Math.min(entTabW - 2.0, entDoorW * 0.78, 4.1));
    const entArrowShaftW = Math.max(1.1, entArrowHeadW * 0.44);
    rawMarkerPolys.push(
      makeBlockArrowPoly(entCx, -D * 0.5 - entTabDepth * 0.48, entArrowLen, entArrowHeadW, entArrowShaftW, Math.PI * 0.5)
    );
  } else {
    // Captive Ball / 2-Sided Start Arrow Bay: sleek Side-A-only rounded pocket with stepped floor divot
    const R_ball = ballMetrics.ballRadiusMm;
    const pocketHalfW = graph.channelW_x * 0.5;
    const pocketLen = Number(
      Math.max(R_ball + 1.2, Math.min(ballMetrics.ballDiameterMm * 0.78, 7.4)).toFixed(2)
    );
    const yPocketTop = graph.yBottom;
    const yPocketMin = Number((yPocketTop - pocketLen).toFixed(3));
    // Resting ball center when nestled against the curved back of the pocket
    const yPocketCenter = Number(Math.min(yPocketTop - 0.6, yPocketMin + R_ball + 0.25).toFixed(3));
    const bayOuterYMin = Number((yPocketMin - T_out).toFixed(3));
    const bayHalfW = Number((pocketHalfW + T_out).toFixed(3));
    const southExt = Number(Math.max(0, -D * 0.5 - bayOuterYMin).toFixed(3));

    const rBay = Math.min(3.4, bayHalfW * 0.45, (yPocketTop - bayOuterYMin) * 0.42);
    const rCav = Math.max(0, Math.min(rBay - T_out, pocketHalfW * 0.30));
    southTabPoly = makeSouthRoundedRectPoly(
      entCx - bayHalfW,
      bayOuterYMin,
      entCx + bayHalfW,
      yPocketTop,
      rBay,
      6
    );
    const pocketCavityPoly = makeSouthRoundedRectPoly(
      entCx - pocketHalfW,
      yPocketMin,
      entCx + pocketHalfW,
      yPocketTop + 0.5,
      rCav,
      6
    );
    const pocketShellPaths = clipperExecutePaths(
      CL.ClipType.ctDifference,
      toClipperPaths([southTabPoly]),
      toClipperPaths([pocketCavityPoly])
    );

    // Side A only: add pocket shell walls & cut cavity opening through South outer wall
    wallPaths = clipperExecutePaths(CL.ClipType.ctUnion, wallPaths, pocketShellPaths);
    wallPaths = clipperExecutePaths(CL.ClipType.ctDifference, wallPaths, toClipperPaths([pocketCavityPoly]));
    playableAreaPaths = clipperExecutePaths(CL.ClipType.ctUnion, playableAreaPaths, toClipperPaths([pocketCavityPoly]));
    openEdgesA = [
      ...graph.openEdges,
      { x0: graph.ballStartPos.x, y0: graph.ballStartPos.y, x1: entCx, y1: yPocketCenter }
    ];

    const divotOuterR = Number(Math.min(ballMetrics.ballRadiusMm * 0.56, pocketHalfW * 0.62).toFixed(2));
    const divotInnerR = Number(Math.min(ballMetrics.ballRadiusMm * 0.35, pocketHalfW * 0.39).toFixed(2));
    divotOuterPaths = toClipperPaths([makeCirclePoly(entCx, yPocketCenter, divotOuterR, 28)]);
    divotInnerPaths = toClipperPaths([makeCirclePoly(entCx, yPocketCenter, divotInnerR, 24)]);

    graph.southTabProtrusionMm = southExt;
    graph.southTabHalfWidthMm = bayHalfW;
    graph.startPocket = {
      cx: entCx,
      cy: yPocketCenter,
      xMin: entCx - pocketHalfW,
      xMax: entCx + pocketHalfW,
      yMin: yPocketMin,
      yMax: yPocketTop,
      pocketLen,
      divotOuterR,
      divotInnerR,
      divotDepthMm: divotDepth
    };

    // For 1-sided captive ball, extend base footprint to include Start Arrow Bay (2-sided keeps Side B flat & builds a 45° Side-A corbel)
    if (!twoSided) {
      basePaths = clipperExecutePaths(CL.ClipType.ctUnion, basePaths, toClipperPaths([southTabPoly]));
    }

    // Slim raised chevron arrow perched dead-center on the South rim of the Start Arrow Bay (Side A top)
    const rimArrowLen = Math.min(T_out - 0.25, 1.55);
    const rimArrowHeadW = Math.min(bayHalfW * 1.1, 3.6);
    const rimArrowShaftW = rimArrowHeadW * 0.42;
    rawMarkerPolys.push(
      makeBlockArrowPoly(entCx, bayOuterYMin + T_out * 0.50, rimArrowLen, rimArrowHeadW, rimArrowShaftW, Math.PI * 0.5)
    );
  }

  // Central Star Sanctuary floor badge (omitted in captiveBall/2-sided modes, which use a carved Star Window roof)
  if (!captiveBall && !twoSided && graph.chamberCenter) {
    const sCham = Math.min(graph.chamberWidthMm, graph.chamberDepthMm);
    const rStarOuter = Math.max(1.8, sCham * 0.36);
    const rStarInner = rStarOuter * 0.43;
    const starPoly = makeStarPoly(graph.chamberCenter.x, graph.chamberCenter.y, rStarOuter, rStarInner, 5, Math.PI * 0.5);
    let starPaths = toClipperPaths([starPoly]);
    // Slightly round ultra-sharp 5-pt tips for clean 0.4 mm FDM nozzle printing
    if (rStarOuter > 3.2) {
      const eroded = clipperOffsetPaths(starPaths, -0.2, CL.JoinType.jtRound);
      if (eroded.length) {
        const rounded = clipperOffsetPaths(eroded, 0.2, CL.JoinType.jtRound);
        if (rounded.length) starPaths = rounded;
      }
    }
    rawMarkerPolys.push(...starPaths.map((cp) => cp.map((p) => ({ x: p.X / CLIPPER_SCALE, y: p.Y / CLIPPER_SCALE }))));
  }

  const basePathsWithBay = captiveBall
    ? clipperExecutePaths(CL.ClipType.ctUnion, basePaths, toClipperPaths([southTabPoly]))
    : basePaths;

  // Keep walls strictly within footprint (Side A includes Start Arrow Bay; Side B stays pure square!)
  wallPaths = clipperExecutePaths(CL.ClipType.ctIntersection, wallPaths, basePathsWithBay);
  if (twoSided) {
    wallPathsB = clipperExecutePaths(CL.ClipType.ctIntersection, wallPathsB, basePaths);
  }

  // Markers stay clear of walls on standard mazes; on captive-ball mazes the slim arrow sits on the South rim of the bay
  let markerPaths = [];
  if (rawMarkerPolys.length) {
    if (captiveBall) {
      markerPaths = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(rawMarkerPolys));
      markerPaths = clipperExecutePaths(CL.ClipType.ctIntersection, markerPaths, basePathsWithBay);
    } else {
      const wallKeepout = clipperOffsetPaths(wallPaths, 0.25, CL.JoinType.jtRound);
      markerPaths = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(rawMarkerPolys));
      markerPaths = clipperExecutePaths(CL.ClipType.ctDifference, markerPaths, wallKeepout);
      markerPaths = clipperExecutePaths(CL.ClipType.ctIntersection, markerPaths, basePaths);
    }
  }

  if (twoSided && ballMetrics) {
    const plateH = baseH;
    const midBot = wallH;
    const midTop = wallH + plateH;

    // Wall-aligned square transfer chutes eliminate mid-air curved-perimeter bowstringing on FDM bridges
    const halfHoleX = Math.max(1.5, (graph.channelW_x - 0.08) * 0.5);
    const halfHoleY = Math.max(1.5, (graph.channelW_y - 0.08) * 0.5);
    const portalHolePaths = toClipperPaths(
      (graph.portalCells || []).map((p) =>
        makeRectPoly(p.x - halfHoleX, p.y - halfHoleY, p.x + halfHoleX, p.y + halfHoleY)
      )
    );
    const middlePlatePaths = portalHolePaths.length
      ? clipperExecutePaths(CL.ClipType.ctDifference, basePathsWithBay, portalHolePaths)
      : basePathsWithBay;

    // Stepped floor divot inside Side A Start Arrow Pocket
    const baseGeos = [
      extrudePolyTreeToGeometry(clipperExecuteTree(CL.ClipType.ctUnion, middlePlatePaths), midBot, midTop - divotDepth),
      extrudePolyTreeToGeometry(
        clipperExecuteTree(CL.ClipType.ctUnion, clipperExecutePaths(CL.ClipType.ctDifference, middlePlatePaths, divotInnerPaths)),
        midTop - divotDepth - sink,
        midTop - divotDepth * 0.5
      ),
      extrudePolyTreeToGeometry(
        clipperExecuteTree(CL.ClipType.ctUnion, clipperExecutePaths(CL.ClipType.ctDifference, middlePlatePaths, divotOuterPaths)),
        midTop - divotDepth * 0.5 - sink,
        midTop
      )
    ];

    // Smooth support-free <=38-deg underside corbel supporting Side-A-only Start Arrow Bay (zero steps, minimal material)
    const southExt = graph.southTabProtrusionMm;
    if (southTabPoly && southExt > 0.1) {
      const bayHW = graph.southTabHalfWidthMm;
      const yNorth = -D * 0.5 + T_out * 0.65;
      const yTopSouth = -D * 0.5 - southExt;
      const yBotSouth = -D * 0.5;
      // 38-deg overhang from vertical (tan(38 deg) ≈ 0.78 => rise = 1.28 * run)
      const idealCorbelH = southExt / 0.78;
      const zCorbelBot = Math.max(0, Number((midBot - idealCorbelH).toFixed(3)));
      const corbelH = midBot - zCorbelBot;
      const sideTaper = Math.min(bayHW * 0.38, corbelH * 0.45);
      const footHW = Math.max(1.8, Number((bayHW - sideTaper).toFixed(3)));
      const rTop = Math.max(0.06, Math.min(3.4, bayHW * 0.45, (yNorth - yTopSouth) * 0.42));
      const rBot = Math.max(0.06, Math.min(0.30, footHW * 0.25, (yNorth - yBotSouth) * 0.35));
      const topCorbelPoly = makeSouthRoundedRectPoly(entCx - bayHW, yTopSouth, entCx + bayHW, yNorth, rTop, 6);
      const botCorbelPoly = makeSouthRoundedRectPoly(entCx - footHW, yBotSouth, entCx + footHW, yNorth, rBot, 6);
      const corbelGeo = buildSmoothCorbelGeometry(topCorbelPoly, botCorbelPoly, midBot + sink, zCorbelBot);
      if (corbelGeo) baseGeos.push(corbelGeo);
    }
    const baseGeo = concatNonIndexedGeometries(baseGeos);

    const markerGeo = markerPaths.length
      ? extrudePolyTreeToGeometry(
          clipperExecuteTree(CL.ClipType.ctUnion, markerPaths),
          totalH - sink,
          totalH + 0.65
        )
      : null;

    const corridorPathsA = clipperExecutePaths(CL.ClipType.ctDifference, playableAreaPaths, wallPaths);
    const corridorPathsB = clipperExecutePaths(CL.ClipType.ctDifference, playableAreaPathsB, wallPathsB);
    const starSpecB = {
      chamberCenter: graph.chamberCenter,
      chamberWidthMm: graph.chamberWidthMm,
      chamberDepthMm: graph.chamberDepthMm,
      chamberDoorPos: graph.chamberDoorPos
    };
    const slotPathsA = buildCenterlineSlotPaths(corridorPathsA, openEdgesA, ballMetrics, null);
    const slotPathsB = buildCenterlineSlotPaths(corridorPathsB, graph.openEdgesB, ballMetrics, starSpecB);

    const wallBGeo = buildCenterlineWallAndLipGeo({
      wallPaths: wallPathsB,
      corridorPaths: corridorPathsB,
      slotPaths: slotPathsB,
      baseTopZ: 0,
      wallH,
      ballMetrics,
      inverted: true
    });
    const wallAGeo = buildCenterlineWallAndLipGeo({
      wallPaths,
      corridorPaths: corridorPathsA,
      slotPaths: slotPathsA,
      baseTopZ: midTop,
      wallH,
      ballMetrics,
      inverted: false
    });

    const wallGeo = concatNonIndexedGeometries([wallBGeo, wallAGeo, qrSideFasciaGeo]);
    const ballGeo = buildCaptiveBallGeometry(graph.ballStartPos.x, graph.ballStartPos.y, midTop, ballMetrics);
    const qrGeo = qrSideInlayGeo;

    let triCount = 0;
    for (const g of [baseGeo, markerGeo, wallGeo, ballGeo, qrGeo]) {
      if (g) triCount += g.attributes.position.count / 3;
    }

    const solY_A = midTop + ballMetrics.lipStartOffsetMm * 0.55;
    const solY_B = midBot - ballMetrics.lipStartOffsetMm * 0.55;
    const solutionPoints3D = graph.solutionWaypointsMm.map(
      (p) => new THREE.Vector3(p.x, p.side === 'B' ? solY_B : solY_A, -p.y)
    );

    return {
      graph,
      baseGeo,
      markerGeo,
      wallGeo,
      ballGeo,
      qrGeo,
      qrMetrics,
      ballMetrics,
      solutionPoints3D,
      _auditGeometry: {
        playableA: playableAreaPaths,
        wallA: wallPaths,
        playableB: playableAreaPathsB,
        wallB: wallPathsB,
        openEdgesA
      },
      stats: {
        widthMm: graph.totalWidthMm,
        mazeSizeMm: S,
        depthMm: D,
        baseTopMm: midTop,
        midPlateBotMm: midBot,
        midPlateTopMm: midTop,
        markerTopMm: totalH + 0.65,
        wallTopMm: totalH,
        totalHeightMm: totalH,
        effectiveWallHeightMm: wallH,
        wallRaisedForBall: Boolean(wallH > rawWallH + 0.01),
        channelWidthMm: graph.channelWidthMm,
        captiveBall: true,
        twoSided: true,
        qrCode: Boolean(qrMetrics),
        portalCount: (graph.portalCells || []).length,
        solutionFlips: graph.solutionFlips || 0,
        solutionSteps: graph.solutionSteps,
        triangles: Math.round(triCount),
        colsOrRings: `${graph.cols}×${graph.rows}`,
        islandCount: extractIslandsFromPolyTree(clipperExecuteTree(CL.ClipType.ctUnion, middlePlatePaths)).length
      }
    };
  }

  // 1-sided base geometry (with optional bottom-face QR deboss and optional Start Arrow Pocket stepped divot)
  const baseGeos = [];
  if (qrBottomDarkPaths.length) {
    const botDebossed = clipperExecutePaths(CL.ClipType.ctDifference, basePaths, qrBottomDarkPaths);
    const l1 = extrudePolyTreeToGeometry(clipperExecuteTree(CL.ClipType.ctUnion, botDebossed), 0, qrBotDeboss);
    if (l1) baseGeos.push(l1);
    if (captiveBall && divotOuterPaths.length) {
      baseGeos.push(
        extrudePolyTreeToGeometry(clipperExecuteTree(CL.ClipType.ctUnion, basePaths), qrBotDeboss - sink, baseH - divotDepth),
        extrudePolyTreeToGeometry(
          clipperExecuteTree(CL.ClipType.ctUnion, clipperExecutePaths(CL.ClipType.ctDifference, basePaths, divotInnerPaths)),
          baseH - divotDepth - sink,
          baseH - divotDepth * 0.5
        ),
        extrudePolyTreeToGeometry(
          clipperExecuteTree(CL.ClipType.ctUnion, clipperExecutePaths(CL.ClipType.ctDifference, basePaths, divotOuterPaths)),
          baseH - divotDepth * 0.5 - sink,
          baseH
        )
      );
    } else {
      const l2 = extrudePolyTreeToGeometry(clipperExecuteTree(CL.ClipType.ctUnion, basePaths), qrBotDeboss - sink, baseH);
      if (l2) baseGeos.push(l2);
    }
  } else if (captiveBall && divotOuterPaths.length) {
    baseGeos.push(
      extrudePolyTreeToGeometry(clipperExecuteTree(CL.ClipType.ctUnion, basePaths), 0, baseH - divotDepth),
      extrudePolyTreeToGeometry(
        clipperExecuteTree(CL.ClipType.ctUnion, clipperExecutePaths(CL.ClipType.ctDifference, basePaths, divotInnerPaths)),
        baseH - divotDepth - sink,
        baseH - divotDepth * 0.5
      ),
      extrudePolyTreeToGeometry(
        clipperExecuteTree(CL.ClipType.ctUnion, clipperExecutePaths(CL.ClipType.ctDifference, basePaths, divotOuterPaths)),
        baseH - divotDepth * 0.5 - sink,
        baseH
      )
    );
  } else {
    const bGeo = extrudePolyTreeToGeometry(clipperExecuteTree(CL.ClipType.ctUnion, basePaths), 0, baseH);
    if (bGeo) baseGeos.push(bGeo);
  }
  const baseGeo = concatNonIndexedGeometries(baseGeos);

  const wallTree = wallPaths.length ? clipperExecuteTree(CL.ClipType.ctUnion, wallPaths) : null;
  const markerTree = markerPaths.length ? clipperExecuteTree(CL.ClipType.ctUnion, markerPaths) : null;

  const markerGeo = markerTree
    ? (captiveBall
        ? extrudePolyTreeToGeometry(markerTree, baseH + wallH - sink, baseH + wallH + 0.65)
        : extrudePolyTreeToGeometry(markerTree, Math.max(0.02, baseH - sink), baseH + markerRaise))
    : null;

  let wallGeo = null;
  let ballGeo = null;
  if (ballMetrics && wallTree) {
    const corridorPaths = clipperExecutePaths(CL.ClipType.ctDifference, playableAreaPaths, wallPaths);
    const starSpec = {
      chamberCenter: graph.chamberCenter,
      chamberWidthMm: graph.chamberWidthMm,
      chamberDepthMm: graph.chamberDepthMm,
      chamberDoorPos: graph.chamberDoorPos
    };
    const slotPaths = buildCenterlineSlotPaths(corridorPaths, openEdgesA, ballMetrics, starSpec);
    wallGeo = buildCenterlineWallAndLipGeo({
      wallPaths,
      corridorPaths,
      slotPaths,
      baseTopZ: baseH,
      wallH,
      ballMetrics,
      inverted: false
    });
    ballGeo = buildCaptiveBallGeometry(graph.ballStartPos.x, graph.ballStartPos.y, baseH, ballMetrics);
  } else if (wallTree) {
    wallGeo = extrudePolyTreeToGeometry(wallTree, Math.max(0.02, baseH - sink), baseH + wallH);
  }

  // Bottom-face QR inlay pad (flush-recessed inside base floor: z = 0.40..0.66 mm)
  const qrGeo = qrBottomDarkPaths.length
    ? extrudePolyTreeToGeometry(
        clipperExecuteTree(CL.ClipType.ctUnion, qrBottomDarkPaths),
        Math.max(0.04, qrBotDeboss - qrBotInlay),
        qrBotDeboss + sink
      )
    : null;

  let triCount = 0;
  for (const g of [baseGeo, markerGeo, wallGeo, ballGeo, qrGeo]) {
    if (g) triCount += g.attributes.position.count / 3;
  }

  const solY = ballMetrics ? baseH + ballMetrics.lipStartOffsetMm * 0.55 : baseH + wallH * 0.55;
  const solutionPoints3D = graph.solutionWaypointsMm.map(
    (p) => new THREE.Vector3(p.x, solY, -p.y)
  );

  return {
    graph,
    baseGeo,
    markerGeo,
    wallGeo,
    ballGeo,
    qrGeo,
    qrMetrics,
    ballMetrics,
    solutionPoints3D,
    _auditGeometry: {
      playableA: playableAreaPaths,
      wallA: wallPaths,
      openEdgesA
    },
    stats: {
      widthMm: graph.totalWidthMm,
      mazeSizeMm: S,
      depthMm: D,
      baseTopMm: baseH,
      markerTopMm: markerGeo ? (captiveBall ? baseH + wallH + 0.65 : baseH + markerRaise) : baseH,
      wallTopMm: baseH + wallH,
      totalHeightMm: baseH + wallH,
      effectiveWallHeightMm: wallH,
      wallRaisedForBall: Boolean(ballMetrics && wallH > rawWallH + 0.01),
      channelWidthMm: graph.channelWidthMm,
      captiveBall,
      qrCode: Boolean(qrMetrics),
      solutionSteps: graph.solutionSteps,
      triangles: Math.round(triCount),
      colsOrRings: `${graph.cols}×${graph.rows}`,
      islandCount: extractIslandsFromPolyTree(clipperExecuteTree(CL.ClipType.ctUnion, basePaths)).length
    }
  };
}

/* ============================================================================
 * Physical Corridor / Slot / Ball / Stylus Connectivity Audit (for QA suite)
 * ============================================================================ */

function countSolidIslands(paths, minAreaMm2 = 0.2) {
  const CL = window.ClipperLib;
  if (!CL || !paths || !paths.length) return 0;
  const tree = clipperExecuteTree(CL.ClipType.ctUnion, paths);
  let count = 0;
  function visit(node) {
    const contour = node.Contour();
    if (contour && contour.length >= 3) {
      const area = Math.abs(CL.Clipper.Area(contour)) / (CLIPPER_SCALE * CLIPPER_SCALE);
      if (area > minAreaMm2) count++;
    }
    const childs = node.Childs();
    for (let i = 0; i < childs.length; i++) {
      const nested = childs[i].Childs();
      for (let j = 0; j < nested.length; j++) visit(nested[j]);
    }
  }
  const top = tree.Childs();
  for (let i = 0; i < top.length; i++) visit(top[i]);
  return count;
}

function pointInClipperPolygon(px, py, contour) {
  let inside = false;
  for (let i = 0, j = contour.length - 1; i < contour.length; j = i++) {
    const xi = contour[i].X / CLIPPER_SCALE;
    const yi = contour[i].Y / CLIPPER_SCALE;
    const xj = contour[j].X / CLIPPER_SCALE;
    const yj = contour[j].Y / CLIPPER_SCALE;
    const intersect = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function extractLargeIslands(paths, minAreaMm2 = 0.2) {
  const CL = window.ClipperLib;
  if (!CL || !paths || !paths.length) return [];
  const tree = clipperExecuteTree(CL.ClipType.ctUnion, paths);
  const islands = [];
  function visit(node) {
    const contour = node.Contour();
    const childs = node.Childs();
    if (contour && contour.length >= 3) {
      const area = Math.abs(CL.Clipper.Area(contour)) / (CLIPPER_SCALE * CLIPPER_SCALE);
      if (area > minAreaMm2) {
        const holes = [];
        for (let i = 0; i < childs.length; i++) {
          const hc = childs[i].Contour();
          if (hc && hc.length >= 3) holes.push(hc);
        }
        islands.push({ outer: contour, holes });
      }
    }
    for (let i = 0; i < childs.length; i++) {
      const nested = childs[i].Childs();
      for (let j = 0; j < nested.length; j++) visit(nested[j]);
    }
  }
  const top = tree.Childs();
  for (let i = 0; i < top.length; i++) visit(top[i]);
  return islands;
}

function findIslandAtPoint(islands, x, y) {
  for (let i = 0; i < islands.length; i++) {
    const isl = islands[i];
    if (!pointInClipperPolygon(x, y, isl.outer)) continue;
    let inHole = false;
    for (let h = 0; h < isl.holes.length; h++) {
      if (pointInClipperPolygon(x, y, isl.holes[h])) { inHole = true; break; }
    }
    if (!inHole) return i;
  }
  return -1;
}

function countTwoLayerConnectedComponents(pathsA, pathsB, portalCells) {
  const islA = extractLargeIslands(pathsA);
  const islB = extractLargeIslands(pathsB);
  const nA = islA.length;
  const total = nA + islB.length;
  if (total === 0) return 0;

  const parent = new Int32Array(total);
  for (let i = 0; i < total; i++) parent[i] = i;
  const find = (x) => {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  for (let i = 0; i < portalCells.length; i++) {
    const p = portalCells[i];
    const ia = findIslandAtPoint(islA, p.x, p.y);
    const ib = findIslandAtPoint(islB, p.x, p.y);
    if (ia >= 0 && ib >= 0) union(ia, nA + ib);
  }

  const roots = new Set();
  for (let i = 0; i < total; i++) roots.add(find(i));
  return roots.size;
}

function totalPathsAreaMm2(paths) {
  const CL = window.ClipperLib;
  if (!CL || !paths || !paths.length) return 0;
  let total = 0;
  for (let i = 0; i < paths.length; i++) {
    total += CL.Clipper.Area(paths[i]) / (CLIPPER_SCALE * CLIPPER_SCALE);
  }
  return Math.abs(total);
}

export function auditMazeConnectivity(mazeModel, stylusModel, cfg = {}) {
  const CL = window.ClipperLib;
  if (!CL || !mazeModel || !mazeModel.graph) {
    return { corridorIslands: 0, slotIslands: null, ballPassableIslands: null, stylusPassableIslands: 0, ok: false };
  }
  const graph = mazeModel.graph;
  const T = graph.wallThicknessMm;
  const T_out = T + graph.outerWallExtraMm;
  const roundJoins = true;
  const twoSided = Boolean(graph.twoSided);
  const captiveBall = Boolean((cfg.captiveBall || twoSided) && mazeModel.ballMetrics);
  const auditGeo = mazeModel._auditGeometry || null;

  const isPocketConnected = (paths) => {
    const sp = graph.startPocket;
    if (!captiveBall || !sp) return true;
    const isls = extractLargeIslands(paths);
    const iPkt = findIslandAtPoint(isls, sp.cx, sp.cy);
    const iStart = findIslandAtPoint(isls, graph.ballStartPos.x, graph.ballStartPos.y);
    return iPkt >= 0 && iPkt === iStart;
  };

  if (twoSided) {
    let playableA;
    let playableB;
    let wallA;
    let wallB;
    let openEdgesA;
    if (auditGeo) {
      playableA = auditGeo.playableA;
      playableB = auditGeo.playableB;
      wallA = auditGeo.wallA;
      wallB = auditGeo.wallB;
      openEdgesA = auditGeo.openEdgesA;
    } else {
      const W = graph.widthMm;
      const D = graph.depthMm;
      playableA = toClipperPaths([makeRectPoly(-W * 0.5 + T_out, -D * 0.5 + T_out, W * 0.5 - T_out, D * 0.5 - T_out)]);
      playableB = playableA;
      wallA = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(graph.wallSegments.map((s) => makeThickSegmentPoly(s.x0, s.y0, s.x1, s.y1, s.thickness, roundJoins, 8))));
      wallB = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths((graph.wallSegmentsB || []).map((s) => makeThickSegmentPoly(s.x0, s.y0, s.x1, s.y1, s.thickness, roundJoins, 8))));
      openEdgesA = graph.openEdges;
      if (captiveBall && graph.startPocket) {
        const sp = graph.startPocket;
        const pocketPoly = toClipperPaths([makeRectPoly(sp.xMin, sp.yMin, sp.xMax, sp.yMax + 0.5)]);
        playableA = clipperExecutePaths(CL.ClipType.ctUnion, playableA, pocketPoly);
        wallA = clipperExecutePaths(CL.ClipType.ctDifference, wallA, pocketPoly);
        openEdgesA = [...graph.openEdges, { x0: graph.ballStartPos.x, y0: graph.ballStartPos.y, x1: sp.cx, y1: sp.cy }];
      }
    }

    const corrA = clipperExecutePaths(CL.ClipType.ctDifference, playableA, wallA);
    const corrB = clipperExecutePaths(CL.ClipType.ctDifference, playableB, wallB);
    const bm = mazeModel.ballMetrics;
    const starSpecB = {
      chamberCenter: graph.chamberCenter,
      chamberWidthMm: graph.chamberWidthMm,
      chamberDepthMm: graph.chamberDepthMm,
      chamberDoorPos: graph.chamberDoorPos
    };
    const slotA = buildCenterlineSlotPaths(corrA, openEdgesA, bm, null);
    const slotB = buildCenterlineSlotPaths(corrB, graph.openEdgesB, bm, starSpecB);
    const ballA = clipperOffsetPaths(corrA, -(bm.ballRadiusMm + 0.10), CL.JoinType.jtRound);
    const ballB = clipperOffsetPaths(corrB, -(bm.ballRadiusMm + 0.10), CL.JoinType.jtRound);
    const styR = stylusModel.metrics.tipDiameterMm * 0.5 + 0.08;
    const styA = clipperOffsetPaths(slotA, -styR, CL.JoinType.jtRound);
    const styB = clipperOffsetPaths(slotB, -styR, CL.JoinType.jtRound);
    const portals = graph.portalCells || [];

    const escapeRadius = bm.minBallHeightMm * 0.5 - 0.35;
    const escapeAreaA = totalPathsAreaMm2(clipperOffsetPaths(slotA, -escapeRadius, CL.JoinType.jtRound));
    const escapeAreaB = totalPathsAreaMm2(clipperOffsetPaths(slotB, -escapeRadius, CL.JoinType.jtRound));
    const ballTrappedEverywhereOk = escapeAreaA < 0.01 && escapeAreaB < 0.01;
    const pocketReachableOk =
      isPocketConnected(corrA) &&
      isPocketConnected(ballA) &&
      isPocketConnected(slotA) &&
      isPocketConnected(styA);

    const halfHoleX = Math.max(1.5, (graph.channelW_x - 0.08) * 0.5);
    const halfHoleY = Math.max(1.5, (graph.channelW_y - 0.08) * 0.5);
    const portalHolePaths = toClipperPaths(
      portals.map((p) =>
        makeRectPoly(p.x - halfHoleX, p.y - halfHoleY, p.x + halfHoleX, p.y + halfHoleY)
      )
    );
    const outsideA = totalPathsAreaMm2(clipperExecutePaths(CL.ClipType.ctDifference, portalHolePaths, corrA));
    const outsideB = totalPathsAreaMm2(clipperExecutePaths(CL.ClipType.ctDifference, portalHolePaths, corrB));
    const portalsInsideCorridorsOk =
      portals.length >= 1 &&
      outsideA < 0.05 &&
      outsideB < 0.05 &&
      bm.portalHoleDiameterMm >= bm.ballDiameterMm + 0.72;

    const corridorIslands = countTwoLayerConnectedComponents(corrA, corrB, portals);
    const slotIslands = countTwoLayerConnectedComponents(slotA, slotB, portals);
    const ballPassableIslands = countTwoLayerConnectedComponents(ballA, ballB, portals);
    const stylusPassableIslands = countTwoLayerConnectedComponents(styA, styB, portals);

    const ok =
      portalsInsideCorridorsOk &&
      ballTrappedEverywhereOk &&
      pocketReachableOk &&
      corridorIslands === 1 &&
      slotIslands === 1 &&
      ballPassableIslands === 1 &&
      stylusPassableIslands === 1;

    return {
      corridorIslands,
      slotIslands,
      ballPassableIslands,
      stylusPassableIslands,
      portalsInsideCorridorsOk,
      ballTrappedEverywhereOk,
      pocketReachableOk,
      ok
    };
  }

  let playablePaths;
  let wallPaths;
  let openEdgesAudit;
  if (auditGeo) {
    playablePaths = auditGeo.playableA;
    wallPaths = auditGeo.wallA;
    openEdgesAudit = auditGeo.openEdgesA;
  } else {
    const W = graph.widthMm;
    const D = graph.depthMm;
    playablePaths = toClipperPaths([makeRectPoly(-W * 0.5 + T_out, -D * 0.5 + T_out, W * 0.5 - T_out, D * 0.5 - T_out)]);
    const wallPolys = graph.wallSegments.map((seg) => makeThickSegmentPoly(seg.x0, seg.y0, seg.x1, seg.y1, seg.thickness, roundJoins, 8));
    wallPaths = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(wallPolys));
    openEdgesAudit = graph.openEdges;
    if (captiveBall && graph.startPocket) {
      const sp = graph.startPocket;
      const pocketPoly = toClipperPaths([makeRectPoly(sp.xMin, sp.yMin, sp.xMax, sp.yMax + 0.5)]);
      playablePaths = clipperExecutePaths(CL.ClipType.ctUnion, playablePaths, pocketPoly);
      wallPaths = clipperExecutePaths(CL.ClipType.ctDifference, wallPaths, pocketPoly);
      openEdgesAudit = [...graph.openEdges, { x0: graph.ballStartPos.x, y0: graph.ballStartPos.y, x1: sp.cx, y1: sp.cy }];
    }
  }

  const corridorPaths = clipperExecutePaths(CL.ClipType.ctDifference, playablePaths, wallPaths);
  const corridorIslands = countSolidIslands(corridorPaths);

  let slotIslands = null;
  let ballPassableIslands = null;
  let ballTrappedEverywhereOk = true;
  let pocketReachableOk = true;
  let stylusPassableIslands = 0;
  if (captiveBall) {
    const bm = mazeModel.ballMetrics;
    const starSpec = {
      chamberCenter: graph.chamberCenter,
      chamberWidthMm: graph.chamberWidthMm,
      chamberDepthMm: graph.chamberDepthMm,
      chamberDoorPos: graph.chamberDoorPos
    };
    const slotPaths = buildCenterlineSlotPaths(corridorPaths, openEdgesAudit, bm, starSpec);
    slotIslands = countSolidIslands(slotPaths);
    const escapeRadius = bm.minBallHeightMm * 0.5 - 0.35;
    ballTrappedEverywhereOk = totalPathsAreaMm2(clipperOffsetPaths(slotPaths, -escapeRadius, CL.JoinType.jtRound)) < 0.01;
    const ballPaths = clipperOffsetPaths(corridorPaths, -(bm.ballRadiusMm + 0.10), CL.JoinType.jtRound);
    ballPassableIslands = countSolidIslands(ballPaths);
    const stylusPaths = clipperOffsetPaths(slotPaths, -(stylusModel.metrics.tipDiameterMm * 0.5 + 0.08), CL.JoinType.jtRound);
    stylusPassableIslands = countSolidIslands(stylusPaths);
    pocketReachableOk =
      isPocketConnected(corridorPaths) &&
      isPocketConnected(ballPaths) &&
      isPocketConnected(slotPaths) &&
      isPocketConnected(stylusPaths);
  } else {
    stylusPassableIslands = countSolidIslands(
      clipperOffsetPaths(corridorPaths, -(stylusModel.metrics.tipDiameterMm * 0.5 + 0.08), CL.JoinType.jtRound)
    );
  }

  const ok =
    corridorIslands === 1 &&
    stylusPassableIslands === 1 &&
    pocketReachableOk &&
    (!captiveBall || (slotIslands === 1 && ballPassableIslands === 1 && ballTrappedEverywhereOk));

  return { corridorIslands, slotIslands, ballPassableIslands, stylusPassableIslands, ballTrappedEverywhereOk, pocketReachableOk, ok };
}

/* ============================================================================
 * Binary STL Exporter (Three.js Y-up -> Standard Slicer Z-up mm)
 * Supports BOTH indexed and non-indexed BufferGeometries.
 * ============================================================================ */

export function exportGeometriesToBinarySTL(geometries, headerText = 'Printable Mazes Studio Binary STL (Units: mm, Z-up)') {
  const prepared = [];
  let totalTris = 0;

  for (let idx = 0; idx < geometries.length; idx++) {
    const rawG = geometries[idx];
    if (!rawG || !rawG.attributes || !rawG.attributes.position) continue;
    const g = rawG.index ? rawG.toNonIndexed() : rawG;
    const triCount = Math.floor(g.attributes.position.count / 3);
    if (triCount > 0) {
      prepared.push({ geo: g, triCount, shouldDispose: Boolean(rawG.index) });
      totalTris += triCount;
    }
  }

  const buffer = new ArrayBuffer(84 + totalTris * 50);
  const view = new DataView(buffer);

  for (let i = 0; i < 80; i++) {
    view.setUint8(i, i < headerText.length ? headerText.charCodeAt(i) : 0);
  }
  view.setUint32(80, totalTris, true);

  let offset = 84;
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const normal = new THREE.Vector3();

  for (let p = 0; p < prepared.length; p++) {
    const { geo, shouldDispose } = prepared[p];
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count - 2; i += 3) {
      // Three.js (x, y, z) -> Slicer Z-up (x, -z, y) (right-handed rotation, det = +1)
      vA.set(pos.getX(i), -pos.getZ(i), pos.getY(i));
      vB.set(pos.getX(i + 1), -pos.getZ(i + 1), pos.getY(i + 1));
      vC.set(pos.getX(i + 2), -pos.getZ(i + 2), pos.getY(i + 2));

      ab.subVectors(vB, vA);
      ac.subVectors(vC, vA);
      normal.crossVectors(ab, ac);
      const len = normal.length();
      if (len > 1e-12) normal.divideScalar(len);
      else normal.set(0, 0, 1);

      view.setFloat32(offset, normal.x, true);
      view.setFloat32(offset + 4, normal.y, true);
      view.setFloat32(offset + 8, normal.z, true);

      view.setFloat32(offset + 12, vA.x, true);
      view.setFloat32(offset + 16, vA.y, true);
      view.setFloat32(offset + 20, vA.z, true);

      view.setFloat32(offset + 24, vB.x, true);
      view.setFloat32(offset + 28, vB.y, true);
      view.setFloat32(offset + 32, vB.z, true);

      view.setFloat32(offset + 36, vC.x, true);
      view.setFloat32(offset + 40, vC.y, true);
      view.setFloat32(offset + 44, vC.z, true);

      view.setUint16(offset + 48, 0, true);
      offset += 50;
    }
    if (shouldDispose) geo.dispose();
  }

  return buffer;
}

/* ============================================================================
 * Binary STL Manifold / Watertightness Validator
 * ============================================================================ */

export function validateBinarySTL(arrayBuffer) {
  if (!arrayBuffer || arrayBuffer.byteLength < 84) {
    return { ok: false, reason: 'Buffer too short', triCount: 0, openEdgeCount: -1, degenerateCount: -1, volumeMm3: 0, bbox: null };
  }

  const view = new DataView(arrayBuffer);
  const triCount = view.getUint32(80, true);
  if (arrayBuffer.byteLength !== 84 + triCount * 50 || triCount === 0) {
    return {
      ok: false,
      reason: `Byte length mismatch (expected ${84 + triCount * 50}, got ${arrayBuffer.byteLength})`,
      triCount,
      openEdgeCount: -1,
      degenerateCount: -1,
      volumeMm3: 0,
      bbox: null
    };
  }

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let signedVol6 = 0;
  let degenerateCount = 0;
  let nonFiniteCount = 0;

  const q = (v) => Math.round(v * 1000);
  const vKey = (x, y, z) => `${q(x)},${q(y)},${q(z)}`;
  const halfEdges = new Map();
  const addEdge = (a, b) => {
    const k = `${a}|${b}`;
    halfEdges.set(k, (halfEdges.get(k) || 0) + 1);
  };

  let offset = 84;
  for (let i = 0; i < triCount; i++) {
    const nx = view.getFloat32(offset, true);
    const ny = view.getFloat32(offset + 4, true);
    const nz = view.getFloat32(offset + 8, true);

    const ax = view.getFloat32(offset + 12, true);
    const ay = view.getFloat32(offset + 16, true);
    const az = view.getFloat32(offset + 20, true);

    const bx = view.getFloat32(offset + 24, true);
    const by = view.getFloat32(offset + 28, true);
    const bz = view.getFloat32(offset + 32, true);

    const cx = view.getFloat32(offset + 36, true);
    const cy = view.getFloat32(offset + 40, true);
    const cz = view.getFloat32(offset + 44, true);

    offset += 50;

    if (
      !Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz) ||
      !Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az) ||
      !Number.isFinite(bx) || !Number.isFinite(by) || !Number.isFinite(bz) ||
      !Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cz)
    ) {
      nonFiniteCount++;
      continue;
    }

    if (ax < minX) minX = ax; if (ax > maxX) maxX = ax;
    if (bx < minX) minX = bx; if (bx > maxX) maxX = bx;
    if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;

    if (ay < minY) minY = ay; if (ay > maxY) maxY = ay;
    if (by < minY) minY = by; if (by > maxY) maxY = by;
    if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;

    if (az < minZ) minZ = az; if (az > maxZ) maxZ = az;
    if (bz < minZ) minZ = bz; if (bz > maxZ) maxZ = bz;
    if (cz < minZ) minZ = cz; if (cz > maxZ) maxZ = cz;

    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const acx = cx - ax, acy = cy - ay, acz = cz - az;
    const crx = aby * acz - abz * acy;
    const cry = abz * acx - abx * acz;
    const crz = abx * acy - aby * acx;
    const area2 = Math.hypot(crx, cry, crz);
    if (area2 < 1e-8) {
      degenerateCount++;
    }

    // Signed volume contribution: dot(A, cross(B, C))
    const bcx = by * cz - bz * cy;
    const bcy = bz * cx - bx * cz;
    const bcz = bx * cy - by * cx;
    signedVol6 += ax * bcx + ay * bcy + az * bcz;

    const ka = vKey(ax, ay, az);
    const kb = vKey(bx, by, bz);
    const kc = vKey(cx, cy, cz);
    if (ka !== kb && kb !== kc && kc !== ka) {
      addEdge(ka, kb);
      addEdge(kb, kc);
      addEdge(kc, ka);
    }
  }

  let openEdgeCount = 0;
  for (const [key, count] of halfEdges.entries()) {
    const sep = key.indexOf('|');
    const a = key.slice(0, sep);
    const b = key.slice(sep + 1);
    const revCount = halfEdges.get(`${b}|${a}`) || 0;
    if (revCount !== count) {
      openEdgeCount += Math.abs(count - revCount);
    }
  }

  const volumeMm3 = Number((signedVol6 / 6).toFixed(2));
  const bbox = {
    minX: Number(minX.toFixed(3)),
    maxX: Number(maxX.toFixed(3)),
    minY: Number(minY.toFixed(3)),
    maxY: Number(maxY.toFixed(3)),
    minZ: Number(minZ.toFixed(3)),
    maxZ: Number(maxZ.toFixed(3))
  };

  const ok =
    nonFiniteCount === 0 &&
    degenerateCount === 0 &&
    openEdgeCount === 0 &&
    volumeMm3 > 0 &&
    Math.abs(bbox.minZ) < 0.01 &&
    bbox.maxZ > 0.5;

  return {
    ok,
    triCount,
    nonFiniteCount,
    degenerateCount,
    openEdgeCount,
    volumeMm3,
    bbox
  };
}
