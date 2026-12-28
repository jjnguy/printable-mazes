// app.js — Printable Mazes Studio
// Three.js interactive preview, state/history/share codec, STL & Multi-Color ZIP export,
// and built-in watertight STL verification suite (window.__mazeStudioTest).

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  buildMazePrintModel,
  auditMazeConnectivity,
  exportGeometriesToBinarySTL,
  validateBinarySTL
} from './mazeGenerators.js?v=10';
import { buildStylusModel } from './stylusGenerator.js?v=10';
import { buildChainModel } from './chainGenerator.js?v=10';
import { initIntroModal } from './introModal.js?v=10';

const STORAGE_KEY_ACTIVE = 'printable_mazes_active_v1';
const STORAGE_KEY_HISTORY = 'printable_mazes_history_v1';
const MAX_HISTORY_STEPS = 100;

const PALETTES = {
  terracotta: {
    label: 'Terracotta Clay',
    monoBase: 0xc96448,
    monoMarker: 0xd87b60,
    monoWall: 0xe38a6e,
    monoStylus: 0xd87b60,
    monoBall: 0xf7efe6,
    monoChain: 0xd98a70,
    swapBase: 0x3b2c28,
    swapMarker: 0xd47254,
    swapWall: 0xf7efe6,
    swapStylus: 0xd47254,
    swapBall: 0xf5c542,
    swapChain: 0xd47254
  },
  slate: {
    label: 'Cobalt & Ice',
    monoBase: 0x4b69c9,
    monoMarker: 0x5c7be0,
    monoWall: 0x6f8eef,
    monoStylus: 0x5c7be0,
    monoBall: 0xf0f5ff,
    monoChain: 0x6f8eef,
    swapBase: 0x1e2b4f,
    swapMarker: 0x5e7ce2,
    swapWall: 0xeef4ff,
    swapStylus: 0x5e7ce2,
    swapBall: 0xfbbf24,
    swapChain: 0x5e7ce2
  },
  sage: {
    label: 'Sage Mint',
    monoBase: 0x4d8769,
    monoMarker: 0x5c9b7a,
    monoWall: 0x6cab8a,
    monoStylus: 0x5c9b7a,
    monoBall: 0xf4faf5,
    monoChain: 0x6cab8a,
    swapBase: 0x243d31,
    swapMarker: 0x5e9e7d,
    swapWall: 0xf2f7f0,
    swapStylus: 0x5e9e7d,
    swapBall: 0xf59e0b,
    swapChain: 0x5e9e7d
  },
  ivory: {
    label: 'Matte Ivory & Gold',
    monoBase: 0xe3ddd1,
    monoMarker: 0xd4b270,
    monoWall: 0xf4efe6,
    monoStylus: 0xd4b270,
    monoBall: 0xd49b38,
    monoChain: 0xd4b270,
    swapBase: 0xe9e3d8,
    swapMarker: 0xc8b89e,
    swapWall: 0xd49b38,
    swapStylus: 0xd49b38,
    swapBall: 0x3b4863,
    swapChain: 0xd49b38
  },
  obsidian: {
    label: 'Obsidian & Gold',
    monoBase: 0x2a313f,
    monoMarker: 0x47546e,
    monoWall: 0x3b4457,
    monoStylus: 0x47546e,
    monoBall: 0xf0b429,
    monoChain: 0x60708f,
    swapBase: 0x1f2430,
    swapMarker: 0xf0b429,
    swapWall: 0x60708f,
    swapStylus: 0xf0b429,
    swapBall: 0xf8fafc,
    swapChain: 0xf0b429
  }
};

function createDefaultConfig() {
  return {
    shape: 'rect', // 'rect' | 'polar'
    goalMode: 'center_star', // 'center_star' | 'outer_exit'
    widthMm: 120,
    depthMm: 120,
    complexity: 14, // cols (5..32) or rings (4..18)
    algorithm: 'backtracker', // 'backtracker' | 'kruskal' | 'prim' | 'hunt_kill'
    braidPct: 0,
    wallHeightMm: 4.0,
    wallThicknessMm: 1.6,
    outerWallExtraMm: 0.6,
    baseHeightMm: 2.0,
    wallJoin: 'round', // 'round' | 'square'
    hangingLoop: 'none', // 'none' | 'top_left' | 'top_center' | 'bottom_left'
    entrancePos: 'bottom_center', // 'bottom_center' | 'corners'
    markerRaiseMm: 1.2,
    captiveBall: false,
    ballClearanceMm: 0.22,
    twoSided: false,
    portalCount: 1,
    stylusMode: 'flat_wand', // 'flat_wand' | 'upright_wand'
    stylusTipRatio: 62,
    stylusLengthMm: 95,
    stylusGripMm: 9.5,
    stylusEyelet: true,
    stylusChain: false,
    chainLengthMm: 230,
    chainClearanceMm: 0.35
  };
}

const PRESETS = {
  'pocket-kids': {
    seed: 'kids-1',
    palette: 'sage',
    cfg: {
      shape: 'rect',
      goalMode: 'center_star',
      widthMm: 85,
      depthMm: 85,
      complexity: 8,
      algorithm: 'backtracker',
      braidPct: 0,
      wallHeightMm: 3.5,
      wallThicknessMm: 1.8,
      outerWallExtraMm: 0.6,
      baseHeightMm: 2.0,
      wallJoin: 'round',
      hangingLoop: 'none',
      entrancePos: 'bottom_center',
      markerRaiseMm: 1.2,
      stylusMode: 'flat_wand',
      stylusTipRatio: 62,
      stylusLengthMm: 80,
      stylusGripMm: 9.5,
      stylusEyelet: true
    }
  },
  'classic-star': {
    seed: 'star-42',
    palette: 'terracotta',
    cfg: createDefaultConfig()
  },
  'circular-star': {
    seed: 'ring-88',
    palette: 'obsidian',
    cfg: {
      shape: 'polar',
      goalMode: 'center_star',
      widthMm: 135,
      depthMm: 135,
      complexity: 8,
      algorithm: 'prim',
      braidPct: 0,
      wallHeightMm: 4.5,
      wallThicknessMm: 1.6,
      outerWallExtraMm: 0.8,
      baseHeightMm: 2.2,
      wallJoin: 'round',
      hangingLoop: 'none',
      entrancePos: 'bottom_center',
      markerRaiseMm: 1.4,
      stylusMode: 'flat_wand',
      stylusTipRatio: 60,
      stylusLengthMm: 95,
      stylusGripMm: 9.5,
      stylusEyelet: true
    }
  },
  'expert-24': {
    seed: 'pro-24',
    palette: 'slate',
    cfg: {
      shape: 'rect',
      goalMode: 'outer_exit',
      widthMm: 175,
      depthMm: 175,
      complexity: 24,
      algorithm: 'hunt_kill',
      braidPct: 10,
      wallHeightMm: 3.8,
      wallThicknessMm: 1.4,
      outerWallExtraMm: 0.6,
      baseHeightMm: 2.0,
      wallJoin: 'square',
      hangingLoop: 'none',
      entrancePos: 'corners',
      markerRaiseMm: 1.2,
      stylusMode: 'flat_wand',
      stylusTipRatio: 60,
      stylusLengthMm: 105,
      stylusGripMm: 9.5,
      stylusEyelet: true
    }
  },
  'travel-tether': {
    seed: 'trip-7',
    palette: 'ivory',
    cfg: {
      shape: 'rect',
      goalMode: 'outer_exit',
      widthMm: 85,
      depthMm: 85,
      complexity: 10,
      algorithm: 'kruskal',
      braidPct: 10,
      wallHeightMm: 3.5,
      wallThicknessMm: 1.4,
      outerWallExtraMm: 0.6,
      baseHeightMm: 1.8,
      wallJoin: 'round',
      hangingLoop: 'top_left',
      entrancePos: 'bottom_center',
      markerRaiseMm: 1.1,
      stylusMode: 'flat_wand',
      stylusTipRatio: 62,
      stylusLengthMm: 80,
      stylusGripMm: 8.5,
      stylusEyelet: true
    }
  },
  'captive-ball': {
    seed: 'roller-12',
    palette: 'slate',
    cfg: {
      ...createDefaultConfig(),
      shape: 'rect',
      goalMode: 'center_star',
      widthMm: 125,
      depthMm: 125,
      complexity: 12,
      algorithm: 'backtracker',
      braidPct: 0,
      wallHeightMm: 9.0,
      wallThicknessMm: 1.6,
      outerWallExtraMm: 0.6,
      baseHeightMm: 2.0,
      wallJoin: 'round',
      hangingLoop: 'none',
      entrancePos: 'bottom_center',
      markerRaiseMm: 1.2,
      captiveBall: true,
      ballClearanceMm: 0.22,
      stylusMode: 'flat_wand',
      stylusTipRatio: 62,
      stylusLengthMm: 95,
      stylusGripMm: 9.5,
      stylusEyelet: true
    }
  },
  'chained-travel': {
    seed: 'chain-9',
    palette: 'sage',
    cfg: {
      ...createDefaultConfig(),
      shape: 'rect',
      goalMode: 'center_star',
      widthMm: 105,
      depthMm: 105,
      complexity: 10,
      algorithm: 'backtracker',
      braidPct: 0,
      wallHeightMm: 4.0,
      wallThicknessMm: 1.6,
      outerWallExtraMm: 0.6,
      baseHeightMm: 2.0,
      wallJoin: 'round',
      hangingLoop: 'none',
      entrancePos: 'bottom_center',
      markerRaiseMm: 1.2,
      captiveBall: false,
      ballClearanceMm: 0.22,
      stylusMode: 'flat_wand',
      stylusTipRatio: 62,
      stylusLengthMm: 85,
      stylusGripMm: 9.0,
      stylusEyelet: false,
      stylusChain: true,
      chainLengthMm: 320,
      chainClearanceMm: 0.35
    }
  },
  'two-sided-flip': {
    seed: 'flip-33',
    palette: 'slate',
    cfg: {
      ...createDefaultConfig(),
      shape: 'rect',
      goalMode: 'center_star',
      widthMm: 120,
      depthMm: 120,
      complexity: 10,
      algorithm: 'backtracker',
      braidPct: 0,
      wallHeightMm: 9.0,
      wallThicknessMm: 1.6,
      outerWallExtraMm: 0.6,
      baseHeightMm: 2.0,
      wallJoin: 'round',
      hangingLoop: 'none',
      entrancePos: 'bottom_center',
      markerRaiseMm: 1.2,
      captiveBall: true,
      ballClearanceMm: 0.22,
      twoSided: true,
      portalCount: 3,
      stylusMode: 'flat_wand',
      stylusTipRatio: 62,
      stylusLengthMm: 95,
      stylusGripMm: 9.5,
      stylusEyelet: true
    }
  }
};

const VALID_ENUMS = {
  shape: ['rect', 'polar'],
  goalMode: ['center_star', 'outer_exit'],
  algorithm: ['backtracker', 'kruskal', 'prim', 'hunt_kill'],
  wallJoin: ['round', 'square'],
  hangingLoop: ['none', 'top_left', 'top_center', 'bottom_left'],
  entrancePos: ['bottom_center', 'corners'],
  stylusMode: ['flat_wand', 'upright_wand'],
  viewMode: ['studio', 'top', 'layers']
};

const SHARE_KEY_MAP = [
  ['shape', 'sh'],
  ['goalMode', 'gm'],
  ['widthMm', 'w'],
  ['depthMm', 'd'],
  ['complexity', 'cx'],
  ['algorithm', 'al'],
  ['braidPct', 'br'],
  ['wallHeightMm', 'wh'],
  ['wallThicknessMm', 'wt'],
  ['outerWallExtraMm', 'ow'],
  ['baseHeightMm', 'bh'],
  ['wallJoin', 'wj'],
  ['hangingLoop', 'hl'],
  ['entrancePos', 'ep'],
  ['markerRaiseMm', 'mr'],
  ['captiveBall', 'cb'],
  ['ballClearanceMm', 'bc'],
  ['twoSided', 'ts'],
  ['portalCount', 'pc'],
  ['stylusMode', 'sm'],
  ['stylusTipRatio', 'tr'],
  ['stylusLengthMm', 'sl'],
  ['stylusGripMm', 'sg'],
  ['stylusEyelet', 'se'],
  ['stylusChain', 'sc'],
  ['chainLengthMm', 'cl'],
  ['chainClearanceMm', 'cg']
];

const state = {
  seed: 'star-42',
  palette: 'terracotta',
  viewMode: 'studio',
  squareLock: true,
  showBuildPlate: true,
  showStylus: true,
  showSolution: false,
  wireframe: false,
  flipPreview: false,
  rightCollapsedDesktop: false,
  mobileOpenDrawer: null,
  activePreset: 'classic-star',
  cfg: createDefaultConfig(),
  lastMaze: null,
  lastStylus: null,
  lastChain: null
};

const historyState = {
  entries: [],
  index: -1,
  debounceTimer: null,
  pendingDirty: false,
  suppressRecord: false
};

let scene, camera, renderer, orbit;
let previewRoot, mazeGroup, stylusGroup, chainGroup, solutionGroup, plateGroup;
let materials = null;
let rebuildTimer = null;
let introModalController = null;

