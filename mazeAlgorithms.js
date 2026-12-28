// mazeAlgorithms.js
// Deterministic seeded PRNG, Rectangular & Circular (Polar) maze graph generation,
// entrance/goal topology ('center_star' | 'outer_exit'), optional loop braiding,
// and BFS shortest-path solving. Pure ES module (no DOM or Three.js).

/**
 * Computes an unsigned 32-bit FNV-1a hash of any string or number seed.
 * @param {string|number} seedInput
 * @returns {number}
 */
export function hashSeed(seedInput) {
  const str = String(seedInput ?? '1337');
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Returns a deterministic PRNG function yielding floats in [0, 1) using mulberry32.
 * @param {string|number} seedInput
 * @returns {() => number}
 */
export function createSeededRng(seedInput) {
  let state = hashSeed(seedInput);
  return function mulberry32() {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

class UnionFind {
  constructor(n) {
    this.parent = new Int32Array(n);
    this.rank = new Uint8Array(n);
    for (let i = 0; i < n; i++) this.parent[i] = i;
  }

  find(x) {
    let root = x;
    while (this.parent[root] !== root) root = this.parent[root];
    let cur = x;
    while (cur !== root) {
      const next = this.parent[cur];
      this.parent[cur] = root;
      cur = next;
    }
    return root;
  }

  union(a, b) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return false;
    if (this.rank[ra] > this.rank[rb]) {
      this.parent[rb] = ra;
    } else if (this.rank[ra] < this.rank[rb]) {
      this.parent[ra] = rb;
    } else {
      this.parent[rb] = ra;
      this.rank[ra]++;
    }
    return true;
  }
}

function edgeKey(a, b) {
  return a < b ? `${a}_${b}` : `${b}_${a}`;
}

function ensureFullConnectivity(activeSet, adjList, openSet, startNode) {
  const visited = new Set([startNode]);
  const expandFrom = (seed) => {
    const queue = [seed];
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      const nbrs = adjList[u];
      for (let i = 0; i < nbrs.length; i++) {
        const v = nbrs[i];
        if (activeSet.has(v) && !visited.has(v) && openSet.has(edgeKey(u, v))) {
          visited.add(v);
          queue.push(v);
        }
      }
    }
  };
  expandFrom(startNode);
  while (visited.size < activeSet.size) {
    let bridged = false;
    for (const u of activeSet) {
      if (visited.has(u)) continue;
      const nbrs = adjList[u];
      for (let i = 0; i < nbrs.length; i++) {
        const v = nbrs[i];
        if (visited.has(v)) {
          openSet.add(edgeKey(u, v));
          visited.add(u);
          expandFrom(u);
          bridged = true;
          break;
        }
      }
      if (bridged) break;
    }
    if (!bridged) break;
  }
}

function countUnreachableCells(nodeCount, fullAdj, openSet, startNode, playableSet = null) {
  const visited = new Set([startNode]);
  const queue = [startNode];
  let head = 0;
  while (head < queue.length) {
    const u = queue[head++];
    const nbrs = fullAdj[u];
    for (let i = 0; i < nbrs.length; i++) {
      const v = nbrs[i];
      if (!visited.has(v) && (!playableSet || playableSet.has(v)) && openSet.has(edgeKey(u, v))) {
        visited.add(v);
        queue.push(v);
      }
    }
  }
  if (playableSet) {
    let missing = 0;
    for (const id of playableSet) if (!visited.has(id)) missing++;
    return missing;
  }
  return Math.max(0, nodeCount - visited.size);
}

/**
 * Generates a spanning tree over an arbitrary subset of nodes using one of 4 algorithms.
 * `allNodes`: array of active node IDs.
 * `adjList`: Map/Array mapping nodeId -> array of neighbor nodeIds (restricted to active nodes).
 * `startNode`: starting node ID (must be in `allNodes`).
 * Returns Set of open passage edge keys (`edgeKey(u, v)`).
 */
function buildSpanningTree(activeSet, adjList, startNode, algorithm, rng) {
  const openSet = new Set();
  const activeNodes = Array.from(activeSet);
  if (activeNodes.length <= 1) return openSet;

  const alg = ['backtracker', 'kruskal', 'prim', 'hunt_kill'].includes(algorithm)
    ? algorithm
    : 'backtracker';

  if (alg === 'backtracker') {
    const visited = new Set([startNode]);
    const stack = [startNode];
    while (stack.length > 0) {
      const cur = stack[stack.length - 1];
      const nbrs = adjList[cur];
      const unvisited = [];
      for (let i = 0; i < nbrs.length; i++) {
        const nb = nbrs[i];
        if (!visited.has(nb)) unvisited.push(nb);
      }
      if (unvisited.length > 0) {
        const next = unvisited[Math.floor(rng() * unvisited.length)];
        openSet.add(edgeKey(cur, next));
        visited.add(next);
        stack.push(next);
      } else {
        stack.pop();
      }
    }
    ensureFullConnectivity(activeSet, adjList, openSet, startNode);
    return openSet;
  }

  if (alg === 'kruskal') {
    const idToIdx = new Map();
    for (let i = 0; i < activeNodes.length; i++) idToIdx.set(activeNodes[i], i);
    const edges = [];
    for (let i = 0; i < activeNodes.length; i++) {
      const u = activeNodes[i];
      const nbrs = adjList[u];
      for (let j = 0; j < nbrs.length; j++) {
        const v = nbrs[j];
        if (u < v) edges.push([u, v]);
      }
    }
    shuffleInPlace(edges, rng);
    const uf = new UnionFind(activeNodes.length);
    for (let i = 0; i < edges.length; i++) {
      const [u, v] = edges[i];
      if (uf.union(idToIdx.get(u), idToIdx.get(v))) {
        openSet.add(edgeKey(u, v));
      }
    }
    ensureFullConnectivity(activeSet, adjList, openSet, startNode);
    return openSet;
  }

  if (alg === 'prim') {
    const visited = new Set([startNode]);
    const frontier = [];
    const pushFrontier = (u) => {
      const nbrs = adjList[u];
      for (let i = 0; i < nbrs.length; i++) {
        const v = nbrs[i];
        if (!visited.has(v)) frontier.push([u, v]);
      }
    };
    pushFrontier(startNode);
    while (frontier.length > 0) {
      const idx = Math.floor(rng() * frontier.length);
      const [u, v] = frontier[idx];
      frontier[idx] = frontier[frontier.length - 1];
      frontier.pop();
      if (visited.has(v)) continue;
      visited.add(v);
      openSet.add(edgeKey(u, v));
      pushFrontier(v);
    }
    ensureFullConnectivity(activeSet, adjList, openSet, startNode);
    return openSet;
  }

  // 'hunt_kill'
  const visited = new Set([startNode]);
  let cur = startNode;
  while (visited.size < activeNodes.length) {
    const nbrs = adjList[cur];
    const unvisited = [];
    for (let i = 0; i < nbrs.length; i++) {
      const nb = nbrs[i];
      if (!visited.has(nb)) unvisited.push(nb);
    }
    if (unvisited.length > 0) {
      const next = unvisited[Math.floor(rng() * unvisited.length)];
      openSet.add(edgeKey(cur, next));
      visited.add(next);
      cur = next;
    } else {
      let found = false;
      for (let i = 0; i < activeNodes.length; i++) {
        const cand = activeNodes[i];
        if (visited.has(cand)) continue;
        const cNbrs = adjList[cand];
        const visNbrs = [];
        for (let j = 0; j < cNbrs.length; j++) {
          if (visited.has(cNbrs[j])) visNbrs.push(cNbrs[j]);
        }
        if (visNbrs.length > 0) {
          const link = visNbrs[Math.floor(rng() * visNbrs.length)];
          openSet.add(edgeKey(cand, link));
          visited.add(cand);
          cur = cand;
          found = true;
          break;
        }
      }
      if (!found) break;
    }
  }
  ensureFullConnectivity(activeSet, adjList, openSet, startNode);
  return openSet;
}

function applyBraiding(openSet, activeNodes, adjList, excludeSet, braidPct, rng) {
  const pct = clamp(Number(braidPct) || 0, 0, 35);
  if (pct <= 0) return;

  const deadEnds = [];
  for (let i = 0; i < activeNodes.length; i++) {
    const u = activeNodes[i];
    if (excludeSet.has(u)) continue;
    const nbrs = adjList[u];
    let openDeg = 0;
    for (let j = 0; j < nbrs.length; j++) {
      if (openSet.has(edgeKey(u, nbrs[j]))) openDeg++;
    }
    if (openDeg === 1 && nbrs.length >= 2) {
      deadEnds.push(u);
    }
  }

  shuffleInPlace(deadEnds, rng);
  const toOpen = Math.round((deadEnds.length * pct) / 100);
  for (let i = 0; i < toOpen; i++) {
    const u = deadEnds[i];
    const nbrs = adjList[u];
    const closedNbrs = [];
    for (let j = 0; j < nbrs.length; j++) {
      const v = nbrs[j];
      if (!openSet.has(edgeKey(u, v))) closedNbrs.push(v);
    }
    if (closedNbrs.length > 0) {
      const pick = closedNbrs[Math.floor(rng() * closedNbrs.length)];
      openSet.add(edgeKey(u, pick));
    }
  }
}

function solveBfs(nodeCount, adjList, openSet, startNode, goalNode) {
  if (startNode === goalNode) return [startNode];
  const parent = new Int32Array(nodeCount).fill(-1);
  parent[startNode] = startNode;
  const queue = [startNode];
  let head = 0;

  while (head < queue.length) {
    const u = queue[head++];
    if (u === goalNode) break;
    const nbrs = adjList[u];
    for (let i = 0; i < nbrs.length; i++) {
      const v = nbrs[i];
      if (parent[v] === -1 && openSet.has(edgeKey(u, v))) {
        parent[v] = u;
        queue.push(v);
      }
    }
  }

  if (parent[goalNode] === -1) return [];
  const path = [];
  let cur = goalNode;
  while (cur !== startNode) {
    path.push(cur);
    cur = parent[cur];
  }
  path.push(startNode);
  path.reverse();
  return path;
}

/**
 * Generates a rectangular flat maze graph with exact millimeter geometry.
 */
export function generateRectMazeGraph(params = {}) {
  const goalMode = params.goalMode === 'outer_exit' ? 'outer_exit' : 'center_star';
  const entrancePos = params.entrancePos === 'corners' ? 'corners' : 'bottom_center';
  const algorithm = ['backtracker', 'kruskal', 'prim', 'hunt_kill'].includes(params.algorithm)
    ? params.algorithm
    : 'backtracker';
  const braidPct = clamp(Number(params.braidPct) || 0, 0, 35);
  const seed = String(params.seed ?? '1337');
  const captiveBall = Boolean(params.captiveBall);
  const wallJoin = params.wallJoin === 'square' ? 'square' : 'round';

  const T = Math.max(0.4, Number(params.wallThicknessMm) || 1.6);
  const T_out = T + Math.max(0, Number(params.outerWallExtraMm) || 0);
  const W = Math.max(40, Number(params.widthMm) || 120);
  const D = Math.max(40, Number(params.depthMm) || 120);

  const W_in = Math.max(12, W - 2 * T_out);
  const D_in = Math.max(12, D - 2 * T_out);
  const minClearMm = captiveBall ? 3.5 : 1.6;
  const maxCols = Math.max(3, Math.floor((W_in + T) / (T + minClearMm)));
  const maxRows = Math.max(3, Math.floor((D_in + T) / (T + minClearMm)));

  // In captiveBall mode, keep corridors <= 15.5 mm wide so required 45-deg lip wall height stays <= 16 mm
  const minCols = captiveBall ? Math.min(maxCols, Math.max(5, Math.ceil((W_in + T) / (15.5 + T)))) : Math.min(5, maxCols);
  const minRows = captiveBall ? Math.min(maxRows, Math.max(5, Math.ceil((D_in + T) / (15.5 + T)))) : Math.min(5, maxRows);

  const cols = clamp(Math.round(Number(params.cols) || 14), minCols, maxCols);
  const rawRows = params.rows ? Math.round(Number(params.rows)) : Math.round(cols * (D_in / W_in));
  const rows = clamp(rawRows, minRows, maxRows);

  const channelW_x = (W_in - (cols - 1) * T) / cols;
  const channelW_y = (D_in - (rows - 1) * T) / rows;
  const channelWidthMm = Math.min(channelW_x, channelW_y);

  const xLeft = -W / 2 + T_out;
  const yBottom = -D / 2 + T_out;
  const pitchX = channelW_x + T;
  const pitchY = channelW_y + T;

  const cellId = (c, r) => r * cols + c;
  const idToCR = (id) => ({ c: id % cols, r: Math.floor(id / cols) });
  const cellCenter = (c, r) => ({
    x: xLeft + c * pitchX + channelW_x * 0.5,
    y: yBottom + r * pitchY + channelW_y * 0.5
  });

  const nodeCount = cols * rows;
  const inChamber = new Uint8Array(nodeCount);
  let chamberCenter = null;
  let chamberWidthMm = 0;
  let chamberDepthMm = 0;
  let c0 = -1, c1 = -1, r0 = -1, r1 = -1;

  if (goalMode === 'center_star') {
    const spanC = (cols % 2 === 1 && cols >= 7) ? 3 : (cols >= 5 ? 2 : 1);
    const spanR = (rows % 2 === 1 && rows >= 7) ? 3 : (rows >= 5 ? 2 : 1);
    c0 = Math.floor((cols - spanC) / 2);
    c1 = c0 + spanC - 1;
    r0 = Math.floor((rows - spanR) / 2);
    r1 = r0 + spanR - 1;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        inChamber[cellId(c, r)] = 1;
      }
    }
    const xMin = xLeft + c0 * pitchX;
    const xMax = xLeft + c1 * pitchX + channelW_x;
    const yMin = yBottom + r0 * pitchY;
    const yMax = yBottom + r1 * pitchY + channelW_y;
    chamberCenter = { x: (xMin + xMax) * 0.5, y: (yMin + yMax) * 0.5 };
    chamberWidthMm = xMax - xMin;
    chamberDepthMm = yMax - yMin;
  }

  const entranceC = entrancePos === 'corners' ? 0 : Math.floor(cols / 2);
  const entranceR = 0;
  const entranceId = cellId(entranceC, entranceR);

  let exitC = null;
  let exitR = null;
  let goalId = -1;
  let chamberDoorC = -1;

  if (goalMode === 'outer_exit') {
    exitC = entrancePos === 'corners' ? cols - 1 : Math.floor((cols - 1) / 2);
    exitR = rows - 1;
    goalId = cellId(exitC, exitR);
  } else {
    chamberDoorC = Math.floor((c0 + c1) / 2);
    goalId = cellId(chamberDoorC, r1);
  }

  // Active adjacency strictly over non-chamber cells during spanning-tree generation
  const activeSet = new Set();
  const activeAdj = Array.from({ length: nodeCount }, () => []);
  const fullAdj = Array.from({ length: nodeCount }, () => []);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = cellId(c, r);
      if (!inChamber[u]) activeSet.add(u);
      const dirs = [
        [c + 1, r],
        [c - 1, r],
        [c, r + 1],
        [c, r - 1]
      ];
      for (let d = 0; d < dirs.length; d++) {
        const nc = dirs[d][0];
        const nr = dirs[d][1];
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const v = cellId(nc, nr);
        fullAdj[u].push(v);
        if (!inChamber[u] && !inChamber[v]) {
          activeAdj[u].push(v);
        }
      }
    }
  }

  const rng = createSeededRng(seed);
  const openSet = buildSpanningTree(activeSet, activeAdj, entranceId, algorithm, rng);

  const braidExclude = new Set([entranceId]);
  if (goalMode === 'outer_exit') braidExclude.add(goalId);
  applyBraiding(openSet, Array.from(activeSet), activeAdj, braidExclude, braidPct, rng);

  // In center_star mode, open EXACTLY ONE doorway into the central star chamber on its north wall
  if (goalMode === 'center_star') {
    const insideDoorId = cellId(chamberDoorC, r1);
    const outsideDoorId = cellId(chamberDoorC, r1 + 1);
    openSet.add(edgeKey(insideDoorId, outsideDoorId));
    // Connect all interior chamber cells into one open Star Sanctuary
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const u = cellId(c, r);
        if (c < c1) openSet.add(edgeKey(u, cellId(c + 1, r)));
        if (r < r1) openSet.add(edgeKey(u, cellId(c, r + 1)));
      }
    }
  }

  // Emit closed wall centerline segments
  const wallSegments = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = cellId(c, r);
      // Right vertical wall between (c, r) and (c+1, r)
      if (c < cols - 1) {
        const v = cellId(c + 1, r);
        const bothOpenChamber = inChamber[u] && inChamber[v];
        if (!bothOpenChamber && !openSet.has(edgeKey(u, v))) {
          const x = xLeft + (c + 1) * channelW_x + (c + 0.5) * T;
          const y0 = r === 0 ? (-D / 2 + T_out * 0.5) : (yBottom + r * pitchY - T * 0.5);
          const y1 = r === rows - 1 ? (D / 2 - T_out * 0.5) : (yBottom + r * pitchY + channelW_y + T * 0.5);
          wallSegments.push({ x0: x, y0, x1: x, y1, thickness: T });
        }
      }
      // Top horizontal wall between (c, r) and (c, r+1)
      if (r < rows - 1) {
        const v = cellId(c, r + 1);
        const bothOpenChamber = inChamber[u] && inChamber[v];
        if (!bothOpenChamber && !openSet.has(edgeKey(u, v))) {
          const y = yBottom + (r + 1) * channelW_y + (r + 0.5) * T;
          const x0 = c === 0 ? (-W / 2 + T_out * 0.5) : (xLeft + c * pitchX - T * 0.5);
          const x1 = c === cols - 1 ? (W / 2 - T_out * 0.5) : (xLeft + c * pitchX + channelW_x + T * 0.5);
          wallSegments.push({ x0, y0: y, x1, y1: y, thickness: T });
        }
      }
    }
  }

  // Entrance & optional exit doorway cutouts (penetrate only 0.08mm past outer wall inner face so dense row walls are never nicked)
  const entCenter = cellCenter(entranceC, entranceR);
  const entranceDoorway = {
    x: xLeft + entranceC * pitchX,
    y: -D / 2 - 1.2,
    w: channelW_x,
    h: T_out + 1.28,
    cx: entCenter.x,
    cy: -D / 2,
    side: 'south'
  };

  let exitDoorway = null;
  if (goalMode === 'outer_exit') {
    const extCenter = cellCenter(exitC, exitR);
    exitDoorway = {
      x: xLeft + exitC * pitchX,
      y: D / 2 - T_out - 0.08,
      w: channelW_x,
      h: T_out + 1.28,
      cx: extCenter.x,
      cy: D / 2,
      side: 'north'
    };
  }

  const ballStartPos = cellCenter(entranceC, entranceR);

  // Solve shortest path via BFS
  const bfsPath = solveBfs(nodeCount, fullAdj, openSet, entranceId, goalId);
  const solutionWaypointsMm = [];
  if (bfsPath.length > 0) {
    if (!captiveBall) {
      solutionWaypointsMm.push({ x: entranceDoorway.cx, y: -D / 2 - 1.5 });
    }
    for (let i = 0; i < bfsPath.length; i++) {
      const { c, r } = idToCR(bfsPath[i]);
      solutionWaypointsMm.push(cellCenter(c, r));
    }
    if (goalMode === 'center_star' && chamberCenter) {
      solutionWaypointsMm.push({ x: chamberCenter.x, y: chamberCenter.y });
    } else if (goalMode === 'outer_exit' && exitDoorway && !captiveBall) {
      solutionWaypointsMm.push({ x: exitDoorway.cx, y: D / 2 + 1.5 });
    }
  }

  const solutionSteps = Math.max(0, bfsPath.length - 1);
  const unreachableCells = countUnreachableCells(nodeCount, fullAdj, openSet, entranceId, null);

  return {
    shape: 'rect',
    captiveBall,
    ballStartPos,
    unreachableCells,
    widthMm: W,
    depthMm: D,
    wallThicknessMm: T,
    outerWallExtraMm: T_out - T,
    cols,
    rows,
    channelW_x,
    channelW_y,
    channelWidthMm,
    xLeft,
    yBottom,
    pitchX,
    pitchY,
    goalMode,
    entrancePos,
    algorithm,
    braidPct,
    seed,
    wallSegments,
    entranceDoorway,
    exitDoorway,
    chamberCenter,
    chamberWidthMm,
    chamberDepthMm,
    solutionWaypointsMm,
    solutionSteps
  };
}

