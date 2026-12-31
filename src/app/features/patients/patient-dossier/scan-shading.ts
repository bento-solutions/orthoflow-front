/**
 * Colours for a scan that carries none of its own (STL stores the shape only): crowns in enamel,
 * gums in pink, estimated from the shape. It is an approximation drawn to make the model readable,
 * not the patient's real colours; a PLY exported with colour shows those. It runs on every STL, with
 * nothing set per scan: lengths are in millimetres (what dental scanners write), scaled by the
 * arch's size in case a file uses other units.
 *
 * <p>How the teeth are found, with nothing but positions:
 * <ol>
 *   <li>An arch is a flat horseshoe, so the axis along which it varies least is the one from the
 *       gums to the biting surfaces (the occlusal axis). An intraoral scan is an open surface, and
 *       its triangles' area vectors, summed, point towards the crowns; a closed cast's flat base
 *       faces away from them.</li>
 *   <li>A crown reaches up to the biting level; the gum lies a crown's height or more below the
 *       teeth beside it. So each point is judged by its depth below the highest point of the arch
 *       around it, not by one height for the whole arch: a flat cut coloured the gum around the
 *       teeth white wherever it stood high. What never reaches the biting level (the palate, the
 *       cut edge of the scan) is gum.</li>
 *   <li>The gum behind the teeth can stand nearly as high as the crowns. The gum line is a crease,
 *       a fold inwards, so the gum is spread from where it is certain over the smooth surface and
 *       stops at that crease; the top of each crown is never reached.</li>
 *   <li>Seen down the axis, a crown never reaches far beyond its biting surface, so gum that stands
 *       high but away from it (behind the last molars, along the palate) is gum. A biting surface
 *       is the top around it and close to the top farther around too: the gum just behind the
 *       front teeth can be the highest point near it, never near the incisors' edges.</li>
 *   <li>Patches smaller than a tooth (a speck of white on the gum, a pink fissure on a crown) take
 *       the colour around them, and the edge is softened so that it reads as shading.</li>
 * </ol>
 */

/** Width of a typical dental arch, in mm: lengths below are for an arch this size. */
const ARCH_MM = 70;
/** How far around a point (seen down the axis) its arch's top is looked for, in mm. */
const TOP_RADIUS_MM = 5;
/** Deeper than this below the arch's top around it, a point is gum, in mm (softened by BAND_MM). */
const CROWN_MM = 9;
const BAND_MM = 1;
/** A biting surface is within this of the top around it, in mm. */
const TIP_MM = 1.5;
/**
 * And within this of the top farther around, in mm: the gum just behind the front teeth (the
 * papilla) can be the highest point near it, but the incisors' edges a few millimetres in front
 * stand well above it.
 */
const WIDE_MM = 10;
const WIDE_TIP_MM = 3;
/** Farther than this across the plane from a biting surface, a point is gum, in mm. */
const AWAY_MM = 3;
/** The same on the outer side: front teeth lean forward, so their outer faces reach farther, in mm. */
const AWAY_OUT_MM = 6;
/** Within this of the top, a point is tooth whatever the gum's spreading does, in mm. */
const KEEP_MM = 7;
/** Creases deeper than this (the folds of the palate) do not stop the gum spreading, in mm. */
const BARRIER_MM = 8;
/** A point whose surroundings stay this share of the arch's height below its top is gum. */
const LEVEL_SHARE = 0.4;
/** A patch of one colour smaller than this share of the scan's corners takes the colour around it. */
const ISLAND_SHARE = 0.004;
/** Share of corners, the most concave, taken as creases. */
const CREASE_SHARE = 0.16;

/** Enamel and gingiva, as sRGB hex; converted to linear for the renderer. */
export const ENAMEL = 0xf1eadb;
export const GUM = 0xd98a8f;

export type Vec3 = [number, number, number];

/**
 * One RGB triple per vertex (linear colour space, as three.js reads vertex colours).
 * `index` is the triangle list when the geometry is indexed, otherwise null (consecutive triplets).
 */