/* ============================================================================
 * Sanitization, Persistence (localStorage), Shareable URL & Undo/Redo
 * ============================================================================ */

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeConfigObject(rawCfg) {
  const def = createDefaultConfig();
  const c = rawCfg && typeof rawCfg === 'object' ? rawCfg : {};
  const pick = (key) => (VALID_ENUMS[key].includes(c[key]) ? c[key] : def[key]);
  const shape = pick('shape');
  const maxComplexity = shape === 'polar' ? 18 : 32;
  const minComplexity = shape === 'polar' ? 4 : 5;
  const rawComp = c.complexity !== undefined ? c.complexity : (shape === 'polar' ? 8 : def.complexity);

  const out = {
    shape,
    goalMode: pick('goalMode'),
    widthMm: clampNum(c.widthMm, 50, 210, def.widthMm),
    depthMm: clampNum(c.depthMm, 50, 210, def.depthMm),
    complexity: Math.round(clampNum(rawComp, minComplexity, maxComplexity, shape === 'polar' ? 8 : def.complexity)),
    algorithm: pick('algorithm'),
    braidPct: Math.round(clampNum(c.braidPct, 0, 35, def.braidPct)),
    wallHeightMm: clampNum(c.wallHeightMm, 1.5, 16.0, def.wallHeightMm),
    wallThicknessMm: clampNum(c.wallThicknessMm, 0.8, 4.0, def.wallThicknessMm),
    outerWallExtraMm: clampNum(c.outerWallExtraMm, 0.0, 2.4, def.outerWallExtraMm),
    baseHeightMm: clampNum(c.baseHeightMm, 1.0, 5.0, def.baseHeightMm),
    wallJoin: pick('wallJoin'),
    hangingLoop: pick('hangingLoop'),
    entrancePos: pick('entrancePos'),
    markerRaiseMm: clampNum(c.markerRaiseMm, 0.4, 3.0, def.markerRaiseMm),
    captiveBall: typeof c.captiveBall === 'boolean' ? c.captiveBall : def.captiveBall,
    ballClearanceMm: Number(clampNum(c.ballClearanceMm, 0.16, 0.40, def.ballClearanceMm).toFixed(2)),
    twoSided: typeof c.twoSided === 'boolean' ? c.twoSided : def.twoSided,
    portalCount: Math.round(clampNum(c.portalCount, 1, 6, def.portalCount)),
    stylusMode: pick('stylusMode'),
    stylusTipRatio: Math.round(clampNum(c.stylusTipRatio, 40, 80, def.stylusTipRatio)),
    stylusLengthMm: Math.round(clampNum(c.stylusLengthMm, 60, 140, def.stylusLengthMm)),
    stylusGripMm: clampNum(c.stylusGripMm, 7.0, 14.0, def.stylusGripMm),
    stylusEyelet: typeof c.stylusEyelet === 'boolean' ? c.stylusEyelet : def.stylusEyelet,
    stylusChain: typeof c.stylusChain === 'boolean' ? c.stylusChain : def.stylusChain,
    chainLengthMm: Math.round(clampNum(c.chainLengthMm, 140, 520, def.chainLengthMm) / 10) * 10,
    chainClearanceMm: Number((Math.round(clampNum(c.chainClearanceMm, 0.25, 0.50, def.chainClearanceMm) / 0.05) * 0.05).toFixed(2))
  };

  if (out.shape === 'polar') {
    out.captiveBall = false;
    out.twoSided = false;
  }
  if (out.twoSided) out.captiveBall = true;
  if (out.markerRaiseMm > out.wallHeightMm - 0.35) {
    out.markerRaiseMm = Math.max(0.4, Number((out.wallHeightMm - 0.35).toFixed(2)));
  }
  return out;
}

function sanitizeSnapshot(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const seed = typeof raw.seed === 'string' && raw.seed.trim() ? raw.seed.trim().slice(0, 24) : 'star-42';
  const palette = typeof raw.palette === 'string' && Object.prototype.hasOwnProperty.call(PALETTES, raw.palette)
    ? raw.palette
    : 'terracotta';
  return {
    seed,
    palette,
    cfg: sanitizeConfigObject(raw.cfg)
  };
}

function extractSnapshot() {
  return {
    seed: state.seed,
    palette: state.palette,
    cfg: { ...state.cfg }
  };
}

function detectMatchingPreset(snap) {
  if (!snap) return null;
  for (const [key, preset] of Object.entries(PRESETS)) {
    const cleanPreset = sanitizeSnapshot(preset);
    if (cleanPreset && snapshotsAreEqual(snap, cleanPreset)) return key;
  }
  return null;
}

function applySnapshotToState(snap) {
  const clean = sanitizeSnapshot(snap);
  if (!clean) return;
  state.seed = clean.seed;
  state.palette = clean.palette;
  state.cfg = { ...clean.cfg };
  state.squareLock = state.cfg.shape === 'rect' && Math.abs(state.cfg.widthMm - state.cfg.depthMm) < 0.5;
  state.activePreset = detectMatchingPreset(clean);
}

function snapshotsAreEqual(a, b) {
  if (!a || !b) return false;
  if (a.seed !== b.seed || a.palette !== b.palette) return false;
  for (const [k] of SHARE_KEY_MAP) {
    if (a.cfg[k] !== b.cfg[k]) return false;
  }
  return true;
}

function encodeSnapshotToShareParam(snap) {
  const def = createDefaultConfig();
  const compactCfg = {};
  for (const [fullKey, shortKey] of SHARE_KEY_MAP) {
    if (snap.cfg[fullKey] !== def[fullKey]) compactCfg[shortKey] = snap.cfg[fullKey];
  }
  const payload = { v: 1, s: snap.seed };
  if (snap.palette !== 'terracotta') payload.p = snap.palette;
  if (Object.keys(compactCfg).length > 0) payload.c = compactCfg;

  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeShareParamToSnapshot(paramStr) {
  if (!paramStr || typeof paramStr !== 'string') return null;
  try {
    const b64 = paramStr.trim().replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const obj = JSON.parse(new TextDecoder().decode(bytes));
    if (!obj || typeof obj !== 'object') return null;

    const expandedCfg = {};
    if (obj.c && typeof obj.c === 'object') {
      for (const [fullKey, shortKey] of SHARE_KEY_MAP) {
        if (Object.prototype.hasOwnProperty.call(obj.c, shortKey)) expandedCfg[fullKey] = obj.c[shortKey];
        else if (Object.prototype.hasOwnProperty.call(obj.c, fullKey)) expandedCfg[fullKey] = obj.c[fullKey];
      }
    }
    return sanitizeSnapshot({ seed: obj.s, palette: obj.p, cfg: expandedCfg });
  } catch (err) {
    console.warn('Invalid share parameter:', err);
    return null;
  }
}

function buildShareUrlForSnapshot(snap) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('c', encodeSnapshotToShareParam(snap));
  return url.toString();
}

function persistActiveState() {
  try {
    window.localStorage.setItem(
      STORAGE_KEY_ACTIVE,
      JSON.stringify({
        snapshot: extractSnapshot(),
        viewMode: state.viewMode,
        showBuildPlate: state.showBuildPlate,
        showStylus: state.showStylus,
        showSolution: state.showSolution,
        wireframe: state.wireframe,
        rightCollapsedDesktop: state.rightCollapsedDesktop,
        squareLock: state.squareLock
      })
    );
  } catch (e) {}
}

function persistHistoryState() {
  try {
    window.localStorage.setItem(
      STORAGE_KEY_HISTORY,
      JSON.stringify({
        entries: historyState.entries,
        index: historyState.index
      })
    );
  } catch (e) {}
}

function syncHistoryButtonsUI() {
  const undoBtn = document.getElementById('btnUndo');
  const redoBtn = document.getElementById('btnRedo');
  if (undoBtn) undoBtn.disabled = historyState.index <= 0 && !historyState.pendingDirty;
  if (redoBtn) redoBtn.disabled = historyState.index >= historyState.entries.length - 1;
}

function pushHistorySnapshotNow() {
  clearTimeout(historyState.debounceTimer);
  historyState.debounceTimer = null;
  historyState.pendingDirty = false;
  if (historyState.suppressRecord) return;

  const snap = extractSnapshot();
  const head = historyState.entries[historyState.index];
  if (head && snapshotsAreEqual(head, snap)) {
    persistActiveState();
    syncHistoryButtonsUI();
    return;
  }

  const next = historyState.entries.slice(0, historyState.index + 1);
  next.push(snap);
  if (next.length > MAX_HISTORY_STEPS) next.splice(0, next.length - MAX_HISTORY_STEPS);
  historyState.entries = next;
  historyState.index = next.length - 1;
  persistHistoryState();
  persistActiveState();
  syncHistoryButtonsUI();
}

function scheduleHistoryCommit(delayMs = 340) {
  historyState.pendingDirty = true;
  syncHistoryButtonsUI();
  clearTimeout(historyState.debounceTimer);
  historyState.debounceTimer = setTimeout(pushHistorySnapshotNow, delayMs);
}

function flushPendingHistoryBeforeDiscreteChange() {
  if (historyState.pendingDirty) pushHistorySnapshotNow();
}

function stepHistory(delta) {
  if (historyState.pendingDirty) pushHistorySnapshotNow();
  const targetIdx = historyState.index + delta;
  if (targetIdx < 0 || targetIdx >= historyState.entries.length) return;

  historyState.index = targetIdx;
  historyState.suppressRecord = true;
  try {
    applySnapshotToState(historyState.entries[targetIdx]);
    persistHistoryState();
    persistActiveState();
    applyMaterialPalette();
    syncUIFromState();
    syncHistoryButtonsUI();
    rebuildNow(false);
    showToast(`${delta < 0 ? '↶ Undo' : '↷ Redo'} (${targetIdx + 1} / ${historyState.entries.length})`, 1400);
  } finally {
    historyState.suppressRecord = false;
  }
}

function hydrateStateFromUrlAndStorage() {
  let loadedFromShareUrl = false;
  let invalidShareUrl = false;

  try {
    const rawSaved = window.localStorage.getItem(STORAGE_KEY_ACTIVE);
    if (rawSaved) {
      const parsed = JSON.parse(rawSaved);
      if (parsed && typeof parsed === 'object') {
        if (parsed.snapshot) applySnapshotToState(parsed.snapshot);
        if (VALID_ENUMS.viewMode.includes(parsed.viewMode)) state.viewMode = parsed.viewMode;
        if (typeof parsed.showBuildPlate === 'boolean') state.showBuildPlate = parsed.showBuildPlate;
        if (typeof parsed.showStylus === 'boolean') state.showStylus = parsed.showStylus;
        if (typeof parsed.showSolution === 'boolean') state.showSolution = parsed.showSolution;
        if (typeof parsed.wireframe === 'boolean') state.wireframe = parsed.wireframe;
        if (typeof parsed.rightCollapsedDesktop === 'boolean') state.rightCollapsedDesktop = parsed.rightCollapsedDesktop;
        if (typeof parsed.squareLock === 'boolean') state.squareLock = parsed.squareLock;
      }
    }
  } catch (e) {}

  try {
    const rawHist = window.localStorage.getItem(STORAGE_KEY_HISTORY);
    if (rawHist) {
      const h = JSON.parse(rawHist);
      if (Array.isArray(h.entries) && h.entries.length > 0) {
        historyState.entries = h.entries.map(sanitizeSnapshot).filter(Boolean).slice(-MAX_HISTORY_STEPS);
        historyState.index = Math.min(historyState.entries.length - 1, Math.max(0, Number(h.index) || 0));
      }
    }
  } catch (e) {}

  const shareParam = new URLSearchParams(window.location.search).get('c');
  if (shareParam) {
    const sharedSnap = decodeShareParamToSnapshot(shareParam);
    if (sharedSnap) {
      applySnapshotToState(sharedSnap);
      loadedFromShareUrl = true;
    } else {
      invalidShareUrl = true;
    }
  }

  state.activePreset = detectMatchingPreset(extractSnapshot());

  if (historyState.entries.length === 0) {
    historyState.entries = [extractSnapshot()];
    historyState.index = 0;
  } else if (loadedFromShareUrl) {
    pushHistorySnapshotNow();
  }
  syncHistoryButtonsUI();
  return { loadedFromShareUrl, invalidShareUrl };
}

async function copyShareLinkToClipboard() {
  flushPendingHistoryBeforeDiscreteChange();
  const shareUrl = buildShareUrlForSnapshot(extractSnapshot());
  const labelEl = document.getElementById('shareBtnLabel');
  const btn = document.getElementById('btnShare');
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(shareUrl);
    } else {
      const ta = document.createElement('textarea');
      ta.value = shareUrl;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    if (labelEl) labelEl.textContent = 'Copied!';
    if (btn) btn.classList.add('btn-share-copied');
    showToast('🔗 Shareable link copied to clipboard!');
    setTimeout(() => {
      if (labelEl) labelEl.textContent = 'Share';
      if (btn) btn.classList.remove('btn-share-copied');
    }, 1800);
  } catch (err) {
    showToast('Could not copy automatically — copy the URL from your address bar.', 3500);
  }
}

/* ============================================================================
 * Three.js Scene, Build Plate & Camera Setup
 * ============================================================================ */

function buildPrintBedReference(bedSizeMm = 220) {
  const group = new THREE.Group();
  const plateGeo = new THREE.BoxGeometry(bedSizeMm, 1.2, bedSizeMm);
  plateGeo.translate(0, -0.62, 0);
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0x141923,
    roughness: 0.78,
    metalness: 0.15
  });
  const plateMesh = new THREE.Mesh(plateGeo, plateMat);
  plateMesh.receiveShadow = true;
  group.add(plateMesh);

  const gridMinor = new THREE.GridHelper(bedSizeMm, 22, 0x3b4a68, 0x222b3c);
  gridMinor.position.y = -0.01;
  group.add(gridMinor);

  const half = bedSizeMm / 2;
  const borderPts = [
    new THREE.Vector3(-half, 0.03, -half),
    new THREE.Vector3(half, 0.03, -half),
    new THREE.Vector3(half, 0.03, half),
    new THREE.Vector3(-half, 0.03, half),
    new THREE.Vector3(-half, 0.03, -half)
  ];
  const borderLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(borderPts),
    new THREE.LineBasicMaterial({ color: 0x4f6899 })
  );
  group.add(borderLine);
  return group;
}

function initScene() {
  const container = document.getElementById('canvasContainer');
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0c1018);

  camera = new THREE.PerspectiveCamera(38, Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight), 0.5, 2000);
  camera.position.set(0, 185, 165);

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  container.appendChild(renderer.domElement);

  orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.08;
  orbit.maxPolarAngle = Math.PI * 0.495;
  orbit.minDistance = 35;
  orbit.maxDistance = 680;
  orbit.target.set(0, 2, 0);

  const hemi = new THREE.HemisphereLight(0xeef4ff, 0x1b2230, 0.92);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfffaf0, 1.75);
  keyLight.position.set(95, 165, 105);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 20;
  keyLight.shadow.camera.far = 580;
  const d = 175;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rakeLight = new THREE.DirectionalLight(0xc7d8ff, 0.85);
  rakeLight.position.set(-125, 55, -95);
  scene.add(rakeLight);

  const rimLight = new THREE.DirectionalLight(0xffeedd, 0.45);
  rimLight.position.set(20, 80, -145);
  scene.add(rimLight);

  const underLight = new THREE.DirectionalLight(0xdbe8ff, 0.55);
  underLight.position.set(-50, -140, 60);
  scene.add(underLight);

  materials = {
    base: new THREE.MeshPhysicalMaterial({ color: 0xc96448, roughness: 0.44, metalness: 0.04, clearcoat: 0.14 }),
    marker: new THREE.MeshPhysicalMaterial({ color: 0xd87b60, roughness: 0.34, metalness: 0.08, clearcoat: 0.22 }),
    wall: new THREE.MeshPhysicalMaterial({ color: 0xe38a6e, roughness: 0.30, metalness: 0.08, clearcoat: 0.26 }),
    stylus: new THREE.MeshPhysicalMaterial({ color: 0xd87b60, roughness: 0.28, metalness: 0.08, clearcoat: 0.28 }),
    chain: new THREE.MeshPhysicalMaterial({ color: 0xd98a70, roughness: 0.34, metalness: 0.12, clearcoat: 0.24 }),
    ball: new THREE.MeshPhysicalMaterial({ color: 0xf7efe6, roughness: 0.22, metalness: 0.14, clearcoat: 0.42 }),
    solution: new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.65,
      roughness: 0.25,
      metalness: 0.1
    })
  };

  plateGroup = buildPrintBedReference(220);
  scene.add(plateGroup);

  previewRoot = new THREE.Group();
  scene.add(previewRoot);
  mazeGroup = new THREE.Group();
  stylusGroup = new THREE.Group();
  chainGroup = new THREE.Group();
  solutionGroup = new THREE.Group();
  previewRoot.add(mazeGroup);
  previewRoot.add(stylusGroup);
  previewRoot.add(chainGroup);
  previewRoot.add(solutionGroup);

  window.addEventListener('resize', onWindowResize);
  const animate = () => {
    requestAnimationFrame(animate);
    orbit.update();
    renderer.render(scene, camera);
  };
  animate();
}

