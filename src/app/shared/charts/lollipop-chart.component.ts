import { Component, computed, input } from '@angular/core';

export interface LollipopPoint {
  label: string;
  value: number;
  /** The value as it is written in the tooltip (money goes through the money pipe before it gets here). */
  display?: string;
}

/**
 * A lollipop chart: one column per bucket, a thin stem rising from its tick. Buckets already past end
 * in a filled dot, the current one is an ink stem with its value written above it and an ink tick,
 * those still to come end in a hollow circle. Built from boxes rather than an SVG viewBox so it fills
 * whatever height its card gives it without stretching the dots or the text.
 */
@Component({
  selector: 'app-lollipop-chart',
  standalone: true,
  template: `
    <div class="chart" role="img" [attr.aria-label]="label()">
      <div class="plots">
        @if (linked() && marks().length > 1) {
          <svg class="link" [attr.viewBox]="'0 0 ' + marks().length + ' 100'" preserveAspectRatio="none" aria-hidden="true">
            <polyline [attr.points]="linkPoints()" />
          </svg>
        }
        @for (p of marks(); track $index) {
          <div class="col" [attr.title]="p.label + ' · ' + p.display">
            <span class="stem" [class.stem-now]="p.kind === 'now'" [style.height.%]="p.height">
              @if (p.kind === 'now') {
                <span class="tip" [class.tip-start]="$first && !$last" [class.tip-end]="$last && !$first">{{ p.display }}</span>
                @if (linked()) { <span class="dot dot-now"></span> }
              } @else {
                <span class="dot" [class.dot-past]="p.kind === 'past'" [class.dot-future]="p.kind === 'future'"></span>
              }
            </span>
          </div>
        }
      </div>
      <div class="ticks">
        @for (p of marks(); track $index) {
          <span class="tick-cell"><span class="tick" [class.tick-now]="p.kind === 'now'">{{ p.label }}</span></span>
        }
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; direction: ltr; }
    .chart { display: flex; height: 100%; flex-direction: column; }
    /* The top margin leaves room for the current value's tooltip above the tallest stem. */
    .plots { position: relative; display: flex; flex: 1 1 auto; min-height: 0; margin-top: 1.75rem; margin-bottom: .375rem; }
    .col { position: relative; flex: 1 1 0; min-width: 0; }
    .ticks { display: flex; flex: none; }
    .tick-cell { display: grid; flex: 1 1 0; min-width: 0; place-items: center; }
    .link { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
    .link polyline { fill: none; stroke: rgb(var(--petrol-400)); stroke-width: 1.5; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
    .stem { position: absolute; bottom: 0; left: 50%; width: 1px; transform: translateX(-50%); background: rgb(var(--ink-900) / .16); }
    .stem-now { width: 1.5px; background: var(--surface-inverse); }
    .dot { position: absolute; top: 0; left: 50%; width: .5625rem; height: .5625rem; border-radius: var(--radius-full); transform: translate(-50%, -50%); }
    .dot-past { background: rgb(var(--petrol-400)); box-shadow: 0 0 0 2px var(--card); }
    .dot-future { background: var(--card); border: 1.4px solid rgb(var(--petrol-400)); }
    .dot-now { background: var(--surface-inverse); box-shadow: 0 0 0 2px var(--card); }
    .tip {
      position: absolute; top: -.25rem; left: 50%; transform: translate(-50%, -100%);
      padding: .1875rem .5rem; border-radius: var(--radius-full); background: var(--surface-inverse); color: var(--text-inverse);
      font-size: var(--text-3xs); font-weight: 600; line-height: 1.2; white-space: nowrap; font-variant-numeric: tabular-nums;
    }
    .dot-now ~ .tip, .tip:has(~ .dot-now) { top: -.625rem; }
    .tip-start { left: -.25rem; transform: translate(0, -100%); }
    .tip-end { left: auto; right: -.25rem; transform: translate(0, -100%); }
    .tick {
      display: grid; flex: none; place-items: center; width: min(1.75rem, 100%); aspect-ratio: 1; border-radius: var(--radius-full);
      color: rgb(var(--ink-900) / .55); font-size: var(--text-3xs); font-variant-numeric: tabular-nums;
    }
    .tick-now { background: var(--surface-inverse); color: var(--text-inverse); font-weight: 600; }
  `],
})
export class LollipopChartComponent {
  readonly points = input.required<LollipopPoint[]>();
  /** Index of the current bucket; later ones are still to come. */
  readonly current = input(0);
  readonly label = input('');
  /** Draws a line through the head of every stem, so the shape of the series reads at a glance. */
  readonly linked = input(false);

  protected readonly marks = computed(() => {
    const points = this.points();
    const max = Math.max(1, ...points.map(p => p.value));
    // A floor keeps an empty bucket's dot clear of its tick.
    return points.map((p, i) => ({
      ...p,
      height: 14 + (Math.max(0, p.value) / max) * 86,
      display: p.display ?? String(p.value),
      kind: i < this.current() ? 'past' : i === this.current() ? 'now' : 'future',
    }));
  });

  /** One unit per bucket across, a hundred up: the head of each stem, in its column's middle. */
  protected readonly linkPoints = computed(() => this.marks().map((m, i) => `${i + 0.5},${(100 - m.height).toFixed(2)}`).join(' '));
}
