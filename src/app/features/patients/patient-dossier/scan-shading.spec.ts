import { describe, expect, it } from 'vitest';
import { ENAMEL, GUM, crownSide, occlusalAxis, toothGumColors } from './scan-shading';

/**
 * A lower arch as a scanner leaves it: an open surface, a horseshoe ridge of gum that stands
 * tall, with separate crowns set on top of it and gum showing between them. The crowns rise out
 * of the ridge with a fold at their base (the gum line). Heights run along +Z, crowns up.
 * `kind` tells, for each vertex, what it really is: tooth, gum between teeth, or gum below.
 */
type Kind = 'tooth' | 'edge' | 'between' | 'gum';

function arch(): { positions: number[]; index: number[]; kind: Kind[] } {
  const positions: number[] = [];
  const index: number[] = [];
  const kind: Kind[] = [];
  const around = 360;
  const across = 40;
  const teeth = 14;
  for (let i = 0; i <= around; i++) {
    const u = i / around;                       // 0..1 along the arch
    const a = Math.PI * u;
    const slot = u * teeth;                     // which tooth, and where across it
    const along = (slot - Math.floor(slot)) - 0.5; // -0.5..0.5 inside the slot
    for (let j = 0; j <= across; j++) {
      const s = j / across;                     // 0 cheek .. 1 tongue
      const r = 35 - 10 * s;               // about 70 mm across, as a real arch
      const ridge = Math.sin(Math.PI * s);      // gum: 0 at both edges, 1 on top
      const d = Math.hypot(along / 0.36, (s - 0.5) / 0.22); // < 1 inside a crown's footprint
      const crown = 1 - smooth(0.62, 1, d);     // plateau, steep sides, a fold at the base
      const z = 12 * ridge + 9 * crown;
      positions.push(r * Math.cos(a), r * Math.sin(a), z);
      // The slope of the crown itself (0.55 < d < 1.15) is left out of the count: its line is soft.
      kind.push(d < 0.55 ? 'tooth' : d < 1.15 ? 'edge' : ridge < 0.5 ? 'gum' : 'between');
    }
  }
  const row = across + 1;
  for (let i = 0; i < around; i++) {
    for (let j = 0; j < across; j++) {
      const p = i * row + j, q = p + row;
      index.push(p, q, p + 1, p + 1, q, q + 1); // faces look up and out
    }
  }
  return { positions, index, kind };
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function rotated(positions: number[], ax: number, ay: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = [positions[i], positions[i + 1], positions[i + 2]];
    const y1 = y * Math.cos(ax) - z * Math.sin(ax);
    const z1 = y * Math.sin(ax) + z * Math.cos(ax);
    out.push(x * Math.cos(ay) + z1 * Math.sin(ay), y1, -x * Math.sin(ay) + z1 * Math.cos(ay));
  }
  return out;
}

/** Red minus blue (linear): about 0.17 on enamel, about 0.42 on gum. */
const redOverBlue = (colors: Float32Array, v: number) => colors[v * 3] - colors[v * 3 + 2];
const isEnamel = (colors: Float32Array, v: number) => redOverBlue(colors, v) < 0.22;
const isGum = (colors: Float32Array, v: number) => redOverBlue(colors, v) > 0.37;

/** Share of each kind of vertex coloured right. */
function scores(colors: Float32Array, kind: Kind[]) {
  const right = { tooth: 0, between: 0, gum: 0 }, total = { tooth: 0, between: 0, gum: 0 };
  kind.forEach((k, v) => {
    if (k === 'edge') return;
    total[k]++;
    if (k === 'tooth' ? isEnamel(colors, v) : isGum(colors, v)) right[k]++;
  });
  return { tooth: right.tooth / total.tooth, between: right.between / total.between, gum: right.gum / total.gum };
}

describe('tooth and gum shading for colourless scans', () => {
  it('finds the axis from the gums to the biting edge', () => {
    const { positions } = arch();
    const axis = occlusalAxis(positions, positions.length / 3, [0, 0, 0]);
    expect(Math.abs(axis[2])).toBeGreaterThan(0.9);
  });

  it('puts the crowns on the side away from the open underside', () => {
    const { positions, index } = arch();
    expect(crownSide(positions, index, positions.length / 3, [0, 0, 1])).toBe(1);
    expect(crownSide(positions, index, positions.length / 3, [0, 0, -1])).toBe(-1);
  });

  it('colours each crown to its own gum line, and the tall gum between the teeth pink', () => {
    const { positions, index, kind } = arch();
    const s = scores(toothGumColors(positions, index), kind);
    expect(s.tooth).toBeGreaterThan(0.95);
    expect(s.between).toBeGreaterThan(0.85); // a flat cut at half height colours most of this white
    expect(s.gum).toBeGreaterThan(0.95);
  });

  it('gets it right whichever way the scan was saved', () => {
    const { positions, index, kind } = arch();
    const s = scores(toothGumColors(rotated(positions, 2.4, -0.9), index), kind);
    expect(s.tooth).toBeGreaterThan(0.95);
    expect(s.between).toBeGreaterThan(0.85);
  });

  it('works on unindexed triangles, as a large STL stays', () => {
    const { positions, index, kind } = arch();
    const flat: number[] = [];
    const flatKind: typeof kind = [];
    for (const v of index) { flat.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]); flatKind.push(kind[v]); }
    const s = scores(toothGumColors(flat, null), flatKind);
    expect(s.tooth).toBeGreaterThan(0.95);
    expect(s.between).toBeGreaterThan(0.85);
  });

  it('uses two distinct colours', () => {
    expect(ENAMEL).not.toBe(GUM);
    expect(toothGumColors([], null).length).toBe(0);
  });
});
