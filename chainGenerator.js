// chainGenerator.js
// Generates a thin, support-free, one-pass print-in-place Hopf-linked tether chain
// connecting the maze outer rim to the tracing stylus in Three.js Y-up coordinates (Y = 0 bed).

import * as THREE from 'three';

/**
 * Computes physical dimensions for the alternating flat-bed Hopf-linked chain.
 */
export function computeChainMetrics(mazeStats, stylusMetrics, cfg = {}) {
  const g = Math.min(0.50, Math.max(0.25, Number(cfg.chainClearanceMm) || 0.35));
  const t = 1.25;
  const wA = 1.50;
  const pBar = 1.45;
  const gS = Number(Math.max(0.55, g + 0.22).toFixed(3));
  const sep = Number(Math.max(1.35, g * 3.8).toFixed(3));
  const winLen = Number((2 * gS + 2 * pBar + sep).toFixed(3));
  const linkLen = Number((winLen + 2 * pBar).toFixed(3));
  const halfL = Number((linkLen * 0.5).toFixed(3));
  const pitch = Number(((sep + pBar) * 0.5 + (winLen + pBar) * 0.5).toFixed(3));
  const nB_in = Number((wA * 0.5 + g + 0.55).toFixed(3));
  const wB_rail = 1.35;
  const nB_out = Number((nB_in + wB_rail).toFixed(3));
  const cham = 1.25;
  const linkWidthMm = Number((2 * nB_out).toFixed(2));
  const linkHeightMm = Number((3 * t + 2 * g).toFixed(2));
  const minTurnRadiusMm = 22.0;
  const recommendedLengthMm =
    Math.round(Math.max(160, Math.hypot(mazeStats.widthMm, mazeStats.depthMm) * 1.15) / 10) * 10;
  const targetLengthMm = Math.min(360, Math.max(140, Number(cfg.chainLengthMm) || 230));

  return {
    clearanceMm: g,
    t,
    wA,
    pBar,
    gS,
    sep,
    winLen,
    linkLen,
    halfL,
    pitch,
    nB_in,
    wB_rail,
    nB_out,
    cham,
    linkWidthMm,
    linkHeightMm,
    minTurnRadiusMm,
    recommendedLengthMm,
    targetLengthMm
  };
}

function pushTri(pos, a, b, c) {
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
}

function makeToWorld(cx, cy, tx, ty) {
  // Right-handed basis: e_s = (tx, 0, -ty), e_y = (0, 1, 0), e_n = (ty, 0, tx), det = +1
  return (s, y, n) => [cx + s * tx + n * ty, y, -(cy + s * ty - n * tx)];
}

/**
 * Watertight 12-triangle box in right-handed (s, y, n) with verified outward winding.
 */
function appendBoxLocal(pos, s0, s1, y0, y1, n0, n1, toWorld) {
  const v = [
    toWorld(s0, y0, n0), // 0
    toWorld(s1, y0, n0), // 1
    toWorld(s1, y1, n0), // 2
    toWorld(s0, y1, n0), // 3
    toWorld(s0, y0, n1), // 4
    toWorld(s1, y0, n1), // 5
    toWorld(s1, y1, n1), // 6
    toWorld(s0, y1, n1)  // 7
  ];
  const faces = [
    [1, 2, 6, 5], // +s (e_y × e_n)
    [0, 4, 7, 3], // -s (e_n × e_y)
    [3, 7, 6, 2], // +y (e_n × e_s)
    [0, 1, 5, 4], // -y (e_s × e_n)
    [4, 5, 6, 7], // +n (e_s × e_y)
    [0, 3, 2, 1]  // -n (e_y × e_s)
  ];
  for (const [a, b, c, d] of faces) {
    pushTri(pos, v[a], v[b], v[c]);
    pushTri(pos, v[a], v[c], v[d]);
  }
}

function signedAreaSN(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area * 0.5;
}

