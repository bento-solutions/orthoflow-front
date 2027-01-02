import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from './icon.component';

/**
 * A one-sentence action the product proposes: the sentence, then an ink circle with an arrow. It
 * carries no sparkle: that icon means the assistant, and these are ordinary links (UX audit).
 */
@Component({
  selector: 'app-assistant-pill',
  standalone: true,
  imports: [RouterLink, IconComponent],
  template: `
    @if (link(); as to) {
      <a [routerLink]="to" [queryParams]="queryParams()" class="assistant-pill">
        <span class="truncate">{{ label() }}</span>
        <span class="go"><app-icon name="arrow-right" [size]="12" class="rtl:rotate-180" /></span>
      </a>
    } @else {
      <button type="button" class="assistant-pill" [disabled]="disabled()" (click)="run.emit()">
        <span class="truncate">{{ label() }}</span>
        <span class="go"><app-icon name="arrow-right" [size]="12" class="rtl:rotate-180" /></span>
      </button>
    }
  `,
  styles: [`
    :host { display: inline-flex; flex: none; max-width: 100%; }
    .assistant-pill {
      display: inline-flex; align-items: center; gap: .5rem; max-width: 100%; height: 2rem;
      padding-inline: .75rem 3px; border: 0; border-radius: var(--radius-full);
      background: rgb(var(--periwinkle)); color: rgb(21 22 23); box-shadow: var(--shadow-xs);
      font-family: inherit; font-size: var(--text-sm); font-weight: 500; white-space: nowrap; text-decoration: none; cursor: pointer;
      transition: transform var(--dur-1) var(--ease-out);
    }
    .assistant-pill:active { transform: scale(.98); }
    .assistant-pill:disabled { opacity: .5; cursor: not-allowed; }
    .go { display: grid; place-items: center; flex: none; width: 1.625rem; height: 1.625rem; border-radius: 50%; background: rgb(21 22 23); color: rgb(255 255 255); }
  `],
})
export class AssistantPillComponent {
  /** The sentence on the pill. */
  readonly label = input.required<string>();
  /** Where the action leads; without it the pill is a button that emits `run`. */
  readonly link = input<string | unknown[] | null>(null);
  readonly queryParams = input<Record<string, unknown> | null>(null);
  readonly disabled = input(false);
  readonly run = output<void>();
}
