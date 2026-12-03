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
    <div class="flex items-center gap-3">
      <span class="icon-circle"><app-icon [name]="icon()" [size]="15" /></span>
      <div class="min-w-0">
        <h2 class="card-title truncate">{{ title() }}</h2>
        @if (loading()) {
          <p class="card-sub" aria-hidden="true"><span class="skeleton skeleton-text inline-block w-full min-w-[3rem] align-middle"></span></p>
        } @else if (subtitle()) { <p class="card-sub truncate">{{ subtitle() }}</p> }
      </div>
      <div class="ms-auto flex min-w-0 items-center gap-2">
        <ng-content />
        @if (expandTo(); as to) {
          <a [routerLink]="to" class="icon-circle" [attr.aria-label]="expandLabel() || title()" [title]="expandLabel() || title()">
            <app-icon name="arrow-up-right" [size]="15" class="rtl:-scale-x-100" />
          </a>
        }
      </div>
    </div>
  `,
  styles: [':host { display: block; }'],
})
export class CardHeaderComponent {
  readonly icon = input.required<IconName>();
  readonly title = input.required<string>();
  readonly subtitle = input('');
  /** Where the "open" circle leads. */
  readonly expandTo = input<string | null>(null);
  readonly expandLabel = input('');
  /** While the card's figures load, the subtitle line is a placeholder of the same height. */
  readonly loading = input(false);
}
