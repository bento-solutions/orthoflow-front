import { Component, computed, input } from '@angular/core';

export interface PieSlice {
  label: string;
  /** 0 to 100. */
  value: number;
}

const C = 100;
const R = 92;
/** The palette's own colours, in order; a sixth slice starts again. */
const TONES = ['periwinkle', 'butter', 'steel', 'ember', 'ink'] as const;

/**
 * A pie of rates: one slice per figure, every slice the same angle, each filled out from the
 * centre as far as its percentage (by area, so 50% covers half the slice). The rates are separate
 * figures that do not add up to a whole, so the angle is shared and only the fill says how much.
 * The pale part of a slice is what is left to reach 100%. A legend under it gives each value.
 */
@Component({
  selector: 'app-pie-chart',
  standalone: true,
  template: `
    <figure class="pie" [class.compact]="compact()" role="img" [attr.aria-label]="summary()">
      <svg viewBox="0 0 200 200" class="pie-svg" aria-hidden="true">
        @for (s of slices(); track $index) {
          <path [attr.d]="s.track" class="track" />
          <path [attr.d]="s.fill" [attr.data-tone]="s.tone" class="fill" />
        }
      </svg>
      <ul class="legend">
        @for (s of slices(); track $index) {
          <li>
            <span class="dot" [attr.data-tone]="s.tone"></span>
            <span class="name">{{ s.label }}</span>
            <span class="value">{{ s.value }}%</span>
          </li>
        }
      </ul>
    </figure>
  `,
  styles: [`
    :host { display: block; }
    .pie { display: flex; flex-direction: column; align-items: center; gap: 1rem; margin: 0; }
    .pie-svg { width: 100%; max-width: 13rem; aspect-ratio: 1; overflow: visible; }
    /* For a card that must stay as short as its neighbours: the legend in two columns under the pie,
       and the pie as large as the height left over, never more, so the card never scrolls. */
    :host(.fill) { height: 100%; }
    .pie.compact { gap: .75rem; height: 100%; }
    .pie.compact .pie-svg { flex: 1 1 0; min-height: 0; width: auto; max-width: 100%; max-height: 10.5rem; }
    .pie.compact .legend { flex: none; }
    .pie.compact .legend { grid-template-columns: 1fr 1fr; gap: .375rem 1rem; }
    .track { fill: rgb(var(--ink-900) / .06); stroke: var(--card); stroke-width: 2; stroke-linejoin: round; }
    .fill { stroke: var(--card); stroke-width: 2; stroke-linejoin: round; }
    [data-tone='periwinkle'] { fill: rgb(var(--periwinkle)); background: rgb(var(--periwinkle)); }
    [data-tone='butter'] { fill: rgb(var(--butter)); background: rgb(var(--butter)); }
    [data-tone='steel'] { fill: rgb(var(--steel)); background: rgb(var(--steel)); }
    [data-tone='ember'] { fill: rgb(var(--ember)); background: rgb(var(--ember)); }
    [data-tone='ink'] { fill: rgb(var(--ink-900)); background: rgb(var(--ink-900)); }
    .legend { display: grid; width: 100%; gap: .375rem; margin: 0; padding: 0; list-style: none; }
    .legend li { display: flex; align-items: center; gap: .5rem; min-width: 0; font-size: var(--text-sm); }
    .dot { flex: none; width: .625rem; height: .625rem; border-radius: var(--radius-full); }
    .name { flex: 1 1 auto; min-width: 0; overflow: hidden; color: rgb(var(--ink-900) / .7); text-overflow: ellipsis; white-space: nowrap; }
    .value { flex: none; font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums; }
  `],
})
export class PieChartComponent {
  readonly values = input.required<PieSlice[]>();
  readonly label = input('');
  /** The legend in two columns, so the pie keeps its size in a shorter card. */
  readonly compact = input(false);

  protected readonly slices = computed(() => {
    const all = this.values();
    const step = (Math.PI * 2) / Math.max(1, all.length);
    return all.map((s, i) => {
      const value = Math.max(0, Math.min(100, Math.round(s.value)));
      // Starts at twelve o'clock and goes clockwise.
      const from = -Math.PI / 2 + i * step;
      const to = from + step;
      return {
        label: s.label,
        value,
        tone: TONES[i % TONES.length],
        track: sector(from, to, R),
        fill: value > 0 ? sector(from, to, R * Math.sqrt(value / 100)) : '',
      };
    });
  });

  protected readonly summary = computed(() => {
    const parts = this.slices().map(s => `${s.label} ${s.value}%`).join(', ');
    return this.label() ? `${this.label()}: ${parts}` : parts;
  });
}

/** The path of a slice of the circle from angle `a` to angle `b` (radians), `r` long. */
function sector(a: number, b: number, r: number): string {
  if (b - a >= Math.PI * 2 - 1e-6) return `M ${C - r} ${C} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0 Z`;
  const p = (t: number) => `${(C + r * Math.cos(t)).toFixed(2)} ${(C + r * Math.sin(t)).toFixed(2)}`;
  return `M ${C} ${C} L ${p(a)} A ${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${p(b)} Z`;
}
