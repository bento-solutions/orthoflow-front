import { Component, computed, input } from '@angular/core';

export interface RadarAxis {
  label: string;
  /** 0 to 100; null when nothing was measured, which is a dash and not a zero. */
  value: number | null;
  /** 0 to 100; when given, a value under it is drawn in ember and the target outline is dashed. */
  target?: number | null;
}

const R = 60;

/** A radar: the values as a periwinkle shape, the targets as a dashed outline, what is under target in ember. */
@Component({
  selector: 'app-radar-chart',
  standalone: true,
  template: `
    <svg viewBox="0 0 250 210" role="img" [attr.aria-label]="summary()" class="h-full w-full overflow-visible">
      <polygon [attr.points]="outer()" class="grid-outer" stroke-width="1" />
      <polygon [attr.points]="inner()" class="grid-inner" stroke-width="1" />
      @for (s of spokes(); track $index) { <line x1="125" y1="108" [attr.x2]="s[0]" [attr.y2]="s[1]" class="grid-inner" stroke-width="1" /> }
      <polygon [attr.points]="shape()" class="shape" stroke-width="1.2" stroke-linejoin="round" />
      @if (targets(); as t) { <polygon [attr.points]="t" class="target" stroke-width="1" stroke-dasharray="3 3" stroke-linejoin="round" /> }
      @for (a of labels(); track $index) {
        <g>
          @if (a.below) { <circle [attr.cx]="a.vx" [attr.cy]="a.vy" r="2.2" class="risk" /> }
          <text [attr.x]="a.x" [attr.y]="a.y" [attr.text-anchor]="a.anchor" class="axis">{{ a.label }}</text>
          <text [attr.x]="a.x" [attr.y]="a.y + 11" [attr.text-anchor]="a.anchor" class="value" [class.below]="a.below">{{ a.value === null ? '—' : a.value + '%' }}</text>
        </g>
      }
    </svg>
  `,
  styles: [`
    :host { display: block; direction: ltr; }
    .grid-outer { fill: rgb(var(--white) / 0.5); stroke: rgb(var(--ink-900) / 0.15); }
    .grid-inner { fill: none; stroke: rgb(var(--ink-900) / 0.08); }
    .shape { fill: rgb(var(--periwinkle)); stroke: rgb(var(--ink-900)); }
    .target { fill: none; stroke: rgb(var(--ink-900) / 0.6); }
    .risk { fill: rgb(var(--ember)); }
    .axis { fill: var(--text-muted); font-size: 11px; }
    .value { fill: rgb(var(--ink-900)); font-size: 11px; font-weight: 600; }
    .value.below { fill: rgb(var(--ember)); }
  `],
})
export class RadarChartComponent {
  readonly axes = input.required<RadarAxis[]>();

  private angle(i: number): number {
    return -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, this.axes().length);
  }
  private point(i: number, radius: number): [number, number] {
    return [125 + radius * Math.cos(this.angle(i)), 108 + radius * Math.sin(this.angle(i))];
  }
  /** 30% sits at the centre, so the difference between 60 and 95 stays readable. */
  private radius(value: number): number {
    return (R * Math.max(0, Math.min(100, value) - 30)) / 70;
  }
  private polygon(radii: number[]): string {
    return radii.map((r, i) => this.point(i, r).map(c => c.toFixed(1)).join(',')).join(' ');
  }

  protected readonly outer = computed(() => this.polygon(this.axes().map(() => R)));
  protected readonly inner = computed(() => this.polygon(this.axes().map(() => R / 2)));
  protected readonly spokes = computed(() => this.axes().map((_, i) => this.point(i, R)));
  protected readonly shape = computed(() => this.polygon(this.axes().map(a => this.radius(a.value ?? 0))));
  protected readonly targets = computed(() => {
    const axes = this.axes();
    return axes.length && axes.every(a => typeof a.target === 'number') ? this.polygon(axes.map(a => this.radius(a.target as number))) : null;
  });
  protected readonly labels = computed(() => this.axes().map((a, i) => {
    const [vx, vy] = this.point(i, this.radius(a.value));
    const [lx, ly] = this.point(i, R + 12);
    const cos = Math.cos(this.angle(i));
    const sin = Math.sin(this.angle(i));
    return {
      label: a.label, value: Math.round(a.value), vx, vy, x: lx,
      y: sin < -0.5 ? ly - 12 : sin > 0.5 ? ly + 6 : ly - 3,
      anchor: Math.abs(cos) < 0.3 ? 'middle' : cos > 0 ? 'start' : 'end',
      below: typeof a.target === 'number' && a.value < a.target,
    };
  }));
  protected readonly summary = computed(() => this.axes().map(a => `${a.label} ${Math.round(a.value)}%`).join('; '));
}
