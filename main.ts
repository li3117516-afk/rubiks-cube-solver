// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261206.
//
// Kociemba's two-phase algorithm, implemented from scratch in this file:
// phase 1 reduces the cube to the subgroup H = <U, D, R2, F2, L2, B2>,
// phase 2 solves inside H. The search is driven by fixed node budgets
// (never the wall clock), so two runs on the same set write the same
// bytes. One run answers all 10 cubes of a set within the 60 s wall.
//
// Interface (per the competition rules): Node 22 runs `node /bot/main.ts`.
// It reads /input/<id>/cube.txt (54-letter Kociemba facelet string) and
// writes /output/<id>/solution.txt (moves separated by white space,
// half-turn metric). MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR stand in for
// /input and /output outside the grading container.
//
// Plain JavaScript in a .ts file: no TypeScript-only syntax, so Node 22's
// type stripping accepts it as it is.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------- cube model
// The competition's cube: Kociemba facelet order, faces U, R, F, D, L, B,
// nine facelets each, read row by row as the face is seen from outside
// (U up for R, F, L and B; F at the bottom of U's picture, F at the top
// of D's). Centres never move. A move is a face letter for a clockwise
// quarter turn as seen looking at that face, with 2 for a half turn and
// ' for a counter-clockwise quarter turn; each counts one move.

const FACES = 'URFDLB';
const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB,
// DR, DF, DL, DB, FR, FL, BL, BR.
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
// The six face turns as cubie permutations and orientation changes:
// newCp[to] = oldCp[m.cp[to]], newCo[to] = (oldCo[m.cp[to]] + m.co[to]) % 3,
// and the same for the edges with % 2.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

/** A cube in cubie form: cp/co (8 corners), ep/eo (12 edges). */
function newCube() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

/** The cube a facelet string names, or null when no cube can be in it. */
export function cubeFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = newCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

/** Applies move number m (face x 3 + power: 0 quarter, 1 half, 2 counter) to the cube in place. */
export function applyMove(c, m) {
  const face = BASIC[(m / 3) | 0];
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) {
    const cp = new Array(8);
    const co = new Array(8);
    for (let to = 0; to < 8; to++) {
      cp[to] = c.cp[face.cp[to]];
      co[to] = (c.co[face.cp[to]] + face.co[to]) % 3;
    }
    const ep = new Array(12);
    const eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      ep[to] = c.ep[face.ep[to]];
      eo[to] = (c.eo[face.ep[to]] + face.eo[to]) % 2;
    }
    c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
  }
  return c;
}

export function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

/** The name of move number m: U, U2, U', R, ... */
export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------------------------------------------------------------- combinatorics
const CNK = (() => {
  const t = [];
  for (let n = 0; n <= 12; n++) {
    t[n] = [];
    for (let k = 0; k <= 12; k++) t[n][k] = 0;
    t[n][0] = 1;
    for (let k = 1; k <= n; k++) t[n][k] = t[n - 1][k - 1] + t[n - 1][k];
  }
  return t;
})();
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

// Combination index of a sorted position list, colex order:
// comb = sum C(p[i], i + 1). Ranges over 0..C(n, k) - 1.
export function combIndex(pos) {
  let s = 0;
  for (let i = 0; i < pos.length; i++) s += CNK[pos[i]][i + 1];
  return s;
}
// Inverse of combIndex: the k positions (ascending, < n) of index v.
export function combUnrank(v, k, n) {
  const pos = new Array(k);
  let x = v;
  for (let i = k - 1; i >= 0; i--) {
    let p = i;
    while (p + 1 < n && CNK[p + 1][i + 1] <= x) p++;
    pos[i] = p;
    x -= CNK[p][i + 1];
  }
  return pos;
}
// Lehmer code (factorial number system) of the order of k items.
export function permIndex(arr) {
  let s = 0;
  for (let i = 0; i < arr.length; i++) {
    let c = 0;
    for (let j = i + 1; j < arr.length; j++) if (arr[j] < arr[i]) c++;
    s += c * FACT[arr.length - 1 - i];
  }
  return s;
}
// Inverse of permIndex: the order of `items` (sorted ascending) of index v.
export function permUnrank(v, items) {
  const rest = items.slice();
  const out = new Array(items.length);
  let x = v;
  for (let i = 0; i < items.length; i++) {
    const f = FACT[items.length - 1 - i];
    const q = (x / f) | 0;
    x -= q * f;
    out[i] = rest.splice(q, 1)[0];
  }
  return out;
}