function onWindowResize() {
  if (!renderer || !camera) return;
  const container = document.getElementById('canvasContainer');
  const w = Math.max(1, container.clientWidth);
  const h = Math.max(1, container.clientHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}

function applyMaterialPalette() {
  if (!materials) return;
  const pal = PALETTES[state.palette] || PALETTES.terracotta;
  const layersMode = state.viewMode === 'layers';

  materials.base.color.setHex(layersMode ? pal.swapBase : pal.monoBase);
  materials.marker.color.setHex(layersMode ? pal.swapMarker : pal.monoMarker);
  materials.wall.color.setHex(layersMode ? pal.swapWall : pal.monoWall);
  materials.stylus.color.setHex(layersMode ? pal.swapStylus : pal.monoStylus);
  materials.chain.color.setHex(layersMode ? pal.swapChain : pal.monoChain);
  materials.ball.color.setHex(layersMode ? pal.swapBall : pal.monoBall);

  for (const m of [materials.base, materials.marker, materials.wall, materials.stylus, materials.chain, materials.ball]) {
    m.wireframe = state.wireframe;
  }
}

function applyPreviewFlip() {
  if (!previewRoot || !orbit) return;
  const isTwoSided = Boolean(state.cfg.twoSided);
  if (!isTwoSided) state.flipPreview = false;
  orbit.maxPolarAngle = isTwoSided ? Math.PI * 0.96 : Math.PI * 0.495;
  previewRoot.rotation.z = state.flipPreview ? Math.PI : 0;
  previewRoot.position.y = state.flipPreview ? (state.lastMaze?.stats?.totalHeightMm || 0) : 0;
  const btnFlip = document.getElementById('btnFlipView');
  if (btnFlip) {
    btnFlip.classList.toggle('hidden-control', !isTwoSided);
    btnFlip.classList.toggle('active', state.flipPreview);
    btnFlip.textContent = state.flipPreview ? '🔄 Side B (Goal)' : '🔄 Flip Side';
  }
}

function frameCameraForView() {
  if (!camera || !orbit) return;
  const box = new THREE.Box3();
  if (mazeGroup && mazeGroup.children.length > 0) box.expandByObject(mazeGroup);
  if (chainGroup && chainGroup.visible && chainGroup.children.length > 0) box.expandByObject(chainGroup);
  if (state.showStylus && stylusGroup && stylusGroup.children.length > 0) box.expandByObject(stylusGroup);
  if (box.isEmpty()) {
    box.set(new THREE.Vector3(-60, 0, -60), new THREE.Vector3(60, 8, 60));
  }

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const aspect = Math.max(0.35, camera.aspect || 1);
  const vHalfRad = THREE.MathUtils.degToRad(camera.fov * 0.5);
  const hHalfRad = Math.atan(Math.tan(vHalfRad) * aspect);

  // Account for narrow portrait phone aspect ratios and top/bottom mobile floating overlays
  const isPortraitMobile = aspect < 0.85;
  const mobilePad = isPortraitMobile ? 1.18 : 1.0;
  const fitHoriz = (size.x * 0.62 * mobilePad) / Math.tan(hHalfRad);
  const fitVert = (Math.max(size.z, size.y * 1.35) * 0.72 * mobilePad) / Math.tan(vHalfRad);
  const dist = Math.max(85, fitHoriz, fitVert);

  // Shift target slightly toward +Z on portrait phones so the maze sits higher above bottom toolbars/drawers
  const targetZ = isPortraitMobile ? center.z + size.z * 0.12 : center.z;
  orbit.target.set(center.x, Math.max(0, center.y * 0.35), targetZ);
  if (state.viewMode === 'top') {
    camera.position.set(center.x, dist * 1.14, targetZ + 0.01);
  } else {
    camera.position.set(center.x - dist * 0.12, dist * 0.82, targetZ + dist * 0.74);
  }
  orbit.update();
}

/* ============================================================================
 * Geometry Disposal, Live Rebuild & Solution Path Tube Builder
 * ============================================================================ */

function clearGroupMeshes(group, disposeGeo = true) {
  const disposed = new Set();
  while (group.children.length > 0) {
    const child = group.children.pop();
    if (disposeGeo && child.geometry && !disposed.has(child.geometry)) {
      disposed.add(child.geometry);
      child.geometry.dispose();
    }
  }
}

function buildSolutionRibbon(points3D, channelWidthMm) {
  clearGroupMeshes(solutionGroup, true);
  if (!points3D || points3D.length < 2) return;

  const radius = Math.max(0.45, Math.min(1.4, channelWidthMm * 0.16));
  const sphereGeo = new THREE.SphereGeometry(radius, 10, 8);
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < points3D.length; i++) {
    const pt = points3D[i];
    const dot = new THREE.Mesh(sphereGeo, materials.solution);
    dot.position.copy(pt);
    solutionGroup.add(dot);

    if (i < points3D.length - 1) {
      const next = points3D[i + 1];
      const delta = new THREE.Vector3().subVectors(next, pt);
      const len = delta.length();
      if (len < 0.05) continue;
      const segGeo = new THREE.CylinderGeometry(radius, radius, len, 8, 1);
      const segMesh = new THREE.Mesh(segGeo, materials.solution);
      segMesh.position.copy(pt).addScaledVector(delta, 0.5);
      segMesh.quaternion.setFromUnitVectors(up, delta.normalize());
      solutionGroup.add(segMesh);
    }
  }
}

function rebuildNow(reframe = false) {
  try {
    const mazeModel = buildMazePrintModel({ ...state.cfg, seed: state.seed });
    if (!mazeModel) return;

    const stylusOpeningMm = mazeModel.ballMetrics
      ? mazeModel.ballMetrics.slotWidthMm
      : mazeModel.stats.channelWidthMm;
    const stylusCfg = mazeModel.ballMetrics
      ? { ...state.cfg, wallHeightMm: mazeModel.stats.effectiveWallHeightMm, stylusEyelet: state.cfg.stylusChain ? false : state.cfg.stylusEyelet }
      : { ...state.cfg, stylusEyelet: state.cfg.stylusChain ? false : state.cfg.stylusEyelet };
    const stylusModel = buildStylusModel(stylusOpeningMm, stylusCfg);

    clearGroupMeshes(mazeGroup, true);
    clearGroupMeshes(stylusGroup, true);
    clearGroupMeshes(chainGroup, true);

    if (mazeModel.baseGeo) {
      const m = new THREE.Mesh(mazeModel.baseGeo, materials.base);
      m.castShadow = true;
      m.receiveShadow = true;
      mazeGroup.add(m);
    }
    if (mazeModel.markerGeo) {
      const m = new THREE.Mesh(mazeModel.markerGeo, materials.marker);
      m.castShadow = true;
      m.receiveShadow = true;
      mazeGroup.add(m);
    }
    if (mazeModel.wallGeo) {
      const m = new THREE.Mesh(mazeModel.wallGeo, materials.wall);
      m.castShadow = true;
      m.receiveShadow = true;
      mazeGroup.add(m);
    }
    if (mazeModel.ballGeo) {
      const m = new THREE.Mesh(mazeModel.ballGeo, materials.ball);
      m.castShadow = true;
      m.receiveShadow = true;
      mazeGroup.add(m);
    }

    let chainModel = null;
    if (state.cfg.stylusChain) {
      chainModel = buildChainModel(mazeModel, stylusModel, state.cfg);
      stylusGroup.position.set(chainModel.stylusLayout.xSty, 0, -chainModel.stylusLayout.ySty);
      if (chainModel.chainGeo) {
        const cm = new THREE.Mesh(chainModel.chainGeo, materials.chain);
        cm.castShadow = true;
        cm.receiveShadow = true;
        chainGroup.add(cm);
      }
      chainGroup.visible = true;
      stylusGroup.visible = true;
    } else {
      chainGroup.visible = false;
      // Offset stylus preview group neatly beside the maze without mutating stylusGeo vertices!
      const xOffset = mazeModel.stats.widthMm * 0.5 + Math.max(15, stylusModel.metrics.gripDiameterMm * 1.55);
      stylusGroup.position.set(xOffset, 0, 0);
      stylusGroup.visible = state.showStylus;
    }

    if (stylusModel.stylusGeo) {
      const sm = new THREE.Mesh(stylusModel.stylusGeo, materials.stylus);
      sm.castShadow = true;
      sm.receiveShadow = true;
      stylusGroup.add(sm);
    }
    if (stylusModel.tetherGeo) {
      const tm = new THREE.Mesh(stylusModel.tetherGeo, materials.stylus);
      tm.castShadow = true;
      tm.receiveShadow = true;
      stylusGroup.add(tm);
    }

    buildSolutionRibbon(mazeModel.solutionPoints3D, mazeModel.stats.channelWidthMm);
    solutionGroup.visible = state.showSolution;

    state.lastMaze = mazeModel;
    state.lastStylus = stylusModel;
    state.lastChain = chainModel;

    applyPreviewFlip();
    updateStatsUI();
    if (reframe) frameCameraForView();
  } catch (err) {
    console.error('Maze rebuild failed:', err);
    showToast(`Generation error: ${err.message}`, 4500);
  }
}

function scheduleRebuild(delayMs = 35, reframe = false) {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => rebuildNow(reframe), delayMs);
}

/* ============================================================================
 * UI Synchronization & Toast Notifications
 * ============================================================================ */

