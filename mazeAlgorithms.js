// mazeAlgorithms.js
// Deterministic seeded PRNG, Square maze graph generation,
// Central Star Sanctuary topology,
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

function countNodeOpenDegree(node, adjList, openSet) {
  const nbrs = adjList[node];
  if (!nbrs) return 0;
  let deg = 0;
  for (let i = 0; i < nbrs.length; i++) {
    if (openSet.has(edgeKey(node, nbrs[i]))) deg++;
  }
  return deg;
}

function measureLeafCorridorRun(leafNode, adjList, openSet, maxSteps = 1000) {
  let run = 1;
  let prev = -1;
  let cur = leafNode;
  while (run < maxSteps) {
    const nbrs = adjList[cur];
    if (!nbrs) break;
    let openCount = 0;
    let nextNode = -1;
    for (let i = 0; i < nbrs.length; i++) {
      const v = nbrs[i];
      if (!openSet.has(edgeKey(cur, v))) continue;
      openCount++;
      if (v !== prev) nextNode = v;
    }
    if (prev === -1 ? openCount !== 1 : openCount !== 2) break;
    if (nextNode === -1) break;
    prev = cur;
    cur = nextNode;
    run++;
  }
  return run;
}

function pickBestLeafAttachment(leafNode, candidateNbrs, adjList, openSet, distArr) {
  if (!candidateNbrs || candidateNbrs.length === 0) return -1;
  let best = candidateNbrs[0];
  let bestScore = -Infinity;
  for (let i = 0; i < candidateNbrs.length; i++) {
    const v = candidateNbrs[i];
    if (v === leafNode) continue;
    const deg = countNodeOpenDegree(v, adjList, openSet);
    const degScore = deg === 1 ? 1000 : (deg === 0 ? 800 : (deg === 2 ? 400 : 0));
    const distScore = distArr && distArr[v] >= 0 ? distArr[v] : 0;
    const score = degScore + distScore;
    if (score > bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best;
}

function verifyStarAtPathEnd(nodeCount, fullAdj, inChamber, openSet, insideDoorId, outsideDoorId, portalSet = null) {
  const expectedKey = edgeKey(insideDoorId, outsideDoorId);
  let boundaryDoors = 0;
  let matchedExpected = false;
  for (let u = 0; u < nodeCount; u++) {
    const nbrs = fullAdj[u];
    for (let i = 0; i < nbrs.length; i++) {
      const v = nbrs[i];
      if (u >= v) continue;
      if (inChamber[u] !== inChamber[v] && openSet.has(edgeKey(u, v))) {
        boundaryDoors++;
        if (edgeKey(u, v) === expectedKey) matchedExpected = true;
      }
    }
  }
  const starDoorOutsideDegree = countNodeOpenDegree(outsideDoorId, fullAdj, openSet);
  const portalOk = !portalSet || !portalSet.has(outsideDoorId);
  return {
    starAtPathEndOk: boundaryDoors === 1 && matchedExpected && starDoorOutsideDegree === 2 && portalOk,
    starDoorOutsideDegree,
    starBoundaryDoors: boundaryDoors
  };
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
  goalSeedB = null,
  portalCandidates,
  getCoord,
  getSeedsA,
  getSeedsB,
  portalCount,
  rng,
  allowFiveFlips = true
}) {
  // Reserve goalApproachIdB out of Side B carving so the star doorway is guaranteed degree-2 (no bypass branch)
  const activeSetBMain = new Set(activeSetB);
  activeSetBMain.delete(goalApproachIdB);
  const activeAdjBMain = filterAdjToRegion(activeSetBMain, activeAdjB, nodeCount);
  const resolvedGoalSeedB = (goalSeedB != null && activeSetBMain.has(goalSeedB))
    ? goalSeedB
    : activeAdjB[goalApproachIdB].find((v) => activeSetBMain.has(v));

  const maxPortals = Math.max(1, Math.min(6, Math.floor(portalCandidates.length / 6)));
  const H = clamp(Math.round(Number(portalCount) || 1), 1, Math.max(1, maxPortals));
  const minPlayable = Math.min(activeSetA.size, activeSetBMain.size);

  let F_start = 1;
  if (allowFiveFlips && H >= 5 && minPlayable >= 36) F_start = 5;
  else if (H >= 3 && minPlayable >= 16) F_start = 3;

  const startCoord = getCoord(startIdA);
  const goalCoord = getCoord(resolvedGoalSeedB);

  let regionsA = null;
  let regionsB = null;
  let solutionPortals = [];
  let chosenF = 1;
  let goalRegionInPortal = null;

  for (let F = F_start; F >= 1; F -= 2) {
    if (F === 1) {
      regionsA = [new Set(activeSetA)];
      regionsB = [new Set(activeSetBMain)];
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
      const regB = partitionGridIntoRegions(activeSetBMain, activeAdjBMain, seedsB, rng);
      if (!regA[0].has(startIdA) || !regB[K - 1].has(resolvedGoalSeedB)) continue;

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
        goalRegionInPortal = picked[picked.length - 1];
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
    const tmpB = buildSpanningTree(regionsB[0], filterAdjToRegion(regionsB[0], activeAdjBMain, nodeCount), resolvedGoalSeedB, rng);
    const distA = computeTreeDistances(nodeCount, fullAdj, tmpA, startIdA);
    const distB = computeTreeDistances(nodeCount, fullAdj, tmpB, resolvedGoalSeedB);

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
      goalRegionInPortal = bestId;
    }
  }

  // Carve D = H - chosenF walled-off decoy pockets so extra holes create dead-end traps (zero shortcuts!)
  const protectedA = new Set([startIdA, ...portalIds]);
  const protectedB = new Set([resolvedGoalSeedB, ...portalIds]);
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
        const hostAdj = hostSide === 'B' ? activeAdjBMain : activeAdjA;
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

  // Carve spanning tree independently in EVERY region and decoy pocket
  const carveRegion = (regSet, baseAdj, destOpenSet, excludeSet) => {
    if (!regSet || regSet.size <= 1) return;
    const regAdj = filterAdjToRegion(regSet, baseAdj, nodeCount);
    const seed = excludeSet && regSet.has(startIdA)
      ? startIdA
      : (excludeSet && regSet.has(resolvedGoalSeedB) ? resolvedGoalSeedB : regSet.values().next().value);
    const tree = buildSpanningTree(regSet, regAdj, seed, rng);
    for (const k of tree) destOpenSet.add(k);
  };

  for (let i = 0; i < regionsA.length; i++) {
    carveRegion(regionsA[i], activeAdjA, openSetA, protectedA);
  }
  for (let i = 0; i < regionsB.length; i++) {
    carveRegion(regionsB[i], activeAdjBMain, openSetB, protectedB);
  }
  for (const dp of decoyPockets) {
    const baseAdj = dp.side === 'B' ? activeAdjBMain : activeAdjA;
    const dest = dp.side === 'B' ? openSetB : openSetA;
    carveRegion(dp.cells, baseAdj, dest, new Set([dp.entry]));
  }

  // Attach goalApproachIdB as a strict leaf (1 edge into the final Side B region) so the star is always at a path end
  const goalReg = regionsB[regionsB.length - 1];
  const goalRegAdj = filterAdjToRegion(goalReg, activeAdjBMain, nodeCount);
  const distOrigin = (goalRegionInPortal != null && goalReg.has(goalRegionInPortal))
    ? goalRegionInPortal
    : resolvedGoalSeedB;
  const distGoalReg = computeTreeDistances(nodeCount, goalRegAdj, openSetB, distOrigin);
  const goalAttachCands = activeAdjB[goalApproachIdB].filter((v) => goalReg.has(v));
  const bestGoalNbr = pickBestLeafAttachment(goalApproachIdB, goalAttachCands, goalRegAdj, openSetB, distGoalReg);
  if (bestGoalNbr !== -1) {
    openSetB.add(edgeKey(goalApproachIdB, bestGoalNbr));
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
 * Generates a square flat maze graph with exact millimeter geometry and static wall specs.
 */
export function generateRectMazeGraph(params = {}) {
  const entrancePos = params.entrancePos === 'corners' ? 'corners' : 'bottom_center';
  const seed = String(params.seed ?? '1337');
  const twoSided = Boolean(params.twoSided);
  const captiveBall = Boolean(params.captiveBall || twoSided);
  const portalCount = clamp(Math.round(Number(params.portalCount) || 1), 1, 6);

  const T = Number(params.wallThicknessMm) || 1.2;
  const T_out = Number((T + (Number(params.outerWallExtraMm) || 0.4)).toFixed(3));
  const S = Math.round(clamp(Number(params.sizeMm ?? params.widthMm) || 120, 50, 210));
  const W = S;
  const D = S;

  const W_in = Math.max(12, W - 2 * T_out);
  const D_in = Math.max(12, D - 2 * T_out);
  const minClearMm = twoSided ? 5.2 : (captiveBall ? 4.8 : 1.6);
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

  const spanC = captiveBall
    ? 1
    : ((cols % 2 === 1 && cols >= 7) ? 3 : (cols >= 5 ? 2 : 1));
  const spanR = captiveBall
    ? 1
    : ((rows % 2 === 1 && rows >= 7) ? 3 : (rows >= 5 ? 2 : 1));
  const c0 = Math.floor((cols - spanC) / 2);
  const c1 = c0 + spanC - 1;
  const r0 = Math.floor((rows - spanR) / 2);
  const r1 = r0 + spanR - 1;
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

  const entranceC = entrancePos === 'corners' ? 0 : Math.floor(cols / 2);
  const entranceR = 0;
  const entranceId = cellId(entranceC, entranceR);

  const chamberDoorC = Math.floor((c0 + c1) / 2);
  const chamberDoorInsideR = r1 < rows - 1 ? r1 : r0;
  const chamberDoorOutsideR = r1 < rows - 1 ? r1 + 1 : r0 - 1;
  const goalId = cellId(chamberDoorC, chamberDoorInsideR);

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

    const goalApproachIdB = cellId(chamberDoorC, chamberDoorOutsideR);
    const prefGoalNbrId = (chamberDoorOutsideR + 1 < rows && !inChamber[cellId(chamberDoorC, chamberDoorOutsideR + 1)])
      ? cellId(chamberDoorC, chamberDoorOutsideR + 1)
      : -1;
    const goalSeedB = (prefGoalNbrId !== -1 && activeAdjB[goalApproachIdB].includes(prefGoalNbrId))
      ? prefGoalNbrId
      : activeAdjB[goalApproachIdB][0];
    const activeSetBNoDoor = new Set(activeSetB);
    activeSetBNoDoor.delete(goalApproachIdB);

    const adjBlock = new Set();
    if (nodeCount >= 25) {
      for (const v of fullAdj[entranceId]) adjBlock.add(v);
      for (const v of fullAdj[goalApproachIdB]) adjBlock.add(v);
    }
    const portalCandidates = [];
    for (let u = 0; u < nodeCount; u++) {
      if (inChamber[u] || u === entranceId || u === goalApproachIdB) continue;
      if (adjBlock.has(u)) continue;
      portalCandidates.push(u);
    }
    if (portalCandidates.length < portalCount) {
      portalCandidates.length = 0;
      for (let u = 0; u < nodeCount; u++) {
        if (!inChamber[u] && u !== entranceId && u !== goalApproachIdB) {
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
        const s0 = pickNearestValid(0, clamp(Math.floor(rows / 2) + jit, 0, rows - 1), activeSetBNoDoor, new Set([goalSeedB]));
        return [s0, goalSeedB];
      }
      const s0 = pickNearestValid(0, clamp(Math.floor(rows * 0.45) + jit, 0, rows - 1), activeSetBNoDoor, new Set([goalSeedB]));
      const s1 = pickNearestValid(cols - 1, clamp(Math.floor(rows * 0.55) - jit, 0, rows - 1), activeSetBNoDoor, new Set([goalSeedB, s0]));
      return [s0, s1, goalSeedB];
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
      goalSeedB,
      portalCandidates,
      getCoord: (id) => {
        const cr = idToCR(id);
        return cellCenter(cr.c, cr.r);
      },
      getSeedsA,
      getSeedsB,
      portalCount,
      rng,
      allowFiveFlips: true
    });

    openSetB.add(edgeKey(goalId, goalApproachIdB));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const u = cellId(c, r);
        if (c < c1) openSetB.add(edgeKey(u, cellId(c + 1, r)));
        if (r < r1) openSetB.add(edgeKey(u, cellId(c, r + 1)));
      }
    }
    const starCheckB = verifyStarAtPathEnd(
      nodeCount,
      fullAdj,
      inChamber,
      openSetB,
      goalId,
      goalApproachIdB,
      new Set(portalIds)
    );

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
    const openEdgesB = emitRectOpenEdges(openSetB, true);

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
    solutionWaypointsMm.push({ x: chamberCenter.x, y: chamberCenter.y, side: 'B' });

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

    const chamberDoorPos = cellCenter(chamberDoorC, chamberDoorOutsideR);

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
      sizeMm: S,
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
      entrancePos,
      seed,
      wallSegments,
      wallSegmentsB,
      openEdges,
      openEdgesB,
      entranceDoorway,
      chamberCenter,
      chamberWidthMm,
      chamberDepthMm,
      chamberDoorPos,
      starAtPathEndOk: starCheckB.starAtPathEndOk,
      starDoorOutsideDegree: starCheckB.starDoorOutsideDegree,
      chamberBounds: {
        xMin: xLeft + c0 * pitchX,
        xMax: xLeft + c1 * pitchX + channelW_x,
        yMin: yBottom + r0 * pitchY,
        yMax: yBottom + r1 * pitchY + channelW_y
      },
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
  let openSet = buildSpanningTree(activeSet, activeAdj, entranceId, rng);

  // Choose a doorway into the central star chamber that sits strictly at the END of a path (no bypass branch)
  let insideDoorId = cellId(chamberDoorC, chamberDoorInsideR);
  let outsideDoorId = cellId(chamberDoorC, chamberDoorOutsideR);
  const boundaryPairs = [];
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const u = cellId(c, r);
      const nbrs = fullAdj[u];
      for (let i = 0; i < nbrs.length; i++) {
        const v = nbrs[i];
        if (!inChamber[v] && v !== entranceId) {
          boundaryPairs.push({ insideId: u, outsideId: v });
        }
      }
    }
  }
  const distFromStart = computeTreeDistances(nodeCount, fullAdj, openSet, entranceId);
  let bestLeafPair = null;
  let bestLeafScore = -Infinity;
  for (let i = 0; i < boundaryPairs.length; i++) {
    const p = boundaryPairs[i];
    if (countNodeOpenDegree(p.outsideId, activeAdj, openSet) !== 1) continue;
    const d = distFromStart[p.outsideId] >= 0 ? distFromStart[p.outsideId] : 0;
    const runBonus = Math.min(4, measureLeafCorridorRun(p.outsideId, activeAdj, openSet)) * 2.5;
    const score = d + runBonus;
    if (score > bestLeafScore) {
      bestLeafScore = score;
      bestLeafPair = p;
    }
  }
  if (bestLeafPair) {
    insideDoorId = bestLeafPair.insideId;
    outsideDoorId = bestLeafPair.outsideId;
  } else {
    // Fallback: reserve default outsideDoorId out of tree generation and attach via exactly 1 edge
    const activeSetNoDoor = new Set(activeSet);
    activeSetNoDoor.delete(outsideDoorId);
    const activeAdjNoDoor = filterAdjToRegion(activeSetNoDoor, activeAdj, nodeCount);
    openSet = buildSpanningTree(activeSetNoDoor, activeAdjNoDoor, entranceId, rng);
    const distNoDoor = computeTreeDistances(nodeCount, activeAdjNoDoor, openSet, entranceId);
    const attachCands = activeAdj[outsideDoorId].filter((v) => activeSetNoDoor.has(v));
    const bestNbr = pickBestLeafAttachment(outsideDoorId, attachCands, activeAdjNoDoor, openSet, distNoDoor);
    if (bestNbr !== -1) {
      openSet.add(edgeKey(outsideDoorId, bestNbr));
    }
  }

  // Open EXACTLY ONE doorway into the central star chamber at the chosen dead-end cell
  const finalGoalId = insideDoorId;
  openSet.add(edgeKey(insideDoorId, outsideDoorId));
  // Connect all interior chamber cells into one open Star Sanctuary
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const u = cellId(c, r);
      if (c < c1) openSet.add(edgeKey(u, cellId(c + 1, r)));
      if (r < r1) openSet.add(edgeKey(u, cellId(c, r + 1)));
    }
  }
  const starCheck = verifyStarAtPathEnd(nodeCount, fullAdj, inChamber, openSet, insideDoorId, outsideDoorId, null);

  const openEdges = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = cellId(c, r);
      const pU = cellCenter(c, r);
      const excl = captiveBall;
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

  // Entrance doorway cutout (penetrates only 0.08mm past outer wall inner face so dense row walls are never nicked)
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

  const ballStartPos = cellCenter(entranceC, entranceR);

  // Solve shortest path via BFS
  const bfsPath = solveBfs(nodeCount, fullAdj, openSet, entranceId, finalGoalId);
  const solutionWaypointsMm = [];
  if (bfsPath.length > 0) {
    if (!captiveBall) {
      solutionWaypointsMm.push({ x: entranceDoorway.cx, y: -D / 2 - 1.5 });
    }
    for (let i = 0; i < bfsPath.length; i++) {
      const { c, r } = idToCR(bfsPath[i]);
      solutionWaypointsMm.push(cellCenter(c, r));
    }
    solutionWaypointsMm.push({ x: chamberCenter.x, y: chamberCenter.y });
  }

  const solutionSteps = Math.max(0, bfsPath.length - 1);
  const unreachableCells = countUnreachableCells(nodeCount, fullAdj, openSet, entranceId, null);
  const outCR = idToCR(outsideDoorId);
  const chamberDoorPos = cellCenter(outCR.c, outCR.r);
  const chamberBounds = {
    xMin: xLeft + c0 * pitchX,
    xMax: xLeft + c1 * pitchX + channelW_x,
    yMin: yBottom + r0 * pitchY,
    yMax: yBottom + r1 * pitchY + channelW_y
  };

  return {
    shape: 'rect',
    captiveBall,
    ballStartPos,
    unreachableCells,
    starAtPathEndOk: starCheck.starAtPathEndOk,
    starDoorOutsideDegree: starCheck.starDoorOutsideDegree,
    sizeMm: S,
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
    entrancePos,
    seed,
    wallSegments,
    openEdges,
    entranceDoorway,
    chamberCenter,
    chamberWidthMm,
    chamberDepthMm,
    chamberDoorPos,
    chamberBounds,
    solutionWaypointsMm,
    solutionSteps
  };
}