// ---------------------------------------------------------------- coordinates
// twist: co[0..6] as a base-3 number, 2187 values; co[7] follows from the sum.
// flip:  eo[0..10] as a base-2 number, 2048 values; eo[11] follows from parity.
// slice (FRtoBR): the 4 slice edges (FR, FL, BL, BR = edges 8..11) among the
// 12 edge positions, and their order. The combination part counts positions
// from the end, so the home set {8, 9, 10, 11} has index 0: in phase 2 the
// slice edges stay in the slice, so the coordinate is then just its order
// (24 values). FRtoBR = comb * 24 + perm, 11880 values; slice = (x / 24) | 0.
// corner6 (URFtoDLF): corners 0..5 among the 8 corner positions and their
// order: comb * 720 + perm, 20160 values.
// edge3 (URtoUL / UBtoDF): 3 edges among the 12 edge positions and their
// order: comb * 6 + perm, 1320 values. In phase 2 the tracked edges stay
// among the 8 UD positions, so the coordinate is then below 336.
// edge6 (URtoDF): edges 0..5 among the 8 UD positions and their order:
// comb * 720 + perm, 20160 values; only meaningful inside phase 2, where it
// is reached from the two edge3 coordinates through the merge table.

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495;
const N_FRTOBR = 11880;
const N_CORNER6 = 20160;
const N_EDGE3 = 1320;
const N_EDGE6 = 20160;
const N_MERGE = 336;

export function twistEncode(co) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
}
export function twistDecode(v) {
  const co = new Array(8).fill(0);
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = v % 3;
    v = (v / 3) | 0;
    parity += co[i];
  }
  co[7] = (3 - (parity % 3)) % 3;
  return co;
}
export function flipEncode(eo) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + eo[i];
  return v;
}
export function flipDecode(v) {
  const eo = new Array(12).fill(0);
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = v % 2;
    v = (v / 2) | 0;
    parity += eo[i];
  }
  eo[11] = (2 - (parity % 2)) % 2;
  return eo;
}
// Slice combination, counted from the end: positions p (ascending) become
// q[i] = 11 - p[3 - i], then the colex index of q.
export function sliceComb(pos) {
  let s = 0;
  for (let i = 0; i < 4; i++) s += CNK[11 - pos[3 - i]][i + 1];
  return s;
}
export function sliceCombUnrank(v) {
  const q = combUnrank(v, 4, 12);
  const pos = new Array(4);
  for (let i = 0; i < 4; i++) pos[i] = 11 - q[3 - i];
  return pos;
}
export function frtobrEncode(ep) {
  const pos = [];
  const order = [];
  for (let p = 0; p < 12; p++) if (ep[p] >= 8) { pos.push(p); order.push(ep[p]); }
  return sliceComb(pos) * 24 + permIndex(order);
}
export function frtobrDecode(v) {
  const pos = sliceCombUnrank((v / 24) | 0);
  const order = permUnrank(v % 24, [8, 9, 10, 11]);
  const ep = new Array(12).fill(-1);
  for (let i = 0; i < 4; i++) ep[pos[i]] = order[i];
  return ep;
}
export function corner6Encode(cp) {
  const pos = [];
  const order = [];
  for (let p = 0; p < 8; p++) if (cp[p] >= 0 && cp[p] <= 5) { pos.push(p); order.push(cp[p]); }
  return combIndex(pos) * 720 + permIndex(order);
}
export function corner6Decode(v) {
  const pos = combUnrank((v / 720) | 0, 6, 8);
  const order = permUnrank(v % 720, [0, 1, 2, 3, 4, 5]);
  const cp = new Array(8).fill(-1);
  for (let i = 0; i < 6; i++) cp[pos[i]] = order[i];
  return cp;
}
export function edge3Encode(ep, lo) {
  const pos = [];
  const order = [];
  for (let p = 0; p < 12; p++) if (ep[p] >= lo && ep[p] < lo + 3) { pos.push(p); order.push(ep[p]); }
  return combIndex(pos) * 6 + permIndex(order);
}
export function edge3Decode(v, lo) {
  const pos = combUnrank((v / 6) | 0, 3, 12);
  const order = permUnrank(v % 6, [lo, lo + 1, lo + 2]);
  const ep = new Array(12).fill(-1);
  for (let i = 0; i < 3; i++) ep[pos[i]] = order[i];
  return ep;
}
export function edge6Encode(ep) {
  const pos = [];
  const order = [];
  for (let p = 0; p < 8; p++) if (ep[p] >= 0 && ep[p] < 6) { pos.push(p); order.push(ep[p]); }
  return combIndex(pos) * 720 + permIndex(order);
}