function showToast(msg, duration = 2500) {
  const el = document.getElementById('statusToast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add('hidden'), duration);
}

function setVal(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function updateStatsUI() {
  if (!state.lastMaze || !state.lastStylus) return;
  const ms = state.lastMaze.stats;
  const gr = state.lastMaze.graph;
  const sm = state.lastStylus.metrics;

  setVal('gridBadge', ms.colsOrRings);
  if (gr && state.cfg.shape === 'polar') {
    setVal(
      'val-complexity',
      gr.rings < state.cfg.complexity ? `${state.cfg.complexity} → ${gr.rings} fit` : `${gr.rings} rings`
    );
  } else if (gr) {
    setVal(
      'val-complexity',
      gr.cols < state.cfg.complexity ? `${state.cfg.complexity} → ${gr.cols} fit` : `${gr.cols} cells`
    );
  }
  const footprintEl = document.getElementById('statFootprint');
  const ch = state.lastChain;
  if (ch) {
    const fp = ch.onePassFootprint;
    setVal('statFootprint', `${fp.widthMm.toFixed(0)} × ${fp.depthMm.toFixed(0)} mm`);
    footprintEl?.classList.toggle('stat-warn', !ch.metrics.fits220Bed);
    setVal(
      'chainFitHint',
      `Actual: ${ch.metrics.actualLengthMm.toFixed(0)} mm (${ch.metrics.linkCount} links · ${ch.metrics.sidesWrapped}-side wrap) · ${ch.metrics.linkWidthMm.toFixed(1)}×${ch.metrics.linkHeightMm.toFixed(2)} mm · Rec ≥ ${ch.metrics.recommendedLengthMm} mm · Bed: ${fp.widthMm.toFixed(0)}×${fp.depthMm.toFixed(0)} mm`
    );
  } else {
    setVal('statFootprint', `${ms.widthMm.toFixed(0)} × ${ms.depthMm.toFixed(0)} mm`);
    footprintEl?.classList.remove('stat-warn');
    const recLen = Math.round(Math.max(160, Math.hypot(ms.widthMm, ms.depthMm) * 1.15) / 10) * 10;
    setVal('chainFitHint', `Links maze & stylus flat for one-pass printing (Rec length ≥ ${recLen} mm).`);
  }
  setVal('statHeight', `${ms.totalHeightMm.toFixed(1)} mm`);
  const bm = state.lastMaze.ballMetrics;
  if (bm) {
    setVal('statChannelStylusLabel', 'Corridor / Ball / Slot / Tip');
    setVal('statChannelStylus', `${ms.channelWidthMm.toFixed(1)} / ⚪${bm.ballDiameterMm.toFixed(1)} / ${bm.slotWidthMm.toFixed(1)} / ${sm.tipDiameterMm.toFixed(1)} mm`);
    setVal(
      'ballFitHint',
      `Ball Ø ${bm.ballDiameterMm.toFixed(2)} mm · Constant Slot ${bm.slotWidthMm.toFixed(2)} mm · Rim ${bm.lipTopRimMm.toFixed(1)} mm · Min Wall ${bm.minWallHeightMm.toFixed(1)} mm`
    );
    if (ms.wallRaisedForBall) {
      setVal('val-wallHeightMm', `${state.cfg.wallHeightMm.toFixed(1)} → ${ms.effectiveWallHeightMm.toFixed(1)} mm`);
    }
  } else if (state.cfg.shape === 'polar') {
    setVal('statChannelStylusLabel', 'Corridor / Stylus Tip');
    setVal('statChannelStylus', `${ms.channelWidthMm.toFixed(2)} mm / ${sm.tipDiameterMm.toFixed(2)} mm`);
    setVal('ballFitHint', 'Switch to Rectangular / Square maze to enable Captive Ball or 2-Sided mode.');
  } else {
    setVal('statChannelStylusLabel', 'Corridor / Stylus Tip');
    setVal('statChannelStylus', `${ms.channelWidthMm.toFixed(2)} mm / ${sm.tipDiameterMm.toFixed(2)} mm`);
    setVal('ballFitHint', 'Rectangular / Square mazes only. Embeds a support-free ball at Start under a constant-width 45° retaining slot & Star Window.');
  }
  setVal('statSolution', ms.twoSided ? `${ms.solutionSteps} steps · ${ms.solutionFlips} flips` : `${ms.solutionSteps} steps`);
  const chainTris = ch?.chainGeo ? Math.round(ch.chainGeo.attributes.position.count / 3) : 0;
  setVal('statTris', (ms.triangles + chainTris).toLocaleString());
  setVal(
    'statSwaps',
    ms.twoSided
      ? `Mid Plate ${ms.midPlateBotMm.toFixed(1)}–${ms.midPlateTopMm.toFixed(1)} mm`
      : `${ms.baseTopMm.toFixed(2)} mm · ${ms.markerTopMm.toFixed(2)} mm`
  );
  if (bm && bm.portalHoleDiameterMm) {
    setVal(
      'twoSidedHint',
      `${ms.portalCount} square transfer chute${ms.portalCount === 1 ? '' : 's'} (${bm.portalHoleDiameterMm.toFixed(1)}×${bm.portalHoleDiameterMm.toFixed(1)} mm) · ${ms.solutionFlips} mandatory flip${ms.solutionFlips === 1 ? '' : 's'} · Total H: ${ms.totalHeightMm.toFixed(1)} mm.`
    );
  } else {
    setVal(
      'twoSidedHint',
      'Prints two coupled mazes on one shared plate (auto-enables Captive Ball). Multi-hole mode adds mandatory flips & decoy pockets.'
    );
  }
  setVal(
    'stylusFitHint',
    `Tip: ${sm.tipDiameterMm.toFixed(2)} mm · Clearance: ${sm.clearancePerSideMm.toFixed(2)} mm/side · Pin: ${sm.pinLengthMm.toFixed(1)} mm`
  );
}

function syncUIFromState() {
  const c = state.cfg;
  const isPolar = c.shape === 'polar';

  const inpSeed = document.getElementById('inpSeed');
  if (inpSeed && inpSeed.value !== state.seed) inpSeed.value = state.seed;

  document.querySelectorAll('.shape-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.shape === c.shape);
  });
  document.querySelectorAll('.goal-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.goal === c.goalMode);
  });
  document.querySelectorAll('.chip-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === state.activePreset);
  });
  document.querySelectorAll('.swatch-dot').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.palette === state.palette);
  });

  document.getElementById('btnViewStudio')?.classList.toggle('active', state.viewMode === 'studio');
  document.getElementById('btnViewTop')?.classList.toggle('active', state.viewMode === 'top');
  document.getElementById('btnViewLayers')?.classList.toggle('active', state.viewMode === 'layers');

  const btnMobileGoal = document.getElementById('btnMobileGoal');
  if (btnMobileGoal) btnMobileGoal.textContent = c.goalMode === 'center_star' ? '⭐ Star' : '🚪 Exit';
  document.getElementById('btnMobileSolution')?.classList.toggle('active', state.showSolution);

  // Polar vs Rectangular adaptive labels & range bounds
  setVal('lbl-widthMm', isPolar ? 'Diameter (mm)' : 'Width (mm)');
  setVal('lbl-complexity', isPolar ? 'Complexity (Rings)' : 'Complexity (Cells)');
  document.getElementById('depthControlGroup')?.classList.toggle('hidden-control', isPolar);
  document.getElementById('entrancePosGroup')?.classList.toggle('hidden-control', isPolar);

  const compSlider = document.getElementById('inp-complexity');
  if (compSlider) {
    compSlider.min = isPolar ? '4' : '5';
    compSlider.max = isPolar ? '18' : '32';
    compSlider.value = String(c.complexity);
  }
  setVal('val-complexity', isPolar ? `${c.complexity} rings` : `${c.complexity} cells`);

  const setSlider = (id, val, fmt) => {
    const el = document.getElementById(id);
    if (el) el.value = String(val);
    setVal(id.replace('inp-', 'val-'), fmt);
  };
  setSlider('inp-widthMm', c.widthMm, `${c.widthMm} mm`);
  setSlider('inp-depthMm', c.depthMm, `${c.depthMm} mm`);
  setSlider('inp-braidPct', c.braidPct, `${c.braidPct}%`);
  setSlider('inp-wallHeightMm', c.wallHeightMm, `${c.wallHeightMm.toFixed(1)} mm`);
  setSlider('inp-wallThicknessMm', c.wallThicknessMm, `${c.wallThicknessMm.toFixed(1)} mm`);
  setSlider('inp-outerWallExtraMm', c.outerWallExtraMm, `+${c.outerWallExtraMm.toFixed(1)} mm`);
  setSlider('inp-baseHeightMm', c.baseHeightMm, `${c.baseHeightMm.toFixed(1)} mm`);
  setSlider('inp-markerRaiseMm', c.markerRaiseMm, `+${c.markerRaiseMm.toFixed(1)} mm`);
  setSlider('inp-ballClearanceMm', c.ballClearanceMm, `${c.ballClearanceMm.toFixed(2)} mm`);
  setSlider('inp-portalCount', c.portalCount, `${c.portalCount} ${c.portalCount === 1 ? 'hole' : 'holes'}`);
  setSlider('inp-stylusTipRatio', c.stylusTipRatio, `${c.stylusTipRatio}%`);
  setSlider('inp-stylusLengthMm', c.stylusLengthMm, `${c.stylusLengthMm} mm`);
  setSlider('inp-stylusGripMm', c.stylusGripMm, `${c.stylusGripMm.toFixed(1)} mm`);
  setSlider('inp-chainLengthMm', c.chainLengthMm, `${c.chainLengthMm} mm`);
  setSlider('inp-chainClearanceMm', c.chainClearanceMm, `${c.chainClearanceMm.toFixed(2)} mm`);

  const chkBall = document.getElementById('chkCaptiveBall');
  if (chkBall) chkBall.checked = c.captiveBall;
  setVal('ballBadge', c.twoSided ? '2-Sided' : (c.captiveBall ? 'On' : 'Off'));
  document.getElementById('ballControlsGroup')?.classList.toggle('disabled', !c.captiveBall);

  const chkTwoSided = document.getElementById('chkTwoSided');
  if (chkTwoSided) chkTwoSided.checked = c.twoSided;
  document.getElementById('twoSidedControlsGroup')?.classList.toggle('disabled', !c.twoSided);
  applyPreviewFlip();

  const chkChain = document.getElementById('chkStylusChain');
  if (chkChain) chkChain.checked = c.stylusChain;
  setVal('chainBadge', c.stylusChain ? 'On' : 'Off');
  document.getElementById('chainControlsGroup')?.classList.toggle('disabled', !c.stylusChain);
  setVal('exportMazeBtnLabel', c.stylusChain ? 'Export One-Pass' : 'Export Maze');

  document.getElementById('selAlgorithm').value = c.algorithm;
  document.getElementById('selWallJoin').value = c.wallJoin;
  document.getElementById('selHangingLoop').value = c.hangingLoop;
  document.getElementById('selEntrancePos').value = c.entrancePos;
  document.getElementById('selStylusMode').value = c.stylusMode;

  document.getElementById('stylusEyeletGroup')?.classList.toggle('hidden-control', c.stylusMode === 'upright_wand' || c.stylusChain);
  document.getElementById('chkSquareLock').checked = state.squareLock;
  document.getElementById('chkStylusEyelet').checked = c.stylusEyelet;
  document.getElementById('chkBuildPlate').checked = state.showBuildPlate;
  document.getElementById('chkShowStylus').checked = state.showStylus;
  document.getElementById('chkShowSolution').checked = state.showSolution;
  document.getElementById('chkWireframe').checked = state.wireframe;

  const ws = document.getElementById('workspaceEl');
  if (ws) {
    ws.classList.toggle('right-collapsed', state.rightCollapsedDesktop);
  }
  document.getElementById('panelLeft')?.classList.toggle('mobile-open', state.mobileOpenDrawer === 'left');
  document.getElementById('panelRight')?.classList.toggle('mobile-open', state.mobileOpenDrawer === 'right');
  document.getElementById('btnMobileLeft')?.classList.toggle('active', state.mobileOpenDrawer === 'left');
  document.getElementById('btnMobileRight')?.classList.toggle('active', state.mobileOpenDrawer === 'right');

  const toggleBtn = document.getElementById('btnToggleRightDesktop');
  if (toggleBtn) toggleBtn.textContent = state.rightCollapsedDesktop ? '◂ Customize' : '⚙️ Customize ▸';
}

/* ============================================================================
 * STL & Multi-Color ZIP Exports + PRINT_MANIFEST.txt
 * ============================================================================ */

function sanitizeSlug(str) {
  return String(str || 'maze')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32) || 'maze';
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function getMazeSlug() {
  const compLabel = state.cfg.shape === 'polar' ? `${state.lastMaze?.graph?.rings ?? state.cfg.complexity}r` : `${state.lastMaze?.graph?.cols ?? state.cfg.complexity}x${state.lastMaze?.graph?.rows ?? state.cfg.complexity}`;
  return `maze_${state.cfg.shape}_${compLabel}_seed${sanitizeSlug(state.seed)}`;
}

function clonePositionedStylus(stylusModel, stylusLayout) {
  const out = [];
  for (const raw of [stylusModel?.stylusGeo, stylusModel?.tetherGeo]) {
    if (!raw) continue;
    const g = raw.clone();
    g.translate(stylusLayout.xSty, 0, -stylusLayout.ySty);
    out.push(g);
  }
  return out;
}

function exportMazeSTL() {
  if (!state.lastMaze) return;
  const { baseGeo, markerGeo, wallGeo, ballGeo } = state.lastMaze;
  if (state.lastChain && state.lastStylus) {
    const posStylus = clonePositionedStylus(state.lastStylus, state.lastChain.stylusLayout);
    const buf = exportGeometriesToBinarySTL(
      [baseGeo, markerGeo, wallGeo, ballGeo, state.lastChain.chainGeo, ...posStylus],
      `Printable Mazes Studio One-Pass Chained STL (Units: mm, Z-up, Seed: ${state.seed})`
    );
    posStylus.forEach((g) => g.dispose());
    const filename = `${getMazeSlug()}_one_pass_chained.stl`;
    triggerDownload(new Blob([buf], { type: 'application/octet-stream' }), filename);
    showToast(`⬇ Exported ${filename}`);
    return;
  }
  const buf = exportGeometriesToBinarySTL(
    [baseGeo, markerGeo, wallGeo, ballGeo],
    `Printable Mazes Studio Maze STL (Units: mm, Z-up, Seed: ${state.seed})`
  );
  const filename = `${getMazeSlug()}.stl`;
  triggerDownload(new Blob([buf], { type: 'application/octet-stream' }), filename);
  showToast(`⬇ Exported ${filename}`);
}

function exportStylusSTL() {
  if (!state.lastStylus) return;
  const { stylusGeo, tetherGeo, metrics } = state.lastStylus;
  const buf = exportGeometriesToBinarySTL(
    [stylusGeo, tetherGeo],
    `Printable Mazes Studio Stylus STL (Tip: ${metrics.tipDiameterMm}mm, Z-up)`
  );
  const tipLabel = metrics.tipDiameterMm.toFixed(1).replace('.', 'p');
  const filename = `maze_stylus_${tipLabel}mm_tip.stl`;
  triggerDownload(new Blob([buf], { type: 'application/octet-stream' }), filename);
  showToast(`⬇ Exported ${filename}`);
}

function buildPrintManifest(cfg, mazeStats, stylusMetrics, seed, ballMetrics = null, chainModel = null) {
  const orientationNote = cfg.stylusMode === 'upright_wand'
    ? 'Print upright on its flared flat base (NO supports; slopes kept < 42 deg). Add a 4-5mm brim if your bed adhesion is light.'
    : 'Print flat along the build plate on its beveled bottom strip (NO supports required!).';

  const ballSection = ballMetrics
    ? [
        cfg.twoSided ? '--- 2-SIDED CAPTIVE BALL (PRINT-IN-PLACE) ---' : '--- CAPTIVE BALL (PRINT-IN-PLACE) ---',
        `Ball Diameter:      ${ballMetrics.ballDiameterMm.toFixed(2)} mm`,
        `Z-Gap Release:      ${ballMetrics.zGapMm.toFixed(2)} mm`,
        `45-deg Lip / Slot:  ${ballMetrics.lipOverhangMm.toFixed(2)} mm overhang / ${ballMetrics.slotWidthMm.toFixed(2)} mm top slot`,
        `Effective Wall H:   ${mazeStats.effectiveWallHeightMm.toFixed(2)} mm`,
        ...(cfg.twoSided && ballMetrics.portalHoleDiameterMm
          ? [
              `Transfer Chutes:    ${mazeStats.portalCount} wall-aligned square chute(s), ${ballMetrics.portalHoleDiameterMm.toFixed(2)}×${ballMetrics.portalHoleDiameterMm.toFixed(2)} mm`,
              `Mandatory Flips:    ${mazeStats.solutionFlips}`,
              `Mid Divider Plate:  ${mazeStats.midPlateBotMm.toFixed(2)} mm -> ${mazeStats.midPlateTopMm.toFixed(2)} mm`,
              'Bridging Note:      Enable 100% bridge fan & "Detect bridging perimeters" in PrusaSlicer/OrcaSlicer/Bambu Studio; square wall-aligned chutes eliminate mid-air circular bowstringing.'
            ]
          : []),
        'Break-free tip: Gently nudge the ball free with the matching stylus; use part4_captive_ball.stl for AMS/MMU multi-color prints.',
        ''
      ]
    : [];

  const chainSection = chainModel
    ? [
        '--- PRINT-IN-PLACE TETHER CHAIN ---',
        `Actual Length / Links: ${chainModel.metrics.actualLengthMm.toFixed(1)} mm / ${chainModel.metrics.linkCount} links`,
        `Wrap Route:            ${chainModel.metrics.sidesWrapped}-side perimeter (${chainModel.metrics.anchorSide} rim anchor)`,
        `Link Profile (W x H):  ${chainModel.metrics.linkWidthMm.toFixed(2)} mm x ${chainModel.metrics.linkHeightMm.toFixed(2)} mm`,
        `Link Clearance Gap:    ${chainModel.metrics.clearanceMm.toFixed(2)} mm`,
        `One-Pass Footprint:    ${chainModel.onePassFootprint.widthMm.toFixed(0)} mm x ${chainModel.onePassFootprint.depthMm.toFixed(0)} mm`,
        'Tip: Zero supports; gently flex each link free off the build plate. Use part5_tether_chain.stl & part6_connected_stylus.stl for AMS/MMU multi-color prints.',
        ''
      ]
    : [];

  return [
    '============================================================',
    '  PRINTABLE MAZES STUDIO — 3D PRINT & FILAMENT SWAP GUIDE',
    '============================================================',
    `Seed:               "${seed}"`,
    `Shape / Goal:       ${cfg.shape === 'polar' ? 'Circular (Polar)' : 'Rectangular'} · ${cfg.goalMode === 'center_star' ? 'Central Star Sanctuary' : 'Second Outer Exit'}`,
    `Algorithm / Loops:  ${cfg.algorithm} (${cfg.braidPct}% braided loops)`,
    `Grid / Rings:       ${mazeStats.colsOrRings}`,
    `Maze Footprint:     ${mazeStats.widthMm.toFixed(1)} mm (W) x ${mazeStats.depthMm.toFixed(1)} mm (D)`,
    `Total Height:       ${mazeStats.totalHeightMm.toFixed(2)} mm (Z)`,
    `Shortest Solution:  ${mazeStats.solutionSteps} steps`,
    '',
    ...ballSection,
    ...chainSection,
    '--- STYLUS FIT & CLEARANCE ---',
    `Corridor Width:     ${mazeStats.channelWidthMm.toFixed(2)} mm`,
    `Stylus Tip Ø:       ${stylusMetrics.tipDiameterMm.toFixed(2)} mm`,
    `Clearance / Side:   ${stylusMetrics.clearancePerSideMm.toFixed(2)} mm`,
    `Stylus Pin Length:  ${stylusMetrics.pinLengthMm.toFixed(1)} mm (wall height + 3.5 mm clearance)`,
    `Stylus Length/Grip: ${stylusMetrics.lengthMm.toFixed(0)} mm long · ${stylusMetrics.gripDiameterMm.toFixed(1)} mm grip Ø`,
    `Stylus Mode:        ${cfg.stylusMode === 'upright_wand' ? 'Upright Turned Stylus' : 'Flat-Print Pencil Wand'}`,
    `Tether Eyelet:      ${cfg.stylusMode === 'flat_wand' && cfg.stylusEyelet ? 'Yes (4.0 mm hole)' : 'No'}`,
    '',
    '--- RECOMMENDED FDM SLICER SETTINGS ---',
    '- Orientation:      Flat on build plate (already exported Z-up!)',
    '- Supports:         NONE (100% support-free maze and stylus)',
    '- Layer Height:     0.20 mm (or 0.16 mm for extra-crisp star/arrow details)',
    '- Wall Generator:   Arachne recommended for uniform corridor walls',
    '- Infill:           15%–20% Gyroid or Grid',
    '',
    '--- SINGLE-EXTRUDER PAUSE-AT-HEIGHT COLOR SWAPS (MAZE) ---',
    `1. Base Floor:      0.00 mm -> ${mazeStats.baseTopMm.toFixed(2)} mm`,
    `2. Star / Badges:   Swap filament first layer ABOVE ${mazeStats.baseTopMm.toFixed(2)} mm (tops out at ${mazeStats.markerTopMm.toFixed(2)} mm)`,
    `3. Maze Walls:      Swap filament first layer ABOVE ${mazeStats.markerTopMm.toFixed(2)} mm (tops out at ${mazeStats.wallTopMm.toFixed(2)} mm)`,
    '',
    '--- BAMBU STUDIO / ORCASLICER / PRUSASLICER MULTI-COLOR (AMS / MMU) ---',
    'Drag part1_base_floor.stl, part2_goal_markers.stl, and part3_maze_walls.stl',
    'into your slicer together and click "Yes" to load them as a single multi-part',
    'object, then assign a filament slot to each part!',
    '',
    '--- TRACING STYLUS PRINTING NOTE ---',
    orientationNote,
    ''
  ].join('\n');
}