/**
 * Generates a circular (polar) flat maze graph with adaptive ring subdivision.
 */
export function generatePolarMazeGraph(params = {}) {
  const goalMode = params.goalMode === 'outer_exit' ? 'outer_exit' : 'center_star';
  const algorithm = ['backtracker', 'kruskal', 'prim', 'hunt_kill'].includes(params.algorithm)
    ? params.algorithm
    : 'backtracker';
  const braidPct = clamp(Number(params.braidPct) || 0, 0, 35);
  const seed = String(params.seed ?? '1337');
  const captiveBall = Boolean(params.captiveBall);
  const wallJoin = params.wallJoin === 'square' ? 'square' : 'round';

  const R_outer = Math.max(25, (Number(params.diameterMm) || 120) * 0.5);
  const T = Math.max(0.4, Number(params.wallThicknessMm) || 1.6);
  const T_out = T + Math.max(0, Number(params.outerWallExtraMm) || 0);
  const R_in = Math.max(10, R_outer - T_out);

  const R_hub = goalMode === 'center_star'
    ? Math.max(4.5, Math.min(R_in * 0.28, Math.max(5.5, R_in * 0.19)))
    : Math.max(3.4, Math.min(R_in * 0.22, Math.max(3.8, R_in * 0.13)));

  const minClearMm = captiveBall ? 3.5 : 1.6;
  const maxRings = Math.max(2, Math.floor((R_in - R_hub) / (T + minClearMm)));
  const minRings = captiveBall
    ? Math.min(maxRings, Math.max(2, Math.ceil((R_in - R_hub) / (15.5 + T))))
    : Math.min(3, maxRings);
  const rings = clamp(Math.round(Number(params.rings) || 8), minRings, maxRings);
  const channelW_r = Math.max(1.2, (R_in - R_hub - rings * T) / rings);

  const rIn = (r) => R_hub + T + r * (channelW_r + T);
  const rOut = (r) => rIn(r) + channelW_r;
  const rMid = (r) => (rIn(r) + rOut(r)) * 0.5;

  // Adaptive sector count per ring (always power-of-2 multiples of sectors[0] so radial spokes align!)
  // Measure chord clearance at the actual inner doorway throat radius (accounting for square vs round spoke end-caps)
  const throatInset = wallJoin === 'square' ? T : T * 0.5;
  const rThroat = (r) => Math.max(1.0, rIn(r) - throatInset);
  const hubThroatR = wallJoin === 'square' ? Math.max(1.0, R_hub) : (R_hub + T * 0.5);
  const sectors = new Array(rings);
  const targetPitch = channelW_r + T;
  const rawS0 = Math.floor((2 * Math.PI * rThroat(0)) / Math.max(minClearMm + T, targetPitch));
  // In captiveBall mode, ensure 2*Wmin - channelW_r >= 3.25 so the 45-deg upper lip traps the ball while keeping top slot >= 1.8 mm
  const minSectorClearMm = captiveBall ? Math.max(minClearMm, (channelW_r + 3.25) * 0.5) : minClearMm;
  let s0 = Math.max(4, rawS0 % 2 === 0 ? rawS0 : rawS0 - 1);
  while (
    s0 > 4 &&
    (
      (2 * rThroat(0) * Math.sin(Math.PI / s0) - T) < minSectorClearMm ||
      (goalMode === 'center_star' && (2 * hubThroatR * Math.sin(Math.PI / s0) - T) < minSectorClearMm)
    )
  ) {
    s0 -= 2;
  }
  sectors[0] = s0;

  for (let r = 1; r < rings; r++) {
    const prevS = sectors[r - 1];
    const arcMid = (2 * Math.PI * rMid(r)) / prevS;
    const childChordIn = 2 * rThroat(r) * Math.sin(Math.PI / (prevS * 2)) - T;
    if (arcMid >= 2.0 * targetPitch && childChordIn >= minSectorClearMm) {
      sectors[r] = prevS * 2;
    } else {
      sectors[r] = prevS;
    }
  }

  let minArcClear = Infinity;
  for (let r = 0; r < rings; r++) {
    const chordClear = 2 * rThroat(r) * Math.sin(Math.PI / sectors[r]) - T;
    if (chordClear < minArcClear) minArcClear = chordClear;
  }
  if (goalMode === 'center_star') {
    const hubDoorClear = 2 * hubThroatR * Math.sin(Math.PI / sectors[0]) - T;
    if (hubDoorClear < minArcClear) minArcClear = hubDoorClear;
  }
  const channelWidthMm = Math.min(channelW_r, minArcClear);

  // Align outer ring sector 0 symmetrically around -PI/2 (south), and sector S_outer/2 around +PI/2 (north)
  const baseOffset = -Math.PI * 0.5 - Math.PI / sectors[rings - 1];
  const sectorThetaBounds = (r, s) => {
    const dTheta = (2 * Math.PI) / sectors[r];
    const theta0 = baseOffset + s * dTheta;
    return { theta0, theta1: theta0 + dTheta, dTheta };
  };
  const sectorMidAngle = (r, s) => {
    const { theta0, theta1 } = sectorThetaBounds(r, s);
    return (theta0 + theta1) * 0.5;
  };

  // Node indexing: 0 = hub, ring cells start at ringOffset[r]
  const ringOffset = new Array(rings);
  let nodeCount = 1;
  for (let r = 0; r < rings; r++) {
    ringOffset[r] = nodeCount;
    nodeCount += sectors[r];
  }
  const hubId = 0;
  const cellId = (r, s) => ringOffset[r] + s;

  const normalizeAngleDiff = (a, b) => {
    let d = (a - b) % (2 * Math.PI);
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    return Math.abs(d);
  };

  // Find outer ring entrance (south -PI/2) and exit (north +PI/2) sectors
  const outerR = rings - 1;
  let entranceS = 0;
  let bestEntDiff = Infinity;
  let exitS = 0;
  let bestExitDiff = Infinity;
  for (let s = 0; s < sectors[outerR]; s++) {
    const ang = sectorMidAngle(outerR, s);
    const dEnt = normalizeAngleDiff(ang, -Math.PI * 0.5);
    if (dEnt < bestEntDiff) { bestEntDiff = dEnt; entranceS = s; }
    const dExt = normalizeAngleDiff(ang, Math.PI * 0.5);
    if (dExt < bestExitDiff) { bestExitDiff = dExt; exitS = s; }
  }

  const entranceId = cellId(outerR, entranceS);
  const exitId = cellId(outerR, exitS);

  // Build adjacency & wall candidate edge descriptors
  const allEdges = [];
  const fullAdj = Array.from({ length: nodeCount }, () => []);
  const activeSet = new Set();
  const activeAdj = Array.from({ length: nodeCount }, () => []);

  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sectors[r]; s++) {
      activeSet.add(cellId(r, s));
    }
  }
  // Keep hub sealed only for non-goal outer_exit captive ball mazes
  if (goalMode === 'outer_exit' && !captiveBall) {
    activeSet.add(hubId);
  }

  const registerEdge = (u, v, wallSpec) => {
    fullAdj[u].push(v);
    fullAdj[v].push(u);
    if (activeSet.has(u) && activeSet.has(v)) {
      activeAdj[u].push(v);
      activeAdj[v].push(u);
    }
    allEdges.push({ u, v, key: edgeKey(u, v), wall: wallSpec });
  };

  // Hub-to-ring-0 arc walls
  for (let s = 0; s < sectors[0]; s++) {
    const { theta0, theta1 } = sectorThetaBounds(0, s);
    registerEdge(hubId, cellId(0, s), {
      kind: 'arc',
      r: R_hub + T * 0.5,
      theta0,
      theta1,
      thickness: T
    });
  }

  // Inter-ring arc walls & intra-ring spoke walls
  for (let r = 0; r < rings; r++) {
    const S = sectors[r];
    for (let s = 0; s < S; s++) {
      const u = cellId(r, s);
      const sNext = (s + 1) % S;
      const { theta1 } = sectorThetaBounds(r, s);
      const spokeR0 = r === 0 ? (R_hub + T * 0.5) : (rIn(r) - T * 0.5);
      const spokeR1 = r === rings - 1 ? (R_in + T_out * 0.5) : (rOut(r) + T * 0.5);
      registerEdge(u, cellId(r, sNext), {
        kind: 'spoke',
        r0: spokeR0,
        r1: spokeR1,
        theta: theta1,
        thickness: T
      });

      if (r < rings - 1) {
        const ratio = sectors[r + 1] / S;
        for (let k = 0; k < ratio; k++) {
          const cs = s * ratio + k;
          const cb = sectorThetaBounds(r + 1, cs);
          registerEdge(u, cellId(r + 1, cs), {
            kind: 'arc',
            r: rOut(r) + T * 0.5,
            theta0: cb.theta0,
            theta1: cb.theta1,
            thickness: T
          });
        }
      }
    }
  }

  const rng = createSeededRng(seed);
  const openSet = buildSpanningTree(activeSet, activeAdj, entranceId, algorithm, rng);

  const braidExclude = new Set([entranceId]);
  if (goalMode === 'outer_exit') braidExclude.add(exitId);
  applyBraiding(openSet, Array.from(activeSet), activeAdj, braidExclude, braidPct, rng);

  // In center_star mode, open a single north (+PI/2) doorway directly through the central hub wall into the Star sanctuary
  let goalId = exitId;
  if (goalMode === 'center_star') {
    let doorS = 0;
    let bestDoorDiff = Infinity;
    for (let s = 0; s < sectors[0]; s++) {
      const d = normalizeAngleDiff(sectorMidAngle(0, s), Math.PI * 0.5);
      if (d < bestDoorDiff) { bestDoorDiff = d; doorS = s; }
    }
    openSet.add(edgeKey(hubId, cellId(0, doorS)));
    goalId = hubId;
  }

  const arcWalls = [];
  const spokeWalls = [];
  for (let i = 0; i < allEdges.length; i++) {
    const e = allEdges[i];
    if (openSet.has(e.key)) continue;
    if (e.wall.kind === 'arc') arcWalls.push(e.wall);
    else spokeWalls.push(e.wall);
  }

  // Doorway specs centered on entrance/exit sectors
  const outerDTheta = (2 * Math.PI) / sectors[outerR];
  const outerChannelArc = Math.max(1.6, R_in * outerDTheta - T);
  const doorwayArcMm = Math.min(channelW_r * 1.05, outerChannelArc * 0.96);
  const doorwayAngWidth = Math.max(0.05, doorwayArcMm / R_in);

  const thetaEntrance = sectorMidAngle(outerR, entranceS);
  const entranceDoorway = {
    theta: thetaEntrance,
    angularWidth: doorwayAngWidth,
    widthMm: doorwayArcMm,
    rInner: R_in - 0.08,
    rOuter: R_outer + 1.8,
    cx: R_outer * Math.cos(thetaEntrance),
    cy: R_outer * Math.sin(thetaEntrance)
  };

  let exitDoorway = null;
  if (goalMode === 'outer_exit') {
    const thetaExit = sectorMidAngle(outerR, exitS);
    exitDoorway = {
      theta: thetaExit,
      angularWidth: doorwayAngWidth,
      widthMm: doorwayArcMm,
      rInner: R_in - 0.08,
      rOuter: R_outer + 1.8,
      cx: R_outer * Math.cos(thetaExit),
      cy: R_outer * Math.sin(thetaExit)
    };
  }

  // Lookup table nodeId -> { r, s }
  const nodeMeta = new Array(nodeCount);
  nodeMeta[hubId] = { isHub: true, r: -1, s: -1 };
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sectors[r]; s++) {
      nodeMeta[cellId(r, s)] = { isHub: false, r, s };
    }
  }

  const pushPolarArcSamples = (pts, radius, aStart, aEnd) => {
    let diff = aEnd - aStart;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    if (Math.abs(diff) < 1e-4) return;
    const steps = Math.max(1, Math.ceil(Math.abs(diff) / (Math.PI / 32)));
    for (let k = 1; k <= steps; k++) {
      const a = aStart + (diff * k) / steps;
      pts.push({ x: radius * Math.cos(a), y: radius * Math.sin(a) });
    }
  };

  const ballStartPos = {
    x: rMid(outerR) * Math.cos(thetaEntrance),
    y: rMid(outerR) * Math.sin(thetaEntrance)
  };

  // Solve shortest path via BFS and sample orthogonal radial + curved arc waypoints (never clips wall corners)
  const bfsPath = solveBfs(nodeCount, fullAdj, openSet, entranceId, goalId);
  const solutionWaypointsMm = [];
  if (bfsPath.length > 0) {
    if (!captiveBall) {
      solutionWaypointsMm.push({
        x: (R_outer + 2.2) * Math.cos(thetaEntrance),
        y: (R_outer + 2.2) * Math.sin(thetaEntrance)
      });
    }

    for (let i = 0; i < bfsPath.length; i++) {
      const cur = nodeMeta[bfsPath[i]];
      if (i === 0) {
        if (cur.isHub) {
          solutionWaypointsMm.push({ x: 0, y: 0 });
        } else {
          const a = sectorMidAngle(cur.r, cur.s);
          const rad = rMid(cur.r);
          solutionWaypointsMm.push({ x: rad * Math.cos(a), y: rad * Math.sin(a) });
        }
        continue;
      }

      const prev = nodeMeta[bfsPath[i - 1]];
      if (cur.isHub && !prev.isHub) {
        solutionWaypointsMm.push({ x: 0, y: 0 });
      } else if (prev.isHub && !cur.isHub) {
        const curAng = sectorMidAngle(cur.r, cur.s);
        const curRad = rMid(cur.r);
        solutionWaypointsMm.push({ x: curRad * Math.cos(curAng), y: curRad * Math.sin(curAng) });
      } else if (!prev.isHub && !cur.isHub) {
        const prevAng = sectorMidAngle(prev.r, prev.s);
        const prevRad = rMid(prev.r);
        const curAng = sectorMidAngle(cur.r, cur.s);
        const curRad = rMid(cur.r);

        if (prev.r === cur.r) {
          pushPolarArcSamples(solutionWaypointsMm, curRad, prevAng, curAng);
        } else if (prev.r > cur.r) {
          // Moving inward: step radially along outer child angle straight through doorway, then curve along inner ring
          solutionWaypointsMm.push({ x: curRad * Math.cos(prevAng), y: curRad * Math.sin(prevAng) });
          pushPolarArcSamples(solutionWaypointsMm, curRad, prevAng, curAng);
        } else {
          // Moving outward: curve along inner ring to outer child angle first, then step radially outward through doorway
          pushPolarArcSamples(solutionWaypointsMm, prevRad, prevAng, curAng);
          solutionWaypointsMm.push({ x: curRad * Math.cos(curAng), y: curRad * Math.sin(curAng) });
        }
      }
    }

    if (goalMode === 'outer_exit' && exitDoorway && !captiveBall) {
      solutionWaypointsMm.push({
        x: (R_outer + 2.2) * Math.cos(exitDoorway.theta),
        y: (R_outer + 2.2) * Math.sin(exitDoorway.theta)
      });
    }
  }

  const hubExcludedFromBall = captiveBall && goalMode === 'outer_exit';
  const playableSet = new Set();
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sectors[r]; s++) playableSet.add(cellId(r, s));
  }
  if (!hubExcludedFromBall) playableSet.add(hubId);
  const unreachableCells = countUnreachableCells(nodeCount, fullAdj, openSet, entranceId, playableSet);

  return {
    shape: 'polar',
    captiveBall,
    ballStartPos,
    unreachableCells,
    hubExcludedFromBall,
    wallJoin,
    widthMm: R_outer * 2,
    depthMm: R_outer * 2,
    diameterMm: R_outer * 2,
    outerRadiusMm: R_outer,
    innerRadiusMm: R_in,
    hubRadiusMm: R_hub,
    wallThicknessMm: T,
    outerWallExtraMm: T_out - T,
    rings,
    sectors,
    channelW_r,
    channelWidthMm,
    goalMode,
    algorithm,
    braidPct,
    seed,
    arcWalls,
    spokeWalls,
    entranceDoorway,
    exitDoorway,
    chamberCenter: goalMode === 'center_star' ? { x: 0, y: 0 } : null,
    chamberWidthMm: R_hub * 2,
    chamberDepthMm: R_hub * 2,
    solutionWaypointsMm,
    solutionSteps: Math.max(0, bfsPath.length - 1)
  };
}
