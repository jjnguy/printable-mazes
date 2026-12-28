// qrCode.js
// Compact Maze-only URL codec (?m=...) and QR matrix generator for debossed side-wall QR codes.
// Pure ES module (uses global window.qrcode from qrcode-generator@1.4.4 for matrix generation).

export const MAKER_CANONICAL_URL = 'https://jjnguy.github.io/printable-mazes/';

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Encodes ONLY maze configuration into a compact, URL-safe, QR-friendly string.
 * Deliberately excludes stylus, chain, palette, wall height/thickness, and shape settings.
 * Format: seed~sizeMm~complexity[~flags36[~braidIdx[~portalCount]]]
 */
export function encodeMazeToCompactParam(cfg = {}, seed = 'star-42') {
  const seedRaw = String(seed || 'star-42').trim().slice(0, 24) || 'star-42';
  const seedEnc = encodeURIComponent(seedRaw).replace(/~/g, '%7E');
  const sizeMm = Math.round(clamp(Number(cfg.sizeMm ?? cfg.widthMm) || 120, 50, 210));
  const complexity = Math.round(clamp(Number(cfg.complexity) || 14, 5, 32));
  const twoSided = Boolean(cfg.twoSided);
  const captiveBall = Boolean(cfg.captiveBall || twoSided);
  const flags =
    (cfg.goalMode === 'outer_exit' ? 1 : 0) |
    (cfg.entrancePos === 'corners' ? 2 : 0) |
    (captiveBall ? 4 : 0) |
    (twoSided ? 8 : 0) |
    (cfg.qrCode ? 16 : 0);
  const braidIdx = Math.round(clamp(Number(cfg.braidPct) || 0, 0, 35) / 5);
  const portalCount = twoSided ? Math.round(clamp(Number(cfg.portalCount) || 1, 1, 6)) : 1;

  const parts = [
    seedEnc,
    String(sizeMm),
    String(complexity),
    flags.toString(36),
    String(braidIdx),
    String(portalCount)
  ];

  // Trim trailing defaults for shortest possible QR code version
  if (parts[5] === '1') {
    parts.pop();
    if (parts[4] === '0') {
      parts.pop();
      if (parts[3] === '0') {
        parts.pop();
      }
    }
  }

  return parts.join('~');
}

/**
 * Decodes a compact ?m=... maze parameter back into { seed, cfg }.
 * Returns null if the parameter is missing or malformed.
 */
export function decodeCompactMazeParam(paramStr) {
  if (!paramStr || typeof paramStr !== 'string') return null;
  const parts = paramStr.trim().split('~');
  if (parts.length < 3 || parts.length > 6) return null;

  try {
    const seed = decodeURIComponent(parts[0] || '').trim().slice(0, 24) || 'star-42';
    const sizeRaw = Number(parts[1]);
    const compRaw = Number(parts[2]);
    if (!Number.isFinite(sizeRaw) || !Number.isFinite(compRaw)) return null;

    const sizeMm = Math.round(clamp(sizeRaw, 50, 210));
    const complexity = Math.round(clamp(compRaw, 5, 32));
    const flags = parts[3] ? parseInt(parts[3], 36) : 0;
    if (!Number.isFinite(flags) || flags < 0) return null;

    const goalMode = (flags & 1) ? 'outer_exit' : 'center_star';
    const entrancePos = (flags & 2) ? 'corners' : 'bottom_center';
    const twoSided = Boolean(flags & 8);
    const captiveBall = Boolean((flags & 4) || twoSided);
    const qrCode = Boolean(flags & 16);

    const braidIdxRaw = parts[4] !== undefined ? parseInt(parts[4], 10) : 0;
    const braidPct = Number.isFinite(braidIdxRaw) ? Math.round(clamp(braidIdxRaw * 5, 0, 35)) : 0;

    const portalRaw = parts[5] !== undefined ? parseInt(parts[5], 10) : 1;
    const portalCount = twoSided && Number.isFinite(portalRaw)
      ? Math.round(clamp(portalRaw, 1, 6))
      : 1;

    return {
      seed,
      cfg: {
        sizeMm,
        complexity,
        goalMode,
        entrancePos,
        braidPct,
        captiveBall,
        twoSided,
        portalCount,
        qrCode
      }
    };
  } catch (err) {
    console.warn('Invalid ?m= maze parameter:', err);
    return null;
  }
}

/**
 * Always builds the canonical GitHub Pages maker URL encoded inside the printed QR code.
 */
export function buildCanonicalQrUrl(cfg = {}, seed = 'star-42') {
  return `${MAKER_CANONICAL_URL}?m=${encodeMazeToCompactParam({ ...cfg, qrCode: true }, seed)}`;
}

/**
 * Generates a QR code boolean module matrix using global window.qrcode (qrcode-generator@1.4.4).
 * Uses ECC 'M' when matrix stays <= 33x33 (Version <= 4), otherwise tries ECC 'L' for larger printable modules.
 */
export function generateQrMatrix(url) {
  if (typeof window === 'undefined' || typeof window.qrcode !== 'function') {
    throw new Error('QR generator library (qrcode-generator) is not loaded.');
  }
  const makeQr = (ecc) => {
    const qr = window.qrcode(0, ecc);
    qr.addData(url, 'Byte');
    qr.make();
    return qr;
  };

  let ecc = 'M';
  let qr = makeQr('M');
  if (qr.getModuleCount() > 33) {
    const qrL = makeQr('L');
    if (qrL.getModuleCount() < qr.getModuleCount()) {
      qr = qrL;
      ecc = 'L';
    }
  }

  const count = qr.getModuleCount();
  const version = Math.round((count - 17) / 4);
  const modules = new Array(count);
  for (let r = 0; r < count; r++) {
    const row = new Array(count);
    for (let c = 0; c < count; c++) {
      row[c] = Boolean(qr.isDark(r, c));
    }
    modules[r] = row;
  }

  return { url, count, version, ecc, modules };
}
