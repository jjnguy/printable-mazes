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
 * Eliminates tiny 1- and 2-cell dead-end stubs by grafting them onto adjacent dead-end tips.
 * Preserves the exact spanning-tree invariant (zero cycles, zero disconnects).
 */
function graftShortStubs(activeSet, adjList, openSet, startNode, rng) {
  const activeNodes = Array.from(activeSet);
  if (activeNodes.length <= 4) return;

  const openNbrs = new Map();
  for (let i = 0; i < activeNodes.length; i++) {
    openNbrs.set(activeNodes[i], new Set());
  }
  for (let i = 0; i < activeNodes.length; i++) {
    const u = activeNodes[i];
    const nbrs = adjList[u];
    for (let j = 0; j < nbrs.length; j++) {
      const v = nbrs[j];
      if (u < v && activeSet.has(v) && openSet.has(edgeKey(u, v))) {
        openNbrs.get(u).add(v);
        openNbrs.get(v).add(u);
      }
    }
  }

  const getOnlyNbr = (u) => openNbrs.get(u).values().next().value;
  const getOtherNbr = (u, exclude) => {
    for (const v of openNbrs.get(u)) {
      if (v !== exclude) return v;
    }
    return -1;
  };

  for (let pass = 0; pass < 4; pass++) {
    let grafted = false;
    shuffleInPlace(activeNodes, rng);

    for (let i = 0; i < activeNodes.length; i++) {
      const u0 = activeNodes[i];
      if (u0 === startNode) continue;
      const n0 = openNbrs.get(u0);
      if (!n0 || n0.size !== 1) continue;

      const p1 = getOnlyNbr(u0);
      const n1 = openNbrs.get(p1);
      if (!n1) continue;

      let mid = -1;
      let base = u0;
      let parent = p1;

      if (n1.size >= 3) {
        // 1-cell stub: u0 - p1 (branch)
        mid = -1;
        base = u0;
        parent = p1;
      } else if (p1 !== startNode && n1.size === 2) {
        const p2 = getOtherNbr(p1, u0);
        const n2 = openNbrs.get(p2);
        if (!n2 || n2.size < 3) continue;
        // 2-cell stub: u0 - p1 - p2 (branch)
        mid = p1;
        base = p1;
        parent = p2;
      } else {
        continue;
      }

      const nbrs = adjList[u0];
      const candidates = [];
      for (let j = 0; j < nbrs.length; j++) {
        const w = nbrs[j];
        if (w === mid || w === parent || !activeSet.has(w)) continue;
        if (openSet.has(edgeKey(u0, w))) continue;
        const nw = openNbrs.get(w);
        if (nw && nw.size === 1) candidates.push(w);
      }
      if (candidates.length === 0) continue;

      const w = candidates[Math.floor(rng() * candidates.length)];
      openSet.delete(edgeKey(base, parent));
      openNbrs.get(base).delete(parent);
      openNbrs.get(parent).delete(base);

      openSet.add(edgeKey(u0, w));
      openNbrs.get(u0).add(w);
      openNbrs.get(w).add(u0);
      grafted = true;
    }

    if (!grafted) break;
  }
}

/**
 * Generates a spanning tree over an arbitrary subset of nodes using a controlled
 * multi-tendril winding backtracker with anti-stub scoring and short-stub grafting.
 * Returns Set of open passage edge keys (`edgeKey(u, v)`).
 */