export function toothGumColors(positions: ArrayLike<number>, index: ArrayLike<number> | null): Float32Array {
  const count = Math.floor(positions.length / 3);
  const colors = new Float32Array(count * 3);
  if (count === 0) return colors;

  const tooth = toothShare(positions, index, count);
  const enamel = linear(ENAMEL);
  const gum = linear(GUM);
  for (let i = 0; i < count; i++) {
    const t = smoothstep(0.15, 0.85, tooth[i]);
    for (let c = 0; c < 3; c++) colors[i * 3 + c] = gum[c] + (enamel[c] - gum[c]) * t;
  }
  return colors;
}

/** For each vertex, how much it is tooth: 1 on a crown, 0 on the gum, in between along the line. */
export function toothShare(positions: ArrayLike<number>, index: ArrayLike<number> | null, count: number): Float32Array {
  const mesh = weld(positions, index, count);
  const { points, triangles } = mesh;
  const n = points.length / 3;

  // Heights along the occlusal axis, crowns up.
  const centre = centroid(points, n);
  const axis = occlusalAxis(points, n, centre);
  const sign = crownSide(points, triangles, n, axis);
  const height = new Float32Array(n);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) {
    const h = sign * ((points[i * 3] - centre[0]) * axis[0] + (points[i * 3 + 1] - centre[1]) * axis[1] + (points[i * 3 + 2] - centre[2]) * axis[2]);
    height[i] = h;
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  const span = hi - lo || 1;

  const { normals, outward } = vertexNormals(points, triangles, n, axis, sign);
  const { start, neighbours } = adjacency(triangles, n);

  // Concavity: how far the neighbours sit above the corner's tangent plane, per unit of distance.
  // A fold inwards (the gum line, the gap between teeth) is strongly positive.
  let concavity: Float32Array = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0, k = 0;
    for (let e = start[i]; e < start[i + 1]; e++) {
      const j = neighbours[e];
      const dx = points[j * 3] - points[i * 3], dy = points[j * 3 + 1] - points[i * 3 + 1], dz = points[j * 3 + 2] - points[i * 3 + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 === 0) continue;
      sum += outward * (normals[i * 3] * dx + normals[i * 3 + 1] * dy + normals[i * 3 + 2] * dz) / Math.sqrt(d2);
      k++;
    }
    concavity[i] = k ? sum / k : 0;
  }
  // Scanner noise makes single corners look folded; two rounds of averaging keep the real creases.
  for (let round = 0; round < 2; round++) concavity = average(concavity, start, neighbours);

  const crease = new Uint8Array(n);
  const limit = quantile(concavity, 1 - CREASE_SHARE);
  for (let i = 0; i < n; i++) if (concavity[i] > 0 && concavity[i] >= limit) crease[i] = 1;
  // A crease is a line a corner or two wide, with gaps; widening it twice closes them.
  for (let round = 0; round < 2; round++) {
    const grown = crease.slice();
    for (let i = 0; i < n; i++) if (crease[i]) for (let e = start[i]; e < start[i + 1]; e++) grown[neighbours[e]] = 1;
    crease.set(grown);
  }

  // Depth below the arch's top around each point, and whether that top is at the biting level.
  const mm = archSize(points, n, axis) / ARCH_MM;
  const level = hi - LEVEL_SHARE * span;
  const { depth, away } = depthBelowTop(points, n, axis, height, TOP_RADIUS_MM * mm, 0.6 * mm, level, TIP_MM * mm, WIDE_MM * mm, WIDE_TIP_MM * mm);
  // Whether a corner faces the inside of the arch (the palate or the tongue). Front teeth lean
  // forward, so their outer faces reach well beyond the biting edge seen down the axis; the outer
  // side is held to a looser distance rule than the inner one.
  const inward = (i: number): boolean => {
    let dx = centre[0] - points[i * 3], dy = centre[1] - points[i * 3 + 1], dz = centre[2] - points[i * 3 + 2];
    const along = dx * axis[0] + dy * axis[1] + dz * axis[2];
    dx -= along * axis[0]; dy -= along * axis[1]; dz -= along * axis[2];
    const nx = outward * normals[i * 3], ny = outward * normals[i * 3 + 1], nz = outward * normals[i * 3 + 2];
    return nx * dx + ny * dy + nz * dz > 0;
  };
  let label: Float32Array = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const reach = depth[i] + height[i];
    label[i] = (1 - smoothstep((CROWN_MM - BAND_MM) * mm, (CROWN_MM + BAND_MM) * mm, depth[i]))
      * smoothstep(level - 0.05 * span, level + 0.05 * span, reach)
      // Seen down the axis, a crown never reaches far beyond its biting surface; gum that stands
      // high (behind the incisors, behind the last molars) does.
      * (1 - smoothstep(((inward(i) ? AWAY_MM : AWAY_OUT_MM) - BAND_MM) * mm, ((inward(i) ? AWAY_MM : AWAY_OUT_MM) + BAND_MM) * mm, away[i]));
  }

  // Spread the gum from where it is certain, over the smooth surface, up to the gum line.
  const keep = KEEP_MM * mm, barrier = BARRIER_MM * mm;
  const gum = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0, tail = 0;
  for (let i = 0; i < n; i++) if (label[i] < 0.5) { gum[i] = 1; queue[tail++] = i; }
  while (head < tail) {
    const i = queue[head++];
    for (let e = start[i]; e < start[i + 1]; e++) {
      const j = neighbours[e];
      if (gum[j] || depth[j] < keep) continue;
      gum[j] = 1;
      if (!crease[j] || depth[j] > barrier) queue[tail++] = j; // a crease turns pink but is not crossed
    }
  }
  for (let i = 0; i < n; i++) if (gum[i]) label[i] = 0;

  // Small patches are noise: a speck of white on the gum, a pink fissure on a crown. Each patch of
  // one colour smaller than ISLAND_SHARE of the scan takes the colour around it.
  const solid = new Uint8Array(n);
  for (let i = 0; i < n; i++) solid[i] = label[i] >= 0.5 ? 1 : 0;
  for (let pass = 0; pass < 2; pass++) removeIslands(solid, start, neighbours, Math.max(50, Math.floor(ISLAND_SHARE * n)));
  for (let i = 0; i < n; i++) label[i] = solid[i];

  // Soften the line over a few rings of corners.
  for (let round = 0; round < 3; round++) label = average(label, start, neighbours);

  // Back to the caller's vertices.
  const out = new Float32Array(count);
  for (let v = 0; v < count; v++) out[v] = label[mesh.vertexOf[v]];
  return out;
}

