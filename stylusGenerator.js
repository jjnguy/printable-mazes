// stylusGenerator.js
// Generates 100% closed watertight 2-manifold 3D-printable maze tracing styluses
// in Three.js Y-up coordinates (Y = 0 sits flat on the build plate).

import * as THREE from 'three';

const clamp = (val, lo, hi) => Math.min(hi, Math.max(lo, val));

/**
 * Computes auto-fitted tracing stylus dimensions and per-side corridor clearance.
 * @param {number} channelWidthMm
 * @param {object} cfg
 */
export function computeStylusMetrics(channelWidthMm, cfg = {}) {
  const safeChannel = Math.max(1.6, Number(channelWidthMm) || 5.0);
  const tipRatio = clamp(Number(cfg.stylusTipRatio) || 62, 40, 82) / 100;
  // Cap maximum ball tip at 9.0 mm so wide toddler-maze corridors never create a bulb fatter than the finger grip
  const maxSafeTip = Math.min(9.0, Math.max(1.0, safeChannel - 0.55));
  const tipDiameterMm = Number(Math.min(maxSafeTip, Math.max(1.1, safeChannel * tipRatio)).toFixed(2));
  const clearancePerSideMm = Number(Math.max(0.2, (safeChannel - tipDiameterMm) * 0.5).toFixed(2));
  const wallH = Math.max(1.5, Number(cfg.wallHeightMm) || 4.0);
  const pinLengthMm = Number(Math.max(wallH + 3.5, tipDiameterMm * 0.5 + 3.0).toFixed(2));
  const minGrip = Math.min(14.5, Math.max(6.0, tipDiameterMm + 1.4));
  const gripDiameterMm = Number(
    clamp(Number(cfg.stylusGripMm) || 9.5, minGrip, 15.0).toFixed(2)
  );
  const lengthMm = Number(
    clamp(Number(cfg.stylusLengthMm) || 95, Math.max(55, pinLengthMm + 35), 145).toFixed(1)
  );

  return {
    targetOpeningMm: safeChannel,
    tipDiameterMm,
    clearancePerSideMm,
    pinLengthMm,
    gripDiameterMm,
    lengthMm
  };
}

/**
 * Helper to append a triangle (non-indexed positions array).
 */
function pushTri(pos, a, b, c) {
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
}

function finalizeGeometry(positions) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

/**
 * Builds a support-free flat-bottom ring cross-section in XY at coordinate z,
 * ordered strictly CCW when viewed from +Z toward -Z.
 * Bottom strip touches Y = 0 with 45-degree support-free bevels into an upper circular arch.
 */
function buildFlatPrintRing(r, z, arcSteps = 20) {
  const pts = [];
  const flatHalf = 0.41421356 * r; // tan(pi/8) * r => exact 45-degree bevel to circle at +-45 deg
  const alphaStart = -Math.PI * 0.25;
  const alphaEnd = Math.PI * 1.25;

  pts.push([flatHalf, 0, z]);
  for (let k = 0; k <= arcSteps; k++) {
    const a = alphaStart + ((alphaEnd - alphaStart) * k) / arcSteps;
    pts.push([r * Math.cos(a), r + r * Math.sin(a), z]);
  }
  pts.push([-flatHalf, 0, z]);
  return pts;
}

/**
 * Builds a closed watertight annular eyelet ring lying flat on Y ∈ [0, height]
 * centered at (cx, 0, cz).
 */
