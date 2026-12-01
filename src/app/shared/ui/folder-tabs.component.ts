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
      <div role="tablist" class="flex min-w-0 flex-1 items-end gap-[1.375rem] overflow-x-auto pe-6 [scrollbar-width:none]">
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
      </div>
      <div class="mb-[7px] flex shrink-0 flex-wrap items-center gap-2 empty:hidden lg:flex-nowrap"><ng-content select="[tabs-end]" /></div>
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
    .folder-pill:hover { background: rgb(var(--ink-50) / .9); }
    .folder-card { background: var(--card); border-radius: var(--radius-card); box-shadow: var(--shadow-sm); }
    .folder-card.first-active { border-start-start-radius: 0; }
    @media (max-width: 640px) { .folder-tab { min-width: 0; } }
  `],
})
export class FolderTabsComponent {
  readonly tabs = input.required<FolderTab[]>();
  readonly active = input.required<string>();
  readonly activeChange = output<string>();

  protected readonly firstActive = computed(() => this.tabs()[0]?.value === this.active());
}