function cornerParity(cp) {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cp[j] > cp[i]) s++;
  return s % 2;
}

// The coordinates of a cube, as the search tracks them.
export function coordsOf(c) {
  return {
    twist: twistEncode(c.co),
    flip: flipEncode(c.eo),
    frtobr: frtobrEncode(c.ep),
    corner6: corner6Encode(c.cp),
    edge3a: edge3Encode(c.ep, 0),
    edge3b: edge3Encode(c.ep, 3),
    parity: cornerParity(c.cp),
  };
}

// ---------------------------------------------------------------- move tables
// Each table maps (coordinate, move) to the coordinate after the move.
// Built by decoding the coordinate, applying a face turn one to three
// times to the small arrays, and re-encoding after each application.

function applyFaceCorners(cp, co, face) {
  const m = BASIC[face];
  const ncp = new Array(8);
  const nco = new Array(8);
  for (let to = 0; to < 8; to++) {
    ncp[to] = cp[m.cp[to]];
    nco[to] = (co[m.cp[to]] + m.co[to]) % 3;
  }
  return [ncp, nco];
}
function applyFaceEdges(ep, eo, face) {
  const m = BASIC[face];
  const nep = new Array(12);
  const neo = new Array(12);
  for (let to = 0; to < 12; to++) {
    nep[to] = ep[m.ep[to]];
    neo[to] = (eo[m.ep[to]] + m.eo[to]) % 2;
  }
  return [nep, neo];
}

function buildMoveTable(size, decode, encode, apply) {
  const table = new Int32Array(size * 18);
  for (let i = 0; i < size; i++) {
    let state = decode(i);
    for (let face = 0; face < 6; face++) {
      for (let k = 0; k < 3; k++) {
        state = apply(state, face);
        table[i * 18 + face * 3 + k] = encode(state);
      }
      state = apply(state, face);
    }
  }
  return table;
}

// Slice positions only (495 values): the set of slice-edge positions after a move.
function buildSliceMoveTable() {
  const table = new Int32Array(N_SLICE * 18);
  for (let i = 0; i < N_SLICE; i++) {
    let set = new Set(sliceCombUnrank(i));
    for (let face = 0; face < 6; face++) {
      const m = BASIC[face];
      for (let k = 0; k < 3; k++) {
        const next = new Set();
        for (let to = 0; to < 12; to++) if (set.has(m.ep[to])) next.add(to);
        set = next;
        table[i * 18 + face * 3 + k] = sliceComb([...set].sort((a, b) => a - b));
      }
      const next = new Set();
      for (let to = 0; to < 12; to++) if (set.has(m.ep[to])) next.add(to);
      set = next;
    }
  }
  return table;
}