async function exportFullSetZip() {
  if (!state.lastMaze || !state.lastStylus || !window.JSZip) {
    showToast('Export library unavailable — try reloading the page.', 3500);
    return;
  }
  const zip = new window.JSZip();
  const slug = getMazeSlug();
  const { baseGeo, markerGeo, wallGeo, ballGeo, ballMetrics, stats } = state.lastMaze;
  const { stylusGeo, tetherGeo, metrics } = state.lastStylus;
  const tipLabel = metrics.tipDiameterMm.toFixed(1).replace('.', 'p');
  const ch = state.lastChain;

  if (ch) {
    const posStylus = clonePositionedStylus(state.lastStylus, ch.stylusLayout);
    zip.file(
      `${slug}_one_pass_maze_chain_stylus.stl`,
      exportGeometriesToBinarySTL([baseGeo, markerGeo, wallGeo, ballGeo, ch.chainGeo, ...posStylus])
    );
    zip.file(`${slug}_maze_only.stl`, exportGeometriesToBinarySTL([baseGeo, markerGeo, wallGeo, ballGeo]));
    zip.file(`${slug}_part5_tether_chain.stl`, exportGeometriesToBinarySTL([ch.chainGeo]));
    zip.file(`${slug}_part6_connected_stylus.stl`, exportGeometriesToBinarySTL(posStylus));
    posStylus.forEach((g) => g.dispose());
  } else {
    zip.file(`${slug}_maze_unified.stl`, exportGeometriesToBinarySTL([baseGeo, markerGeo, wallGeo, ballGeo]));
  }
  zip.file(`${slug}_tracing_stylus_${tipLabel}mm.stl`, exportGeometriesToBinarySTL([stylusGeo, tetherGeo]));
  if (baseGeo) zip.file(`${slug}_part1_base_floor.stl`, exportGeometriesToBinarySTL([baseGeo]));
  if (markerGeo) zip.file(`${slug}_part2_goal_markers.stl`, exportGeometriesToBinarySTL([markerGeo]));
  if (wallGeo) zip.file(`${slug}_part3_maze_walls.stl`, exportGeometriesToBinarySTL([wallGeo]));
  if (ballGeo) zip.file(`${slug}_part4_captive_ball.stl`, exportGeometriesToBinarySTL([ballGeo]));
  zip.file('PRINT_MANIFEST.txt', buildPrintManifest(state.cfg, stats, metrics, state.seed, ballMetrics, ch));

  const blob = await zip.generateAsync({ type: 'blob' });
  const zipName = `${slug}_Full_Set.zip`;
  triggerDownload(blob, zipName);
  showToast(`🎨 Exported ${zipName} (maze, stylus & multi-color parts)!`);
}

/* ============================================================================
 * Event Bindings
 * ============================================================================ */

function generateRandomSeed() {
  const words = ['labyrinth', 'star', 'orbit', 'twist', 'trail', 'cipher', 'grove', 'echo', 'ridge', 'atlas'];
  const w = words[Math.floor(Math.random() * words.length)];
  const n = Math.floor(10 + Math.random() * 899);
  return `${w}-${n}`;
}

function bindEvents() {
  introModalController = initIntroModal({
    dialogEl: document.getElementById('introDialog'),
    openBtnEl: document.getElementById('btnIntro'),
    closeBtnEls: [document.getElementById('btnCloseIntroTop'), document.getElementById('btnCloseIntroStart')],
    examplesContainerEl: document.getElementById('introExamplesGrid'),
    buildExampleHref: (ex) => buildShareUrlForSnapshot(ex.snapshot),
    onSelectExample: (ex) => {
      flushPendingHistoryBeforeDiscreteChange();
      applySnapshotToState(ex.snapshot);
      state.activePreset = ex.id;
      state.viewMode = ex.viewMode || 'studio';
      applyMaterialPalette();
      syncUIFromState();
      pushHistorySnapshotNow();
      rebuildNow(true);
      showToast(`Loaded example: ${ex.title}`);
    }
  });

  const creditsDialog = document.getElementById('creditsDialog');
  document.getElementById('btnCredits').addEventListener('click', () => creditsDialog.showModal());
  creditsDialog.addEventListener('click', (e) => {
    if (e.target === creditsDialog) creditsDialog.close();
  });

  // Undo / Redo / Share
  document.getElementById('btnUndo').addEventListener('click', () => stepHistory(-1));
  document.getElementById('btnRedo').addEventListener('click', () => stepHistory(1));
  document.getElementById('btnShare').addEventListener('click', copyShareLinkToClipboard);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.mobileOpenDrawer) {
      state.mobileOpenDrawer = null;
      syncUIFromState();
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    if (!mod || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      stepHistory(-1);
    } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
      e.preventDefault();
      stepHistory(1);
    }
  });

  window.addEventListener('beforeunload', () => {
    if (historyState.pendingDirty) pushHistorySnapshotNow();
    else persistActiveState();
  });

  // Seed input & Randomizer
  document.getElementById('inpSeed').addEventListener('input', (e) => {
    state.seed = e.target.value.slice(0, 24) || '1337';
    state.activePreset = null;
    scheduleRebuild(80, false);
    scheduleHistoryCommit(420);
  });

  const rollNewMaze = () => {
    flushPendingHistoryBeforeDiscreteChange();
    state.seed = generateRandomSeed();
    state.activePreset = null;
    syncUIFromState();
    pushHistorySnapshotNow();
    rebuildNow(false);
    showToast(`🎲 Generated maze "${state.seed}"`, 1600);
  };
  document.getElementById('btnRandomSeed').addEventListener('click', rollNewMaze);
  document.getElementById('btnMobileRandom').addEventListener('click', rollNewMaze);

  // Shape toggle
  document.querySelectorAll('.shape-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      flushPendingHistoryBeforeDiscreteChange();
      const nextShape = btn.dataset.shape;
      if (state.cfg.shape === nextShape) return;
      state.cfg.shape = nextShape;
      if (nextShape === 'polar') {
        state.cfg.complexity = Math.min(18, Math.max(4, Math.round(state.cfg.complexity * 0.6)));
        state.cfg.depthMm = state.cfg.widthMm;
        if (state.cfg.captiveBall || state.cfg.twoSided) {
          state.cfg.captiveBall = false;
          state.cfg.twoSided = false;
          state.flipPreview = false;
          showToast('Captive Ball & 2-Sided modes are Rectangular/Square only — turned off for Circular.', 3200);
        }
      } else {
        state.cfg.complexity = Math.min(32, Math.max(5, Math.round(state.cfg.complexity * 1.6)));
      }
      state.activePreset = null;
      syncUIFromState();
      pushHistorySnapshotNow();
      rebuildNow(true);
    });
  });

  // Goal mode toggle
  const setGoalMode = (goalMode) => {
    flushPendingHistoryBeforeDiscreteChange();
    state.cfg.goalMode = goalMode;
    state.activePreset = null;
    syncUIFromState();
    pushHistorySnapshotNow();
    rebuildNow(false);
  };
  document.querySelectorAll('.goal-btn').forEach((btn) => {
    btn.addEventListener('click', () => setGoalMode(btn.dataset.goal));
  });
  document.getElementById('btnMobileGoal').addEventListener('click', () => {
    setGoalMode(state.cfg.goalMode === 'center_star' ? 'outer_exit' : 'center_star');
  });

  // Preset chips
  document.querySelectorAll('.chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = PRESETS[btn.dataset.preset];
      if (!preset) return;
      flushPendingHistoryBeforeDiscreteChange();
      applySnapshotToState(preset);
      state.activePreset = btn.dataset.preset;
      applyMaterialPalette();
      syncUIFromState();
      pushHistorySnapshotNow();
      rebuildNow(true);
    });
  });

  // Square lock checkbox
  document.getElementById('chkSquareLock').addEventListener('change', (e) => {
    state.squareLock = e.target.checked;
    if (state.squareLock && state.cfg.shape === 'rect') {
      state.cfg.depthMm = state.cfg.widthMm;
      syncUIFromState();
      pushHistorySnapshotNow();
      rebuildNow(false);
    } else {
      persistActiveState();
    }
  });

  // View Switcher
  const setViewMode = (mode) => {
    const prev = state.viewMode;
    state.viewMode = mode;
    persistActiveState();
    applyMaterialPalette();
    syncUIFromState();
    if (mode === 'top' || prev === 'top') frameCameraForView();
    if (mode === 'layers') {
      showToast('Layer Color-Swap Preview: Base Floor · Star & Badges · Maze Walls');
    }
  };
  document.getElementById('btnViewStudio').addEventListener('click', () => setViewMode('studio'));
  document.getElementById('btnViewTop').addEventListener('click', () => setViewMode('top'));
  document.getElementById('btnViewLayers').addEventListener('click', () => setViewMode('layers'));

  // Viewport toolbar controls
  document.querySelectorAll('.swatch-dot').forEach((btn) => {
    btn.addEventListener('click', () => {
      flushPendingHistoryBeforeDiscreteChange();
      state.palette = btn.dataset.palette;
      applyMaterialPalette();
      syncUIFromState();
      pushHistorySnapshotNow();
    });
  });

  document.getElementById('chkBuildPlate').addEventListener('change', (e) => {
    state.showBuildPlate = e.target.checked;
    plateGroup.visible = state.showBuildPlate;
    persistActiveState();
  });

  document.getElementById('chkShowStylus').addEventListener('change', (e) => {
    state.showStylus = e.target.checked;
    stylusGroup.visible = state.showStylus;
    persistActiveState();
    frameCameraForView();
  });

  const toggleSolution = (val) => {
    state.showSolution = val;
    solutionGroup.visible = val;
    syncUIFromState();
    persistActiveState();
  };
  document.getElementById('chkShowSolution').addEventListener('change', (e) => toggleSolution(e.target.checked));
  document.getElementById('btnMobileSolution').addEventListener('click', () => toggleSolution(!state.showSolution));

  document.getElementById('chkWireframe').addEventListener('change', (e) => {
    state.wireframe = e.target.checked;
    applyMaterialPalette();
    persistActiveState();
  });

  document.getElementById('btnFlipView')?.addEventListener('click', () => {
    if (!state.cfg.twoSided) return;
    state.flipPreview = !state.flipPreview;
    applyPreviewFlip();
    frameCameraForView();
  });
  document.getElementById('btnResetCamera').addEventListener('click', frameCameraForView);

  // Desktop collapse & mobile drawers
  document.getElementById('btnToggleRightDesktop').addEventListener('click', () => {
    state.rightCollapsedDesktop = !state.rightCollapsedDesktop;
    persistActiveState();
    syncUIFromState();
    onWindowResize();
  });

  document.getElementById('btnMobileLeft').addEventListener('click', () => {
    state.mobileOpenDrawer = state.mobileOpenDrawer === 'left' ? null : 'left';
    syncUIFromState();
  });
  document.getElementById('btnMobileRight').addEventListener('click', () => {
    state.mobileOpenDrawer = state.mobileOpenDrawer === 'right' ? null : 'right';
    syncUIFromState();
  });
  document.querySelectorAll('[data-close-sheet]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mobileOpenDrawer = null;
      syncUIFromState();
    });
  });
  document.getElementById('canvasContainer').addEventListener('pointerdown', () => {
    if (state.mobileOpenDrawer && window.innerWidth <= 960) {
      state.mobileOpenDrawer = null;
      syncUIFromState();
    }
  });

  // Sliders
  const bindSlider = (id, prop) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      state.cfg[prop] = val;
      if (prop === 'widthMm' && (state.squareLock || state.cfg.shape === 'polar')) {
        state.cfg.depthMm = val;
      } else if (prop === 'depthMm' && state.squareLock) {
        state.cfg.widthMm = val;
      }
      if (prop === 'wallHeightMm' && state.cfg.markerRaiseMm > state.cfg.wallHeightMm - 0.35) {
        state.cfg.markerRaiseMm = Math.max(0.4, Number((state.cfg.wallHeightMm - 0.35).toFixed(2)));
      }
      if (prop === 'markerRaiseMm' && state.cfg.markerRaiseMm > state.cfg.wallHeightMm - 0.35) {
        state.cfg.wallHeightMm = Number((state.cfg.markerRaiseMm + 0.35).toFixed(1));
      }
      state.activePreset = null;
      syncUIFromState();
      scheduleRebuild(35, false);
      scheduleHistoryCommit(340);
    });
    el.addEventListener('change', pushHistorySnapshotNow);
  };

  bindSlider('inp-widthMm', 'widthMm');
  bindSlider('inp-depthMm', 'depthMm');
  bindSlider('inp-complexity', 'complexity');
  bindSlider('inp-braidPct', 'braidPct');
  bindSlider('inp-wallHeightMm', 'wallHeightMm');
  bindSlider('inp-wallThicknessMm', 'wallThicknessMm');
  bindSlider('inp-outerWallExtraMm', 'outerWallExtraMm');
  bindSlider('inp-baseHeightMm', 'baseHeightMm');
  bindSlider('inp-markerRaiseMm', 'markerRaiseMm');
  bindSlider('inp-ballClearanceMm', 'ballClearanceMm');
  bindSlider('inp-portalCount', 'portalCount');
  bindSlider('inp-stylusTipRatio', 'stylusTipRatio');
  bindSlider('inp-stylusLengthMm', 'stylusLengthMm');
  bindSlider('inp-stylusGripMm', 'stylusGripMm');
  bindSlider('inp-chainLengthMm', 'chainLengthMm');
  bindSlider('inp-chainClearanceMm', 'chainClearanceMm');

  // Selects
  const bindSelect = (id, prop) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', (e) => {
      flushPendingHistoryBeforeDiscreteChange();
      state.cfg[prop] = e.target.value;
      state.activePreset = null;
      syncUIFromState();
      pushHistorySnapshotNow();
      rebuildNow(false);
    });
  };
  bindSelect('selAlgorithm', 'algorithm');
  bindSelect('selWallJoin', 'wallJoin');
  bindSelect('selHangingLoop', 'hangingLoop');
  bindSelect('selEntrancePos', 'entrancePos');
  bindSelect('selStylusMode', 'stylusMode');

  document.getElementById('chkCaptiveBall').addEventListener('change', (e) => {
    flushPendingHistoryBeforeDiscreteChange();
    state.cfg.captiveBall = e.target.checked;
    if (state.cfg.captiveBall) {
      if (state.cfg.shape === 'polar') {
        state.cfg.shape = 'rect';
        state.cfg.complexity = Math.min(32, Math.max(5, Math.round(state.cfg.complexity * 1.6)));
        showToast('Switched to Rectangular maze (Captive Ball requires Rectangular/Square).', 3200);
      }
      if (state.cfg.wallHeightMm < 8.5) state.cfg.wallHeightMm = 8.5;
    } else {
      state.cfg.twoSided = false;
      state.flipPreview = false;
    }
    state.activePreset = detectMatchingPreset(extractSnapshot());
    syncUIFromState();
    pushHistorySnapshotNow();
    rebuildNow(false);
  });

  document.getElementById('chkTwoSided')?.addEventListener('change', (e) => {
    flushPendingHistoryBeforeDiscreteChange();
    state.cfg.twoSided = e.target.checked;
    if (state.cfg.twoSided) {
      state.cfg.captiveBall = true;
      if (state.cfg.shape === 'polar') {
        state.cfg.shape = 'rect';
        state.cfg.complexity = Math.min(32, Math.max(5, Math.round(state.cfg.complexity * 1.6)));
        showToast('Switched to Rectangular maze (2-Sided mode requires Rectangular/Square).', 3200);
      }
      if (state.cfg.wallHeightMm < 8.5) state.cfg.wallHeightMm = 8.5;
    } else {
      state.flipPreview = false;
    }
    state.activePreset = detectMatchingPreset(extractSnapshot());
    syncUIFromState();
    pushHistorySnapshotNow();
    rebuildNow(true);
  });

  document.getElementById('chkStylusChain').addEventListener('change', (e) => {
    flushPendingHistoryBeforeDiscreteChange();
    state.cfg.stylusChain = e.target.checked;
    if (state.cfg.stylusChain) {
      state.showStylus = true;
      if (stylusGroup) stylusGroup.visible = true;
    }
    state.activePreset = detectMatchingPreset(extractSnapshot());
    syncUIFromState();
    pushHistorySnapshotNow();
    rebuildNow(true);
  });

  document.getElementById('chkStylusEyelet').addEventListener('change', (e) => {
    flushPendingHistoryBeforeDiscreteChange();
    state.cfg.stylusEyelet = e.target.checked;
    state.activePreset = null;
    pushHistorySnapshotNow();
    rebuildNow(false);
  });

  // Reset right-panel customization defaults (preserve left-panel maze type, size & complexity!)
  document.getElementById('btnResetAll').addEventListener('click', () => {
    flushPendingHistoryBeforeDiscreteChange();
    const def = createDefaultConfig();
    state.cfg.wallHeightMm = def.wallHeightMm;
    state.cfg.wallThicknessMm = def.wallThicknessMm;
    state.cfg.outerWallExtraMm = def.outerWallExtraMm;
    state.cfg.baseHeightMm = def.baseHeightMm;
    state.cfg.wallJoin = def.wallJoin;
    state.cfg.hangingLoop = def.hangingLoop;
    state.cfg.entrancePos = def.entrancePos;
    state.cfg.markerRaiseMm = def.markerRaiseMm;
    state.cfg.captiveBall = def.captiveBall;
    state.cfg.ballClearanceMm = def.ballClearanceMm;
    state.cfg.twoSided = def.twoSided;
    state.cfg.portalCount = def.portalCount;
    state.flipPreview = false;
    state.cfg.stylusMode = def.stylusMode;
    state.cfg.stylusTipRatio = def.stylusTipRatio;
    state.cfg.stylusLengthMm = def.stylusLengthMm;
    state.cfg.stylusGripMm = def.stylusGripMm;
    state.cfg.stylusEyelet = def.stylusEyelet;
    state.cfg.stylusChain = def.stylusChain;
    state.cfg.chainLengthMm = def.chainLengthMm;
    state.cfg.chainClearanceMm = def.chainClearanceMm;
    state.activePreset = detectMatchingPreset(extractSnapshot());
    syncUIFromState();
    pushHistorySnapshotNow();
    rebuildNow(false);
    showToast('Reset walls, goal details & stylus settings to defaults');
  });

  // Exports
  document.getElementById('btnExportStl').addEventListener('click', exportMazeSTL);
  document.getElementById('btnExportStylus').addEventListener('click', exportStylusSTL);
  document.getElementById('btnExportStylusCard').addEventListener('click', exportStylusSTL);
  document.getElementById('btnExportZip').addEventListener('click', exportFullSetZip);
}