/**
 * Extrudes a 2D polygon (with optional single hole) in (s, n) along y ∈ [y0, y1].
 * Note: in right-handed (s, y, n), e_s × e_n = -e_y, so CCW in (s, n) gives -y normals!
 */
function appendExtrudedShapeSN(pos, outerPts, innerPts, y0, y1, toWorld) {
  const outer = outerPts.map((p) => [p[0], p[1]]);
  if (signedAreaSN(outer) < 0) outer.reverse();

  const holes = [];
  if (innerPts && innerPts.length >= 3) {
    const hole = innerPts.map((p) => [p[0], p[1]]);
    if (signedAreaSN(hole) > 0) hole.reverse();
    holes.push(hole);
  }

  const contourV2 = outer.map(([s, n]) => new THREE.Vector2(s, n));
  const holesV2 = holes.map((h) => h.map(([s, n]) => new THREE.Vector2(s, n)));
  const tris = THREE.ShapeUtils.triangulateShape(contourV2, holesV2);
  const allPts = [...outer, ...holes.flat()];

  for (const [i0, i1, i2] of tris) {
    const p0 = allPts[i0];
    const p1 = allPts[i1];
    const p2 = allPts[i2];
    const cross = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
    const a = p0;
    const b = cross >= 0 ? p1 : p2;
    const c = cross >= 0 ? p2 : p1;
    // Bottom (-y): CCW in (s, n) gives e_s × e_n = -e_y
    pushTri(pos, toWorld(a[0], y0, a[1]), toWorld(b[0], y0, b[1]), toWorld(c[0], y0, c[1]));
    // Top (+y): reversed gives +e_y
    pushTri(pos, toWorld(a[0], y1, a[1]), toWorld(c[0], y1, c[1]), toWorld(b[0], y1, b[1]));
  }

  // Side walls: CCW outer edge (s0,n0)->(s1,n1) with +y has tangent × +y = (ds,0,dn)×(0,1,0) = (-dn,0,ds) INWARD,
  // so reversing edge order gives outward normal (dn, 0, -ds).
  const loops = [outer, ...holes];
  for (const loop of loops) {
    const count = loop.length;
    for (let i = 0; i < count; i++) {
      const p0 = loop[i];
      const p1 = loop[(i + 1) % count];
      const b0 = toWorld(p0[0], y0, p0[1]);
      const b1 = toWorld(p1[0], y0, p1[1]);
      const t1 = toWorld(p1[0], y1, p1[1]);
      const t0 = toWorld(p0[0], y1, p0[1]);
      pushTri(pos, b0, t0, t1);
      pushTri(pos, b0, t1, b1);
    }
  }
}

/**
 * Link A: vertical-window spine in (s, y) extruded across n ∈ [-wA/2, +wA/2].
 * Single watertight 2-manifold frame with zero internal faces (32 triangles).
 */