function buildFlatTetherEyelet(cx, cz, outerR, innerR, height, segments = 32) {
  const pos = [];
  const outerBot = [];
  const outerTop = [];
  const innerBot = [];
  const innerTop = [];

  for (let i = 0; i < segments; i++) {
    const th = (i / segments) * Math.PI * 2;
    const cos = Math.cos(th);
    const sin = Math.sin(th);
    // z = cz - r*sin(th) so increasing i walks CCW when viewed from +Y
    outerBot.push([cx + outerR * cos, 0, cz - outerR * sin]);
    outerTop.push([cx + outerR * cos, height, cz - outerR * sin]);
    innerBot.push([cx + innerR * cos, 0, cz - innerR * sin]);
    innerTop.push([cx + innerR * cos, height, cz - innerR * sin]);
  }

  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    // Top ring cap (+Y)
    pushTri(pos, outerTop[i], outerTop[j], innerTop[j]);
    pushTri(pos, outerTop[i], innerTop[j], innerTop[i]);
    // Bottom ring cap (-Y)
    pushTri(pos, outerBot[i], innerBot[j], outerBot[j]);
    pushTri(pos, outerBot[i], innerBot[i], innerBot[j]);
    // Outer wall (+radial)
    pushTri(pos, outerBot[i], outerBot[j], outerTop[j]);
    pushTri(pos, outerBot[i], outerTop[j], outerTop[i]);
    // Inner hole wall (-radial)
    pushTri(pos, innerBot[i], innerTop[j], innerBot[j]);
    pushTri(pos, innerBot[i], innerTop[i], innerTop[j]);
  }

  return finalizeGeometry(pos);
}

/**
 * Flat-print support-free pencil wand oriented along Z axis (Y = 0 build plate, centered around Z = 0).
 */
function buildFlatWand(metrics, cfg) {
  const { tipDiameterMm, pinLengthMm, gripDiameterMm, lengthMm } = metrics;
  const L = lengthMm;
  const R_grip = gripDiameterMm * 0.5;
  const tipR = tipDiameterMm * 0.5;
  // Cap neck radius so the whole pin section fits through narrow captive-ball slots
  const maxNeckR = Math.max(tipR * 1.04, ((metrics.targetOpeningMm || gripDiameterMm) - 0.42) * 0.5);
  const R_neck = Math.min(maxNeckR, Math.max(tipR * 1.25, tipR + 0.35));

  const gripEnd = Math.max(12, L - pinLengthMm - 16);
  const grooveEnd = Math.max(10, gripEnd - 2);
  const grooveStart = Math.max(5.5, grooveEnd - 20);
  const pinStart = Math.max(gripEnd + 2, L - pinLengthMm);
  const tipStart = Math.max(pinStart + 1, L - tipR);

  const radiusAt = (s) => {
    if (s < 3.5) {
      return R_grip * (0.72 + 0.28 * (s / 3.5));
    }
    if (s <= gripEnd) {
      let r = R_grip;
      if (s >= grooveStart && s <= grooveEnd && grooveEnd > grooveStart) {
        const u = (s - grooveStart) / (grooveEnd - grooveStart);
        const wave = Math.sin(u * Math.PI * 5);
        r -= 0.28 * wave * wave;
      }
      return Math.max(tipR + 0.5, r);
    }
    if (s <= pinStart) {
      const t = (s - gripEnd) / Math.max(1e-4, pinStart - gripEnd);
      const ease = 0.5 - 0.5 * Math.cos(t * Math.PI);
      return R_grip + (R_neck - R_grip) * ease;
    }
    if (s <= tipStart) {
      const t = (s - pinStart) / Math.max(1e-4, tipStart - pinStart);
      return R_neck + (tipR - R_neck) * t;
    }
    const u = clamp((s - tipStart) / Math.max(1e-4, tipR), 0, 0.96);
    return Math.max(0.22, tipR * Math.sqrt(Math.max(0.02, 1 - u * u)));
  };

  // Sample non-uniform stations for crisp transitions and smooth hemisphere nose
  const sSet = new Set([0, 1.5, 3.5]);
  for (let i = 0; i <= 32; i++) {
    sSet.add(3.5 + ((gripEnd - 3.5) * i) / 32);
  }
  for (let i = 0; i <= 14; i++) {
    sSet.add(gripEnd + ((pinStart - gripEnd) * i) / 14);
  }
  for (let i = 0; i <= 10; i++) {
    sSet.add(pinStart + ((tipStart - pinStart) * i) / 10);
  }
  for (let i = 1; i <= 10; i++) {
    sSet.add(tipStart + (tipR * 0.95 * i) / 10);
  }
  const stations = Array.from(sSet)
    .filter((v) => v >= 0 && v < L)
    .sort((a, b) => a - b);

  const arcSteps = 20;
  const rings = stations.map((s) => buildFlatPrintRing(radiusAt(s), s - L * 0.5, arcSteps));
  const ringLen = rings[0].length;
  const pos = [];

  // Side quad strips (verified outward CCW)
  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    for (let j = 0; j < ringLen; j++) {
      const jNext = (j + 1) % ringLen;
      pushTri(pos, r0[j], r0[jNext], r1[jNext]);
      pushTri(pos, r0[j], r1[jNext], r1[j]);
    }
  }

  // Pommel endcap at z = -L/2 (-Z outward normal)
  const rStart = radiusAt(stations[0]);
  const pommelCenter = [0, rStart, stations[0] - L * 0.5];
  const firstRing = rings[0];
  for (let j = 0; j < ringLen; j++) {
    const jNext = (j + 1) % ringLen;
    pushTri(pos, pommelCenter, firstRing[jNext], firstRing[j]);
  }

  // Nose endcap at z = +L/2 (+Z outward normal)
  const lastS = stations[stations.length - 1];
  const rEnd = radiusAt(lastS);
  const noseCenter = [0, rEnd, L * 0.5];
  const lastRing = rings[rings.length - 1];
  for (let j = 0; j < ringLen; j++) {
    const jNext = (j + 1) % ringLen;
    pushTri(pos, noseCenter, lastRing[j], lastRing[jNext]);
  }

  const stylusGeo = finalizeGeometry(pos);

  let tetherGeo = null;
  if (cfg.stylusEyelet !== false) {
    const eyeletHeight = Math.min(3.2, R_grip * 0.88);
    const outerR = Math.max(5.2, Math.min(6.2, R_grip * 1.05));
    const holeR = 2.05;
    // Offset back so the 4.1mm hole sits clearly behind the pommel (-1.65mm solid neck)
    // while the outer ring overlaps >= 1.45mm into the solid pommel for strength
    const cz = -L * 0.5 - (holeR + 1.65);
    tetherGeo = buildFlatTetherEyelet(0, cz, outerR, holeR, eyeletHeight, 32);
  }

  return { stylusGeo, tetherGeo, metrics };
}