/* ============================================================================
 * Automated Geometry & Manifold Verification Suite (for Browser QA)
 * ============================================================================ */

window.__mazeStudioTest = {
  runAllChecks() {
    const cases = [
      {
        name: 'rect_star_backtracker_flat',
        cfg: { ...createDefaultConfig(), seed: 'test-1', shape: 'rect', goalMode: 'center_star', algorithm: 'backtracker', complexity: 14, widthMm: 120, depthMm: 120, stylusMode: 'flat_wand', stylusEyelet: true }
      },
      {
        name: 'rect_exit_kruskal_corners_upright',
        cfg: { ...createDefaultConfig(), seed: 'test-2', shape: 'rect', goalMode: 'outer_exit', algorithm: 'kruskal', entrancePos: 'corners', hangingLoop: 'top_left', complexity: 10, widthMm: 90, depthMm: 90, stylusMode: 'upright_wand' }
      },
      {
        name: 'rect_star_prim_braid_square',
        cfg: { ...createDefaultConfig(), seed: 'test-3', shape: 'rect', goalMode: 'center_star', algorithm: 'prim', braidPct: 15, wallJoin: 'square', complexity: 15, widthMm: 130, depthMm: 110, stylusMode: 'flat_wand', stylusEyelet: false }
      },
      {
        name: 'rect_exit_huntkill_large',
        cfg: { ...createDefaultConfig(), seed: 'test-4', shape: 'rect', goalMode: 'outer_exit', algorithm: 'hunt_kill', complexity: 18, widthMm: 150, depthMm: 150, stylusMode: 'flat_wand', stylusEyelet: true }
      },
      {
        name: 'polar_star_backtracker_flat',
        cfg: { ...createDefaultConfig(), seed: 'test-5', shape: 'polar', goalMode: 'center_star', algorithm: 'backtracker', complexity: 8, widthMm: 135, depthMm: 135, stylusMode: 'flat_wand', stylusEyelet: true }
      },
      {
        name: 'polar_exit_prim_loop_upright',
        cfg: { ...createDefaultConfig(), seed: 'test-6', shape: 'polar', goalMode: 'outer_exit', algorithm: 'prim', hangingLoop: 'top_center', complexity: 7, widthMm: 120, depthMm: 120, stylusMode: 'upright_wand' }
      },
      {
        name: 'polar_extreme_small_thick_walls',
        cfg: { ...createDefaultConfig(), seed: 'test-7', shape: 'polar', goalMode: 'outer_exit', algorithm: 'backtracker', hangingLoop: 'top_center', complexity: 18, widthMm: 50, depthMm: 50, wallThicknessMm: 4.0, outerWallExtraMm: 2.4, stylusMode: 'flat_wand' }
      },
      {
        name: 'rect_extreme_wide_corridors_short_wall',
        cfg: { ...createDefaultConfig(), seed: 'test-8', shape: 'rect', goalMode: 'center_star', algorithm: 'kruskal', complexity: 5, widthMm: 210, depthMm: 210, wallHeightMm: 1.5, stylusTipRatio: 80, stylusLengthMm: 60, stylusMode: 'flat_wand' }
      },
      {
        name: 'rect_star_captive_ball',
        cfg: { ...createDefaultConfig(), seed: 'test-cb1', shape: 'rect', goalMode: 'center_star', captiveBall: true, ballClearanceMm: 0.22, complexity: 12, widthMm: 125, depthMm: 125, wallHeightMm: 9.0, stylusMode: 'flat_wand' }
      },
      {
        name: 'rect_exit_captive_ball',
        cfg: { ...createDefaultConfig(), seed: 'test-cb2', shape: 'rect', goalMode: 'outer_exit', captiveBall: true, ballClearanceMm: 0.24, complexity: 10, widthMm: 110, depthMm: 110, wallHeightMm: 4.0, stylusMode: 'upright_wand' }
      },
      {
        name: 'rect_compact_star_captive_ball',
        cfg: { ...createDefaultConfig(), seed: 'test-cb3', shape: 'rect', goalMode: 'center_star', captiveBall: true, ballClearanceMm: 0.22, complexity: 6, widthMm: 70, depthMm: 70, wallHeightMm: 9.0, stylusMode: 'flat_wand' }
      },
      {
        name: 'rect_braided_4way_captive_ball',
        cfg: { ...createDefaultConfig(), seed: 'test-cb4way', shape: 'rect', goalMode: 'center_star', braidPct: 30, algorithm: 'kruskal', captiveBall: true, ballClearanceMm: 0.22, complexity: 11, widthMm: 120, depthMm: 120, wallHeightMm: 9.0, stylusMode: 'flat_wand' }
      },
      {
        name: 'polar_captive_ball_restricted',
        expectRestricted: true,
        cfg: { ...createDefaultConfig(), seed: 'test-cb-res', shape: 'polar', goalMode: 'center_star', captiveBall: true, twoSided: true, complexity: 7, widthMm: 135, depthMm: 135, wallHeightMm: 4.5, stylusMode: 'flat_wand' }
      },
      {
        name: 'rect_star_chained_flat',
        cfg: { ...createDefaultConfig(), seed: 'test-ch1', shape: 'rect', goalMode: 'center_star', stylusChain: true, chainLengthMm: 220, chainClearanceMm: 0.35, complexity: 10, widthMm: 105, depthMm: 105, stylusMode: 'flat_wand', stylusLengthMm: 85 }
      },
      {
        name: 'rect_exit_chained_long_ball',
        cfg: { ...createDefaultConfig(), seed: 'test-ch2', shape: 'rect', goalMode: 'outer_exit', captiveBall: true, ballClearanceMm: 0.22, stylusChain: true, chainLengthMm: 280, chainClearanceMm: 0.35, complexity: 10, widthMm: 110, depthMm: 110, wallHeightMm: 9.0, stylusMode: 'flat_wand', stylusLengthMm: 90 }
      },
      {
        name: 'polar_star_chained_flat',
        cfg: { ...createDefaultConfig(), seed: 'test-ch3', shape: 'polar', goalMode: 'center_star', stylusChain: true, chainLengthMm: 240, chainClearanceMm: 0.35, complexity: 7, widthMm: 120, depthMm: 120, stylusMode: 'flat_wand', stylusLengthMm: 90 }
      },
      {
        name: 'rect_chained_upright_compact',
        cfg: { ...createDefaultConfig(), seed: 'test-ch4', shape: 'rect', goalMode: 'center_star', stylusChain: true, chainLengthMm: 190, chainClearanceMm: 0.40, complexity: 8, widthMm: 85, depthMm: 85, stylusMode: 'upright_wand', stylusLengthMm: 85 }
      },
      {
        name: 'polar_exit_square',
        cfg: { ...createDefaultConfig(), seed: 'test-sq1', shape: 'polar', goalMode: 'outer_exit', wallJoin: 'square', complexity: 8, widthMm: 120, depthMm: 120, wallHeightMm: 4.5, stylusMode: 'flat_wand' }
      },
      {
        name: 'polar_star_square',
        cfg: { ...createDefaultConfig(), seed: 'test-sq2', shape: 'polar', goalMode: 'center_star', wallJoin: 'square', complexity: 5, widthMm: 80, depthMm: 80, wallThicknessMm: 2.2, wallHeightMm: 4.5, stylusMode: 'flat_wand' }
      },
      {
        name: 'rect_star_chained_3side_wrap',
        expectAnchorSide: 'south',
        expectFits220: true,
        cfg: { ...createDefaultConfig(), seed: 'test-cw1', shape: 'rect', goalMode: 'center_star', stylusChain: true, chainLengthMm: 340, chainClearanceMm: 0.35, complexity: 10, widthMm: 105, depthMm: 105, stylusMode: 'flat_wand', stylusLengthMm: 85 }
      },
      {
        name: 'rect_exit_chained_3side_loop',
        expectAnchorSide: 'south',
        cfg: { ...createDefaultConfig(), seed: 'test-cw2', shape: 'rect', goalMode: 'outer_exit', entrancePos: 'corners', hangingLoop: 'bottom_left', stylusChain: true, chainLengthMm: 400, chainClearanceMm: 0.35, complexity: 11, widthMm: 120, depthMm: 120, stylusMode: 'flat_wand', stylusLengthMm: 90 }
      },
      {
        name: 'polar_star_chained_3side_wrap',
        expectAnchorSide: 'south',
        expectFits220: true,
        cfg: { ...createDefaultConfig(), seed: 'test-cw3', shape: 'polar', goalMode: 'center_star', stylusChain: true, chainLengthMm: 380, chainClearanceMm: 0.35, complexity: 7, widthMm: 125, depthMm: 125, stylusMode: 'flat_wand', stylusLengthMm: 90 }
      },
      {
        name: 'rect_chained_max520_overflow',
        expectAnchorSide: 'south',
        expectMinLengthMm: 510,
        cfg: { ...createDefaultConfig(), seed: 'test-cw4', shape: 'rect', goalMode: 'center_star', stylusChain: true, chainLengthMm: 520, chainClearanceMm: 0.35, complexity: 10, widthMm: 110, depthMm: 110, stylusMode: 'flat_wand', stylusLengthMm: 90 }
      },
      {
        name: 'rect_star_twosided_1hole',
        expectFlips: 1,
        cfg: { ...createDefaultConfig(), seed: 'test-ts1', shape: 'rect', goalMode: 'center_star', twoSided: true, captiveBall: true, portalCount: 1, complexity: 10, widthMm: 120, depthMm: 120, wallHeightMm: 9.0, baseHeightMm: 2.0, stylusMode: 'flat_wand' }
      },
      {
        name: 'rect_star_twosided_3holes',
        expectFlips: 3,
        cfg: { ...createDefaultConfig(), seed: 'test-ts2', shape: 'rect', goalMode: 'center_star', twoSided: true, captiveBall: true, portalCount: 3, complexity: 10, widthMm: 120, depthMm: 120, wallHeightMm: 9.0, baseHeightMm: 2.0, stylusMode: 'flat_wand' }
      },
      {
        name: 'rect_exit_twosided_4holes_braid',
        expectFlips: 3,
        cfg: { ...createDefaultConfig(), seed: 'test-ts3', shape: 'rect', goalMode: 'outer_exit', braidPct: 15, twoSided: true, captiveBall: true, portalCount: 4, complexity: 10, widthMm: 120, depthMm: 120, wallHeightMm: 9.0, baseHeightMm: 2.0, stylusMode: 'flat_wand' }
      },
      {
        name: 'rect_star_twosided_5holes',
        expectFlips: 5,
        cfg: { ...createDefaultConfig(), seed: 'test-ts4', shape: 'rect', goalMode: 'center_star', algorithm: 'kruskal', twoSided: true, captiveBall: true, portalCount: 5, complexity: 12, widthMm: 135, depthMm: 135, wallHeightMm: 9.0, baseHeightMm: 2.0, stylusMode: 'flat_wand' }
      },
      {
        name: 'rect_twosided_chained_3side',
        expectFlips: 3,
        expectAnchorSide: 'south',
        expectFits220: true,
        cfg: { ...createDefaultConfig(), seed: 'test-ts6', shape: 'rect', goalMode: 'center_star', twoSided: true, captiveBall: true, portalCount: 3, stylusChain: true, chainLengthMm: 340, chainClearanceMm: 0.35, complexity: 9, widthMm: 110, depthMm: 110, wallHeightMm: 9.0, baseHeightMm: 2.0, stylusMode: 'flat_wand', stylusLengthMm: 85 }
      }
    ];

    const results = cases.map(({ name, cfg, expectAnchorSide, expectFits220, expectMinLengthMm, expectFlips, expectRestricted }) => {
      const maze = buildMazePrintModel(cfg);
      const effCaptiveBall = maze.stats.captiveBall;
      const effTwoSided = Boolean(maze.stats.twoSided);
      const stylusOpeningMm = maze.ballMetrics ? maze.ballMetrics.slotWidthMm : maze.stats.channelWidthMm;
      const stylusCfg = maze.ballMetrics
        ? { ...cfg, wallHeightMm: maze.stats.effectiveWallHeightMm, stylusEyelet: cfg.stylusChain ? false : cfg.stylusEyelet }
        : { ...cfg, stylusEyelet: cfg.stylusChain ? false : cfg.stylusEyelet };
      const stylus = buildStylusModel(stylusOpeningMm, stylusCfg);
      const chain = cfg.stylusChain ? buildChainModel(maze, stylus, cfg) : null;
      const posStylus = chain ? clonePositionedStylus(stylus, chain.stylusLayout) : [];

      const isManifold = (chk) =>
        chk &&
        chk.nonFiniteCount === 0 &&
        chk.degenerateCount === 0 &&
        chk.openEdgeCount === 0 &&
        chk.volumeMm3 > 0 &&
        chk.bbox &&
        chk.bbox.maxZ > 0.5;

      const mazeCheck = validateBinarySTL(exportGeometriesToBinarySTL([maze.baseGeo, maze.markerGeo, maze.wallGeo, maze.ballGeo]));
      const baseCheck = validateBinarySTL(exportGeometriesToBinarySTL([maze.baseGeo]));
      const wallCheck = validateBinarySTL(exportGeometriesToBinarySTL([maze.wallGeo]));
      const markerCheck = maze.markerGeo ? validateBinarySTL(exportGeometriesToBinarySTL([maze.markerGeo])) : { ok: true, skipped: true };
      const ballCheck = maze.ballGeo ? validateBinarySTL(exportGeometriesToBinarySTL([maze.ballGeo])) : { skipped: true };
      const stylusCheck = validateBinarySTL(exportGeometriesToBinarySTL([stylus.stylusGeo, stylus.tetherGeo]));
      const chainCheck = chain ? validateBinarySTL(exportGeometriesToBinarySTL([chain.chainGeo])) : { skipped: true };
      const onePassCheck = chain
        ? validateBinarySTL(exportGeometriesToBinarySTL([maze.baseGeo, maze.markerGeo, maze.wallGeo, maze.ballGeo, chain.chainGeo, ...posStylus]))
        : { skipped: true };
      const tipFits = stylus.metrics.tipDiameterMm < stylusOpeningMm - 0.35;
      const solvable = maze.stats.solutionSteps >= 5;

      const wallOk = effTwoSided
        ? (isManifold(wallCheck) && Math.abs(wallCheck.bbox.minZ) < 0.01)
        : (isManifold(wallCheck) && wallCheck.bbox.minZ >= maze.stats.baseTopMm - 0.1);
      const markerOk = markerCheck.skipped || (
        effTwoSided
          ? isManifold(markerCheck)
          : (isManifold(markerCheck) && markerCheck.bbox.minZ >= maze.stats.baseTopMm - 0.1)
      );
      const ballOk = expectRestricted
        ? (!effCaptiveBall && !effTwoSided && !maze.ballGeo && !maze.ballMetrics)
        : (!effCaptiveBall || Boolean(
            maze.ballGeo &&
            maze.ballMetrics &&
            isManifold(ballCheck) &&
            ballCheck.bbox.minZ >= maze.stats.baseTopMm + 0.14 &&
            maze.ballMetrics.ballDiameterMm < maze.stats.channelWidthMm - 0.65 &&
            maze.ballMetrics.retentionOverlapMm >= 1.1 &&
            maze.ballMetrics.lipTopRimMm >= 1.0 &&
            maze.ballMetrics.slotWidthMm >= 2.0 &&
            maze.ballMetrics.minBallHeightMm > maze.ballMetrics.maxSlotWidthMm + 1.0 &&
            (!effTwoSided || (maze.ballMetrics.portalHoleDiameterMm >= maze.ballMetrics.ballDiameterMm + 0.72))
          ));
      const chainOk = !cfg.stylusChain || Boolean(
        chain &&
        chainCheck.ok &&
        onePassCheck.ok &&
        chain.metrics.actualLengthMm >= Math.hypot(maze.stats.widthMm, maze.stats.depthMm) * 0.95 &&
        chain.metrics.minInterLinkGapMm >= cfg.chainClearanceMm - 0.05 &&
        chain.metrics.minMazeClearanceMm >= 2.0 &&
        (!expectAnchorSide || chain.metrics.anchorSide === expectAnchorSide) &&
        (!expectFits220 || chain.metrics.fits220Bed === true) &&
        (!expectMinLengthMm || chain.metrics.actualLengthMm >= expectMinLengthMm)
      );
      const starGoalReachable =
        cfg.goalMode !== 'center_star' ||
        Boolean(
          maze.graph.chamberCenter &&
          maze.graph.solutionWaypointsMm.length > 0 &&
          Math.hypot(
            maze.graph.solutionWaypointsMm[maze.graph.solutionWaypointsMm.length - 1].x - maze.graph.chamberCenter.x,
            maze.graph.solutionWaypointsMm[maze.graph.solutionWaypointsMm.length - 1].y - maze.graph.chamberCenter.y
          ) < 0.2 &&
          !maze.graph.starCourtyardRect &&
          !maze.graph.centerPost &&
          !maze.graph.hubExcludedFromBall
        );
      const connAudit = auditMazeConnectivity(maze, stylus, { ...cfg, captiveBall: effCaptiveBall, twoSided: effTwoSided });
      const zeroDeadSpaceOk = maze.graph.unreachableCells === 0 && connAudit.ok;
      const twoSidedOk = !effTwoSided || Boolean(
        maze.graph.twoSided &&
        connAudit.portalsInsideCorridorsOk &&
        (!expectFlips || maze.graph.solutionFlips === expectFlips)
      );

      // Verify entrance (and optional exit) 3D arrow mesh X-center aligns dead-center with the open doorway
      let arrowAligned = true;
      let arrowEntranceDeltaMm = 0;
      let arrowExitDeltaMm = 0;
      if (maze.markerGeo) {
        const pos = maze.markerGeo.attributes.position;
        let sMinX = Infinity, sMaxX = -Infinity;
        let nMinX = Infinity, nMaxX = -Infinity;
        const southCutoffZ = maze.graph.shape === 'polar' ? maze.graph.outerRadiusMm - 0.2 : maze.graph.depthMm * 0.5 - 0.2;
        const northCutoffZ = -southCutoffZ;
        for (let vi = 0; vi < pos.count; vi++) {
          const vx = pos.getX(vi);
          const vz = pos.getZ(vi); // z = -y_2d => south (y < -D/2) has vz > +D/2
          if (vz > southCutoffZ) {
            if (vx < sMinX) sMinX = vx;
            if (vx > sMaxX) sMaxX = vx;
          } else if (vz < northCutoffZ) {
            if (vx < nMinX) nMinX = vx;
            if (vx > nMaxX) nMaxX = vx;
          }
        }
        if (Number.isFinite(sMinX)) {
          arrowEntranceDeltaMm = Number(Math.abs((sMinX + sMaxX) * 0.5 - maze.graph.entranceDoorway.cx).toFixed(3));
          if (arrowEntranceDeltaMm > 0.15) arrowAligned = false;
        } else {
          arrowAligned = false;
        }
        if (maze.graph.exitDoorway) {
          if (Number.isFinite(nMinX)) {
            arrowExitDeltaMm = Number(Math.abs((nMinX + nMaxX) * 0.5 - maze.graph.exitDoorway.cx).toFixed(3));
            if (arrowExitDeltaMm > 0.15) arrowAligned = false;
          } else {
            arrowAligned = false;
          }
        }
      }

      // Clean up temporary test geometries
      for (const g of [maze.baseGeo, maze.markerGeo, maze.wallGeo, maze.ballGeo, stylus.stylusGeo, stylus.tetherGeo, chain?.chainGeo, ...posStylus]) {
        if (g) g.dispose();
      }

      const pass = mazeCheck.ok && baseCheck.ok && wallOk && markerOk && ballOk && chainOk && starGoalReachable && zeroDeadSpaceOk && twoSidedOk && stylusCheck.ok && tipFits && solvable && arrowAligned;
      return {
        name,
        pass,
        solutionSteps: maze.stats.solutionSteps,
        solutionFlips: maze.graph.solutionFlips || 0,
        portalCount: maze.graph.portalCount || 0,
        twoSidedOk,
        channelWidthMm: Number(maze.stats.channelWidthMm.toFixed(2)),
        tipDiameterMm: stylus.metrics.tipDiameterMm,
        tipFits,
        ballOk,
        starGoalReachable,
        unreachableCells: maze.graph.unreachableCells,
        zeroDeadSpaceOk,
        connAudit,
        ballMetrics: maze.ballMetrics,
        ballCheck,
        chainOk,
        chainMetrics: chain ? chain.metrics : null,
        onePassFootprint: chain ? chain.onePassFootprint : null,
        chainCheck,
        onePassCheck,
        arrowAligned,
        arrowEntranceDeltaMm,
        arrowExitDeltaMm,
        mazeCheck,
        baseCheck,
        wallCheck,
        markerCheck,
        stylusCheck
      };
    });

    return {
      allPassed: results.every((r) => r.pass),
      passedCount: results.filter((r) => r.pass).length,
      totalCount: results.length,
      results
    };
  },
  applyTestConfig(overrides) {
    Object.assign(state.cfg, overrides.cfg || {});
    if (overrides.seed) state.seed = overrides.seed;
    if (typeof overrides.showSolution === 'boolean') state.showSolution = overrides.showSolution;
    if (overrides.viewMode) state.viewMode = overrides.viewMode;
    applyMaterialPalette();
    syncUIFromState();
    rebuildNow(true);
    return {
      stats: state.lastMaze?.stats,
      stylus: state.lastStylus?.metrics
    };
  }
};