function appendLinkA(pos, cx, cy, tx, ty, m) {
  const toWorld = makeToWorld(cx, cy, tx, ty);
  const n0 = -m.wA * 0.5;
  const n1 = m.wA * 0.5;
  const sL = -m.halfL;
  const sR = m.halfL;
  const sWL = -m.winLen * 0.5;
  const sWR = m.winLen * 0.5;
  const yB = 0;
  const yWB = m.t;
  const yWT = m.linkHeightMm - m.t;
  const yT = m.linkHeightMm;

  // Conformal 8-edge outer perimeter (split at sWL/sWR and yWB/yWT so zero T-junctions occur!)
  const outer = [
    [sL, yB], [sWL, yB], [sWR, yB], [sR, yB],
    [sR, yWB], [sR, yWT], [sR, yT],
    [sWR, yT], [sWL, yT], [sL, yT],
    [sL, yWT], [sL, yWB]
  ];
  const inner = [
    [sWL, yWB], [sWL, yWT], [sWR, yWT], [sWR, yWB]
  ];

  // Outer perimeter strip around n ∈ [n0, n1]
  for (let i = 0; i < outer.length; i++) {
    const j = (i + 1) % outer.length;
    const p0 = outer[i];
    const p1 = outer[j];
    const a = toWorld(p0[0], p0[1], n0);
    const b = toWorld(p1[0], p1[1], n0);
    const c = toWorld(p1[0], p1[1], n1);
    const d = toWorld(p0[0], p0[1], n1);
    pushTri(pos, a, b, c);
    pushTri(pos, a, c, d);
  }
  // Inner window strip (CW in (s, y) so (p1 - p0) × +n points into the hole!)
  for (let i = 0; i < inner.length; i++) {
    const j = (i + 1) % inner.length;
    const p0 = inner[i];
    const p1 = inner[j];
    const a = toWorld(p0[0], p0[1], n0);
    const b = toWorld(p1[0], p1[1], n0);
    const c = toWorld(p1[0], p1[1], n1);
    const d = toWorld(p0[0], p0[1], n1);
    pushTri(pos, a, b, c);
    pushTri(pos, a, c, d);
  }

  // Front face (+n normal at n1) and Back face (-n normal at n0) decomposed into 8 conformal quads
  const quads = [
    [[sL, yB], [sWL, yB], [sWL, yWB], [sL, yWB]],
    [[sWL, yB], [sWR, yB], [sWR, yWB], [sWL, yWB]],
    [[sWR, yB], [sR, yB], [sR, yWB], [sWR, yWB]],
    [[sL, yWB], [sWL, yWB], [sWL, yWT], [sL, yWT]],
    [[sWR, yWB], [sR, yWB], [sR, yWT], [sWR, yWT]],
    [[sL, yWT], [sWL, yWT], [sWL, yT], [sL, yT]],
    [[sWL, yWT], [sWR, yWT], [sWR, yT], [sWL, yT]],
    [[sWR, yWT], [sR, yWT], [sR, yT], [sWR, yT]]
  ];
  for (const [q0, q1, q2, q3] of quads) {
    // +n face: CCW in (s, y) => e_s × e_y = +e_n
    pushTri(pos, toWorld(q0[0], q0[1], n1), toWorld(q1[0], q1[1], n1), toWorld(q2[0], q2[1], n1));
    pushTri(pos, toWorld(q0[0], q0[1], n1), toWorld(q2[0], q2[1], n1), toWorld(q3[0], q3[1], n1));
    // -n face: reversed
    pushTri(pos, toWorld(q0[0], q0[1], n0), toWorld(q2[0], q2[1], n0), toWorld(q1[0], q1[1], n0));
    pushTri(pos, toWorld(q0[0], q0[1], n0), toWorld(q3[0], q3[1], n0), toWorld(q2[0], q2[1], n0));
  }
}

/**
 * Link B: 2 flat chamfered side rails resting on Y = 0 + upper closed chamfered stadium ring.
 * Distinct Y planes (0, t+g, t+g+0.04, 2t+g) guarantee zero coplanar edges.
 */
function appendLinkB(pos, cx, cy, tx, ty, m) {
  const toWorld = makeToWorld(cx, cy, tx, ty);
  const { halfL, t, clearanceMm: g, nB_in, nB_out, cham, winLen } = m;
  const railTop = t + g + 0.04;
  const ringBot = t + g;
  const ringTop = 2 * t + g;

  const leftRail = [
    [-halfL, -(nB_out - cham)],
    [-halfL + cham, -nB_out],
    [halfL - cham, -nB_out],
    [halfL, -(nB_out - cham)],
    [halfL, -nB_in],
    [-halfL, -nB_in]
  ];
  appendExtrudedShapeSN(pos, leftRail, null, 0, railTop, toWorld);

  const rightRail = [
    [-halfL, nB_in],
    [halfL, nB_in],
    [halfL, nB_out - cham],
    [halfL - cham, nB_out],
    [-halfL + cham, nB_out],
    [-halfL, nB_out - cham]
  ];
  appendExtrudedShapeSN(pos, rightRail, null, 0, railTop, toWorld);

  const outerOct = [
    [-halfL, -(nB_out - cham)],
    [-halfL + cham, -nB_out],
    [halfL - cham, -nB_out],
    [halfL, -(nB_out - cham)],
    [halfL, nB_out - cham],
    [halfL - cham, nB_out],
    [-halfL + cham, nB_out],
    [-halfL, nB_out - cham]
  ];
  const innerRect = [
    [-winLen * 0.5, -nB_in],
    [-winLen * 0.5, nB_in],
    [winLen * 0.5, nB_in],
    [winLen * 0.5, -nB_in]
  ];
  appendExtrudedShapeSN(pos, outerOct, innerRect, ringBot, ringTop, toWorld);
}