/**
 * The surface with its shared corners joined: an unindexed STL repeats each corner for every
 * triangle that uses it, and growing over the surface needs to know which triangles touch.
 */
function weld(p: ArrayLike<number>, index: ArrayLike<number> | null, count: number):
    { points: Float32Array; triangles: Uint32Array; vertexOf: Uint32Array } {
  // Snap to a grid far finer than any triangle, so repeated corners land on the same key.
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const size = Math.max(maxX - minX, maxY - minY, maxZ - minZ) || 1;
  const q = 1e6 / size;
  const ids = new Map<string, number>();
  const vertexOf = new Uint32Array(count);
  const kept: number[] = [];
  for (let i = 0; i < count; i++) {
    const key = Math.round((p[i * 3] - minX) * q) + ',' + Math.round((p[i * 3 + 1] - minY) * q) + ',' + Math.round((p[i * 3 + 2] - minZ) * q);
    let id = ids.get(key);
    if (id === undefined) {
      id = kept.length / 3;
      ids.set(key, id);
      kept.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
    }
    vertexOf[i] = id;
  }
  const corners = index ? index.length - (index.length % 3) : count - (count % 3);
  const triangles = new Uint32Array(corners);
  for (let c = 0; c < corners; c++) triangles[c] = vertexOf[index ? index[c] : c];
  return { points: Float32Array.from(kept), triangles, vertexOf };
}

/**
 * Area-weighted vertex normals, and which way is out: +1 when the normals point away from the
 * surface's inside (towards the crowns, for an open scan), -1 when the scan is wound the other way.
 */
