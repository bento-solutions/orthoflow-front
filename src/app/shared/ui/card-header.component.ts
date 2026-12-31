import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent, IconName } from './icon.component';

/**
 * The head of every card in the steel design: a white icon circle, the title with a muted line
 * under it, the card's own controls (projected), and an optional "open" circle at the end.
 */
@Component({
  selector: 'app-card-header',
  standalone: true,
  imports: [RouterLink, IconComponent],
  template: `
    <div class="head">
      <span class="icon-circle"><app-icon [name]="icon()" [size]="15" /></span>
      <div class="words">
        <h2 class="card-title truncate">{{ title() }}</h2>
        @if (loading()) {
          <p class="card-sub" aria-hidden="true">&nbsp;</p>
        } @else if (subtitle()) { <p class="card-sub truncate">{{ subtitle() }}</p> }
      </div>
      <div class="side">
        <div class="controls"><ng-content /></div>
        @if (expandTo(); as to) {
          <a [routerLink]="to" class="icon-circle" [attr.aria-label]="expandLabel() || title()" [title]="expandLabel() || title()">
            <app-icon name="arrow-up-right" [size]="15" class="rtl:-scale-x-100" />
          </a>
        }
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .head { display: flex; align-items: center; gap: .75rem; }
    .words { min-width: 0; }
    .side { display: flex; align-items: center; gap: .5rem; min-width: 0; margin-inline-start: auto; }
    .controls { display: contents; }
    /* On a phone the controls go under the title, which keeps its line and the "open" circle. */
    @media (max-width: 639.98px) {
      .head { flex-wrap: wrap; row-gap: .625rem; }
      .words { flex: 1 1 0; }
      .side { display: contents; }
      .controls { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; order: 1; flex: 1 1 100%; min-width: 0; }
      .controls:empty { display: none; }
    }
  `],
})
export class CardHeaderComponent {
  readonly icon = input.required<IconName>();
  readonly title = input.required<string>();
  readonly subtitle = input('');
  /** Where the "open" circle leads. */
  readonly expandTo = input<string | null>(null);
  readonly expandLabel = input('');
  /** While the card's figures load, the subtitle line is kept empty (the card itself shows the loader). */
  readonly loading = input(false);
}
