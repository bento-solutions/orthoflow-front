import { Component, signal, inject, computed, input, output, DestroyRef } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { CabinetService } from '../../core/services/cabinet.service';
import { IconComponent } from '../../shared/ui/icon.component';
import { InstallService } from '../../core/install/install.service';
import { NavItem, NavModel } from '../../core/services/nav-model.service';
import { HelpPanelService } from '../../core/services/help-panel.service';
import { ThemeService } from '../../core/services/theme.service';

const MORE_KEY = 'orthoflow_nav_more';
function readMoreOpen(): boolean {
  try { return localStorage.getItem(MORE_KEY) === '1'; } catch { return false; }
}

/**
 * Primary navigation.
 *
 * The rail is dark (petrol-900) against light content. That does three
 * things a white-on-white sidebar cannot: it separates chrome from data at
 * a glance, it carries the brand on every screen without a logo lockup
 * shouting on each page, and it makes the dark 3D odontogram panel read as
 * part of the visual language rather than an intrusion.
 *
 * The eight destinations are grouped rather than listed flat. A flat list
 * of eight makes the user read all eight labels to find one; grouping by
 * what they are doing — clinical work vs. running the practice — means they
 * read one heading and then three items.
 */
@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink, RouterLinkActive, TranslateModule, IconComponent],
  template: `
    <nav
      class="sidebar on-inverse sticky top-0 z-20 flex h-screen flex-col bg-petrol-900"
      [class.sidebar-collapsed]="isCollapsed()"
      [attr.aria-label]="'NAV.MAIN' | translate"
    >
      <!-- Brand -->
      <div class="flex h-16 shrink-0 items-center gap-3 overflow-hidden border-b border-white/10 px-4">
        <div
          aria-hidden="true"
          class="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-periwinkle text-base font-semibold text-petrol-900"
        >
          @if (cabinet.cabinetInfo()?.logoUrl) {
            <img [src]="cabinet.cabinetInfo()?.logoUrl" alt="" class="h-full w-full bg-white object-contain" />
          } @else {
            {{ initial() }}
          }
        </div>
        <div
          class="min-w-0 transition-[opacity,transform] duration-3 ease-out"
          [class.opacity-0]="isCollapsed()"
          [class.-translate-x-2]="isCollapsed()"
        >
          <p class="truncate text-base font-semibold leading-tight text-white">
            {{ cabinet.cabinetInfo()?.name || 'Vocaldent' }}
          </p>
          <p class="truncate text-2xs text-petrol-300">
            {{ 'NAV.PRACTICE_LABEL' | translate }}
          </p>
        </div>
      </div>

      <!-- Navigation -->
      <div
        class="flex-1 overflow-y-auto overflow-x-hidden px-3 py-3"
        data-tour="nav"
      >
        <!-- What this person does every day, in the order they do it (P2-8). -->
        <p class="nav-section" id="nav-group-daily" [class.sr-only]="isCollapsed()">{{ 'NAV.DAILY' | translate }}</p>
        <ul class="space-y-0.5" role="list" aria-labelledby="nav-group-daily">
          @for (item of primaryItems(); track item.path) {
            <li><ng-container *ngTemplateOutlet="link; context: { $implicit: item }" /></li>
          }
        </ul>

        <!-- Everything else, a press away; open by itself when the current screen is in it. -->
        @if (moreGroups().length) {
          <button type="button" class="nav-link mt-3 w-full" (click)="toggleMore()" [attr.aria-expanded]="moreShown()" aria-controls="nav-more"
                  [title]="isCollapsed() ? ('NAV.MORE' | translate) : ''">
            <app-icon name="more" [size]="18" />
            <span class="truncate" [class.opacity-0]="isCollapsed()">{{ 'NAV.MORE' | translate }}</span>
            <app-icon [name]="moreShown() ? 'chevron-up' : 'chevron-down'" [size]="14" class="ms-auto" [class.hidden]="isCollapsed()" />
          </button>
          @if (moreShown()) {
            <div id="nav-more">
              @for (group of moreGroups(); track group.key) {
                <p class="nav-section" [id]="'nav-group-' + $index" [class.sr-only]="isCollapsed()">{{ group.key | translate }}</p>
                <ul class="space-y-0.5" role="list" [attr.aria-labelledby]="'nav-group-' + $index">
                  @for (item of group.items; track item.path) {
                    <li><ng-container *ngTemplateOutlet="link; context: { $implicit: item }" /></li>
                  }
                </ul>
              }
            </div>
          }
        }

        <ng-template #link let-item>
          <a
            [routerLink]="item.path"
            routerLinkActive="nav-link-active"
            ariaCurrentWhenActive="page"
            [routerLinkActiveOptions]="{ exact: item.exact ?? false }"
            class="nav-link"
            [title]="isCollapsed() ? (item.key | translate) : ''"
          >
            <app-icon [name]="item.icon" [size]="18" />
            <span
              class="truncate transition-[opacity,transform] duration-3 ease-out"
              [class.opacity-0]="isCollapsed()"
              [class.-translate-x-2]="isCollapsed()"
            >{{ item.key | translate }}</span>
            @if (count(item.badge); as n) {
              <span class="nav-badge">{{ n > 99 ? '99+' : n }}</span>
            }
          </a>
        </ng-template>
      </div>

      @if (drawer()) {
        <div class="shrink-0 border-t border-white/10 p-3" [class.sm:hidden]="!install.way()">
          <!-- A narrow phone has no room for these two in the header, so they are here. -->
          <div class="sm:hidden">
            <button type="button" class="nav-link w-full" data-drawer-theme (click)="theme.toggle()">
              <app-icon [name]="theme.effective() === 'dark' ? 'sun' : 'moon'" [size]="18" />
              <span class="truncate">{{ 'COMMON.TOGGLE_THEME' | translate }}</span>
            </button>
            <button type="button" class="nav-link w-full" data-drawer-help (click)="openHelp()">
              <app-icon name="help-circle" [size]="18" />
              <span class="truncate">{{ 'COMMON.HELP' | translate }}</span>
            </button>
          </div>
          @if (install.way()) {
            <button type="button" class="nav-link w-full" (click)="install.show()">
              <app-icon name="download" [size]="18" />
              <span class="truncate">{{ 'INSTALL_APP.MENU' | translate }}</span>
            </button>
          }
        </div>
      }

      <!-- Collapse (not in the drawer, which is always full width) -->
      @if (!drawer()) {
      <div class="shrink-0 border-t border-white/10 p-2">
        <button
          type="button"
          (click)="toggleCollapse()"
          class="nav-link w-full justify-center"
          [attr.aria-label]="(isCollapsed() ? 'COMMON.EXPAND_SIDEBAR' : 'COMMON.COLLAPSE_SIDEBAR') | translate"
          [attr.aria-pressed]="isCollapsed()"
        >
          <span
            class="inline-flex transition-transform duration-4 ease-in-out"
            [class.rotate-180]="isCollapsed()"
          >
            <app-icon name="chevrons-left" [size]="18" class="rtl:rotate-180" />
          </span>
        </button>
      </div>
      }
    </nav>
  `,
})
export class SidebarComponent {
  /** Out as the drawer on a narrow screen: always full width there. */
  readonly drawer = input(false);
  /** Help was asked for from the drawer, which should get out of its way. */
  readonly helpAsked = output<void>();
  protected readonly theme = inject(ThemeService);
  private readonly help = inject(HelpPanelService);
  /** The person's own choice, which wins over the width until the next reload. */
  private readonly userCollapsed = signal<boolean | null>(null);
  /** Under 1280 px the rail shows icons only, unless the person opened it. */
  private readonly narrow = signal(typeof window !== 'undefined' && window.matchMedia?.('(max-width: 1279.98px)').matches);
  readonly isCollapsed = computed(() => !this.drawer() && (this.userCollapsed() ?? this.narrow()));