function vertexNormals(p: Float32Array, tris: Uint32Array, n: number, axis: Vec3, sign: number):
    { normals: Float32Array; outward: number } {
  const normals = new Float32Array(n * 3);
  let along = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
    const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    along += nx * axis[0] + ny * axis[1] + nz * axis[2];
    for (const v of [a, b, c]) { normals[v * 3] += nx; normals[v * 3 + 1] += ny; normals[v * 3 + 2] += nz; }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]) || 1;
    normals[i * 3] /= l; normals[i * 3 + 1] /= l; normals[i * 3 + 2] /= l;
  }
  // An open scan's normals, summed, lean towards the crowns when they point out of the surface.
  // A closed cast sums to nothing; STL's convention is outward normals, which it then keeps.
  const outward = Math.abs(along) < 1e-12 ? 1 : (along * sign > 0 ? 1 : -1);
  return { normals, outward };
}

/** The arch's width across the occlusal plane, in the file's units. */
function archSize(p: Float32Array, n: number, axis: Vec3): number {
  const [e1, e2] = planeAxes(axis);
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    const a = x * e1[0] + y * e1[1] + z * e1[2], b = x * e2[0] + y * e2[1] + z * e2[2];
    if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b;
  }
  return Math.max(a1 - a0, b1 - b0) || 1;
}

/** Two directions across the occlusal plane, square to the axis and to each other. */
function planeAxes(axis: Vec3): [Vec3, Vec3] {
  const helper: Vec3 = Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const e1 = normalise([axis[1] * helper[2] - axis[2] * helper[1], axis[2] * helper[0] - axis[0] * helper[2], axis[0] * helper[1] - axis[1] * helper[0]]);
  const e2: Vec3 = [axis[1] * e1[2] - axis[2] * e1[1], axis[2] * e1[0] - axis[0] * e1[2], axis[0] * e1[1] - axis[1] * e1[0]];
  return [e1, e2];
}

/**
 * For each corner, how far below the highest point of the arch within `radius` of it (seen down the
 * axis) it lies. Worked on a grid of `cell`-sized squares across the occlusal plane.
 */
function depthBelowTop(p: Float32Array, n: number, axis: Vec3, height: Float32Array, radius: number, cell: number, level: number, tipDepth: number, wideRadius: number, wideDepth: number):
    { depth: Float32Array; away: Float32Array } {
  const [e1, e2] = planeAxes(axis);
  const gx = new Int32Array(n), gy = new Int32Array(n);
  let minA = Infinity, minB = Infinity, maxA = -Infinity, maxB = -Infinity;
  const ua = new Float32Array(n), ub = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    ua[i] = x * e1[0] + y * e1[1] + z * e1[2]; ub[i] = x * e2[0] + y * e2[1] + z * e2[2];
    if (ua[i] < minA) minA = ua[i]; if (ua[i] > maxA) maxA = ua[i];
    if (ub[i] < minB) minB = ub[i]; if (ub[i] > maxB) maxB = ub[i];
  }
  const w = Math.floor((maxA - minA) / cell) + 1, h = Math.floor((maxB - minB) / cell) + 1;
  const top = new Float32Array(w * h).fill(-Infinity);
  for (let i = 0; i < n; i++) {
    gx[i] = Math.floor((ua[i] - minA) / cell); gy[i] = Math.floor((ub[i] - minB) / cell);
    const c = gy[i] * w + gx[i];
    if (height[i] > top[c]) top[c] = height[i];
  }
  const reach = discMax(top, w, h, Math.max(1, Math.round(radius / cell)));
  const wide = discMax(top, w, h, Math.max(1, Math.round(wideRadius / cell)));
  const depth = new Float32Array(n);
  for (let i = 0; i < n; i++) depth[i] = reach[gy[i] * w + gx[i]] - height[i];

  // How far, across the plane, each square is from the biting surfaces: squares whose own top is
  // the top around them, at the biting level. Chamfer distance, in the same units as `cell`.
  const away = new Float32Array(w * h).fill(Infinity);
  for (let c = 0; c < w * h; c++) if (top[c] > -Infinity && top[c] >= level && top[c] >= reach[c] - tipDepth && top[c] >= wide[c] - wideDepth) away[c] = 0;
  const d1 = cell, d2 = cell * Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = y * w + x;
    let v = away[c];
    if (x > 0) v = Math.min(v, away[c - 1] + d1);
    if (y > 0) {
      v = Math.min(v, away[c - w] + d1);
      if (x > 0) v = Math.min(v, away[c - w - 1] + d2);
      if (x < w - 1) v = Math.min(v, away[c - w + 1] + d2);
    }
    away[c] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const c = y * w + x;
    let v = away[c];
    if (x < w - 1) v = Math.min(v, away[c + 1] + d1);
    if (y < h - 1) {
      v = Math.min(v, away[c + w] + d1);
      if (x < w - 1) v = Math.min(v, away[c + w + 1] + d2);
      if (x > 0) v = Math.min(v, away[c + w - 1] + d2);
    }
    away[c] = v;
  }
  const awayOf = new Float32Array(n);
  for (let i = 0; i < n; i++) awayOf[i] = away[gy[i] * w + gx[i]];
  return { depth, away: awayOf };
}