function buildSpanningTree(activeSet, adjList, startNode, rng) {
  const openSet = new Set();
  const activeNodes = Array.from(activeSet);
  if (activeNodes.length <= 1) return openSet;

  const visited = new Set([startNode]);
  const stack = [startNode];
  let runLen = 0;
  const switchInterval = Math.max(8, Math.round(Math.sqrt(activeNodes.length) * 1.45));

  const countUnvisitedNbrs = (u, extraExclude = -1) => {
    const nbrs = adjList[u];
    let count = 0;
    for (let i = 0; i < nbrs.length; i++) {
      const nb = nbrs[i];
      if (nb !== extraExclude && activeSet.has(nb) && !visited.has(nb)) count++;
    }
    return count;
  };

  while (stack.length > 0) {
    if (activeNodes.length >= 24 && runLen >= switchInterval && stack.length >= 4) {
      const maxIdx = Math.floor(stack.length * 0.65);
      const branchable = [];
      for (let i = 0; i <= maxIdx; i++) {
        if (countUnvisitedNbrs(stack[i]) > 0) branchable.push(i);
      }
      if (branchable.length > 0) {
        const pickIdx = branchable[Math.floor(rng() * branchable.length)];
        const [branched] = stack.splice(pickIdx, 1);
        stack.push(branched);
        runLen = 0;
      }
    }

    const cur = stack[stack.length - 1];
    const nbrs = adjList[cur];
    const unvisited = [];
    for (let i = 0; i < nbrs.length; i++) {
      const nb = nbrs[i];
      if (activeSet.has(nb) && !visited.has(nb)) unvisited.push(nb);
    }

    if (unvisited.length > 0) {
      let next = unvisited[0];
      if (unvisited.length > 1) {
        let bestScore = -Infinity;
        for (let i = 0; i < unvisited.length; i++) {
          const nb = unvisited[i];
          const unvisDeg = countUnvisitedNbrs(nb, cur);
          let strandsOther = false;
          for (let j = 0; j < unvisited.length; j++) {
            if (j === i) continue;
            if (countUnvisitedNbrs(unvisited[j], nb) === 0) {
              strandsOther = true;
              break;
            }
          }
          const score =
            10 +
            (unvisDeg === 0 ? -5 : ((unvisDeg === 1 || unvisDeg === 2) ? 3.0 : 0)) +
            (strandsOther ? -2.5 : 0) +
            rng() * 3.2;
          if (score > bestScore) {
            bestScore = score;
            next = nb;
          }
        }
      }
      openSet.add(edgeKey(cur, next));
      visited.add(next);
      stack.push(next);
      runLen++;
    } else {
      stack.pop();
      runLen = 0;
    }
  }

  ensureFullConnectivity(activeSet, adjList, openSet, startNode);
  graftShortStubs(activeSet, adjList, openSet, startNode, rng);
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

function partitionGridIntoRegions(activeSet, activeAdj, seedNodes, rng) {
  const K = seedNodes.length;
  const regions = seedNodes.map(() => new Set());
  const owner = new Map();
  const frontiers = seedNodes.map(() => []);

  for (let i = 0; i < K; i++) {
    const seed = seedNodes[i];
    if (activeSet.has(seed) && !owner.has(seed)) {
      regions[i].add(seed);
      owner.set(seed, i);
      frontiers[i].push(seed);
    }
  }

  while (frontiers.some((f) => f.length > 0)) {
    const order = [];
    for (let i = 0; i < K; i++) {
      if (frontiers[i].length > 0) order.push(i);
    }
    order.sort((a, b) => regions[a].size - regions[b].size);

    for (let oi = 0; oi < order.length; oi++) {
      const i = order[oi];
      const f = frontiers[i];
      if (f.length === 0) continue;
      const pickIdx = Math.floor(rng() * f.length);
      const u = f[pickIdx];
      f[pickIdx] = f[f.length - 1];
      f.pop();

      const unowned = [];
      const nbrs = activeAdj[u];
      for (let j = 0; j < nbrs.length; j++) {
        const v = nbrs[j];
        if (activeSet.has(v) && !owner.has(v)) unowned.push(v);
      }
      if (unowned.length > 0) {
        const v = unowned[Math.floor(rng() * unowned.length)];
        regions[i].add(v);
        owner.set(v, i);
        f.push(v);
        if (unowned.length > 1) f.push(u);
      }
    }
  }

  // Fallback for any disconnected or straggler active nodes
  const stragglers = [];
  for (const node of activeSet) {
    if (!owner.has(node)) stragglers.push(node);
  }
  let madeProgress = true;
  while (stragglers.length > 0 && madeProgress) {
    madeProgress = false;
    for (let sIdx = stragglers.length - 1; sIdx >= 0; sIdx--) {
      const node = stragglers[sIdx];
      const nbrs = activeAdj[node];
      const ownedNbrs = [];
      for (let j = 0; j < nbrs.length; j++) {
        if (owner.has(nbrs[j])) ownedNbrs.push(nbrs[j]);
      }
      if (ownedNbrs.length > 0) {
        const pick = ownedNbrs[Math.floor(rng() * ownedNbrs.length)];
        const regIdx = owner.get(pick);
        regions[regIdx].add(node);
        owner.set(node, regIdx);
        stragglers.splice(sIdx, 1);
        madeProgress = true;
      }
    }
  }
  for (const node of stragglers) {
    let minIdx = 0;
    for (let i = 1; i < K; i++) {
      if (regions[i].size < regions[minIdx].size) minIdx = i;
    }
    regions[minIdx].add(node);
    owner.set(node, minIdx);
  }

  return regions;
}

function carveDecoyPocket(hostRegion, activeAdj, protectedSet, portalCell, maxPocketSize, rng) {
  if (!hostRegion.has(portalCell) || protectedSet.has(portalCell) || maxPocketSize < 4) {
    return null;
  }
  const pocket = new Set([portalCell]);
  const frontier = [portalCell];
  const targetSize = Math.min(maxPocketSize, 4 + Math.floor(rng() * (Math.max(4, maxPocketSize) - 3)));

  while (pocket.size < targetSize && frontier.length > 0) {
    const pickIdx = Math.floor(rng() * frontier.length);
    const u = frontier[pickIdx];
    frontier[pickIdx] = frontier[frontier.length - 1];
    frontier.pop();

    const candidates = [];
    const nbrs = activeAdj[u];
    for (let i = 0; i < nbrs.length; i++) {
      const v = nbrs[i];
      if (hostRegion.has(v) && !protectedSet.has(v) && !pocket.has(v)) {
        candidates.push(v);
      }
    }
    if (candidates.length > 0) {
      const v = candidates[Math.floor(rng() * candidates.length)];
      pocket.add(v);
      frontier.push(v);
      if (candidates.length > 1) frontier.push(u);
    }
  }

  if (pocket.size < 4) return null;

  const remaining = new Set();
  for (const cell of hostRegion) {
    if (!pocket.has(cell)) remaining.add(cell);
  }
  if (remaining.size === 0) return null;

  const startRem = remaining.values().next().value;
  const visited = new Set([startRem]);
  const queue = [startRem];
  let head = 0;
  while (head < queue.length) {
    const u = queue[head++];
    const nbrs = activeAdj[u];
    for (let i = 0; i < nbrs.length; i++) {
      const v = nbrs[i];
      if (remaining.has(v) && !visited.has(v)) {
        visited.add(v);
        queue.push(v);
      }
    }
  }

  if (visited.size !== remaining.size) return null;
  return { pocket, remaining };
}

function pickBestPortalCell(candidates, usedSet, existingCoords, startCoord, goalCoord, getCoord, rng) {
  let bestId = -1;
  let bestScore = -Infinity;

  for (let i = 0; i < candidates.length; i++) {
    const id = candidates[i];
    if (usedSet.has(id)) continue;

    const c = getCoord(id);
    let minDist = Infinity;
    for (let j = 0; j < existingCoords.length; j++) {
      const p = existingCoords[j];
      minDist = Math.min(minDist, Math.hypot(c.x - p.x, c.y - p.y));
    }
    if (startCoord) {
      minDist = Math.min(minDist, Math.hypot(c.x - startCoord.x, c.y - startCoord.y) * 0.9);
    }
    if (goalCoord) {
      minDist = Math.min(minDist, Math.hypot(c.x - goalCoord.x, c.y - goalCoord.y) * 0.9);
    }
    if (!Number.isFinite(minDist)) minDist = 1;

    const score = minDist * (0.85 + rng() * 0.30);
    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }

  return bestId;
}

function computeTreeDistances(nodeCount, adjList, openSet, startNode) {
  const dist = new Int32Array(nodeCount).fill(-1);
  if (startNode < 0 || startNode >= nodeCount) return dist;
  dist[startNode] = 0;
  const queue = [startNode];
  let head = 0;
  while (head < queue.length) {
    const u = queue[head++];
    const nbrs = adjList[u];
    for (let i = 0; i < nbrs.length; i++) {
      const v = nbrs[i];
      if (dist[v] === -1 && openSet.has(edgeKey(u, v))) {
        dist[v] = dist[u] + 1;
        queue.push(v);
      }
    }
  }
  return dist;
}

function solveTwoLayerBfs(nodeCount, fullAdj, openSetA, openSetB, portalIds, startIdA, goalIdB) {
  const total = nodeCount * 2;
  const portalSet = portalIds instanceof Set ? portalIds : new Set(portalIds);
  const startState = startIdA;
  const goalState = nodeCount + goalIdB;
  const parent = new Int32Array(total).fill(-1);
  parent[startState] = startState;
  const queue = [startState];
  let head = 0;

  while (head < queue.length) {
    const s = queue[head++];
    if (s === goalState) break;
    const side = s < nodeCount ? 0 : 1;
    const u = side === 0 ? s : s - nodeCount;
    const openSet = side === 0 ? openSetA : openSetB;

    const nbrs = fullAdj[u];
    for (let i = 0; i < nbrs.length; i++) {
      const v = nbrs[i];
      if (openSet.has(edgeKey(u, v))) {
        const ns = side === 0 ? v : nodeCount + v;
        if (parent[ns] === -1) {
          parent[ns] = s;
          queue.push(ns);
        }
      }
    }
    if (portalSet.has(u)) {
      const ns = side === 0 ? nodeCount + u : u;
      if (parent[ns] === -1) {
        parent[ns] = s;
        queue.push(ns);
      }
    }
  }

  if (parent[goalState] === -1) {
    return { path: [], steps: 0, flips: 0 };
  }

  const path = [];
  let current = goalState;
  while (current !== startState) {
    const side = current < nodeCount ? 'A' : 'B';
    const id = current < nodeCount ? current : current - nodeCount;
    path.push({ id, side });
    current = parent[current];
  }
  path.push({ id: startIdA, side: 'A' });
  path.reverse();

  let flips = 0;
  for (let i = 1; i < path.length; i++) {
    if (path[i].side !== path[i - 1].side) flips++;
  }

  return { path, steps: Math.max(0, path.length - 1), flips };
}

function countTwoLayerUnreachable(nodeCount, fullAdj, openSetA, openSetB, portalIds, startIdA, playableA, playableB) {
  const portalSet = portalIds instanceof Set ? portalIds : new Set(portalIds);
  const visitedA = new Set([startIdA]);
  const visitedB = new Set();
  const queue = [startIdA];
  let head = 0;

  while (head < queue.length) {
    const s = queue[head++];
    const side = s < nodeCount ? 0 : 1;
    const u = side === 0 ? s : s - nodeCount;
    const openSet = side === 0 ? openSetA : openSetB;
    const nbrs = fullAdj[u];

    for (let i = 0; i < nbrs.length; i++) {
      const v = nbrs[i];
      if (!openSet.has(edgeKey(u, v))) continue;
      if (side === 0) {
        if (playableA.has(v) && !visitedA.has(v)) {
          visitedA.add(v);
          queue.push(v);
        }
      } else {
        if (playableB.has(v) && !visitedB.has(v)) {
          visitedB.add(v);
          queue.push(nodeCount + v);
        }
      }
    }

    if (portalSet.has(u) && playableA.has(u) && playableB.has(u)) {
      if (side === 0 && !visitedB.has(u)) {
        visitedB.add(u);
        queue.push(nodeCount + u);
      } else if (side === 1 && !visitedA.has(u)) {
        visitedA.add(u);
        queue.push(u);
      }
    }
  }

  let missingCount = 0;
  for (const id of playableA) if (!visitedA.has(id)) missingCount++;
  for (const id of playableB) if (!visitedB.has(id)) missingCount++;
  return missingCount;
}

function filterAdjToRegion(regionSet, baseAdj, nodeCount) {
  const adj = Array.from({ length: nodeCount }, () => []);
  for (const u of regionSet) {
    const nbrs = baseAdj[u];
    for (let i = 0; i < nbrs.length; i++) {
      const v = nbrs[i];
      if (regionSet.has(v)) adj[u].push(v);
    }
  }
  return adj;
}

/**
 * Region-Partitioned Coupled 2-Layer Spanning Tree builder.
 * Guarantees an odd number of required flips F (1, 3, or 5) via orthogonal
 * contiguous region partitions plus walled-off decoy pockets for extra portals.
 */
function buildTwoSidedCoupledMaze({
  nodeCount,
  fullAdj,
  activeSetA,
  activeAdjA,
  activeSetB,
  activeAdjB,
  startIdA,
  goalApproachIdB,
  portalCandidates,
  getCoord,
  getSeedsA,
  getSeedsB,
  portalCount,
  braidPct,
  rng,
  allowFiveFlips = true
}) {
  const maxPortals = Math.max(1, Math.min(6, Math.floor(portalCandidates.length / 6)));
  const H = clamp(Math.round(Number(portalCount) || 1), 1, Math.max(1, maxPortals));
  const minPlayable = Math.min(activeSetA.size, activeSetB.size);

  let F_start = 1;
  if (allowFiveFlips && H >= 5 && minPlayable >= 36) F_start = 5;
  else if (H >= 3 && minPlayable >= 16) F_start = 3;

  const startCoord = getCoord(startIdA);
  const goalCoord = getCoord(goalApproachIdB);

  let regionsA = null;
  let regionsB = null;
  let solutionPortals = [];
  let chosenF = 1;

  for (let F = F_start; F >= 1; F -= 2) {
    if (F === 1) {
      regionsA = [new Set(activeSetA)];
      regionsB = [new Set(activeSetB)];
      chosenF = 1;
      solutionPortals = [];
      break;
    }

    const K = (F + 1) / 2;
    let found = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      const seedsA = getSeedsA(K, attempt);
      const seedsB = getSeedsB(K, attempt);
      if (!seedsA || !seedsB || seedsA.length !== K || seedsB.length !== K) continue;

      const regA = partitionGridIntoRegions(activeSetA, activeAdjA, seedsA, rng);
      const regB = partitionGridIntoRegions(activeSetB, activeAdjB, seedsB, rng);
      if (!regA[0].has(startIdA) || !regB[K - 1].has(goalApproachIdB)) continue;

      // Zigzag overlap patch sequence:
      // p0: A0∩B0, p1: A1∩B0, p2: A1∩B1, (p3: A2∩B1, p4: A2∩B2)
      const pairs = [[0, 0], [1, 0], [1, 1]];
      if (K >= 3) pairs.push([2, 1], [2, 2]);

      const used = new Set();
      const coords = [];
      const picked = [];
      let ok = true;
      for (const [ai, bi] of pairs) {
        const overlap = [];
        for (let i = 0; i < portalCandidates.length; i++) {
          const id = portalCandidates[i];
          if (!used.has(id) && regA[ai].has(id) && regB[bi].has(id)) overlap.push(id);
        }
        const pId = pickBestPortalCell(overlap, used, coords, startCoord, goalCoord, getCoord, rng);
        if (pId === -1) {
          ok = false;
          break;
        }
        used.add(pId);
        coords.push(getCoord(pId));
        picked.push(pId);
      }

      if (ok) {
        regionsA = regA;
        regionsB = regB;
        solutionPortals = picked;
        chosenF = F;
        found = true;
        break;
      }
    }
    if (found) break;
  }

  const openSetA = new Set();
  const openSetB = new Set();
  const portalIds = [...solutionPortals];
  const usedPortals = new Set(solutionPortals);
  const existingCoords = solutionPortals.map((id) => getCoord(id));

  // For F = 1, build base spanning trees first so we can place the single portal maximally far from BOTH endpoints!
  if (chosenF === 1) {
    const tmpA = buildSpanningTree(regionsA[0], filterAdjToRegion(regionsA[0], activeAdjA, nodeCount), startIdA, rng);
    const tmpB = buildSpanningTree(regionsB[0], filterAdjToRegion(regionsB[0], activeAdjB, nodeCount), goalApproachIdB, rng);
    const distA = computeTreeDistances(nodeCount, fullAdj, tmpA, startIdA);
    const distB = computeTreeDistances(nodeCount, fullAdj, tmpB, goalApproachIdB);

    let bestId = -1;
    let bestScore = -Infinity;
    for (let i = 0; i < portalCandidates.length; i++) {
      const id = portalCandidates[i];
      if (distA[id] < 0 || distB[id] < 0) continue;
      const score = (distA[id] + distB[id] + 0.5 * Math.min(distA[id], distB[id])) * (0.9 + rng() * 0.2);
      if (score > bestScore) {
        bestScore = score;
        bestId = id;
      }
    }
    if (bestId === -1 && portalCandidates.length > 0) {
      bestId = portalCandidates[Math.floor(rng() * portalCandidates.length)];
    }
    if (bestId !== -1) {
      portalIds.push(bestId);
      usedPortals.add(bestId);
      existingCoords.push(getCoord(bestId));
    }
  }

  // Carve D = H - chosenF walled-off decoy pockets so extra holes create dead-end traps (zero shortcuts!)
  const protectedA = new Set([startIdA, ...portalIds]);
  const protectedB = new Set([goalApproachIdB, ...portalIds]);
  const decoyPockets = [];
  const targetDecoys = Math.max(0, H - chosenF);

  const findOwnerRegion = (regions, cell) => {
    for (let i = 0; i < regions.length; i++) {
      if (regions[i].has(cell)) return i;
    }
    return -1;
  };

  for (let d = 0; d < targetDecoys; d++) {
    const tried = new Set(usedPortals);
    let placed = false;
    for (let attempt = 0; attempt < 20; attempt++) {
      const cand = pickBestPortalCell(portalCandidates, tried, existingCoords, startCoord, goalCoord, getCoord, rng);
      if (cand === -1) break;
      tried.add(cand);

      const primarySide = d % 2 === 0 ? 'B' : 'A';
      const sideOrder = [primarySide, primarySide === 'B' ? 'A' : 'B'];

      for (const hostSide of sideOrder) {
        const hostRegs = hostSide === 'B' ? regionsB : regionsA;
        const hostAdj = hostSide === 'B' ? activeAdjB : activeAdjA;
        const hostProt = hostSide === 'B' ? protectedB : protectedA;
        const oppProt = hostSide === 'B' ? protectedA : protectedB;
        const regIdx = findOwnerRegion(hostRegs, cand);
        if (regIdx === -1) continue;
        const hostReg = hostRegs[regIdx];
        const maxPocket = Math.min(14, Math.floor(hostReg.size * 0.28));
        if (maxPocket < 4 || hostReg.size < 8) continue;

        const res = carveDecoyPocket(hostReg, hostAdj, hostProt, cand, maxPocket, rng);
        if (res) {
          hostRegs[regIdx] = res.remaining;
          decoyPockets.push({ side: hostSide, cells: res.pocket, entry: cand });
          portalIds.push(cand);
          usedPortals.add(cand);
          existingCoords.push(getCoord(cand));
          oppProt.add(cand);
          // Protect entry portal cell inside its pocket too (cannot be re-carved)
          placed = true;
          break;
        }
      }
      if (placed) break;
    }
  }

  // Carve spanning tree + intra-region braiding independently in EVERY region and decoy pocket
  const carveRegion = (regSet, baseAdj, destOpenSet, excludeSet) => {
    if (!regSet || regSet.size <= 1) return;
    const regAdj = filterAdjToRegion(regSet, baseAdj, nodeCount);
    const seed = excludeSet && regSet.has(startIdA)
      ? startIdA
      : (excludeSet && regSet.has(goalApproachIdB) ? goalApproachIdB : regSet.values().next().value);
    const tree = buildSpanningTree(regSet, regAdj, seed, rng);
    applyBraiding(tree, Array.from(regSet), regAdj, excludeSet || new Set(), braidPct, rng);
    for (const k of tree) destOpenSet.add(k);
  };

  for (let i = 0; i < regionsA.length; i++) {
    carveRegion(regionsA[i], activeAdjA, openSetA, protectedA);
  }
  for (let i = 0; i < regionsB.length; i++) {
    carveRegion(regionsB[i], activeAdjB, openSetB, protectedB);
  }
  for (const dp of decoyPockets) {
    const baseAdj = dp.side === 'B' ? activeAdjB : activeAdjA;
    const dest = dp.side === 'B' ? openSetB : openSetA;
    carveRegion(dp.cells, baseAdj, dest, new Set([dp.entry]));
  }

  return { openSetA, openSetB, portalIds, targetFlips: chosenF };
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
  const braidPct = clamp(Number(params.braidPct) || 0, 0, 35);
  const seed = String(params.seed ?? '1337');
  const twoSided = Boolean(params.twoSided);
  const captiveBall = Boolean(params.captiveBall || twoSided);
  const portalCount = clamp(Math.round(Number(params.portalCount) || 1), 1, 6);
  const wallJoin = params.wallJoin === 'square' ? 'square' : 'round';

  const T = Math.max(0.4, Number(params.wallThicknessMm) || 1.6);
  const T_out = T + Math.max(0, Number(params.outerWallExtraMm) || 0);
  const W = Math.max(40, Number(params.widthMm) || 120);
  const D = Math.max(40, Number(params.depthMm) || 120);

  const W_in = Math.max(12, W - 2 * T_out);
  const D_in = Math.max(12, D - 2 * T_out);
  const minClearMm = twoSided ? 4.2 : (captiveBall ? 3.5 : 1.6);
  const maxCols = Math.max(3, Math.floor((W_in + T) / (T + minClearMm)));
  const maxRows = Math.max(3, Math.floor((D_in + T) / (T + minClearMm)));

  // In captiveBall mode, keep corridors <= 15.5 mm wide (<= 11.5 mm in 2-sided mode for clean bridging)
  const maxCorridorMm = twoSided ? 11.5 : 15.5;
  const minCols = captiveBall ? Math.min(maxCols, Math.max(5, Math.ceil((W_in + T) / (maxCorridorMm + T)))) : Math.min(5, maxCols);
  const minRows = captiveBall ? Math.min(maxRows, Math.max(5, Math.ceil((D_in + T) / (maxCorridorMm + T)))) : Math.min(5, maxRows);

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
    const spanC = captiveBall
      ? 1
      : ((cols % 2 === 1 && cols >= 7) ? 3 : (cols >= 5 ? 2 : 1));
    const spanR = captiveBall
      ? 1
      : ((rows % 2 === 1 && rows >= 7) ? 3 : (rows >= 5 ? 2 : 1));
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
  let chamberDoorInsideR = -1;
  let chamberDoorOutsideR = -1;

  if (goalMode === 'outer_exit') {
    exitC = entrancePos === 'corners' ? cols - 1 : Math.floor((cols - 1) / 2);
    exitR = rows - 1;
    goalId = cellId(exitC, exitR);
  } else {
    chamberDoorC = Math.floor((c0 + c1) / 2);
    chamberDoorInsideR = r1 < rows - 1 ? r1 : r0;
    chamberDoorOutsideR = r1 < rows - 1 ? r1 + 1 : r0 - 1;
    goalId = cellId(chamberDoorC, chamberDoorInsideR);
  }

  if (twoSided) {
    const activeSetA = new Set();
    const activeSetB = new Set();
    const fullAdj = Array.from({ length: nodeCount }, () => []);
    const activeAdjA = Array.from({ length: nodeCount }, () => []);
    const activeAdjB = Array.from({ length: nodeCount }, () => []);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const u = cellId(c, r);
        activeSetA.add(u);
        if (!inChamber[u]) activeSetB.add(u);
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
          activeAdjA[u].push(v);
          if (!inChamber[u] && !inChamber[v]) activeAdjB[u].push(v);
        }
      }
    }

    const goalApproachIdB = goalMode === 'center_star'
      ? cellId(chamberDoorC, chamberDoorOutsideR)
      : goalId;

    const adjBlock = new Set();
    if (nodeCount >= 25) {
      for (const v of fullAdj[entranceId]) adjBlock.add(v);
      for (const v of fullAdj[goalApproachIdB]) adjBlock.add(v);
    }
    const portalCandidates = [];
    for (let u = 0; u < nodeCount; u++) {
      if (inChamber[u] || u === entranceId || (goalMode === 'outer_exit' && u === goalId)) continue;
      if (adjBlock.has(u)) continue;
      portalCandidates.push(u);
    }
    if (portalCandidates.length < portalCount) {
      portalCandidates.length = 0;
      for (let u = 0; u < nodeCount; u++) {
        if (!inChamber[u] && u !== entranceId && !(goalMode === 'outer_exit' && u === goalId)) {
          portalCandidates.push(u);
        }
      }
    }

    const pickNearestValid = (tc, tr, setObj, avoid) => {
      let best = -1;
      let bestD = Infinity;
      for (const id of setObj) {
        if (avoid && avoid.has(id)) continue;
        const cr = idToCR(id);
        const d = Math.abs(cr.c - tc) + Math.abs(cr.r - tr);
        if (d < bestD) { bestD = d; best = id; }
      }
      return best;
    };

    const getSeedsA = (K, attempt) => {
      const jit = attempt === 0 ? 0 : (attempt % 2 === 1 ? -1 : 1) * Math.ceil(attempt / 2);
      if (K === 2) {
        const s1 = pickNearestValid(clamp(Math.floor(cols / 2) + jit, 0, cols - 1), rows - 1, activeSetA, new Set([entranceId]));
        return [entranceId, s1];
      }
      const midR = clamp(Math.floor(rows / 2) + jit, 1, Math.max(1, rows - 2));
      const s1 = pickNearestValid(clamp(Math.floor(cols * 0.65) - jit, 0, cols - 1), midR, activeSetA, new Set([entranceId]));
      const s2 = pickNearestValid(clamp(Math.floor(cols * 0.35) + jit, 0, cols - 1), rows - 1, activeSetA, new Set([entranceId, s1]));
      return [entranceId, s1, s2];
    };

    const getSeedsB = (K, attempt) => {
      const jit = attempt === 0 ? 0 : (attempt % 2 === 1 ? 1 : -1) * Math.ceil(attempt / 2);
      if (K === 2) {
        const s0 = pickNearestValid(0, clamp(Math.floor(rows / 2) + jit, 0, rows - 1), activeSetB, new Set([goalApproachIdB]));
        return [s0, goalApproachIdB];
      }
      if (goalMode === 'center_star') {
        const s0 = pickNearestValid(0, clamp(Math.floor(rows * 0.45) + jit, 0, rows - 1), activeSetB, new Set([goalApproachIdB]));
        const s1 = pickNearestValid(cols - 1, clamp(Math.floor(rows * 0.55) - jit, 0, rows - 1), activeSetB, new Set([goalApproachIdB, s0]));
        return [s0, s1, goalApproachIdB];
      }
      const s0 = pickNearestValid(0, clamp(Math.floor(rows * 0.45) + jit, 0, rows - 1), activeSetB, new Set([goalApproachIdB]));
      const s1 = pickNearestValid(clamp(Math.floor(cols / 2) + jit, 0, cols - 1), clamp(Math.floor(rows * 0.35), 0, rows - 1), activeSetB, new Set([goalApproachIdB, s0]));
      return [s0, s1, goalApproachIdB];
    };

    const rng = createSeededRng(seed);
    const { openSetA, openSetB, portalIds, targetFlips } = buildTwoSidedCoupledMaze({
      nodeCount,
      fullAdj,
      activeSetA,
      activeAdjA,
      activeSetB,
      activeAdjB,
      startIdA: entranceId,
      goalApproachIdB,
      portalCandidates,
      getCoord: (id) => {
        const cr = idToCR(id);
        return cellCenter(cr.c, cr.r);
      },
      getSeedsA,
      getSeedsB,
      portalCount,
      braidPct,
      rng,
      allowFiveFlips: true
    });

    if (goalMode === 'center_star') {
      openSetB.add(edgeKey(cellId(chamberDoorC, chamberDoorInsideR), cellId(chamberDoorC, chamberDoorOutsideR)));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const u = cellId(c, r);
          if (c < c1) openSetB.add(edgeKey(u, cellId(c + 1, r)));
          if (r < r1) openSetB.add(edgeKey(u, cellId(c, r + 1)));
        }
      }
    }

    const emitRectWalls = (openSet, useChamber) => {
      const segs = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const u = cellId(c, r);
          if (c < cols - 1) {
            const v = cellId(c + 1, r);
            const bothOpenChamber = useChamber && inChamber[u] && inChamber[v];
            if (!bothOpenChamber && !openSet.has(edgeKey(u, v))) {
              const x = xLeft + (c + 1) * channelW_x + (c + 0.5) * T;
              const y0 = r === 0 ? (-D / 2 + T_out * 0.5) : (yBottom + r * pitchY - T * 0.5);
              const y1 = r === rows - 1 ? (D / 2 - T_out * 0.5) : (yBottom + r * pitchY + channelW_y + T * 0.5);
              segs.push({ x0: x, y0, x1: x, y1, thickness: T });
            }
          }
          if (r < rows - 1) {
            const v = cellId(c, r + 1);
            const bothOpenChamber = useChamber && inChamber[u] && inChamber[v];
            if (!bothOpenChamber && !openSet.has(edgeKey(u, v))) {
              const y = yBottom + (r + 1) * channelW_y + (r + 0.5) * T;
              const x0 = c === 0 ? (-W / 2 + T_out * 0.5) : (xLeft + c * pitchX - T * 0.5);
              const x1 = c === cols - 1 ? (W / 2 - T_out * 0.5) : (xLeft + c * pitchX + channelW_x + T * 0.5);
              segs.push({ x0, y0: y, x1, y1: y, thickness: T });
            }
          }
        }
      }
      return segs;
    };

    const wallSegments = emitRectWalls(openSetA, false);
    const wallSegmentsB = emitRectWalls(openSetB, true);
    const emitRectOpenEdges = (openSet, excludeChamber) => {
      const segs = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const u = cellId(c, r);
          const pU = cellCenter(c, r);
          if (c < cols - 1) {
            const v = cellId(c + 1, r);
            if (openSet.has(edgeKey(u, v)) && !(excludeChamber && (inChamber[u] || inChamber[v]))) {
              const pV = cellCenter(c + 1, r);
              segs.push({ x0: pU.x, y0: pU.y, x1: pV.x, y1: pV.y });
            }
          }
          if (r < rows - 1) {
            const v = cellId(c, r + 1);
            if (openSet.has(edgeKey(u, v)) && !(excludeChamber && (inChamber[u] || inChamber[v]))) {
              const pV = cellCenter(c, r + 1);
              segs.push({ x0: pU.x, y0: pU.y, x1: pV.x, y1: pV.y });
            }
          }
        }
      }
      return segs;
    };
    const openEdges = emitRectOpenEdges(openSetA, false);
    const openEdgesB = emitRectOpenEdges(openSetB, goalMode === 'center_star');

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

    const portalCells = portalIds.map((id) => {
      const cr = idToCR(id);
      return { id, c: cr.c, r: cr.r, ...cellCenter(cr.c, cr.r) };
    });

    const sol = solveTwoLayerBfs(nodeCount, fullAdj, openSetA, openSetB, portalIds, entranceId, goalId);
    const solutionWaypointsMm = sol.path.map((step) => {
      const cr = idToCR(step.id);
      const pt = cellCenter(cr.c, cr.r);
      return { x: pt.x, y: pt.y, side: step.side };
    });
    if (goalMode === 'center_star' && chamberCenter) {
      solutionWaypointsMm.push({ x: chamberCenter.x, y: chamberCenter.y, side: 'B' });
    }

    const playableA = new Set();
    const playableB = new Set();
    for (let u = 0; u < nodeCount; u++) {
      playableA.add(u);
      playableB.add(u);
    }
    const unreachableCells = countTwoLayerUnreachable(
      nodeCount,
      fullAdj,
      openSetA,
      openSetB,
      portalIds,
      entranceId,
      playableA,
      playableB
    );

    const chamberDoorPos = goalMode === 'center_star'
      ? cellCenter(chamberDoorC, chamberDoorOutsideR)
      : null;

    return {
      shape: 'rect',
      twoSided: true,
      captiveBall: true,
      portalCount: portalCells.length,
      portalCells,
      targetFlips,
      solutionFlips: sol.flips,
      ballStartPos: entCenter,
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
      braidPct,
      seed,
      wallSegments,
      wallSegmentsB,
      openEdges,
      openEdgesB,
      entranceDoorway,
      exitDoorway,
      chamberCenter,
      chamberWidthMm,
      chamberDepthMm,
      chamberDoorPos,
      chamberBounds: goalMode === 'center_star'
        ? {
            xMin: xLeft + c0 * pitchX,
            xMax: xLeft + c1 * pitchX + channelW_x,
            yMin: yBottom + r0 * pitchY,
            yMax: yBottom + r1 * pitchY + channelW_y
          }
        : null,
      solutionWaypointsMm,
      solutionSteps: sol.steps
    };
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
  const openSet = buildSpanningTree(activeSet, activeAdj, entranceId, rng);

  const braidExclude = new Set([entranceId]);
  if (goalMode === 'outer_exit') braidExclude.add(goalId);
  applyBraiding(openSet, Array.from(activeSet), activeAdj, braidExclude, braidPct, rng);

  // In center_star mode, open EXACTLY ONE doorway into the central star chamber on its north wall
  if (goalMode === 'center_star') {
    const insideDoorId = cellId(chamberDoorC, chamberDoorInsideR);
    const outsideDoorId = cellId(chamberDoorC, chamberDoorOutsideR);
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

  const openEdges = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = cellId(c, r);
      const pU = cellCenter(c, r);
      const excl = captiveBall && goalMode === 'center_star';
      if (c < cols - 1) {
        const v = cellId(c + 1, r);
        if (openSet.has(edgeKey(u, v)) && !(excl && (inChamber[u] || inChamber[v]))) {
          const pV = cellCenter(c + 1, r);
          openEdges.push({ x0: pU.x, y0: pU.y, x1: pV.x, y1: pV.y });
        }
      }
      if (r < rows - 1) {
        const v = cellId(c, r + 1);
        if (openSet.has(edgeKey(u, v)) && !(excl && (inChamber[u] || inChamber[v]))) {
          const pV = cellCenter(c, r + 1);
          openEdges.push({ x0: pU.x, y0: pU.y, x1: pV.x, y1: pV.y });
        }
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
  const chamberDoorPos = goalMode === 'center_star'
    ? cellCenter(chamberDoorC, chamberDoorOutsideR)
    : null;
  const chamberBounds = goalMode === 'center_star'
    ? {
        xMin: xLeft + c0 * pitchX,
        xMax: xLeft + c1 * pitchX + channelW_x,
        yMin: yBottom + r0 * pitchY,
        yMax: yBottom + r1 * pitchY + channelW_y
      }
    : null;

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
    braidPct,
    seed,
    wallSegments,
    openEdges,
    entranceDoorway,
    exitDoorway,
    chamberCenter,
    chamberWidthMm,
    chamberDepthMm,
    chamberDoorPos,
    chamberBounds,
    solutionWaypointsMm,
    solutionSteps
  };
}