/**
 * Exact 5-segment G1 path: Stylus (East) -> North -> West -> Maze Rim (West).
 */
function buildChainTrack(mazeGraph, stylusMetrics, cfg, metrics) {
  const W = mazeGraph.widthMm;
  const D = mazeGraph.depthMm;
  const isPolar = mazeGraph.shape === 'polar';
  const Rc = metrics.minTurnRadiusMm;
  const pitch = metrics.pitch;
  const xSty = W * 0.5 + Math.max(16, stylusMetrics.gripDiameterMm * 1.6);
  const xWest = -(W * 0.5 + 6.8);
  const yTopMin = Math.max(D * 0.5 + 15.5, 48);

  let ySty;
  let yPommel;
  let styHalfW;
  let styNegY;
  if (cfg.stylusMode === 'upright_wand') {
    const R_base = Math.max(6.8, stylusMetrics.gripDiameterMm * 0.5 * 1.38);
    ySty = 0;
    yPommel = R_base;
    styHalfW = R_base;
    styNegY = -R_base;
  } else {
    ySty = Math.min(0, yTopMin - Rc - 10 - stylusMetrics.lengthMm * 0.5);
    yPommel = ySty + stylusMetrics.lengthMm * 0.5;
    styHalfW = stylusMetrics.gripDiameterMm * 0.5;
    styNegY = ySty - stylusMetrics.lengthMm * 0.5;
  }

  const yStart = yPommel + 3.2;
  const pathLen = (yT, yE) =>
    (yT - Rc - yStart) + Math.PI * Rc + (xSty - xWest - 2 * Rc) + (yT - Rc - yE);

  let N;
  let yTop;
  let yEnd;
  if (isPolar) {
    yEnd = 0;
    const L_min = pathLen(yTopMin, 0);
    const minEven = Math.max(6, Math.ceil(L_min / pitch / 2) * 2);
    const targetEven = Math.max(minEven, Math.round(Math.max(L_min, metrics.targetLengthMm) / pitch / 2) * 2);
    N = targetEven * pitch >= L_min ? targetEven : minEven;
    yTop = yTopMin + (N * pitch - L_min) * 0.5;
  } else {
    const yEndMin = -D * 0.5 + 10;
    const yEndMax = Math.max(yEndMin, Math.min(D * 0.5 - 10, yTopMin - Rc - 6));
    const L_min = pathLen(yTopMin, yEndMax);
    const L_maxBase = pathLen(yTopMin, yEndMin);
    const minEven = Math.max(6, Math.ceil(L_min / pitch / 2) * 2);
    const nearEven = Math.max(6, Math.round(Math.max(L_min, metrics.targetLengthMm) / pitch / 2) * 2);
    N = nearEven * pitch >= L_min ? nearEven : minEven;
    const L_exact = N * pitch;
    if (L_exact <= L_maxBase) {
      yTop = yTopMin;
      yEnd = yEndMax - (L_exact - L_min);
    } else {
      yEnd = yEndMin;
      yTop = yTopMin + (L_exact - L_maxBase) * 0.5;
    }
  }

  const L1 = yTop - Rc - yStart;
  const L2 = 0.5 * Math.PI * Rc;
  const L3 = xSty - xWest - 2 * Rc;
  const L4 = 0.5 * Math.PI * Rc;
  const totalLen = N * pitch;

  const sampleAt = (rawS) => {
    const s = Math.max(0, Math.min(totalLen, rawS));
    if (s <= L1) {
      return { x: xSty, y: yStart + s, tx: 0, ty: 1 };
    }
    if (s <= L1 + L2) {
      const a = (s - L1) / Rc;
      return {
        x: xSty - Rc + Rc * Math.cos(a),
        y: yTop - Rc + Rc * Math.sin(a),
        tx: -Math.sin(a),
        ty: Math.cos(a)
      };
    }
    if (s <= L1 + L2 + L3) {
      const u = s - (L1 + L2);
      return { x: xSty - Rc - u, y: yTop, tx: -1, ty: 0 };
    }
    if (s <= L1 + L2 + L3 + L4) {
      const a = Math.PI * 0.5 + (s - (L1 + L2 + L3)) / Rc;
      return {
        x: xWest + Rc + Rc * Math.cos(a),
        y: yTop - Rc + Rc * Math.sin(a),
        tx: -Math.sin(a),
        ty: Math.cos(a)
      };
    }
    const u = s - (L1 + L2 + L3 + L4);
    return { x: xWest, y: yTop - Rc - u, tx: 0, ty: -1 };
  };

  const linkFrames = [];
  for (let k = 0; k <= N; k++) {
    const pose = sampleAt(k * pitch);
    linkFrames.push({
      k,
      kind: (k === 0 || k === N || k % 2 === 0) ? 'A' : 'B',
      isAnchor: k === 0 || k === N,
      ...pose
    });
  }

  const tabPad = 6.8;
  const minX = Math.min(xWest - metrics.nB_out, -W * 0.5);
  const maxX = Math.max(xSty + Math.max(styHalfW, metrics.nB_out), W * 0.5);
  const minY = Math.min(styNegY, yEnd - metrics.halfL, -D * 0.5 - tabPad);
  const maxY = Math.max(yTop + metrics.nB_out, D * 0.5 + (mazeGraph.exitDoorway ? tabPad : 0));
  const onePassFootprint = {
    minX: Number(minX.toFixed(2)),
    maxX: Number(maxX.toFixed(2)),
    minY: Number(minY.toFixed(2)),
    maxY: Number(maxY.toFixed(2)),
    widthMm: Number((maxX - minX).toFixed(1)),
    depthMm: Number((maxY - minY).toFixed(1))
  };

  return {
    N,
    linkCount: N + 1,
    freeLinkCount: N - 1,
    actualLengthMm: Number(totalLen.toFixed(1)),
    yTop,
    yEnd,
    xSty,
    xWest,
    yStart,
    stylusLayout: { xSty, ySty, yPommel },
    linkFrames,
    onePassFootprint
  };
}