/* ============================================================================
 * Boot Application
 * ============================================================================ */

(async function init() {
  try {
    const params = new URLSearchParams(window.location.search);
    const shotMode = params.get('shot');
    const autoTest = params.get('autotest') === '1';

    initScene();
    const { loadedFromShareUrl, invalidShareUrl } = hydrateStateFromUrlAndStorage();
    plateGroup.visible = state.showBuildPlate;
    applyMaterialPalette();
    bindEvents();

    if (shotMode === 'polar') {
      applySnapshotToState(PRESETS['circular-star']);
      state.viewMode = 'layers';
      state.showSolution = true;
      applyMaterialPalette();
    } else if (shotMode === 'exit') {
      applySnapshotToState(PRESETS['travel-tether']);
      state.viewMode = 'layers';
      state.showSolution = true;
      applyMaterialPalette();
    } else if (shotMode === 'rect') {
      applySnapshotToState(PRESETS['classic-star']);
      state.viewMode = 'layers';
      state.showSolution = true;
      applyMaterialPalette();
    } else if (shotMode === 'ball_rect') {
      applySnapshotToState(PRESETS['captive-ball']);
      state.viewMode = 'layers';
      state.showSolution = false;
      applyMaterialPalette();
    } else if (shotMode === 'ball_rect_top') {
      applySnapshotToState(PRESETS['captive-ball']);
      state.viewMode = 'top';
      state.showSolution = true;
      applyMaterialPalette();
    } else if (shotMode === 'ball_braid_4way_top') {
      applySnapshotToState({
        seed: 'test-cb4way',
        palette: 'terracotta',
        cfg: {
          ...createDefaultConfig(),
          shape: 'rect',
          goalMode: 'center_star',
          braidPct: 30,
          algorithm: 'kruskal',
          widthMm: 120,
          depthMm: 120,
          complexity: 11,
          wallHeightMm: 9.0,
          captiveBall: true,
          ballClearanceMm: 0.22
        }
      });
      state.viewMode = 'top';
      state.showSolution = false;
      applyMaterialPalette();
    } else if (shotMode === 'ball_rect_star_top') {
      applySnapshotToState(PRESETS['captive-ball']);
      state.viewMode = 'top';
      state.showSolution = false;
      applyMaterialPalette();
    } else if (shotMode === 'chain_rect') {
      applySnapshotToState(PRESETS['chained-travel']);
      state.showStylus = true;
      state.viewMode = 'layers';
      state.showSolution = false;
      applyMaterialPalette();
    } else if (shotMode === 'chain_top') {
      applySnapshotToState(PRESETS['chained-travel']);
      state.showStylus = true;
      state.viewMode = 'top';
      state.showSolution = false;
      applyMaterialPalette();
    } else if (shotMode === 'chain_polar') {
      applySnapshotToState({
        seed: 'orbit-chain',
        palette: 'obsidian',
        cfg: {
          ...createDefaultConfig(),
          shape: 'polar',
          goalMode: 'center_star',
          widthMm: 125,
          depthMm: 125,
          complexity: 7,
          stylusChain: true,
          chainLengthMm: 240,
          chainClearanceMm: 0.35,
          stylusEyelet: false
        }
      });
      state.showStylus = true;
      state.viewMode = 'layers';
      state.showSolution = false;
      applyMaterialPalette();
    } else if (shotMode === 'chain_wrap_polar') {
      applySnapshotToState({
        seed: 'orbit-wrap',
        palette: 'obsidian',
        cfg: {
          ...createDefaultConfig(),
          shape: 'polar',
          goalMode: 'center_star',
          widthMm: 125,
          depthMm: 125,
          complexity: 7,
          stylusChain: true,
          chainLengthMm: 380,
          chainClearanceMm: 0.35,
          stylusEyelet: false
        }
      });
      state.showStylus = true;
      state.viewMode = 'top';
      state.showSolution = false;
      applyMaterialPalette();
    } else if (shotMode === 'twosided_top') {
      applySnapshotToState(PRESETS['two-sided-flip']);
      state.viewMode = 'top';
      state.flipPreview = false;
      state.showSolution = true;
      applyMaterialPalette();
    } else if (shotMode === 'twosided_bottom') {
      applySnapshotToState(PRESETS['two-sided-flip']);
      state.viewMode = 'top';
      state.flipPreview = true;
      state.showSolution = true;
      applyMaterialPalette();
    } else if (shotMode === 'twosided_3d') {
      applySnapshotToState(PRESETS['two-sided-flip']);
      state.viewMode = 'layers';
      state.flipPreview = false;
      state.showSolution = true;
      applyMaterialPalette();
    } else if (shotMode === 'twosided_polar_bottom') {
      applySnapshotToState({
        seed: 'polar-flip',
        palette: 'obsidian',
        cfg: {
          ...createDefaultConfig(),
          shape: 'polar',
          goalMode: 'center_star',
          widthMm: 135,
          depthMm: 135,
          complexity: 7,
          wallHeightMm: 7.0,
          baseHeightMm: 2.0,
          captiveBall: true,
          twoSided: true,
          portalCount: 3
        }
      });
      state.viewMode = 'top';
      state.flipPreview = true;
      state.showSolution = true;
      applyMaterialPalette();
    } else if (shotMode === 'twosided_exit_bottom') {
      applySnapshotToState({
        seed: 'exit-flip',
        palette: 'terracotta',
        cfg: {
          ...createDefaultConfig(),
          shape: 'rect',
          goalMode: 'outer_exit',
          widthMm: 120,
          depthMm: 120,
          complexity: 10,
          wallHeightMm: 7.0,
          baseHeightMm: 2.0,
          captiveBall: true,
          twoSided: true,
          portalCount: 4,
          braidPct: 10
        }
      });
      state.viewMode = 'top';
      state.flipPreview = true;
      state.showSolution = true;
      applyMaterialPalette();
    } else if (shotMode === 'mobile_closed') {
      applySnapshotToState(PRESETS['classic-star']);
      state.mobileOpenDrawer = null;
      state.showSolution = true;
      state.viewMode = 'layers';
      applyMaterialPalette();
    } else if (shotMode === 'mobile_left') {
      applySnapshotToState(PRESETS['classic-star']);
      state.mobileOpenDrawer = 'left';
      applyMaterialPalette();
    } else if (shotMode === 'mobile_right') {
      applySnapshotToState(PRESETS['classic-star']);
      state.mobileOpenDrawer = 'right';
      applyMaterialPalette();
    }

    syncUIFromState();
    onWindowResize();
    if (!shotMode && !autoTest) {
      introModalController?.maybeOpenOnFirstVisit();
    }
    rebuildNow(true);

    if (autoTest) {
      const geometrySuite = window.__mazeStudioTest.runAllChecks();
      const snap = extractSnapshot();
      const decoded = decodeShareParamToSnapshot(encodeSnapshotToShareParam(snap));
      const shareRoundTripOk = snapshotsAreEqual(snap, decoded);

      const ballSnap = sanitizeSnapshot(PRESETS['captive-ball']);
      const ballDecoded = decodeShareParamToSnapshot(encodeSnapshotToShareParam(ballSnap));
      const ballShareRoundTripOk = snapshotsAreEqual(ballSnap, ballDecoded);

      const chainSnap = sanitizeSnapshot(PRESETS['chained-travel']);
      const chainDecoded = decodeShareParamToSnapshot(encodeSnapshotToShareParam(chainSnap));
      const chainShareRoundTripOk = snapshotsAreEqual(chainSnap, chainDecoded);

      const twoSidedSnap = sanitizeSnapshot(PRESETS['two-sided-flip']);
      const twoSidedDecoded = decodeShareParamToSnapshot(encodeSnapshotToShareParam(twoSidedSnap));
      const twoSidedShareRoundTripOk = snapshotsAreEqual(twoSidedSnap, twoSidedDecoded);

      // Verify mobile bottom-sheet drawer open/switch/close toggling
      const pLeft = document.getElementById('panelLeft');
      const pRight = document.getElementById('panelRight');
      const bLeft = document.getElementById('btnMobileLeft');
      const bRight = document.getElementById('btnMobileRight');
      bLeft.click();
      const leftOpened = pLeft.classList.contains('mobile-open') && bLeft.classList.contains('active') && !pRight.classList.contains('mobile-open');
      bRight.click();
      const rightSwitched = pRight.classList.contains('mobile-open') && bRight.classList.contains('active') && !pLeft.classList.contains('mobile-open');
      document.querySelector('[data-close-sheet]').click();
      const closedClean = !pLeft.classList.contains('mobile-open') && !pRight.classList.contains('mobile-open');
      const mobileDrawersOk = leftOpened && rightSwitched && closedClean;

      let zipOk = false;
      let zipBytes = 0;
      let zipFileCount = 0;
      if (state.lastMaze && state.lastStylus && window.JSZip) {
        const zip = new window.JSZip();
        const slug = getMazeSlug();
        const { baseGeo, markerGeo, wallGeo, ballGeo, ballMetrics, stats } = state.lastMaze;
        const { stylusGeo, tetherGeo, metrics } = state.lastStylus;
        const tipLabel = metrics.tipDiameterMm.toFixed(1).replace('.', 'p');
        zip.file(`${slug}_maze_unified.stl`, exportGeometriesToBinarySTL([baseGeo, markerGeo, wallGeo, ballGeo]));
        zip.file(`${slug}_tracing_stylus_${tipLabel}mm.stl`, exportGeometriesToBinarySTL([stylusGeo, tetherGeo]));
        if (baseGeo) zip.file(`${slug}_part1_base_floor.stl`, exportGeometriesToBinarySTL([baseGeo]));
        if (markerGeo) zip.file(`${slug}_part2_goal_markers.stl`, exportGeometriesToBinarySTL([markerGeo]));
        if (wallGeo) zip.file(`${slug}_part3_maze_walls.stl`, exportGeometriesToBinarySTL([wallGeo]));
        if (ballGeo) zip.file(`${slug}_part4_captive_ball.stl`, exportGeometriesToBinarySTL([ballGeo]));
        zip.file('PRINT_MANIFEST.txt', buildPrintManifest(state.cfg, stats, metrics, state.seed, ballMetrics));
        zipFileCount = Object.keys(zip.files).length;
        const buf = await zip.generateAsync({ type: 'uint8array' });
        zipBytes = buf.byteLength;
        zipOk = zipFileCount === (ballGeo ? 7 : 6) && zipBytes > 5000;
      }

      let ballZipOk = false;
      let ballZipFileCount = 0;
      if (window.JSZip) {
        const bmMaze = buildMazePrintModel({ ...ballSnap.cfg, seed: ballSnap.seed });
        const bmStylus = buildStylusModel(bmMaze.ballMetrics.slotWidthMm, { ...ballSnap.cfg, wallHeightMm: bmMaze.stats.effectiveWallHeightMm });
        const bZip = new window.JSZip();
        const bSlug = 'ball_test';
        const bTipLabel = bmStylus.metrics.tipDiameterMm.toFixed(1).replace('.', 'p');
        bZip.file(`${bSlug}_maze_unified.stl`, exportGeometriesToBinarySTL([bmMaze.baseGeo, bmMaze.markerGeo, bmMaze.wallGeo, bmMaze.ballGeo]));
        bZip.file(`${bSlug}_tracing_stylus_${bTipLabel}mm.stl`, exportGeometriesToBinarySTL([bmStylus.stylusGeo, bmStylus.tetherGeo]));
        if (bmMaze.baseGeo) bZip.file(`${bSlug}_part1_base_floor.stl`, exportGeometriesToBinarySTL([bmMaze.baseGeo]));
        if (bmMaze.markerGeo) bZip.file(`${bSlug}_part2_goal_markers.stl`, exportGeometriesToBinarySTL([bmMaze.markerGeo]));
        if (bmMaze.wallGeo) bZip.file(`${bSlug}_part3_maze_walls.stl`, exportGeometriesToBinarySTL([bmMaze.wallGeo]));
        if (bmMaze.ballGeo) bZip.file(`${bSlug}_part4_captive_ball.stl`, exportGeometriesToBinarySTL([bmMaze.ballGeo]));
        const bManifest = buildPrintManifest(ballSnap.cfg, bmMaze.stats, bmStylus.metrics, ballSnap.seed, bmMaze.ballMetrics);
        bZip.file('PRINT_MANIFEST.txt', bManifest);
        const bNames = Object.keys(bZip.files);
        ballZipFileCount = bNames.length;
        ballZipOk = ballZipFileCount === 7 && bNames.some((n) => n.endsWith('part4_captive_ball.stl')) && bManifest.includes('CAPTIVE BALL');
        for (const g of [bmMaze.baseGeo, bmMaze.markerGeo, bmMaze.wallGeo, bmMaze.ballGeo, bmStylus.stylusGeo, bmStylus.tetherGeo]) {
          if (g) g.dispose();
        }
      }

      let chainZipOk = false;
      let chainZipFileCount = 0;
      if (window.JSZip) {
        const cMaze = buildMazePrintModel({ ...chainSnap.cfg, seed: chainSnap.seed });
        const cStylus = buildStylusModel(cMaze.stats.channelWidthMm, { ...chainSnap.cfg, stylusEyelet: false });
        const cChain = buildChainModel(cMaze, cStylus, chainSnap.cfg);
        const cPosStylus = clonePositionedStylus(cStylus, cChain.stylusLayout);
        const cZip = new window.JSZip();
        const cSlug = 'chain_test';
        const cTipLabel = cStylus.metrics.tipDiameterMm.toFixed(1).replace('.', 'p');
        cZip.file(`${cSlug}_one_pass_maze_chain_stylus.stl`, exportGeometriesToBinarySTL([cMaze.baseGeo, cMaze.markerGeo, cMaze.wallGeo, cMaze.ballGeo, cChain.chainGeo, ...cPosStylus]));
        cZip.file(`${cSlug}_maze_only.stl`, exportGeometriesToBinarySTL([cMaze.baseGeo, cMaze.markerGeo, cMaze.wallGeo, cMaze.ballGeo]));
        cZip.file(`${cSlug}_tracing_stylus_${cTipLabel}mm.stl`, exportGeometriesToBinarySTL([cStylus.stylusGeo, cStylus.tetherGeo]));
        if (cMaze.baseGeo) cZip.file(`${cSlug}_part1_base_floor.stl`, exportGeometriesToBinarySTL([cMaze.baseGeo]));
        if (cMaze.markerGeo) cZip.file(`${cSlug}_part2_goal_markers.stl`, exportGeometriesToBinarySTL([cMaze.markerGeo]));
        if (cMaze.wallGeo) cZip.file(`${cSlug}_part3_maze_walls.stl`, exportGeometriesToBinarySTL([cMaze.wallGeo]));
        cZip.file(`${cSlug}_part5_tether_chain.stl`, exportGeometriesToBinarySTL([cChain.chainGeo]));
        cZip.file(`${cSlug}_part6_connected_stylus.stl`, exportGeometriesToBinarySTL(cPosStylus));
        const cManifest = buildPrintManifest(chainSnap.cfg, cMaze.stats, cStylus.metrics, chainSnap.seed, cMaze.ballMetrics, cChain);
        cZip.file('PRINT_MANIFEST.txt', cManifest);
        const cNames = Object.keys(cZip.files);
        chainZipFileCount = cNames.length;
        chainZipOk =
          chainZipFileCount === 9 &&
          cNames.some((n) => n.endsWith('part5_tether_chain.stl')) &&
          cNames.some((n) => n.endsWith('part6_connected_stylus.stl')) &&
          cNames.some((n) => n.endsWith('one_pass_maze_chain_stylus.stl')) &&
          cManifest.includes('TETHER CHAIN');
        for (const g of [cMaze.baseGeo, cMaze.markerGeo, cMaze.wallGeo, cMaze.ballGeo, cStylus.stylusGeo, cStylus.tetherGeo, cChain.chainGeo, ...cPosStylus]) {
          if (g) g.dispose();
        }
      }

      const report = {
        allPassed: geometrySuite.allPassed && shareRoundTripOk && ballShareRoundTripOk && chainShareRoundTripOk && twoSidedShareRoundTripOk && zipOk && ballZipOk && chainZipOk && mobileDrawersOk,
        shareRoundTripOk,
        ballShareRoundTripOk,
        chainShareRoundTripOk,
        twoSidedShareRoundTripOk,
        mobileDrawersOk,
        zipOk,
        zipFileCount,
        zipBytes,
        ballZipOk,
        ballZipFileCount,
        chainZipOk,
        chainZipFileCount,
        geometrySuite
      };
      const pre = document.createElement('pre');
      pre.id = 'autotestReport';
      pre.style.display = 'none';
      pre.textContent = JSON.stringify(report);
      document.body.appendChild(pre);
    }

    if (loadedFromShareUrl) {
      showToast('🔗 Loaded shared maze configuration!');
    } else if (invalidShareUrl) {
      showToast('Could not read share link — loaded saved configuration.', 3500);
    } else {
      showToast('Ready! Customize your maze & export STL or Full Set ZIP.');
    }
  } catch (err) {
    console.error(err);
    const errPre = document.createElement('pre');
    errPre.id = 'autotestError';
    errPre.style.display = 'none';
    errPre.textContent = err && err.stack ? err.stack : String(err);
    document.body.appendChild(errPre);
    showToast(`Initialization error: ${err.message}`, 6000);
  }
})();
