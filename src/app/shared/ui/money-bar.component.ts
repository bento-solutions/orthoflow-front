import { Component, computed, input } from '@angular/core';
import { IconComponent } from './icon.component';

/**
 * Money in three states on one bar, each as wide as its amount: collected (green), still to
 * come (amber), overdue (red, hatched). The amounts arrive formatted; the raw values set the widths.
 */
@Component({
  selector: 'app-money-bar',
  standalone: true,
  imports: [IconComponent],
  template: `
    <div class="bars" role="img" [attr.aria-label]="summary()">
      <div class="bar bar-collected" [style.--amount]="grow(collected())" [style.--share]="share(collected())">
        <span class="dot dot-ink"><app-icon name="check" [size]="13" /></span>
        <span class="truncate">{{ collectedLabel() }}</span>
      </div>
      @if (pending() > 0) {
        <div class="bar bar-pending" [style.--amount]="grow(pending())" [style.--share]="share(pending())">
          <span class="dot"><app-icon name="clock" [size]="13" /></span>{{ pendingLabel() }}
        </div>
      }
      @if (overdue() > 0) {
        <div class="bar hatch-ember bar-overdue" [style.--amount]="grow(overdue())" [style.--share]="share(overdue())">
          <span class="dot">!</span>{{ overdueLabel() }}
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .bars { display: flex; gap: .375rem; overflow: hidden; }
    .bar { --amount: 1; --share: 1; display: flex; align-items: center; gap: .5rem; flex: var(--amount) 1 0; height: 2.25rem; overflow: hidden; padding-inline: 3px .75rem; border-radius: var(--radius-full); font-size: var(--text-sm); font-weight: 500; color: rgb(21 22 23); white-space: nowrap; }
    .dot { display: grid; place-items: center; flex: none; width: 1.875rem; height: 1.875rem; border-radius: 50%; background: rgb(255 255 255); color: rgb(21 22 23); }
    .dot-ink { background: rgb(21 22 23); color: rgb(255 255 255); }
    .bar-collected { min-width: 0; background: rgb(var(--positive-200)); color: var(--text); }
    .bar-pending { min-width: max-content; background: rgb(var(--butter)); }
    .bar-overdue { min-width: max-content; color: rgb(var(--critical-800)); }
    /* Side by side the three do not fit a phone: one under the other, still as long as their amounts. */
    @media (max-width: 639.98px) {
      .bars { flex-direction: column; }
      .bar { flex: none; width: calc(var(--share) * 100%); min-width: max-content; }
    }
  `],
})
export class MoneyBarComponent {
  readonly collected = input(0);
  readonly pending = input(0);
  readonly overdue = input(0);
  readonly collectedLabel = input('');
  readonly pendingLabel = input('');
  readonly overdueLabel = input('');

  protected readonly summary = computed(() => [this.collectedLabel(), this.pendingLabel(), this.overdueLabel()].filter(Boolean).join(', '));
  protected grow(amount: number): number {
    return Math.max(amount, 1);
  }

  /** How long the bar is on a phone, where they are stacked: the largest amount fills the row. */
  protected share(amount: number): number {
    return amount / Math.max(this.collected(), this.pending(), this.overdue(), 1);
  }
}