/** Highest value within `r` squares of each square: a disc-shaped maximum filter, as rows of spans. */
function discMax(top: Float32Array, w: number, h: number, r: number): Float32Array {
  const spans: number[] = [];
  for (let dy = -r; dy <= r; dy++) spans.push(Math.floor(Math.sqrt(r * r - dy * dy)));
  // Row maxima over each span width first, then combine rows.
  const rowMax = new Map<number, Float32Array>();
  for (const half of new Set(spans)) {
    const m = new Float32Array(w * h).fill(-Infinity);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let best = -Infinity;
      for (let k = Math.max(0, x - half); k <= Math.min(w - 1, x + half); k++) if (top[y * w + k] > best) best = top[y * w + k];
      m[y * w + x] = best;
    }
    rowMax.set(half, m);
  }
  const out = new Float32Array(w * h).fill(-Infinity);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let best = -Infinity;
    for (let dy = -r; dy <= r; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= h) continue;
      const v = rowMax.get(spans[dy + r])![yy * w + x];
      if (v > best) best = v;
    }
    out[y * w + x] = best;
  }
  return out;
}

/** Each vertex's neighbours along the triangles' edges, packed: neighbours[start[i]..start[i+1]). */
function adjacency(tris: Uint32Array, n: number): { start: Uint32Array; neighbours: Uint32Array } {
  const degree = new Uint32Array(n + 1);
  for (let t = 0; t < tris.length; t += 3) {
    for (let k = 0; k < 3; k++) { degree[tris[t + k]] += 2; }
  }
  const start = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) start[i + 1] = start[i] + degree[i];
  const fill = start.slice(0, n);
  const neighbours = new Uint32Array(start[n]);
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    neighbours[fill[a]++] = b; neighbours[fill[a]++] = c;
    neighbours[fill[b]++] = c; neighbours[fill[b]++] = a;
    neighbours[fill[c]++] = a; neighbours[fill[c]++] = b;
  }
  return { start, neighbours };
}

/** Flips every connected patch of 0s or 1s smaller than `min` corners to the other value. */
function removeIslands(solid: Uint8Array, start: Uint32Array, neighbours: Uint32Array, min: number): void {
  const n = solid.length;
  const seen = new Uint8Array(n);
  const queue = new Int32Array(n);
  for (let s0 = 0; s0 < n; s0++) {
    if (seen[s0]) continue;
    const value = solid[s0];
    let head = 0, tail = 0;
    queue[tail++] = s0;
    seen[s0] = 1;
    while (head < tail) {
      const i = queue[head++];
      for (let e = start[i]; e < start[i + 1]; e++) {
        const j = neighbours[e];
        if (!seen[j] && solid[j] === value) { seen[j] = 1; queue[tail++] = j; }
      }
    }
    if (tail < min) for (let k = 0; k < tail; k++) solid[queue[k]] = 1 - value;
  }
}

/** Each value replaced by the mean of itself and its neighbours. */
function average(values: Float32Array, start: Uint32Array, neighbours: Uint32Array): Float32Array {
  const out = new Float32Array(values.length);
  for (let i = 0; i < values.length; i++) {
    let sum = values[i], k = 1;
    for (let e = start[i]; e < start[i + 1]; e++) { sum += values[neighbours[e]]; k++; }
    out[i] = sum / k;
  }
  return out;
}