export const T = {};
export function initTables() {
  if (T.ready) return T;
  T.twist = buildMoveTable(N_TWIST, twistDecode, twistEncode, (co, face) => applyFaceCorners(new Array(8).fill(0).map((_, i) => i), co, face)[1]);
  T.flip = buildMoveTable(N_FLIP, flipDecode, flipEncode, (eo, face) => applyFaceEdges(new Array(12).fill(0).map((_, i) => i), eo, face)[1]);
  T.frtobr = buildMoveTable(N_FRTOBR, frtobrDecode, frtobrEncode, (ep, face) => applyFaceEdges(ep, new Array(12).fill(0), face)[0]);
  T.corner6 = buildMoveTable(N_CORNER6, corner6Decode, corner6Encode, (cp, face) => applyFaceCorners(cp, new Array(8).fill(0), face)[0]);
  T.edge3a = buildMoveTable(N_EDGE3, (v) => edge3Decode(v, 0), (ep) => edge3Encode(ep, 0), (ep, face) => applyFaceEdges(ep, new Array(12).fill(0), face)[0]);
  T.edge3b = buildMoveTable(N_EDGE3, (v) => edge3Decode(v, 3), (ep) => edge3Encode(ep, 3), (ep, face) => applyFaceEdges(ep, new Array(12).fill(0), face)[0]);
  T.slice = buildSliceMoveTable();
  // edge6 (URtoDF) under phase-2 moves only: U, U2, U', R2, F2, D, D2, D', L2, B2.
  // Each row starts from the decoded state; a move is its face turn applied
  // one to three times. H-moves keep edges 0..5 among the UD positions.
  T.edge6 = new Int32Array(N_EDGE6 * 10);
  const ZERO_EO = new Array(12).fill(0);
  for (let i = 0; i < N_EDGE6; i++) {
    const pos = combUnrank((i / 720) | 0, 6, 8);
    const order = permUnrank(i % 720, [0, 1, 2, 3, 4, 5]);
    const base = new Array(12).fill(-1);
    for (let k = 0; k < 6; k++) base[pos[k]] = order[k];
    for (let h = 0; h < 10; h++) {
      const m = MOVES2[h];
      let cur = base.slice();
      const times = (m % 3) + 1;
      for (let k = 0; k < times; k++) cur = applyFaceEdges(cur, ZERO_EO, (m / 3) | 0)[0];
      T.edge6[i * 10 + h] = edge6Encode(cur);
    }
  }
  // Merge: the two edge3 coordinates of a phase-2 state (each below 336
  // there) combine into the edge6 coordinate, or -1 when they collide.
  T.merge = new Int32Array(N_MERGE * N_MERGE).fill(-1);
  for (let x = 0; x < N_MERGE; x++) {
    for (let y = 0; y < N_MERGE; y++) {
      const a = edge3Decode(x, 0);
      const b = edge3Decode(y, 3);
      const ep = new Array(12).fill(-1);
      let ok = true;
      for (let i = 0; i < 12; i++) {
        if (a[i] !== -1) {
          if (b[i] !== -1) { ok = false; break; }
          ep[i] = a[i];
        } else if (b[i] !== -1) ep[i] = b[i];
      }
      if (ok) T.merge[x * N_MERGE + y] = edge6Encode(ep);
    }
  }
  T.ready = true;
  return T;
}

// ---------------------------------------------------------------- move order
// Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
// The moves allowed after a move of face f: never the same face twice
// running, and opposite faces only in the order U D, R L, F B (UD and DU
// reach the same state, so one order is enough). last = 6 means "no move".
function nextMoves(moves, last) {
  const out = [];
  for (const m of moves) {
    const face = (m / 3) | 0;
    if (last === 6 || (face !== last && face !== last - 3)) out.push(m);
  }
  return out;
}
const NEXT1 = Array.from({ length: 7 }, (_, last) => nextMoves(Array.from({ length: 18 }, (_, m) => m), last));
const NEXT2 = Array.from({ length: 7 }, (_, last) => nextMoves(MOVES2, last));
// Index of a phase-2 move inside MOVES2, or -1.
const MOVES2_INDEX = new Int8Array(18).fill(-1);
MOVES2.forEach((m, h) => { MOVES2_INDEX[m] = h; });

// ---------------------------------------------------------------- pruning tables
// Breadth-first distances, built with a queue: each table is filled once,
// so the build costs size x moves instead of size x depth x moves.
function bfsPruning(size, moves, next) {
  const table = new Int8Array(size).fill(-1);
  table[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i];
    for (let k = 0; k < moves.length; k++) {
      const j = next(i, moves[k]);
      if (table[j] === -1) {
        table[j] = d + 1;
        queue[tail++] = j;
      }
    }
  }
  return table;
}

export function initPruning() {
  if (T.pruning) return;
  const ALL18 = Array.from({ length: 18 }, (_, m) => m);
  // Phase 1: how far the cube is from the subgroup H, by twist+slice and
  // by flip+slice. dist1 is the larger of the two.
  T.sliceTwist = bfsPruning(N_SLICE * N_TWIST, ALL18, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + T.slice[slice * 18 + m];
  });
  T.sliceFlip = bfsPruning(N_SLICE * N_FLIP, ALL18, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + T.slice[slice * 18 + m];
  });
  // Phase 2: how far a subgroup state is from solved, by corners+slice and
  // by UD edges+slice, each with the corner parity. dist2 is the larger.
  // Inside phase 2 the slice edges sit in the slice, so the FRtoBR
  // coordinate is just its order (below 24), which the move table maps
  // within 0..23 for phase-2 moves.
  T.sliceCorner = bfsPruning(24 * N_CORNER6 * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % 24;
    const c = ((i / 48) | 0);
    const h = MOVES2_INDEX[m];
    return (T.corner6[c * 18 + m] * 24 + T.frtobr[slice * 18 + m]) * 2 + (parity ^ (m % 3 === 1 ? 0 : 1));
  });
  T.sliceEdge = bfsPruning(24 * N_EDGE6 * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % 24;
    const e = ((i / 48) | 0);
    const h = MOVES2_INDEX[m];
    return (T.edge6[e * 10 + h] * 24 + T.frtobr[slice * 18 + m]) * 2 + (parity ^ (m % 3 === 1 ? 0 : 1));
  });
  T.pruning = true;
}

