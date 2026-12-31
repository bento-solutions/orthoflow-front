import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

export interface FolderTab {
  value: string;
  label: string;
  count?: number | string | null;
  /** A tab that is a route of its own (a section layout's child). */
  link?: string | unknown[];
}

/**
 * Folder tabs joined to the card under them. The active tab is the card's own surface, physically
 * connected to it; its siblings are translucent pills. Content projected into `[tabs-end]` sits at
 * the end of the tab row; the default slot is the card's body.
 */
@Component({
  selector: 'app-folder-tabs',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div class="flex flex-wrap items-end justify-between gap-x-4 lg:flex-nowrap">
      <div role="tablist" class="flex min-w-0 flex-1 items-end gap-[1.375rem] max-sm:basis-full overflow-x-auto pe-6 [scrollbar-width:none]">
        @for (t of tabs(); track t.value) {
          @if (t.value === active()) {
            <button type="button" role="tab" aria-selected="true" class="folder-tab tab-join-r" [class.tab-join-l]="!$first">
              {{ t.label }}
              @if (t.count !== undefined && t.count !== null) { <span class="folder-count">{{ t.count }}</span> }
            </button>
          } @else if (t.link) {
            <a [routerLink]="t.link" class="folder-pill">
              {{ t.label }}
              @if (t.count !== undefined && t.count !== null) { <span class="caption">{{ t.count }}</span> }
            </a>
          } @else {
            <button type="button" role="tab" aria-selected="false" class="folder-pill" (click)="activeChange.emit(t.value)">
              {{ t.label }}
              @if (t.count !== undefined && t.count !== null) { <span class="caption">{{ t.count }}</span> }
            </button>
          }
        }
        @if (addLabel(); as add) {
          <!-- Where adding a tab is not designed yet (addEnabled off), the button is shown but announced as unavailable. -->
          <button type="button" class="folder-add" [attr.aria-label]="add" [attr.title]="add" [attr.aria-disabled]="addEnabled() ? null : 'true'" (click)="addTab.emit()">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 3.25v9.5M3.25 8h9.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none" /></svg>
          </button>
        }
      </div>
      <div class="mb-[7px] flex min-w-0 flex-wrap items-center gap-2 empty:hidden lg:shrink-0 lg:flex-nowrap"><ng-content select="[tabs-end]" /></div>
    </div>
    <div class="folder-card" [class.first-active]="firstActive()"><ng-content /></div>
  `,
  styles: [`
    :host { display: block; }
    .folder-tab {
      position: relative; display: flex; align-items: center; gap: .5rem; flex: none;
      height: 2.625rem; min-width: 11rem; padding-inline: 1.125rem; border: 0;
      border-start-start-radius: var(--radius-tab); border-start-end-radius: var(--radius-tab);
      background: var(--card); color: var(--text); font-family: inherit; font-size: var(--text-md); font-weight: 600; white-space: nowrap;
    }
    .folder-count { display: grid; place-items: center; min-width: 1.0625rem; height: 1.0625rem; padding-inline: .25rem; border-radius: var(--radius-full); background: var(--surface-inverse); color: var(--text-inverse); font-size: var(--text-3xs); font-weight: 600; }
    .folder-pill {
      display: flex; align-items: center; gap: .375rem; flex: none; height: 2.125rem; margin: 0 -7px 7px; padding-inline: .875rem;
      border: 0; border-radius: var(--radius-full); background: rgb(var(--ink-50) / .55); color: var(--text);
      font-family: inherit; font-size: var(--text-sm); font-weight: 500; white-space: nowrap; text-decoration: none; cursor: pointer;
      transition: background-color var(--dur-1) var(--ease-out);
    }
    /* The tab row scrolls, so it clips: a first pill pulled 7px to the start would lose its rounded end. */
    .folder-pill:first-child { margin-inline-start: 0; }
    .folder-pill:hover { background: rgb(var(--ink-50) / .9); }
    .folder-add {
      display: grid; place-items: center; flex: none; width: 2.125rem; height: 2.125rem; margin: 0 -7px 7px; padding: 0;
      border: 1px dashed rgb(var(--ink-900) / .22); border-radius: var(--radius-full); background: rgb(var(--ink-50) / .35); color: var(--text);
      cursor: pointer; transition: background-color var(--dur-1) var(--ease-out), border-color var(--dur-1) var(--ease-out);
    }
    .folder-add:hover { background: rgb(var(--ink-50) / .9); border-color: rgb(var(--ink-900) / .35); }
    .folder-card { background: var(--card); border-radius: var(--radius-card); box-shadow: var(--shadow-sm); }
    .folder-card.first-active { border-start-start-radius: 0; }
    @media (max-width: 640px) { .folder-tab { min-width: 0; } }
  `],
})
export class FolderTabsComponent {
  readonly tabs = input.required<FolderTab[]>();
  readonly active = input.required<string>();
  readonly activeChange = output<string>();
  /** When set, a "+" button after the last tab, labelled with it, emits `addTab`. */
  readonly addLabel = input<string | null>(null);
  /** Whether the "+" button does something; off, it is shown as unavailable. */
  readonly addEnabled = input(false);
  readonly addTab = output<void>();

  protected readonly firstActive = computed(() => this.tabs()[0]?.value === this.active());
}
