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
      @for (p of marks(); track $index) {
        <div class="col">
          <div class="plot">
            <span class="stem" [class.stem-now]="p.kind === 'now'" [style.height.%]="p.height">
              @if (p.kind === 'now') {
                <span class="tip" [class.tip-start]="$first && !$last" [class.tip-end]="$last && !$first">{{ p.display }}</span>
              } @else {
                <span class="dot" [class.dot-past]="p.kind === 'past'" [class.dot-future]="p.kind === 'future'"></span>
              }
            </span>
          </div>
          <span class="tick" [class.tick-now]="p.kind === 'now'">{{ p.label }}</span>
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; direction: ltr; }
    .chart { display: flex; height: 100%; align-items: stretch; }
    .col { display: flex; flex: 1 1 0; min-width: 0; flex-direction: column; align-items: center; }
    /* The top margin leaves room for the current value's tooltip above the tallest stem. */
    .plot { position: relative; flex: 1 1 auto; width: 100%; min-height: 0; margin-top: 1.75rem; margin-bottom: .375rem; }
    .stem { position: absolute; bottom: 0; left: 50%; width: 1px; transform: translateX(-50%); background: rgb(var(--ink-900) / .16); }
    .stem-now { width: 1.5px; background: var(--surface-inverse); }
    .dot { position: absolute; top: 0; left: 50%; width: .5625rem; height: .5625rem; border-radius: var(--radius-full); transform: translate(-50%, -50%); }
    .dot-past { background: rgb(var(--petrol-400)); box-shadow: 0 0 0 2px var(--card); }
    .dot-future { background: var(--card); border: 1.4px solid rgb(var(--petrol-400)); }
    .tip {
      position: absolute; top: -.25rem; left: 50%; transform: translate(-50%, -100%);
      padding: .1875rem .5rem; border-radius: var(--radius-full); background: var(--surface-inverse); color: var(--text-inverse);
      font-size: var(--text-3xs); font-weight: 600; line-height: 1.2; white-space: nowrap; font-variant-numeric: tabular-nums;
    }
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
}