function getLinkFootprint2D(frame, m) {
  const pts = [];
  const corners = frame.kind === 'A'
    ? [
        [-m.halfL, -m.wA * 0.5],
        [-m.halfL, m.wA * 0.5],
        [m.halfL, m.wA * 0.5],
        [m.halfL, -m.wA * 0.5]
      ]
    : [
        [-m.halfL, -(m.nB_out - m.cham)],
        [-m.halfL + m.cham, -m.nB_out],
        [m.halfL - m.cham, -m.nB_out],
        [m.halfL, -(m.nB_out - m.cham)],
        [m.halfL, m.nB_out - m.cham],
        [m.halfL - m.cham, m.nB_out],
        [-m.halfL + m.cham, m.nB_out],
        [-m.halfL, m.nB_out - m.cham]
      ];
  for (const [s, n] of corners) {
    pts.push([
      frame.x + s * frame.tx + n * frame.ty,
      frame.y + s * frame.ty - n * frame.tx
    ]);
  }
  return pts;
}

function pointToSegDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-10) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function polyMinDist(poly1, poly2) {
  let minDist = Infinity;
  for (let i = 0; i < poly1.length; i++) {
    const [px, py] = poly1[i];
    for (let j = 0; j < poly2.length; j++) {
      const [ax, ay] = poly2[j];
      const [bx, by] = poly2[(j + 1) % poly2.length];
      minDist = Math.min(minDist, pointToSegDist(px, py, ax, ay, bx, by));
    }
  }
  for (let i = 0; i < poly2.length; i++) {
    const [px, py] = poly2[i];
    for (let j = 0; j < poly1.length; j++) {
      const [ax, ay] = poly1[j];
      const [bx, by] = poly1[(j + 1) % poly1.length];
      minDist = Math.min(minDist, pointToSegDist(px, py, ax, ay, bx, by));
    }
  }
  return minDist;
}

