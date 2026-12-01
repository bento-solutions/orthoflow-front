import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { VISIT_STATE_KEY, VisitState } from './visit-state';

/**
 * A visit on a timeline or in a column. Every state differs by fill, outline or pattern as well
 * as colour, so no legend is needed: in chair is solid ink with an ember dot, in lobby is
 * periwinkle with an ink dot, booked is white, unconfirmed has an ember outline and a tag,
 * a no-show is hatched, an open slot is a dashed outline.
 */
@Component({
  selector: 'app-visit-chip',
  standalone: true,
  imports: [NgTemplateOutlet, TranslateModule],
  template: `
    @if (clickable()) {
      <button type="button" [class]="'chip chip-' + state()" [class.dimmed]="dimmed()" [title]="tooltip()" [attr.aria-label]="tooltip()" (click)="pick.emit()">
        <ng-container *ngTemplateOutlet="body" />
      </button>
    } @else {
      <div [class]="'chip chip-' + state()" [class.dimmed]="dimmed()" [title]="tooltip()">
        <ng-container *ngTemplateOutlet="body" />
      </div>
    }
    <ng-template #body>
      <span class="min-w-0 flex-1">
        <span class="chip-name">{{ name() }}</span>
        <span class="chip-detail">{{ detail() }}</span>
      </span>
      @if (state() === 'chair' || state() === 'lobby' || state() === 'checkout') { <span class="chip-dot" aria-hidden="true"></span> }
      @if (state() === 'unconfirmed' && showTag()) { <span class="chip-tag">{{ stateKey() | translate }}</span> }
      <span class="sr-only">{{ stateKey() | translate }}</span>
    </ng-template>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .chip {
      position: relative; display: flex; align-items: center; gap: .375rem; width: 100%; height: 2.25rem;
      padding-inline: .5rem; border: 0; border-radius: var(--radius-chip); overflow: hidden; text-align: start;
      font-family: inherit; transition: opacity var(--dur-2) var(--ease-out);
    }
    button.chip { cursor: pointer; }
    .chip.dimmed { opacity: .25; }
    .chip-name { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-sm); font-weight: 500; line-height: 1.2; }
    .chip-detail { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-3xs); line-height: 1.25; opacity: .6; }
    .chip-dot { position: absolute; inset-inline-end: .5rem; top: .5rem; width: 5px; height: 5px; border-radius: 50%; }
    .chip-tag { flex: none; padding: .1875rem .5rem; border-radius: var(--radius-full); background: rgb(var(--ember) / .1); color: rgb(var(--ember)); font-size: var(--text-3xs); font-weight: 500; line-height: 1; }

    .chip-chair { background: var(--surface-inverse); color: var(--text-inverse); padding-inline-end: 1.125rem; }
    .chip-chair .chip-dot { background: rgb(var(--ember)); }
    .chip-lobby { background: rgb(var(--periwinkle)); color: rgb(21 22 23); padding-inline-end: 1.125rem; }
    .chip-lobby .chip-dot { background: rgb(21 22 23); }
    .chip-booked { background: var(--surface-raised); color: var(--text); box-shadow: inset 0 0 0 1px rgb(var(--ink-900) / .1), var(--shadow-xs); }
    .chip-unconfirmed { background: var(--surface-raised); color: var(--text); box-shadow: inset 0 0 0 1.5px rgb(var(--ember)); }
    .chip-noshow, .chip-cancelled { background-color: rgb(var(--ink-900) / .05); background-image: var(--hatch); color: rgb(var(--ink-900) / .45); }
    .chip-cancelled .chip-name { text-decoration: line-through; }
    .chip-open { border: 1px dashed rgb(var(--ink-900) / .3); color: rgb(var(--ink-900) / .45); background: transparent; }
    .chip-checkout { background: rgb(var(--ink-900) / .05); color: rgb(var(--ink-900) / .7); padding-inline-end: 1.125rem; }
    .chip-checkout .chip-dot { width: 6px; height: 6px; background: rgb(var(--butter)); box-shadow: 0 0 0 1px rgb(var(--ink-900) / .2); }
    .chip-finished { background: rgb(var(--ink-900) / .05); color: rgb(var(--ink-900) / .45); }
  `],
})
export class VisitChipComponent {
  readonly state = input.required<VisitState>();
  readonly name = input.required<string>();
  readonly detail = input('');
  /** Show the "Unconfirmed" tag: only where the chip is wide enough for it. */
  readonly showTag = input(false);
  readonly dimmed = input(false);
  readonly clickable = input(false);
  readonly pick = output<void>();

  protected readonly stateKey = computed(() => VISIT_STATE_KEY[this.state()]);
  protected readonly tooltip = computed(() => [this.name(), this.detail()].filter(Boolean).join(' · '));
}