  constructor() {
    const query = typeof window !== 'undefined' ? window.matchMedia?.('(max-width: 1279.98px)') : undefined;
    if (!query) return;
    const listener = (e: MediaQueryListEvent) => { this.narrow.set(e.matches); this.userCollapsed.set(null); };
    query.addEventListener?.('change', listener);
    inject(DestroyRef).onDestroy(() => query.removeEventListener?.('change', listener));
  }
  readonly cabinet = inject(CabinetService);
  private readonly nav = inject(NavModel);
  protected readonly install = inject(InstallService);

  protected count(badge: NavItem['badge']): number {
    return this.nav.count(badge);
  }

  readonly initial = computed(() => {
    const name = this.cabinet.cabinetInfo()?.name?.trim();
    return name ? name.charAt(0).toUpperCase() : 'O';
  });

  readonly visibleGroups = this.nav.visibleGroups;
  readonly primaryItems = this.nav.primaryItems;
  readonly moreGroups = this.nav.moreGroups;

  private readonly moreOpen = signal(readMoreOpen());
  /** Open when asked, or when the screen on show is one of its entries. */
  readonly moreShown = computed(() => this.moreOpen() || this.nav.inMore());

  toggleMore(): void {
    const next = !this.moreShown();
    this.moreOpen.set(next);
    try { localStorage.setItem(MORE_KEY, next ? '1' : '0'); } catch { /* storage blocked: it stays for this visit */ }
  }

  protected openHelp(): void {
    this.helpAsked.emit();
    this.help.show();
  }

  toggleCollapse(): void {
    this.userCollapsed.set(!this.isCollapsed());
  }
}