/**
 * Measures minimum same-kind link spacing, consecutive A-B window clearance, and maze clearance.
 */
export function measureChainClearances(linkFrames, mazeGraph, m) {
  let minSameKindGap = Infinity;
  for (let k = 0; k < linkFrames.length - 2; k++) {
    const p1 = getLinkFootprint2D(linkFrames[k], m);
    const p2 = getLinkFootprint2D(linkFrames[k + 2], m);
    minSameKindGap = Math.min(minSameKindGap, polyMinDist(p1, p2));
  }

  // Verify Link A end posts remain strictly clear inside adjacent Link B inner windows
  let minABGap = m.clearanceMm;
  const winHalfS = m.winLen * 0.5;
  const winHalfN = m.nB_in;
  const postHalfS = m.halfL - m.pBar;
  const aHalfN = m.wA * 0.5;

  for (let k = 0; k < linkFrames.length - 1; k++) {
    const f0 = linkFrames[k];
    const f1 = linkFrames[k + 1];
    const fA = f0.kind === 'A' ? f0 : f1;
    const fB = f0.kind === 'B' ? f0 : f1;
    const sSign = fA.k < fB.k ? 1 : -1;
    const postCornersLocalA = [
      [sSign * postHalfS, -aHalfN],
      [sSign * postHalfS, aHalfN],
      [sSign * m.halfL, -aHalfN],
      [sSign * m.halfL, aHalfN]
    ];
    for (const [sa, na] of postCornersLocalA) {
      const wx = fA.x + sa * fA.tx + na * fA.ty;
      const wy = fA.y + sa * fA.ty - na * fA.tx;
      const dx = wx - fB.x;
      const dy = wy - fB.y;
      const sb = dx * fB.tx + dy * fB.ty;
      const nb = dx * fB.ty - dy * fB.tx;
      const sClear = winHalfS - Math.abs(sb);
      const nClear = winHalfN - Math.abs(nb);
      minABGap = Math.min(minABGap, sClear, nClear);
    }
  }

  let minMazeClearanceMm = Infinity;
  const W = mazeGraph.widthMm;
  const D = mazeGraph.depthMm;
  const tabPad = 6.8;
  for (let k = 1; k < linkFrames.length - 1; k++) {
    const poly = getLinkFootprint2D(linkFrames[k], m);
    for (const [px, py] of poly) {
      if (mazeGraph.shape === 'polar') {
        let R = mazeGraph.outerRadiusMm;
        const ang = Math.atan2(py, px);
        const nearSouth = Math.abs(Math.atan2(Math.sin(ang + Math.PI * 0.5), Math.cos(ang + Math.PI * 0.5))) < 0.25;
        const nearNorth = mazeGraph.exitDoorway &&
          Math.abs(Math.atan2(Math.sin(ang - Math.PI * 0.5), Math.cos(ang - Math.PI * 0.5))) < 0.25;
        if (nearSouth || nearNorth) R += tabPad;
        minMazeClearanceMm = Math.min(minMazeClearanceMm, Math.hypot(px, py) - R);
      } else {
        const dx = Math.max(0, Math.abs(px) - W * 0.5);
        const dy = Math.max(0, Math.abs(py) - D * 0.5);
        let dist = Math.hypot(dx, dy);
        if (mazeGraph.entranceDoorway && Math.abs(px - mazeGraph.entranceDoorway.cx) <= 5.5 && py < -D * 0.5) {
          dist = Math.min(dist, Math.max(0, -D * 0.5 - tabPad - py));
        }
        if (mazeGraph.exitDoorway && Math.abs(px - mazeGraph.exitDoorway.cx) <= 5.5 && py > D * 0.5) {
          dist = Math.min(dist, Math.max(0, py - (D * 0.5 + tabPad)));
        }
        minMazeClearanceMm = Math.min(minMazeClearanceMm, dist);
      }
    }
  }

  return {
    minInterLinkGapMm: Number(Math.min(minSameKindGap, minABGap).toFixed(2)),
    minMazeClearanceMm: Number(minMazeClearanceMm.toFixed(2))
  };
}