/** The value below which a share `q` of the values lie (estimated from a sample on big meshes). */
function quantile(values: Float32Array, q: number): number {
  const step = Math.max(1, Math.floor(values.length / 200_000));
  const sample: number[] = [];
  for (let i = 0; i < values.length; i += step) sample.push(values[i]);
  sample.sort((a, b) => a - b);
  return sample[Math.min(sample.length - 1, Math.max(0, Math.floor(q * sample.length)))];
}

function centroid(p: ArrayLike<number>, count: number): Vec3 {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < count; i++) { x += p[i * 3]; y += p[i * 3 + 1]; z += p[i * 3 + 2]; }
  return [x / count, y / count, z / count];
}

/** The direction in which the points spread least: the smallest principal axis. */
export function occlusalAxis(p: ArrayLike<number>, count: number, c: Vec3): Vec3 {
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const step = Math.max(1, Math.floor(count / 200_000));
  for (let i = 0; i < count; i += step) {
    const d = [p[i * 3] - c[0], p[i * 3 + 1] - c[1], p[i * 3 + 2] - c[2]];
    for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) m[r][k] += d[r] * d[k];
  }
  const { values, vectors } = jacobi(m);
  let best = 0;
  for (let k = 1; k < 3; k++) if (values[k] < values[best]) best = k;
  return normalise([vectors[0][best], vectors[1][best], vectors[2][best]]);
}

/** +1 when the crowns lie towards +axis, -1 when they lie towards -axis. */
export function crownSide(p: ArrayLike<number>, index: ArrayLike<number> | null, count: number, axis: Vec3): 1 | -1 {
  const triangles = index ? Math.floor(index.length / 3) : Math.floor(count / 3);
  let along = 0;     // area vectors summed, projected on the axis
  let total = 0;     // total area, to judge whether that sum is meaningful
  let flatUp = 0;    // area of faces facing +axis squarely
  let flatDown = 0;  // area of faces facing -axis squarely
  for (let t = 0; t < triangles; t++) {
    const a = index ? index[t * 3] : t * 3;
    const b = index ? index[t * 3 + 1] : t * 3 + 1;
    const c = index ? index[t * 3 + 2] : t * 3 + 2;
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
    const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const area = Math.hypot(nx, ny, nz);
    if (area === 0) continue;
    const proj = nx * axis[0] + ny * axis[1] + nz * axis[2];
    along += proj;
    total += area;
    const facing = proj / area;
    if (facing > 0.97) flatUp += area;
    else if (facing < -0.97) flatDown += area;
  }
  // An open scan: the faces lean, on balance, towards the crowns.
  if (total > 0 && Math.abs(along) > 0.02 * total) return along > 0 ? 1 : -1;
  // A closed cast: its base is the big flat face, and it faces away from the crowns.
  return flatDown >= flatUp ? 1 : -1;
}

/** Eigen-decomposition of a symmetric 3×3 matrix (cyclic Jacobi); eigenvectors are the columns. */
function jacobi(input: number[][]): { values: number[]; vectors: number[][] } {
  const a = input.map((row) => [...row]);
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    const off = Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]);
    if (off < 1e-12 * (Math.abs(a[0][0]) + Math.abs(a[1][1]) + Math.abs(a[2][2]) + 1e-30)) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]] as const) {
      if (Math.abs(a[p][q]) < 1e-30) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const cos = 1 / Math.sqrt(t * t + 1);
      const sin = t * cos;
      for (let k = 0; k < 3; k++) {
        const akp = a[k][p], akq = a[k][q];
        a[k][p] = cos * akp - sin * akq;
        a[k][q] = sin * akp + cos * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p][k], aqk = a[q][k];
        a[p][k] = cos * apk - sin * aqk;
        a[q][k] = sin * apk + cos * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k][p], vkq = v[k][q];
        v[k][p] = cos * vkp - sin * vkq;
        v[k][q] = sin * vkp + cos * vkq;
      }
    }
  }
  return { values: [a[0][0], a[1][1], a[2][2]], vectors: v };
}

function normalise(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** sRGB hex to linear RGB, the space three.js reads vertex colours in. */
function linear(hex: number): Vec3 {
  const ch = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return [ch((hex >> 16) & 255), ch((hex >> 8) & 255), ch(hex & 255)];
}
