// mazeGenerators.js
// Clipper2D boolean geometry pipeline, watertight 3D extrusion,
// binary Z-up STL export (handles indexed & non-indexed geometries),
// and binary STL manifold/watertightness validator.

import * as THREE from 'three';
import { generateRectMazeGraph, generatePolarMazeGraph } from './mazeAlgorithms.js?v=10';

const CLIPPER_SCALE = 1000; // 1 micron integer precision in ClipperLib
const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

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
  const targetSlot = Math.min(Wmin * 0.48, minBallHeightMm * 0.60, 4.6);
  const slotWidthMm = Number(clampNum(targetSlot, 2.0, Math.max(2.0, minBallHeightMm - 1.15)).toFixed(2));
  const maxSlotWidthMm = slotWidthMm;

  // 45-deg stepped expansion from narrow centerline slot to full corridor (covers diagonal corner span)
  const K = 7;
  const straightOverhangMm = Number(Math.max(0.65, (Wmax - slotWidthMm) * 0.5).toFixed(2));
  const diagOverhangMm = Number(Math.max(straightOverhangMm, Wmax * Math.SQRT1_2 - slotWidthMm * 0.5).toFixed(2));
  const step = diagOverhangMm / K;

  const lipClearanceMm = Math.max(0.35, zGap * 1.5);
  const yCenterOffset = zGap + 0.82 * R;
  const lipTopZOffsetMm = Number(
    (yCenterOffset + Math.SQRT2 * (R + lipClearanceMm) - slotWidthMm * 0.5 + step).toFixed(2)
  );
  const lipStartOffsetMm = Number(Math.max(0.45, lipTopZOffsetMm - diagOverhangMm).toFixed(2));
  // Thicker 1.10 mm top retaining rim (5-6 layers @ 0.2 mm) resists flexing open during play
  const lipTopRimMm = 1.10;
  const minWallHeightMm = Number((lipTopZOffsetMm + lipTopRimMm).toFixed(2));
  const effectiveWallHeightMm = Number(Math.max(Number(wallHeightMm) || 4.0, minWallHeightMm).toFixed(2));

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

function makeArcWallPolys(r, theta0, theta1, thickness, round = true) {
  const hw = thickness * 0.5;
  const rInner = Math.max(0.2, r - hw);
  const rOuter = r + hw;
  const span = Math.abs(theta1 - theta0);
  const steps = Math.max(4, Math.ceil(span / (Math.PI / 52)));
  const pts = [];

  for (let i = 0; i <= steps; i++) {
    const a = theta0 + ((theta1 - theta0) * i) / steps;
    pts.push({ x: rOuter * Math.cos(a), y: rOuter * Math.sin(a) });
  }
  for (let i = steps; i >= 0; i--) {
    const a = theta0 + ((theta1 - theta0) * i) / steps;
    pts.push({ x: rInner * Math.cos(a), y: rInner * Math.sin(a) });
  }

  const polys = [pts];
  if (round) {
    polys.push(makeCirclePoly(r * Math.cos(theta0), r * Math.sin(theta0), hw, 14));
    polys.push(makeCirclePoly(r * Math.cos(theta1), r * Math.sin(theta1), hw, 14));
  }
  return polys;
}