/**
 * Upright tail-down turned lathe stylus (stands vertically on flat flared base at Y = 0).
 * Keeps slope |dr/dy| <= 0.88 everywhere for support-free FDM printing.
 */
function buildUprightWand(metrics) {
  const { tipDiameterMm, pinLengthMm, gripDiameterMm, lengthMm } = metrics;
  const L = lengthMm;
  const R_grip = gripDiameterMm * 0.5;
  const tipR = tipDiameterMm * 0.5;
  // Cap neck radius so the whole pin section fits through narrow captive-ball slots
  const maxNeckR = Math.max(tipR * 1.04, ((metrics.targetOpeningMm || gripDiameterMm) - 0.42) * 0.5);
  const R_neck = Math.min(maxNeckR, Math.max(tipR * 1.25, tipR + 0.35));
  const R_base = Math.max(6.8, R_grip * 1.38);

  const flareEnd = Math.max(5.5, (R_base - R_grip) * 1.45);
  const gripEnd = Math.max(flareEnd + 16, L - pinLengthMm - 16);
  const grooveEnd = Math.max(flareEnd + 14, gripEnd - 2);
  const grooveStart = Math.max(flareEnd + 3, grooveEnd - 20);
  const pinStart = Math.max(gripEnd + 3, L - pinLengthMm);
  const tipStart = Math.max(pinStart + 1.5, L - tipR);

  const radiusAt = (y) => {
    if (y <= flareEnd) {
      const t = y / Math.max(1e-4, flareEnd);
      const ease = 0.5 - 0.5 * Math.cos(t * Math.PI);
      return R_base + (R_grip - R_base) * ease;
    }
    if (y <= gripEnd) {
      let r = R_grip;
      if (y >= grooveStart && y <= grooveEnd && grooveEnd > grooveStart) {
        const u = (y - grooveStart) / (grooveEnd - grooveStart);
        const wave = Math.sin(u * Math.PI * 5);
        r -= 0.28 * wave * wave;
      }
      return Math.max(tipR + 0.5, r);
    }
    if (y <= pinStart) {
      const t = (y - gripEnd) / Math.max(1e-4, pinStart - gripEnd);
      const ease = 0.5 - 0.5 * Math.cos(t * Math.PI);
      return R_grip + (R_neck - R_grip) * ease;
    }
    if (y <= tipStart) {
      const t = (y - pinStart) / Math.max(1e-4, tipStart - pinStart);
      return R_neck + (tipR - R_neck) * t;
    }
    const u = clamp((y - tipStart) / Math.max(1e-4, tipR), 0, 0.96);
    return Math.max(0.22, tipR * Math.sqrt(Math.max(0.02, 1 - u * u)));
  };

  const ySet = new Set([0]);
  for (let i = 1; i <= 10; i++) ySet.add((flareEnd * i) / 10);
  for (let i = 1; i <= 28; i++) ySet.add(flareEnd + ((gripEnd - flareEnd) * i) / 28);
  for (let i = 1; i <= 14; i++) ySet.add(gripEnd + ((pinStart - gripEnd) * i) / 14);
  for (let i = 1; i <= 10; i++) ySet.add(pinStart + ((tipStart - pinStart) * i) / 10);
  for (let i = 1; i <= 10; i++) ySet.add(tipStart + (tipR * 0.95 * i) / 10);
  const heights = Array.from(ySet)
    .filter((v) => v >= 0 && v < L)
    .sort((a, b) => a - b);

  const segs = 36;
  const rings = heights.map((y) => {
    const r = radiusAt(y);
    const ring = [];
    for (let j = 0; j < segs; j++) {
      const th = (j / segs) * Math.PI * 2;
      // z = -r*sin(th) => CCW viewed from +Y
      ring.push([r * Math.cos(th), y, -r * Math.sin(th)]);
    }
    return ring;
  });

  const pos = [];
  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    for (let j = 0; j < segs; j++) {
      const jNext = (j + 1) % segs;
      pushTri(pos, r0[j], r0[jNext], r1[jNext]);
      pushTri(pos, r0[j], r1[jNext], r1[j]);
    }
  }

  // Flat base cap at Y = 0 (-Y normal)
  const baseCenter = [0, 0, 0];
  const baseRing = rings[0];
  for (let j = 0; j < segs; j++) {
    const jNext = (j + 1) % segs;
    pushTri(pos, baseCenter, baseRing[jNext], baseRing[j]);
  }

  // Top spherical ball cap at Y = L (+Y normal)
  const topCenter = [0, L, 0];
  const topRing = rings[rings.length - 1];
  for (let j = 0; j < segs; j++) {
    const jNext = (j + 1) % segs;
    pushTri(pos, topCenter, topRing[j], topRing[jNext]);
  }

  return {
    stylusGeo: finalizeGeometry(pos),
    tetherGeo: null,
    metrics
  };
}

/**
 * Generates the matching 3D-printable tracing stylus BufferGeometry pair.
 * Never mutates vertices with a preview offset so exported STLs stay centered at (0,0,0).
 */
export function buildStylusModel(channelWidthMm, cfg = {}) {
  const metrics = computeStylusMetrics(channelWidthMm, cfg);
  if (cfg.stylusMode === 'upright_wand') {
    return buildUprightWand(metrics);
  }
  return buildFlatWand(metrics, cfg);
}