const dist1 = (flip, twist, slice) =>
  Math.max(T.sliceFlip[N_SLICE * flip + slice], T.sliceTwist[N_SLICE * twist + slice]);
const dist2 = (edge6, corner6, slicePerm, parity) =>
  Math.max(
    T.sliceEdge[(edge6 * 24 + slicePerm) * 2 + parity],
    T.sliceCorner[(corner6 * 24 + slicePerm) * 2 + parity],
  );

// ---------------------------------------------------------------- the search
// One cube's search. Node budgets are the only limit: the search counts
// every phase-1 and phase-2 recursion, never the clock, so it is fully
// deterministic. `cap` bounds the nodes of this call; the caller keeps
// the best solution found across calls.

function searchCube(start, cap, d1max, targetLen) {
  const { twist: twist0, flip: flip0, frtobr: frtobr0, corner6: corner60, edge3a: edge3a0, edge3b: edge3b0, parity: parity0 } = start;
  const path = new Int8Array(64);
  let best = null;
  let bestLen = targetLen + 1;
  let spent = 0;
  let stop = false;

  function phase2(depth, togo, edge6, corner6, frtobr, parity, last) {
    if (++spent > cap) { stop = true; return false; }
    if (togo === 0) return dist2(edge6, corner6, frtobr, parity) === 0;
    if (dist2(edge6, corner6, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      const h = MOVES2_INDEX[m];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.edge6[edge6 * 10 + h], T.corner6[corner6 * 18 + m], T.frtobr[frtobr * 18 + m], parity ^ (m % 3 === 1 ? 0 : 1), (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let corner6 = corner60;
    let frtobr = frtobr0;
    let parity = parity0;
    let edge3a = edge3a0;
    let edge3b = edge3b0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      corner6 = T.corner6[corner6 * 18 + m];
      frtobr = T.frtobr[frtobr * 18 + m];
      parity ^= (m % 3 === 1 ? 0 : 1);
      edge3a = T.edge3a[edge3a * 18 + m];
      edge3b = T.edge3b[edge3b * 18 + m];
    }
    const edge6 = T.merge[edge3a * N_MERGE + edge3b];
    if (edge6 < 0) return;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(edge6, corner6, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, edge6, corner6, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > cap) { stop = true; return; }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], T.slice[slice * 18 + m], (m / 3) | 0);
      if (stop) return;
    }
  }

  // Phase-1 depths ascending: the first solution found is the shortest
  // phase-1 prefix's, and the search keeps the best total it meets.
  for (let d1 = 0; d1 <= d1max && d1 < bestLen && !stop; d1++) {
    phase1(0, d1, flip0, twist0, (frtobr0 / 24) | 0, 6);
  }
  return { moves: best, nodes: Math.min(spent, cap) };
}

// ---------------------------------------------------------------- driver
// Budgets, in search nodes (calibrated on one CPU: roughly 15-20M nodes
// a second). The whole set must finish inside the 60 s wall, so the run
// is two passes: pass 1 solves every cube once (stage A, capped per
// cube), pass 2 improves the cubes still above 20 moves (stage B) out
// of one shared remainder. The total node count of a run is therefore
// bounded whatever the set draws, and pass 1 always finishes first, so
// every cube has a solution even if pass 2 is cut short.
const CAP_STAGE_A = 40_000_000; // one full search, phase-1 depth at most 12
const CAP_STAGE_B = 120_000_000; // phase-1 depth 13 only, per cube
const CAP_TOTAL = 400_000_000; // all search nodes of one run, both passes
const D1MAX_A = 12;
let totalNodes = 0;

/** Stage A: a single search over phase-1 depths 0..12, keeping the best
 * total it meets (at most 22 moves). This finds 18-20 move solutions
 * for most cubes of this competition's shape. */
export function solveStageA(cube) {
  initTables();
  initPruning();
  const r = searchCube(coordsOf(cube), CAP_STAGE_A, D1MAX_A, 22);
  totalNodes += r.nodes;
  return r;
}

/** Stage B: one more look at phase-1 depth 13 only, stopping at the
 * first solution of at most 20 moves. Depth 13 is where the 20-move
 * solutions of cubes still above 20 live; enumerating it is costly. */