function makeWedgeCutoutPoly(theta, angularWidth, rInner, rOuter) {
  const a0 = theta - angularWidth * 0.5;
  const a1 = theta + angularWidth * 0.5;
  const steps = Math.max(4, Math.ceil(angularWidth / (Math.PI / 48)));
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push({ x: rOuter * Math.cos(a), y: rOuter * Math.sin(a) });
  }
  for (let i = steps; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push({ x: rInner * Math.cos(a), y: rInner * Math.sin(a) });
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

function makeRotatedRoundedTabPoly(rInner, rOuter, width, angleRad, cornerRadius) {
  const depth = rOuter - rInner;
  const rMid = (rInner + rOuter) * 0.5;
  const local = makeRoundedRectPoly(-depth * 0.5, -width * 0.5, depth * 0.5, width * 0.5, cornerRadius, 6);
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const cx = rMid * cos;
  const cy = rMid * sin;
  return local.map((p) => ({
    x: cx + p.x * cos - p.y * sin,
    y: cy + p.x * sin + p.y * cos
  }));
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

/* ============================================================================
 * Master Maze 3D Model Builder
 * ============================================================================ */

function computeHangingLoopSpec(graph, hangingLoop) {
  if (!hangingLoop || hangingLoop === 'none') return null;
  const outerR = 5.6;
  const holeR = 2.2;

  if (graph.shape === 'rect') {
    const W = graph.widthMm;
    const D = graph.depthMm;
    let cx = 0;
    let cy = D * 0.5 + 3.1;

    if (hangingLoop === 'top_left') {
      cx = -W * 0.5 + Math.max(11, outerR + 3.5);
      cy = D * 0.5 + 3.1;
    } else if (hangingLoop === 'top_center') {
      // Keep clear of centered north exit porch tab in outer_exit mode
      if (graph.exitDoorway && graph.entrancePos !== 'corners') {
        const halfTab = Math.max(2.9, Math.min(5.25, (graph.exitDoorway.w + 2.8) * 0.5));
        cx = Math.max(-W * 0.5 + outerR + 1.5, graph.exitDoorway.cx - (halfTab + outerR + 3.2));
      } else {
        cx = 0;
      }
      cy = D * 0.5 + 3.1;
    } else if (hangingLoop === 'bottom_left') {
      if (graph.entrancePos === 'corners') {
        const halfTab = Math.max(2.9, Math.min(5.25, (graph.entranceDoorway.w + 2.8) * 0.5));
        cx = Math.min(W * 0.5 - outerR - 1.5, graph.entranceDoorway.cx + halfTab + outerR + 3.2);
      } else {
        cx = -W * 0.5 + Math.max(11, outerR + 3.5);
      }
      cy = -D * 0.5 - 3.1;
    } else {
      return null;
    }

    return { cx, cy, outerR, holeR };
  }

  // Polar hanging loop (offset by exact arc distance when outer_exit has a north exit tab)
  const R = graph.outerRadiusMm + 3.1;
  let angle = Math.PI * 0.5;
  if (hangingLoop === 'top_left') {
    angle = Math.PI * 0.75;
  } else if (hangingLoop === 'top_center') {
    if (graph.exitDoorway) {
      const minArcSep = 12.5;
      angle = graph.exitDoorway.theta + minArcSep / Math.max(20, graph.outerRadiusMm);
    } else {
      angle = Math.PI * 0.5;
    }
  } else if (hangingLoop === 'bottom_left') {
    angle = Math.PI * 1.25;
  } else {
    return null;
  }
  return { cx: R * Math.cos(angle), cy: R * Math.sin(angle), outerR, holeR };
}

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

function buildCenterlineWallAndLipGeo({ wallPaths, corridorPaths, slotPaths, baseTopZ, wallH, ballMetrics, inverted = false }) {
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
      const tierTreeK = clipperExecuteTree(CL.ClipType.ctUnion, tierPathsK);
      const zBot = baseTopZ + zLipStart + step * (k - 1) - zOverlap;
      const zTop = k < K ? (baseTopZ + zLipStart + step * k) : (baseTopZ + wallH);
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

  const shape = cfg.shape === 'polar' ? 'polar' : 'rect';
  const roundJoins = cfg.wallJoin !== 'square';
  // Captive ball & 2-sided modes are restricted strictly to Rectangular/Square mazes
  const twoSided = shape === 'rect' && Boolean(cfg.twoSided);
  const captiveBall = shape === 'rect' && Boolean(cfg.captiveBall || twoSided);
  const portalCount = Math.min(6, Math.max(1, Math.round(Number(cfg.portalCount) || 1)));

  const graph = shape === 'polar'
    ? generatePolarMazeGraph({
        rings: cfg.complexity,
        diameterMm: cfg.widthMm,
        wallThicknessMm: cfg.wallThicknessMm,
        outerWallExtraMm: cfg.outerWallExtraMm,
        goalMode: cfg.goalMode,
        algorithm: cfg.algorithm,
        braidPct: cfg.braidPct,
        seed: cfg.seed,
        captiveBall,
        twoSided,
        portalCount,
        wallJoin: cfg.wallJoin
      })
    : generateRectMazeGraph({
        cols: cfg.complexity,
        rows: null,
        widthMm: cfg.widthMm,
        depthMm: cfg.depthMm,
        wallThicknessMm: cfg.wallThicknessMm,
        outerWallExtraMm: cfg.outerWallExtraMm,
        goalMode: cfg.goalMode,
        entrancePos: cfg.entrancePos,
        algorithm: cfg.algorithm,
        braidPct: cfg.braidPct,
        seed: cfg.seed,
        captiveBall,
        twoSided,
        portalCount,
        wallJoin: cfg.wallJoin
      });

  const T = graph.wallThicknessMm;
  const T_out = T + graph.outerWallExtraMm;

  let basePaths = [];
  let wallPaths = [];
  let wallPathsB = [];
  let playableAreaPaths = [];
  let playableAreaPathsB = [];
  let chamberMaskPaths = [];
  let southTabPoly = null;
  let northTabPoly = null;
  let bottomExitArrowPoly = null;
  const rawMarkerPolys = [];
  const earTabPolys = [];

  if (shape === 'rect') {
    const W = graph.widthMm;
    const D = graph.depthMm;
    // Keep outer corner fillet strictly < T_out so outer tangent vertices never share Y with innerPoly (avoids earcut collinear hole-bridge T-junctions)
    const rCorner = Math.min(3.5, Math.max(0.6, T_out * 0.75));
    const outerPoly = makeRoundedRectPoly(-W * 0.5, -D * 0.5, W * 0.5, D * 0.5, rCorner, 6);
    const innerPoly = makeRectPoly(-W * 0.5 + T_out, -D * 0.5 + T_out, W * 0.5 - T_out, D * 0.5 - T_out);

    basePaths = toClipperPaths([outerPoly]);

    // Outer perimeter wall frame minus entrance/exit doorway cutouts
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
    if (graph.exitDoorway) {
      doorCutouts.push(
        makeRectPoly(
          graph.exitDoorway.x,
          graph.exitDoorway.y,
          graph.exitDoorway.x + graph.exitDoorway.w,
          graph.exitDoorway.y + graph.exitDoorway.h
        )
      );
    }

    const wallPolys = [];
    for (let i = 0; i < graph.wallSegments.length; i++) {
      const seg = graph.wallSegments[i];
      wallPolys.push(makeThickSegmentPoly(seg.x0, seg.y0, seg.x1, seg.y1, seg.thickness, roundJoins, 8));
    }

    const interiorWalls = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(wallPolys));
    const combinedWalls = clipperExecutePaths(CL.ClipType.ctUnion, outerFrame, interiorWalls);
    // Captive ball: keep the outer perimeter closed so the ball can never roll out of the maze
    wallPaths = captiveBall
      ? combinedWalls
      : clipperExecutePaths(CL.ClipType.ctDifference, combinedWalls, toClipperPaths(doorCutouts));

    playableAreaPaths = toClipperPaths([innerPoly]);
    playableAreaPathsB = playableAreaPaths;
    if (twoSided && graph.wallSegmentsB) {
      const wallPolysB = graph.wallSegmentsB.map((seg) =>
        makeThickSegmentPoly(seg.x0, seg.y0, seg.x1, seg.y1, seg.thickness, roundJoins, 8)
      );
      const interiorWallsB = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(wallPolysB));
      wallPathsB = clipperExecutePaths(CL.ClipType.ctUnion, outerFrame, interiorWallsB);
      if (graph.goalMode === 'center_star' && graph.chamberBounds) {
        const cb = graph.chamberBounds;
        chamberMaskPaths = toClipperPaths([makeRectPoly(cb.xMin, cb.yMin, cb.xMax, cb.yMax)]);
      }
    }

    // Centered external Entrance threshold porch tab & directional block arrow aligned dead-center with the entrance opening
    const entDoorW = graph.entranceDoorway.w;
    const entCx = graph.entranceDoorway.cx;
    const entTabW = Math.max(5.8, Math.min(10.5, entDoorW + Math.min(T_out * 1.6, 2.8)));
    const entTabDepth = Math.max(5.4, Math.min(6.8, entTabW * 0.72));
    const entTabX0 = Math.max(-W * 0.5, entCx - entTabW * 0.5);
    const entTabX1 = Math.min(W * 0.5, entCx + entTabW * 0.5);
    southTabPoly = makeRoundedRectPoly(entTabX0, -D * 0.5 - entTabDepth, entTabX1, -D * 0.5 + T_out + 0.6, Math.min(2.6, entTabW * 0.35), 6);
    earTabPolys.push(southTabPoly);
    const entArrowLen = Math.min(entTabDepth - 1.5, 4.3);
    const entArrowHeadW = Math.max(2.5, Math.min(entTabW - 1.8, entDoorW * 0.80, 4.4));
    const entArrowShaftW = Math.max(1.15, entArrowHeadW * 0.44);
    rawMarkerPolys.push(
      makeBlockArrowPoly(entCx, -D * 0.5 - entTabDepth * 0.52, entArrowLen, entArrowHeadW, entArrowShaftW, Math.PI * 0.5)
    );

    // Centered external Exit threshold porch tab & outward directional arrow aligned dead-center with the exit opening
    if (graph.exitDoorway) {
      const extDoorW = graph.exitDoorway.w;
      const extCx = graph.exitDoorway.cx;
      const extTabW = Math.max(5.8, Math.min(10.5, extDoorW + Math.min(T_out * 1.6, 2.8)));
      const extTabDepth = Math.max(5.4, Math.min(6.8, extTabW * 0.72));
      const extTabX0 = Math.max(-W * 0.5, extCx - extTabW * 0.5);
      const extTabX1 = Math.min(W * 0.5, extCx + extTabW * 0.5);
      northTabPoly = makeRoundedRectPoly(extTabX0, D * 0.5 - T_out - 0.6, extTabX1, D * 0.5 + extTabDepth, Math.min(2.6, extTabW * 0.35), 6);
      earTabPolys.push(northTabPoly);
      const extArrowLen = Math.min(extTabDepth - 1.5, 4.3);
      const extArrowHeadW = Math.max(2.5, Math.min(extTabW - 1.8, extDoorW * 0.80, 4.4));
      const extArrowShaftW = Math.max(1.15, extArrowHeadW * 0.44);
      const extArrow = makeBlockArrowPoly(extCx, D * 0.5 + extTabDepth * 0.52, extArrowLen, extArrowHeadW, extArrowShaftW, Math.PI * 0.5);
      if (twoSided) bottomExitArrowPoly = extArrow;
      else rawMarkerPolys.push(extArrow);
    }
  } else {
    // Polar / Circular maze
    const R_out = graph.outerRadiusMm;
    const R_in = graph.innerRadiusMm;
    const outerPoly = makeCirclePoly(0, 0, R_out, 112);
    const innerPoly = makeCirclePoly(0, 0, R_in, 112);

    basePaths = toClipperPaths([outerPoly]);

    const outerFrame = clipperExecutePaths(
      CL.ClipType.ctDifference,
      toClipperPaths([outerPoly]),
      toClipperPaths([innerPoly])
    );

    const doorCutouts = [
      makeWedgeCutoutPoly(
        graph.entranceDoorway.theta,
        graph.entranceDoorway.angularWidth,
        graph.entranceDoorway.rInner,
        graph.entranceDoorway.rOuter
      )
    ];
    if (graph.exitDoorway) {
      doorCutouts.push(
        makeWedgeCutoutPoly(
          graph.exitDoorway.theta,
          graph.exitDoorway.angularWidth,
          graph.exitDoorway.rInner,
          graph.exitDoorway.rOuter
        )
      );
    }

    const wallPolys = [];
    for (let i = 0; i < graph.arcWalls.length; i++) {
      const a = graph.arcWalls[i];
      wallPolys.push(...makeArcWallPolys(a.r, a.theta0, a.theta1, a.thickness, roundJoins));
    }
    for (let i = 0; i < graph.spokeWalls.length; i++) {
      const s = graph.spokeWalls[i];
      wallPolys.push(
        makeThickSegmentPoly(
          s.r0 * Math.cos(s.theta),
          s.r0 * Math.sin(s.theta),
          s.r1 * Math.cos(s.theta),
          s.r1 * Math.sin(s.theta),
          s.thickness,
          roundJoins,
          8
        )
      );
    }

    const interiorWalls = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(wallPolys));
    let combinedWalls = clipperExecutePaths(CL.ClipType.ctUnion, outerFrame, interiorWalls);
    const hubCirclePaths = toClipperPaths([makeCirclePoly(0, 0, graph.hubRadiusMm + T * 0.5, 64)]);
    // Polar outer_exit + captiveBall (or Side A of 2-sided): fill non-goal hub solid!
    const excludedHubPaths = (twoSided ? graph.hubExcludedA : (captiveBall && graph.hubExcludedFromBall))
      ? hubCirclePaths
      : null;
    if (excludedHubPaths) {
      combinedWalls = clipperExecutePaths(CL.ClipType.ctUnion, combinedWalls, excludedHubPaths);
    }
    wallPaths = captiveBall
      ? combinedWalls
      : clipperExecutePaths(CL.ClipType.ctDifference, combinedWalls, toClipperPaths(doorCutouts));

    playableAreaPaths = toClipperPaths([innerPoly]);
    if (excludedHubPaths) {
      playableAreaPaths = clipperExecutePaths(
        CL.ClipType.ctDifference,
        playableAreaPaths,
        excludedHubPaths
      );
    }

    if (twoSided && graph.arcWallsB && graph.spokeWallsB) {
      const wallPolysB = [];
      for (let i = 0; i < graph.arcWallsB.length; i++) {
        const a = graph.arcWallsB[i];
        wallPolysB.push(...makeArcWallPolys(a.r, a.theta0, a.theta1, a.thickness, roundJoins));
      }
      for (let i = 0; i < graph.spokeWallsB.length; i++) {
        const s = graph.spokeWallsB[i];
        wallPolysB.push(
          makeThickSegmentPoly(
            s.r0 * Math.cos(s.theta),
            s.r0 * Math.sin(s.theta),
            s.r1 * Math.cos(s.theta),
            s.r1 * Math.sin(s.theta),
            s.thickness,
            roundJoins,
            8
          )
        );
      }
      const interiorWallsB = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(wallPolysB));
      wallPathsB = clipperExecutePaths(CL.ClipType.ctUnion, outerFrame, interiorWallsB);
      playableAreaPathsB = toClipperPaths([innerPoly]);
      if (graph.hubExcludedB) {
        wallPathsB = clipperExecutePaths(CL.ClipType.ctUnion, wallPathsB, hubCirclePaths);
        playableAreaPathsB = clipperExecutePaths(CL.ClipType.ctDifference, playableAreaPathsB, hubCirclePaths);
      } else if (graph.goalMode === 'center_star') {
        chamberMaskPaths = hubCirclePaths;
      }
    }

    // Centered external Entrance porch tab & radially inward block arrow aligned dead-center with the polar entrance opening
    const entDoorW = graph.entranceDoorway.widthMm;
    const entAng = graph.entranceDoorway.theta;
    const pTabW = Math.max(5.8, Math.min(10.5, entDoorW + Math.min(T_out * 1.6, 2.8)));
    const pTabDepth = Math.max(5.4, Math.min(6.8, pTabW * 0.72));
    southTabPoly = makeRotatedRoundedTabPoly(R_in - 0.6, R_out + pTabDepth, pTabW, entAng, Math.min(2.6, pTabW * 0.35));
    earTabPolys.push(southTabPoly);
    const pArrowLen = Math.min(pTabDepth - 1.5, 4.3);
    const pArrowHeadW = Math.max(2.5, Math.min(pTabW - 1.8, entDoorW * 0.80, 4.4));
    const pArrowShaftW = Math.max(1.15, pArrowHeadW * 0.44);
    const entMarkR = R_out + pTabDepth * 0.52;
    rawMarkerPolys.push(
      makeBlockArrowPoly(entMarkR * Math.cos(entAng), entMarkR * Math.sin(entAng), pArrowLen, pArrowHeadW, pArrowShaftW, entAng + Math.PI)
    );

    if (graph.exitDoorway) {
      const extAng = graph.exitDoorway.theta;
      northTabPoly = makeRotatedRoundedTabPoly(R_in - 0.6, R_out + pTabDepth, pTabW, extAng, Math.min(2.6, pTabW * 0.35));
      earTabPolys.push(northTabPoly);
      const extMarkR = R_out + pTabDepth * 0.52;
      const extArrow = makeBlockArrowPoly(extMarkR * Math.cos(extAng), extMarkR * Math.sin(extAng), pArrowLen, pArrowHeadW, pArrowShaftW, extAng);
      if (twoSided) bottomExitArrowPoly = extArrow;
      else rawMarkerPolys.push(extArrow);
    }
  }

  // Merge flanking ear tabs cleanly into basePaths (keeping walls clear!)
  if (earTabPolys.length) {
    basePaths = clipperExecutePaths(CL.ClipType.ctUnion, basePaths, toClipperPaths(earTabPolys));
  }

  // Central Star Sanctuary floor badge (omitted in captiveBall/2-sided modes, which use a carved Star Window roof)
  if (!captiveBall && !twoSided && graph.goalMode === 'center_star' && graph.chamberCenter) {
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

  // Optional Hanging / Tether Eyelet
  const loopSpec = computeHangingLoopSpec(graph, cfg.hangingLoop);
  let loopRingPaths = [];
  if (loopSpec) {
    const loopOuter = toClipperPaths([makeCirclePoly(loopSpec.cx, loopSpec.cy, loopSpec.outerR, 40)]);
    const loopHole = toClipperPaths([makeCirclePoly(loopSpec.cx, loopSpec.cy, loopSpec.holeR, 32)]);
    const loopRing = clipperExecutePaths(CL.ClipType.ctDifference, loopOuter, loopHole);
    loopRingPaths = loopRing;

    basePaths = clipperExecutePaths(CL.ClipType.ctUnion, basePaths, loopOuter);
    basePaths = clipperExecutePaths(CL.ClipType.ctDifference, basePaths, loopHole);

    wallPaths = clipperExecutePaths(CL.ClipType.ctUnion, wallPaths, loopRing);
    wallPaths = clipperExecutePaths(CL.ClipType.ctDifference, wallPaths, loopHole);
    if (twoSided) {
      wallPathsB = clipperExecutePaths(CL.ClipType.ctUnion, wallPathsB, loopRing);
      wallPathsB = clipperExecutePaths(CL.ClipType.ctDifference, wallPathsB, loopHole);
    }
  }

  // Keep walls strictly within basePaths footprint
  wallPaths = clipperExecutePaths(CL.ClipType.ctIntersection, wallPaths, basePaths);
  if (twoSided) {
    wallPathsB = clipperExecutePaths(CL.ClipType.ctIntersection, wallPathsB, basePaths);
  }

  // Markers stay strictly clear of walls (0.25mm clearance) and inside basePaths
  let markerPaths = [];
  if (rawMarkerPolys.length) {
    const wallKeepout = clipperOffsetPaths(wallPaths, 0.25, CL.JoinType.jtRound);
    markerPaths = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(rawMarkerPolys));
    markerPaths = clipperExecutePaths(CL.ClipType.ctDifference, markerPaths, wallKeepout);
    markerPaths = clipperExecutePaths(CL.ClipType.ctIntersection, markerPaths, basePaths);
  }

  // Extrude watertight 3D geometries (0.06mm sink eliminates coplanar Z-fighting & guarantees solid slicing)
  const baseH = Math.max(twoSided ? 1.2 : 1.0, Number(cfg.baseHeightMm) || 2.0);
  const rawWallH = Math.max(1.5, Number(cfg.wallHeightMm) || 4.0);
  const maxChannelMm = shape === 'polar'
    ? Math.max(graph.channelWidthMm, graph.channelW_r)
    : Math.max(graph.channelWidthMm, graph.channelW_x, graph.channelW_y);
  const ballMetrics = captiveBall
    ? computeCaptiveBallMetrics(graph.channelWidthMm, maxChannelMm, rawWallH, { ...cfg, twoSided })
    : null;
  const wallH = ballMetrics ? ballMetrics.effectiveWallHeightMm : rawWallH;
  const markerRaise = Math.min(
    Math.max(0.4, Number(cfg.markerRaiseMm) || 1.2),
    Math.max(0.4, wallH - 0.35)
  );
  const sink = 0.06;

  if (twoSided && ballMetrics) {
    const plateH = baseH;
    const midBot = wallH;
    const midTop = wallH + plateH;
    const totalH = 2 * wallH + plateH;
    const K = 5;
    const step = ballMetrics.lipOverhangMm / K;
    const zOverlap = 0.03;

    // Wall-aligned square transfer chutes eliminate mid-air curved-perimeter bowstringing on FDM bridges
    const halfHoleX = Math.max(1.5, (graph.channelW_x - 0.08) * 0.5);
    const halfHoleY = Math.max(1.5, (graph.channelW_y - 0.08) * 0.5);
    const portalHolePaths = toClipperPaths(
      (graph.portalCells || []).map((p) =>
        makeRectPoly(p.x - halfHoleX, p.y - halfHoleY, p.x + halfHoleX, p.y + halfHoleY)
      )
    );
    const middlePlatePaths = portalHolePaths.length
      ? clipperExecutePaths(CL.ClipType.ctDifference, basePaths, portalHolePaths)
      : basePaths;

    const baseGeos = [extrudePolyTreeToGeometry(clipperExecuteTree(CL.ClipType.ctUnion, middlePlatePaths), midBot, midTop)];
    if (southTabPoly) {
      baseGeos.push(
        extrudePolyTreeToGeometry(
          clipperExecuteTree(CL.ClipType.ctUnion, toClipperPaths([southTabPoly])),
          0,
          midBot + sink
        )
      );
    }
    let bottomArrowMarkerPaths = [];
    if (northTabPoly) {
      const nTabPaths = toClipperPaths([northTabPoly]);
      if (bottomExitArrowPoly) {
        bottomArrowMarkerPaths = toClipperPaths([bottomExitArrowPoly]);
        const debossedBot = clipperExecutePaths(CL.ClipType.ctDifference, nTabPaths, bottomArrowMarkerPaths);
        baseGeos.push(extrudePolyTreeToGeometry(clipperExecuteTree(CL.ClipType.ctUnion, debossedBot), 0, 0.84));
        baseGeos.push(extrudePolyTreeToGeometry(clipperExecuteTree(CL.ClipType.ctUnion, nTabPaths), 0.80, midBot + sink));
      } else {
        baseGeos.push(extrudePolyTreeToGeometry(clipperExecuteTree(CL.ClipType.ctUnion, nTabPaths), 0, midBot + sink));
      }
    }
    const baseGeo = concatNonIndexedGeometries(baseGeos);

    const markerGeos = [];
    if (markerPaths.length) {
      const mTopGeo = extrudePolyTreeToGeometry(
        clipperExecuteTree(CL.ClipType.ctUnion, markerPaths),
        midTop - sink,
        midTop + markerRaise
      );
      if (mTopGeo) markerGeos.push(mTopGeo);
    }
    if (bottomArrowMarkerPaths.length) {
      const mBotGeo = extrudePolyTreeToGeometry(
        clipperExecuteTree(CL.ClipType.ctUnion, bottomArrowMarkerPaths),
        0.80 - sink,
        1.30
      );
      if (mBotGeo) markerGeos.push(mBotGeo);
    }
    const markerGeo = concatNonIndexedGeometries(markerGeos);

    const corridorPathsA = clipperExecutePaths(CL.ClipType.ctDifference, playableAreaPaths, wallPaths);
    const corridorPathsB = clipperExecutePaths(CL.ClipType.ctDifference, playableAreaPathsB, wallPathsB);
    const starSpecB = graph.goalMode === 'center_star'
      ? {
          chamberCenter: graph.chamberCenter,
          chamberWidthMm: graph.chamberWidthMm,
          chamberDepthMm: graph.chamberDepthMm,
          chamberDoorPos: graph.chamberDoorPos
        }
      : null;
    const slotPathsA = buildCenterlineSlotPaths(corridorPathsA, graph.openEdges, ballMetrics, null);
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

    const wallGeo = concatNonIndexedGeometries([wallBGeo, wallAGeo]);
    const ballGeo = buildCaptiveBallGeometry(graph.ballStartPos.x, graph.ballStartPos.y, midTop, ballMetrics);

    let triCount = 0;
    for (const g of [baseGeo, markerGeo, wallGeo, ballGeo]) {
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
      ballMetrics,
      solutionPoints3D,
      stats: {
        widthMm: graph.widthMm,
        depthMm: graph.depthMm,
        baseTopMm: midTop,
        midPlateBotMm: midBot,
        midPlateTopMm: midTop,
        markerTopMm: midTop + markerRaise,
        wallTopMm: totalH,
        totalHeightMm: totalH,
        effectiveWallHeightMm: wallH,
        wallRaisedForBall: Boolean(wallH > rawWallH + 0.01),
        channelWidthMm: graph.channelWidthMm,
        captiveBall: true,
        twoSided: true,
        portalCount: (graph.portalCells || []).length,
        solutionFlips: graph.solutionFlips || 0,
        solutionSteps: graph.solutionSteps,
        triangles: Math.round(triCount),
        colsOrRings: shape === 'polar' ? `${graph.rings} rings` : `${graph.cols}×${graph.rows}`,
        islandCount: extractIslandsFromPolyTree(clipperExecuteTree(CL.ClipType.ctUnion, middlePlatePaths)).length
      }
    };
  }

  const baseTree = clipperExecuteTree(CL.ClipType.ctUnion, basePaths);
  const wallTree = wallPaths.length ? clipperExecuteTree(CL.ClipType.ctUnion, wallPaths) : null;
  const markerTree = markerPaths.length ? clipperExecuteTree(CL.ClipType.ctUnion, markerPaths) : null;

  const baseGeo = extrudePolyTreeToGeometry(baseTree, 0, baseH);
  const markerGeo = markerTree
    ? extrudePolyTreeToGeometry(markerTree, Math.max(0.02, baseH - sink), baseH + markerRaise)
    : null;

  let wallGeo = null;
  let ballGeo = null;
  if (ballMetrics && wallTree) {
    const corridorPaths = clipperExecutePaths(CL.ClipType.ctDifference, playableAreaPaths, wallPaths);
    const starSpec = graph.goalMode === 'center_star'
      ? {
          chamberCenter: graph.chamberCenter,
          chamberWidthMm: graph.chamberWidthMm,
          chamberDepthMm: graph.chamberDepthMm,
          chamberDoorPos: graph.chamberDoorPos
        }
      : null;
    const slotPaths = buildCenterlineSlotPaths(corridorPaths, graph.openEdges, ballMetrics, starSpec);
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
  } else {
    wallGeo = wallTree
      ? extrudePolyTreeToGeometry(wallTree, Math.max(0.02, baseH - sink), baseH + wallH)
      : null;
  }

  let triCount = 0;
  for (const g of [baseGeo, markerGeo, wallGeo, ballGeo]) {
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
    ballMetrics,
    solutionPoints3D,
    stats: {
      widthMm: graph.widthMm,
      depthMm: graph.depthMm,
      baseTopMm: baseH,
      markerTopMm: markerGeo ? baseH + markerRaise : baseH,
      wallTopMm: baseH + wallH,
      totalHeightMm: baseH + wallH,
      effectiveWallHeightMm: wallH,
      wallRaisedForBall: Boolean(ballMetrics && wallH > rawWallH + 0.01),
      channelWidthMm: graph.channelWidthMm,
      captiveBall,
      solutionSteps: graph.solutionSteps,
      triangles: Math.round(triCount),
      colsOrRings: shape === 'polar' ? `${graph.rings} rings` : `${graph.cols}×${graph.rows}`,
      islandCount: extractIslandsFromPolyTree(baseTree).length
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
  const roundJoins = cfg.wallJoin !== 'square';
  const twoSided = Boolean(graph.twoSided);
  const captiveBall = Boolean((cfg.captiveBall || twoSided) && mazeModel.ballMetrics);

  if (twoSided) {
    let playableA = [];
    let playableB = [];
    let wallA = [];
    let wallB = [];
    let chamberMaskPaths = [];

    if (graph.shape === 'rect') {
      const W = graph.widthMm;
      const D = graph.depthMm;
      playableA = toClipperPaths([makeRectPoly(-W * 0.5 + T_out, -D * 0.5 + T_out, W * 0.5 - T_out, D * 0.5 - T_out)]);
      playableB = playableA;
      wallA = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(graph.wallSegments.map((s) => makeThickSegmentPoly(s.x0, s.y0, s.x1, s.y1, s.thickness, roundJoins, 8))));
      wallB = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths((graph.wallSegmentsB || []).map((s) => makeThickSegmentPoly(s.x0, s.y0, s.x1, s.y1, s.thickness, roundJoins, 8))));
      if (graph.goalMode === 'center_star' && graph.chamberBounds) {
        const cb = graph.chamberBounds;
        chamberMaskPaths = toClipperPaths([makeRectPoly(cb.xMin, cb.yMin, cb.xMax, cb.yMax)]);
      }
    } else {
      const basePlay = toClipperPaths([makeCirclePoly(0, 0, graph.innerRadiusMm, 112)]);
      const hubCircle = toClipperPaths([makeCirclePoly(0, 0, graph.hubRadiusMm + T * 0.5, 64)]);
      const toPolarWallPaths = (arcs, spokes) => {
        const polys = [];
        for (const a of arcs || []) polys.push(...makeArcWallPolys(a.r, a.theta0, a.theta1, a.thickness, roundJoins));
        for (const s of spokes || []) polys.push(makeThickSegmentPoly(s.r0 * Math.cos(s.theta), s.r0 * Math.sin(s.theta), s.r1 * Math.cos(s.theta), s.r1 * Math.sin(s.theta), s.thickness, roundJoins, 8));
        return clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(polys));
      };
      wallA = toPolarWallPaths(graph.arcWalls, graph.spokeWalls);
      wallB = toPolarWallPaths(graph.arcWallsB, graph.spokeWallsB);
      playableA = basePlay;
      playableB = basePlay;
      if (graph.hubExcludedA) {
        wallA = clipperExecutePaths(CL.ClipType.ctUnion, wallA, hubCircle);
        playableA = clipperExecutePaths(CL.ClipType.ctDifference, playableA, hubCircle);
      }
      if (graph.hubExcludedB) {
        wallB = clipperExecutePaths(CL.ClipType.ctUnion, wallB, hubCircle);
        playableB = clipperExecutePaths(CL.ClipType.ctDifference, playableB, hubCircle);
      } else if (graph.goalMode === 'center_star') {
        chamberMaskPaths = hubCircle;
      }
    }

    const corrA = clipperExecutePaths(CL.ClipType.ctDifference, playableA, wallA);
    const corrB = clipperExecutePaths(CL.ClipType.ctDifference, playableB, wallB);
    const bm = mazeModel.ballMetrics;
    const starSpecB = graph.goalMode === 'center_star'
      ? {
          chamberCenter: graph.chamberCenter,
          chamberWidthMm: graph.chamberWidthMm,
          chamberDepthMm: graph.chamberDepthMm,
          chamberDoorPos: graph.chamberDoorPos
        }
      : null;
    const slotA = buildCenterlineSlotPaths(corrA, graph.openEdges, bm, null);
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
      ok
    };
  }

  let playablePaths = [];
  let wallPaths = [];
  if (graph.shape === 'rect') {
    const W = graph.widthMm;
    const D = graph.depthMm;
    playablePaths = toClipperPaths([makeRectPoly(-W * 0.5 + T_out, -D * 0.5 + T_out, W * 0.5 - T_out, D * 0.5 - T_out)]);
    const wallPolys = graph.wallSegments.map((seg) => makeThickSegmentPoly(seg.x0, seg.y0, seg.x1, seg.y1, seg.thickness, roundJoins, 8));
    wallPaths = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(wallPolys));
  } else {
    playablePaths = toClipperPaths([makeCirclePoly(0, 0, graph.innerRadiusMm, 112)]);
    const wallPolys = [];
    for (let i = 0; i < graph.arcWalls.length; i++) {
      const a = graph.arcWalls[i];
      wallPolys.push(...makeArcWallPolys(a.r, a.theta0, a.theta1, a.thickness, roundJoins));
    }
    for (let i = 0; i < graph.spokeWalls.length; i++) {
      const s = graph.spokeWalls[i];
      wallPolys.push(
        makeThickSegmentPoly(
          s.r0 * Math.cos(s.theta),
          s.r0 * Math.sin(s.theta),
          s.r1 * Math.cos(s.theta),
          s.r1 * Math.sin(s.theta),
          s.thickness,
          roundJoins,
          8
        )
      );
    }
    wallPaths = clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(wallPolys));
    if (captiveBall && graph.hubExcludedFromBall) {
      const hubCircle = toClipperPaths([makeCirclePoly(0, 0, graph.hubRadiusMm + T * 0.5, 64)]);
      wallPaths = clipperExecutePaths(CL.ClipType.ctUnion, wallPaths, hubCircle);
      playablePaths = clipperExecutePaths(CL.ClipType.ctDifference, playablePaths, hubCircle);
    }
  }

  const corridorPaths = clipperExecutePaths(CL.ClipType.ctDifference, playablePaths, wallPaths);
  const corridorIslands = countSolidIslands(corridorPaths);

  let slotIslands = null;
  let ballPassableIslands = null;
  let ballTrappedEverywhereOk = true;
  let stylusPassableIslands = 0;
  if (captiveBall) {
    const bm = mazeModel.ballMetrics;
    const starSpec = graph.goalMode === 'center_star'
      ? {
          chamberCenter: graph.chamberCenter,
          chamberWidthMm: graph.chamberWidthMm,
          chamberDepthMm: graph.chamberDepthMm,
          chamberDoorPos: graph.chamberDoorPos
        }
      : null;
    const slotPaths = buildCenterlineSlotPaths(corridorPaths, graph.openEdges, bm, starSpec);
    slotIslands = countSolidIslands(slotPaths);
    const escapeRadius = bm.minBallHeightMm * 0.5 - 0.35;
    ballTrappedEverywhereOk = totalPathsAreaMm2(clipperOffsetPaths(slotPaths, -escapeRadius, CL.JoinType.jtRound)) < 0.01;
    const ballPaths = clipperOffsetPaths(corridorPaths, -(bm.ballRadiusMm + 0.10), CL.JoinType.jtRound);
    ballPassableIslands = countSolidIslands(ballPaths);
    stylusPassableIslands = countSolidIslands(
      clipperOffsetPaths(slotPaths, -(stylusModel.metrics.tipDiameterMm * 0.5 + 0.08), CL.JoinType.jtRound)
    );
  } else {
    stylusPassableIslands = countSolidIslands(
      clipperOffsetPaths(corridorPaths, -(stylusModel.metrics.tipDiameterMm * 0.5 + 0.08), CL.JoinType.jtRound)
    );
  }

  const ok =
    corridorIslands === 1 &&
    stylusPassableIslands === 1 &&
    (!captiveBall || (slotIslands === 1 && ballPassableIslands === 1 && ballTrappedEverywhereOk));

  return { corridorIslands, slotIslands, ballPassableIslands, stylusPassableIslands, ballTrappedEverywhereOk, ok };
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
