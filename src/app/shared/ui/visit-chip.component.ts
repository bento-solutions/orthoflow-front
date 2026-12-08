import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { VISIT_STATE_KEY, VisitState } from './visit-state';

/**
 * A visit on a timeline or in a column, coloured from the palette's meanings: ink is in the chair,
 * ember is now (in the lobby) and risk (a no-show), periwinkle is a confirmed visit on its way,
 * butter is pending (not confirmed yet, or late). Each state also differs by more than colour:
 * the dots, the "unconfirmed" tag, the hatching of a no-show, the dashed outline of an open slot.
 *
 * The timeline can draw chips larger by setting `--visit-chip-h` and `--visit-chip-name` on an ancestor.
 *
 * The name is never cut to a first name: it wraps onto a second line (first name, last name) when
 * the chip is narrow, and the detail under it gives way first.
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
      <span class="chip-text">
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
      position: relative; display: flex; align-items: center; gap: .375rem; width: 100%; height: var(--visit-chip-h, 2.25rem);
      padding-inline: .375rem; border: 0; border-radius: var(--radius-chip); overflow: hidden; text-align: start;
      font-family: inherit; transition: opacity var(--dur-2) var(--ease-out);
    }
    button.chip { cursor: pointer; }
    .chip.dimmed { opacity: .25; }
    .chip-text { display: flex; flex: 1 1 auto; flex-direction: column; justify-content: center; min-width: 0; max-height: 100%; overflow: hidden; }
    .chip-name {
      display: -webkit-box; flex: none; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
      font-size: var(--visit-chip-name, var(--text-sm)); font-weight: 500; line-height: 1.15; overflow-wrap: normal;
    }
    .chip-detail { display: block; flex: 0 1 auto; min-height: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--visit-chip-detail, var(--text-3xs)); line-height: 1.25; opacity: .7; }
    .chip-dot { position: absolute; inset-inline-end: .5rem; top: .5rem; width: 5px; height: 5px; border-radius: 50%; }
    .chip-tag { flex: none; padding: .1875rem .5rem; border-radius: var(--radius-full); background: rgb(255 255 255 / .6); color: rgb(21 22 23); font-size: var(--text-3xs); font-weight: 500; line-height: 1; }

    .chip-chair { background: var(--surface-inverse); color: var(--text-inverse); padding-inline-end: 1.125rem; }
    .chip-chair .chip-dot { background: rgb(var(--ember)); }
    /* The palette colours keep their own light value in the dark theme, so their text is fixed, not --text. */
    /* Solid ember under white text is 4.1:1, short of AA for this size: a light ember with an ember edge instead. */
    .chip-lobby { background: color-mix(in srgb, rgb(var(--ember)) 30%, rgb(255 255 255)); color: rgb(21 22 23); box-shadow: inset 0 0 0 1.5px rgb(var(--ember)); padding-inline-end: 1.125rem; }
    .chip-lobby .chip-dot { background: rgb(var(--ember)); }
    .chip-booked { background: rgb(var(--periwinkle)); color: rgb(21 22 23); }
    .chip-unconfirmed { background: rgb(var(--butter)); color: rgb(21 22 23); }
    .chip-noshow { background-color: rgb(var(--ember) / .08); background-image: repeating-linear-gradient(135deg, rgb(var(--ember) / .3) 0 2px, transparent 2px 6px); color: rgb(var(--ink-900) / .65); }
    .chip-cancelled { background-color: rgb(var(--ink-900) / .05); background-image: var(--hatch); color: rgb(var(--ink-900) / .45); }
    .chip-cancelled .chip-name { text-decoration: line-through; }
    .chip-open { border: 1px dashed rgb(var(--ink-900) / .3); color: rgb(var(--ink-900) / .45); background: transparent; }
    .chip-offer { border: 1px dashed rgb(var(--ink-900) / .35); background: rgb(var(--periwinkle) / .45); color: rgb(21 22 23); }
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