/**
 * Generates a circular (polar) flat maze graph with adaptive ring subdivision.
 */
export function generatePolarMazeGraph(params = {}) {
  const goalMode = params.goalMode === 'outer_exit' ? 'outer_exit' : 'center_star';
  const braidPct = clamp(Number(params.braidPct) || 0, 0, 35);
  const seed = String(params.seed ?? '1337');
  // Captive ball & 2-sided modes are restricted to Rectangular/Square mazes
  const twoSided = false;
  const captiveBall = false;
  const portalCount = 1;
  const wallJoin = params.wallJoin === 'square' ? 'square' : 'round';

  const R_outer = Math.max(25, (Number(params.diameterMm) || 120) * 0.5);
  const T = Math.max(0.4, Number(params.wallThicknessMm) || 1.6);
  const T_out = T + Math.max(0, Number(params.outerWallExtraMm) || 0);
  const R_in = Math.max(10, R_outer - T_out);

  const R_hub = twoSided
    ? (goalMode === 'center_star'
        ? Math.min(6.4, Math.max(4.6, R_in * 0.14))
        : Math.min(5.0, Math.max(3.6, R_in * 0.11)))
    : (goalMode === 'center_star'
        ? Math.max(4.5, Math.min(R_in * 0.28, Math.max(5.5, R_in * 0.19)))
        : Math.max(3.4, Math.min(R_in * 0.22, Math.max(3.8, R_in * 0.13))));

  const minClearMm = twoSided ? 4.2 : (captiveBall ? 3.5 : 1.6);
  const maxRings = Math.max(2, Math.floor((R_in - R_hub) / (T + minClearMm)));
  const maxCorridorMm = twoSided ? 11.5 : 15.5;
  const minRings = captiveBall
    ? Math.min(maxRings, Math.max(2, Math.ceil((R_in - R_hub) / (maxCorridorMm + T))))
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
  // In captiveBall mode, ensure 2*Wmin - channelW_r >= 3.25 (>= 3.45 in 2-sided) so the 45-deg lip traps the ball
  const minSectorClearMm = captiveBall
    ? Math.max(minClearMm, (channelW_r + (twoSided ? 3.45 : 3.25)) * 0.5)
    : minClearMm;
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

  if (twoSided) {
    // Lookup table nodeId -> { isHub, r, s }
    const nodeMeta = new Array(nodeCount);
    nodeMeta[hubId] = { isHub: true, r: -1, s: -1 };
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < sectors[r]; s++) {
        nodeMeta[cellId(r, s)] = { isHub: false, r, s };
      }
    }

    const activeSetA = new Set();
    const activeSetB = new Set();
    const activeAdjA = Array.from({ length: nodeCount }, () => []);
    const activeAdjB = Array.from({ length: nodeCount }, () => []);
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < sectors[r]; s++) {
        const u = cellId(r, s);
        activeSetA.add(u);
        activeSetB.add(u);
      }
    }
    for (let i = 0; i < allEdges.length; i++) {
      const { u, v } = allEdges[i];
      if (activeSetA.has(u) && activeSetA.has(v)) {
        activeAdjA[u].push(v);
        activeAdjA[v].push(u);
        activeAdjB[u].push(v);
        activeAdjB[v].push(u);
      }
    }

    let doorS = 0;
    let bestDoorDiff = Infinity;
    for (let s = 0; s < sectors[0]; s++) {
      const d = normalizeAngleDiff(sectorMidAngle(0, s), Math.PI * 0.5);
      if (d < bestDoorDiff) { bestDoorDiff = d; doorS = s; }
    }
    const goalApproachIdB = goalMode === 'center_star' ? cellId(0, doorS) : exitId;
    const goalIdB = goalMode === 'center_star' ? hubId : exitId;

    const getPolarCoord = (id) => {
      const m = nodeMeta[id];
      if (!m || m.isHub) return { x: 0, y: 0 };
      const ang = sectorMidAngle(m.r, m.s);
      const rad = rMid(m.r);
      return { x: rad * Math.cos(ang), y: rad * Math.sin(ang) };
    };

    const pickValidPolarCellNear = (targetR, targetTheta, activeSet, avoidSet) => {
      let best = -1;
      let bestScore = Infinity;
      for (const id of activeSet) {
        if (avoidSet && avoidSet.has(id)) continue;
        const m = nodeMeta[id];
        if (!m || m.isHub) continue;
        const sc = Math.abs(m.r - targetR) * 1.5 + normalizeAngleDiff(sectorMidAngle(m.r, m.s), targetTheta) * 2.0;
        if (sc < bestScore) { bestScore = sc; best = id; }
      }
      return best;
    };

    // Portal candidates: strictly inside sector walls (both spoke and radial clearance)
    const portalCandidates = [];
    for (let r = 0; r < rings; r++) {
      if (channelW_r < channelWidthMm - 0.02) continue;
      const distToSpoke = rMid(r) * Math.sin(Math.PI / sectors[r]) - T * 0.5;
      if (distToSpoke < channelWidthMm * 0.5 - 0.02) continue;
      for (let s = 0; s < sectors[r]; s++) {
        const u = cellId(r, s);
        if (u === entranceId || (goalMode === 'outer_exit' && u === exitId)) continue;
        portalCandidates.push(u);
      }
    }

    const midR = Math.max(0, Math.floor(rings / 2));
    const getSeedsA = (K, attempt) => {
      const jit = attempt === 0 ? 0 : (attempt % 2 === 1 ? 1 : -1) * 0.2 * Math.ceil(attempt / 2);
      if (K === 2) {
        const s1 = pickValidPolarCellNear(outerR, Math.PI * 0.5 + jit, activeSetA, new Set([entranceId]));
        return [entranceId, s1];
      }
      const s1 = pickValidPolarCellNear(midR, Math.PI / 12 + jit, activeSetA, new Set([entranceId]));
      const s2 = pickValidPolarCellNear(midR, (2 * Math.PI) / 3 + jit, activeSetA, new Set([entranceId, s1]));
      return [entranceId, s1, s2];
    };

    const getSeedsB = (K, attempt) => {
      const jit = attempt === 0 ? 0 : (attempt % 2 === 1 ? -1 : 1) * 0.2 * Math.ceil(attempt / 2);
      if (K === 2) {
        const s0 = pickValidPolarCellNear(midR, Math.PI + jit, activeSetB, new Set([goalApproachIdB]));
        return [s0, goalApproachIdB];
      }
      if (goalMode === 'center_star') {
        const s0 = pickValidPolarCellNear(outerR, -Math.PI * 0.5 + jit, activeSetB, new Set([goalApproachIdB]));
        const s1 = pickValidPolarCellNear(Math.max(1, midR), 0 + jit, activeSetB, new Set([goalApproachIdB, s0]));
        return [s0, s1, goalApproachIdB];
      }
      const s0 = pickValidPolarCellNear(0, -Math.PI * 0.5 + jit, activeSetB, new Set([goalApproachIdB]));
      const s1 = pickValidPolarCellNear(Math.max(1, midR), Math.PI + jit, activeSetB, new Set([goalApproachIdB, s0]));
      return [s0, s1, goalApproachIdB];
    };

    const { openSetA, openSetB, portalIds, targetFlips } = buildTwoSidedCoupledMaze({
      nodeCount,
      fullAdj,
      activeSetA,
      activeAdjA,
      activeSetB,
      activeAdjB,
      startIdA: entranceId,
      goalApproachIdB,
      portalCandidates,
      getCoord: getPolarCoord,
      getSeedsA,
      getSeedsB,
      portalCount,
      braidPct,
      rng,
      allowFiveFlips: rings >= 3
    });

    if (goalMode === 'center_star') {
      openSetB.add(edgeKey(hubId, cellId(0, doorS)));
    }

    const emitPolarWalls = (openSet) => {
      const arcs = [];
      const spokes = [];
      for (let i = 0; i < allEdges.length; i++) {
        const e = allEdges[i];
        if (openSet.has(e.key)) continue;
        if (e.wall.kind === 'arc') arcs.push(e.wall);
        else spokes.push(e.wall);
      }
      return { arcs, spokes };
    };
    const wA = emitPolarWalls(openSetA);
    const wB = emitPolarWalls(openSetB);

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

    const pushPolarArcSamplesSide = (pts, radius, aStart, aEnd, side) => {
      let diff = aEnd - aStart;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      if (Math.abs(diff) < 1e-4) return;
      const steps = Math.max(1, Math.ceil(Math.abs(diff) / (Math.PI / 32)));
      for (let k = 1; k <= steps; k++) {
        const a = aStart + (diff * k) / steps;
        pts.push({ x: radius * Math.cos(a), y: radius * Math.sin(a), side });
      }
    };

    const sol = solveTwoLayerBfs(nodeCount, fullAdj, openSetA, openSetB, portalIds, entranceId, goalIdB);
    const solutionWaypointsMm = [];
    for (let i = 0; i < sol.path.length; i++) {
      const curStep = sol.path[i];
      const cur = nodeMeta[curStep.id];
      if (i === 0) {
        const pt = getPolarCoord(curStep.id);
        solutionWaypointsMm.push({ x: pt.x, y: pt.y, side: curStep.side });
        continue;
      }
      const prevStep = sol.path[i - 1];
      const prev = nodeMeta[prevStep.id];
      if (prevStep.side !== curStep.side) {
        const pt = getPolarCoord(curStep.id);
        solutionWaypointsMm.push({ x: pt.x, y: pt.y, side: curStep.side });
      } else if (cur.isHub && !prev.isHub) {
        solutionWaypointsMm.push({ x: 0, y: 0, side: curStep.side });
      } else if (prev.isHub && !cur.isHub) {
        const pt = getPolarCoord(curStep.id);
        solutionWaypointsMm.push({ x: pt.x, y: pt.y, side: curStep.side });
      } else if (!prev.isHub && !cur.isHub) {
        const prevAng = sectorMidAngle(prev.r, prev.s);
        const prevRad = rMid(prev.r);
        const curAng = sectorMidAngle(cur.r, cur.s);
        const curRad = rMid(cur.r);
        if (prev.r === cur.r) {
          pushPolarArcSamplesSide(solutionWaypointsMm, curRad, prevAng, curAng, curStep.side);
        } else if (prev.r > cur.r) {
          solutionWaypointsMm.push({ x: curRad * Math.cos(prevAng), y: curRad * Math.sin(prevAng), side: curStep.side });
          pushPolarArcSamplesSide(solutionWaypointsMm, curRad, prevAng, curAng, curStep.side);
        } else {
          pushPolarArcSamplesSide(solutionWaypointsMm, prevRad, prevAng, curAng, curStep.side);
          solutionWaypointsMm.push({ x: curRad * Math.cos(curAng), y: curRad * Math.sin(curAng), side: curStep.side });
        }
      }
    }

    const portalCells = portalIds.map((id) => {
      const m = nodeMeta[id];
      const pt = getPolarCoord(id);
      return { id, r: m.r, s: m.s, x: pt.x, y: pt.y };
    });

    const hubExcludedA = true;
    const hubExcludedB = goalMode === 'outer_exit';
    const playableA = new Set(activeSetA);
    const playableB = new Set(activeSetB);
    if (!hubExcludedB) playableB.add(hubId);
    const unreachableCells = countTwoLayerUnreachable(
      nodeCount,
      fullAdj,
      openSetA,
      openSetB,
      portalIds,
      entranceId,
      playableA,
      playableB
    );

    const doorAng = sectorMidAngle(0, doorS);
    const chamberDoorPos = goalMode === 'center_star'
      ? { x: rMid(0) * Math.cos(doorAng), y: rMid(0) * Math.sin(doorAng) }
      : null;

    return {
      shape: 'polar',
      twoSided: true,
      captiveBall: true,
      portalCount: portalCells.length,
      portalCells,
      targetFlips,
      solutionFlips: sol.flips,
      ballStartPos: getPolarCoord(entranceId),
      unreachableCells,
      hubExcludedA,
      hubExcludedB,
      hubExcludedFromBall: false,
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
      braidPct,
      seed,
      arcWalls: wA.arcs,
      spokeWalls: wA.spokes,
      arcWallsB: wB.arcs,
      spokeWallsB: wB.spokes,
      entranceDoorway,
      exitDoorway,
      chamberCenter: goalMode === 'center_star' ? { x: 0, y: 0 } : null,
      chamberWidthMm: R_hub * 2,
      chamberDepthMm: R_hub * 2,
      chamberDoorPos,
      solutionWaypointsMm,
      solutionSteps: sol.steps
    };
  }

  const openSet = buildSpanningTree(activeSet, activeAdj, entranceId, rng);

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
