import { Component, computed, input } from '@angular/core';

export interface LollipopPoint {
  label: string;
  value: number;
  /** The value as it is written in the tooltip (money goes through the money pipe before it gets here). */
  display?: string;
}

/**
 * A lollipop chart: buckets already past are filled dots, the current one is an ink stem with its
 * value written above it, those still to come are hollow circles.
 */
@Component({
  selector: 'app-lollipop-chart',
  standalone: true,
  template: `
    <svg viewBox="0 0 320 140" role="img" [attr.aria-label]="label()" class="h-full w-full">
      @for (p of marks(); track $index) {
        <g>
          <line [attr.x1]="p.x" [attr.x2]="p.x" y1="102" [attr.y2]="p.y" [attr.stroke-width]="p.kind === 'now' ? 1.5 : 1.2"
                [class.stem-now]="p.kind === 'now'" [class.stem-past]="p.kind === 'past'" [class.stem-future]="p.kind === 'future'" />
          @if (p.kind !== 'now') {
            <circle [attr.cx]="p.x" [attr.cy]="p.y" r="3.4" stroke-width="1.3" [class.dot-past]="p.kind === 'past'" [class.dot-future]="p.kind === 'future'" />
          } @else {
            <rect [attr.x]="p.tipX - 24" [attr.y]="p.y - 18" width="48" height="16" rx="8" class="tip-bg" />
            <text [attr.x]="p.tipX" [attr.y]="p.y - 7" text-anchor="middle" class="tip">{{ p.display }}</text>
          }
          <circle [attr.cx]="p.x" cy="122" r="10" [class.tip-bg]="p.kind === 'now'" [class.axis-dot]="p.kind !== 'now'" />
          <text [attr.x]="p.x" y="125" text-anchor="middle" class="axis" [class.axis-now]="p.kind === 'now'">{{ p.label }}</text>
        </g>
      }
    </svg>
  `,
  styles: [`
    :host { display: block; direction: ltr; }
    .stem-now { stroke: var(--surface-inverse); }
    .stem-past { stroke: rgb(var(--periwinkle)); }
    .stem-future { stroke: rgb(var(--ink-900) / 0.15); }
    .dot-past { fill: rgb(var(--petrol-400)); }
    .dot-future { fill: var(--card); stroke: rgb(var(--petrol-400)); }
    .tip-bg { fill: var(--surface-inverse); }
    .axis-dot { fill: rgb(var(--white) / 0.7); }
    .tip { fill: var(--text-inverse); font-size: 8.5px; font-weight: 600; }
    .axis { fill: rgb(var(--ink-900) / 0.55); font-size: 8.5px; }
    .axis-now { fill: var(--text-inverse); font-weight: 600; }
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
    const step = points.length > 1 ? (320 - 32) / (points.length - 1) : 0;
    return points.map((p, i) => {
      const x = points.length > 1 ? 16 + i * step : 160;
      return {
        ...p,
        x,
        y: 102 - (p.value / max) * (102 - 24),
        tipX: Math.min(Math.max(x, 26), 320 - 26),
        display: p.display ?? String(p.value),
        kind: i < this.current() ? 'past' : i === this.current() ? 'now' : 'future',
      };
    });
  });
}
