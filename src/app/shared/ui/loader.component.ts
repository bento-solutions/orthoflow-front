import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/**
 * The product's one loading sign: the Vocaldent logo speaking (a dot opens into a soundwave, which
 * settles into the logo). It takes the colour of the text around it.
 *
 *   <app-loader block />                       the wait of a card, a tab, a page
 *   <app-loader block label="ALERTS.LOADING" showLabel />   the same, saying what is on its way
 *   <app-loader [size]="18" />                 beside a text or in place of a button's icon
 *
 * Inline it is decoration, the words beside it say what is happening; as a block it announces itself.
 * The bars' movement is in src/index.html, shared with the boot screen (tools/brand/loader.mjs).
 */
@Component({
  selector: 'app-loader',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.is-block]': 'block()', '[attr.role]': "block() ? 'status' : null", '[attr.aria-hidden]': "block() ? null : 'true'" },
  template: `
    <svg class="vd-loader" viewBox="0 0 34 28" [attr.width]="width()" aria-hidden="true" focusable="false" fill="currentColor">
      @for (b of bars; track b.x) {
        <rect [attr.x]="b.x" [attr.y]="b.y" width="2.6" [attr.height]="b.h" rx="1.3" [style.--x]="b.shift" [style.--v]="b.voice" />
      }
    </svg>
    @if (block()) { <span [class.sr-only]="!showLabel()">{{ label() | translate }}</span> }
  `,
  styles: [`
    :host { display: inline-flex; flex: none; align-items: center; vertical-align: middle; }
    :host(.is-block) { display: flex; width: 100%; flex-direction: column; justify-content: center; gap: 0.75rem; padding: 1.5rem 1rem; text-align: center; }
    :host(.is-block) span { font-size: var(--text-sm); color: var(--text-muted); }
    svg { display: block; height: auto; aspect-ratio: 34 / 28; }
  `],
})
export class LoaderComponent {
  /** Width in pixels; 44 as a block, 18 inline. */
  readonly size = input<number>();
  readonly block = input(false, { transform: (v: boolean | '') => v !== false });
  /** What is loading, as a translation key. Read out; shown only with `showLabel`. */
  readonly label = input('COMMON.LOADING');
  readonly showLabel = input(false, { transform: (v: boolean | '') => v !== false });

  protected readonly width = computed(() => this.size() ?? (this.block() ? 44 : 18));
  protected readonly bars = BARS;
}

/** The logo's seven bars, how far each stands from the middle, and which voice it follows. */
const BARS = [[0, 8, 9], [5.2, 0, 28], [10.4, 2, 18], [15.6, 4.5, 13], [20.8, 2, 18], [26, 0, 28], [31.2, 8, 9]].map(([x, y, h], i) => ({
  x, y, h,
  shift: `${(15.7 - x).toFixed(1)}px`,
  voice: `vd-${Math.abs(i - 3)}`,
}));
