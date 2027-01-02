import { Component, computed, input } from '@angular/core';

export interface Rate {
  label: string;
  /** 0 to 100. */
  value: number;
}

/**
 * Rates that do not add up to a whole, one bar each on the same scale of 0 to 100, so they can be
 * compared with one another. They were drawn as a pie, which says "parts of one total" (UX audit).
 */
@Component({
  selector: 'app-rate-bars',
  standalone: true,
  template: `
    <ul class="rates" [attr.aria-label]="label()">
      @for (r of rows(); track $index) {
        <li>
          <span class="name">{{ r.label }}</span>
          <span class="value">{{ r.value }}%</span>
          <span class="track" aria-hidden="true"><span class="fill" [style.width.%]="r.width"></span></span>
        </li>
      }
    </ul>
  `,
  styles: [`
    :host { display: block; }
    .rates { display: grid; gap: .625rem; margin: 0; padding: 0; list-style: none; }
    li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .25rem .5rem; font-size: var(--text-xs); line-height: 1.3; }
    .name { color: rgb(var(--ink-700)); }
    .value { font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums; }
    .track { grid-column: 1 / -1; height: .375rem; border-radius: var(--radius-full); background: rgb(var(--ink-900) / .1); overflow: hidden; }
    .fill { display: block; height: 100%; border-radius: inherit; background: rgb(var(--petrol-500)); }
  `],
})
export class RateBarsComponent {
  readonly values = input.required<Rate[]>();
  readonly label = input('');
  protected readonly rows = computed(() => this.values().map(r => ({ ...r, width: Math.min(100, Math.max(0, r.value)) })));
}