/**
 * Builds the complete watertight print-in-place tether chain BufferGeometry
 * plus matching stylus placement layout and clearance metrics.
 */
export function buildChainModel(mazeModel, stylusModel, cfg = {}) {
  const baseMetrics = computeChainMetrics(mazeModel.stats, stylusModel.metrics, cfg);
  const track = buildChainTrack(mazeModel.graph, stylusModel.metrics, cfg, baseMetrics);
  const pos = [];

  for (const frame of track.linkFrames) {
    if (frame.kind === 'A') {
      appendLinkA(pos, frame.x, frame.y, frame.tx, frame.ty, baseMetrics);
    } else {
      appendLinkB(pos, frame.x, frame.y, frame.tx, frame.ty, baseMetrics);
    }
  }

  // Anchor 0 strut: fuses Link A (k=0) cleanly into the Stylus pommel/base (non-coplanar overlap)
  const f0 = track.linkFrames[0];
  const toWorld0 = makeToWorld(f0.x, f0.y, f0.tx, f0.ty);
  const strutHalfN = Math.min(1.45, stylusModel.metrics.gripDiameterMm * 0.16);
  appendBoxLocal(pos, -5.2, -2.65, 0, 3.15, -strutHalfN, strutHalfN, toWorld0);

  // Anchor N strut: fuses Link A (k=N, facing South) cleanly into Maze West wall/base (non-coplanar overlap)
  // Using right-handed makeToWorld(0, 0, 1, 0) (det = +1) where n = -y2D so y2D ∈ [yEndLow, yEndHigh]
  const W = mazeModel.graph.widthMm;
  const xEndMin = track.xWest + 0.45;
  const xEndMax = -(W * 0.5) + 1.5;
  const yEndLow = track.yEnd - 4.10;
  const yEndHigh = track.yEnd - 1.50;
  const yStrutTop = Math.min(3.2, mazeModel.stats.baseTopMm + 1.2);
  const toWorldMaze = makeToWorld(0, 0, 1, 0);
  appendBoxLocal(pos, xEndMin, xEndMax, 0, yStrutTop, -yEndHigh, -yEndLow, toWorldMaze);

  const chainGeo = new THREE.BufferGeometry();
  chainGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  chainGeo.computeVertexNormals();
  chainGeo.computeBoundingBox();

  const clearances = measureChainClearances(track.linkFrames, mazeModel.graph, baseMetrics);
  const metrics = {
    ...baseMetrics,
    linkCount: track.linkCount,
    freeLinkCount: track.freeLinkCount,
    actualLengthMm: track.actualLengthMm,
    minInterLinkGapMm: clearances.minInterLinkGapMm,
    minMazeClearanceMm: clearances.minMazeClearanceMm,
    fits220Bed: track.onePassFootprint.widthMm <= 220 && track.onePassFootprint.depthMm <= 220
  };

  return {
    chainGeo,
    stylusLayout: track.stylusLayout,
    metrics,
    linkFrames: track.linkFrames,
    onePassFootprint: track.onePassFootprint
  };
}