export function solveStageB(cube, cap) {
  initTables();
  initPruning();
  const r = searchCubeDepth(coordsOf(cube), cap, 13, 20);
  totalNodes += r.nodes;
  return r;
}

/** Solves one cube: stage A, then stage B when it is still above 20
 * moves and the run's budget has room. Used by the tests; main() runs
 * the two passes over the whole set instead. */
export function solveCube(cube) {
  const a = solveStageA(cube);
  let best = a.moves;
  let bestLen = best ? best.length : 99;
  let nodes = a.nodes;
  if (bestLen > 20) {
    const room = CAP_TOTAL - totalNodes;
    if (room >= 20_000_000) {
      const b = solveStageB(cube, Math.min(CAP_STAGE_B, room));
      if (b.moves && b.moves.length < bestLen) { best = b.moves; bestLen = b.moves.length; }
      nodes += b.nodes;
    }
  }
  return { moves: best, nodes };
}

// Phase-1 at exactly one depth, stopping at the first solution of at most
// targetLen moves. Used for stage B (depth 13).
function searchCubeDepth(start, cap, d1, targetLen) {
  const { twist: twist0, flip: flip0, frtobr: frtobr0, corner6: corner60, edge3a: edge3a0, edge3b: edge3b0, parity: parity0 } = start;
  const path = new Int8Array(64);
  let best = null;
  let spent = 0;
  let stop = false;

  function phase2(depth, togo, edge6, corner6, frtobr, parity, last) {
    if (++spent > cap) { stop = true; return false; }
    if (togo === 0) return dist2(edge6, corner6, frtobr, parity) === 0;
    if (dist2(edge6, corner6, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      const h = MOVES2_INDEX[m];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.edge6[edge6 * 10 + h], T.corner6[corner6 * 18 + m], T.frtobr[frtobr * 18 + m], parity ^ (m % 3 === 1 ? 0 : 1), (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let corner6 = corner60;
    let frtobr = frtobr0;
    let parity = parity0;
    let edge3a = edge3a0;
    let edge3b = edge3b0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      corner6 = T.corner6[corner6 * 18 + m];
      frtobr = T.frtobr[frtobr * 18 + m];
      parity ^= (m % 3 === 1 ? 0 : 1);
      edge3a = T.edge3a[edge3a * 18 + m];
      edge3b = T.edge3b[edge3b * 18 + m];
    }
    const edge6 = T.merge[edge3a * N_MERGE + edge3b];
    if (edge6 < 0) return;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(edge6, corner6, frtobr, parity);
    for (let d2 = d2min; d1 + d2 <= targetLen; d2++) {
      if (phase2(d1, d2, edge6, corner6, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > cap) { stop = true; return; }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], T.slice[slice * 18 + m], (m / 3) | 0);
      if (stop) return;
    }
  }

  phase1(0, d1, flip0, twist0, (frtobr0 / 24) | 0, 6);
  return { moves: best, nodes: Math.min(spent, cap) };
}

// ---------------------------------------------------------------- main
function main() {
  initTables();
  initPruning();
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(I).sort();
  const cubes = new Map();
  const best = new Map();
  for (const id of ids) {
    const cube = cubeFromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    if (cube !== null) cubes.set(id, cube);
  }
  // Pass 1: every cube gets a stage-A solution.
  for (const id of ids) {
    const cube = cubes.get(id);
    if (cube !== undefined) best.set(id, solveStageA(cube).moves);
  }
  // Pass 2: cubes still above 20 moves share the remaining node budget.
  for (const id of ids) {
    const cube = cubes.get(id);
    const cur = best.get(id);
    if (cube === undefined || cur === null || cur === undefined || cur.length <= 20) continue;
    const room = CAP_TOTAL - totalNodes;
    if (room < 20_000_000) break;
    const r = solveStageB(cube, Math.min(CAP_STAGE_B, room));
    if (r.moves !== null && r.moves.length < cur.length) best.set(id, r.moves);
  }
  for (const id of ids) {
    const cube = cubes.get(id);
    const moves = best.get(id);
    let text = '\n';
    if (cube !== undefined && moves !== null && moves !== undefined) {
      // Safety net: replay the solution before writing it; a solution
      // that does not solve the cube is never written.
      const check = { cp: cube.cp.slice(), co: cube.co.slice(), ep: cube.ep.slice(), eo: cube.eo.slice() };
      for (const m of moves) applyMove(check, m);
      if (isSolved(check)) text = moves.map(moveName).join(' ') + '\n';
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), text);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
