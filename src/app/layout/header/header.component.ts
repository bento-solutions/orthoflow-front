import { Component, DestroyRef, HostListener, Input, Output, EventEmitter, inject, computed, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../core/services/auth.service';
import { CommandRegistryService } from '../../core/services/command-registry.service';
import { IconComponent, IconName } from '../../shared/ui/icon.component';
import { BrandMarkComponent } from '../../shared/ui/brand-mark.component';
import { AssistantPanelService } from '../../core/assistant/assistant-panel.service';
import { HelpPanelService } from '../../core/services/help-panel.service';
import { ThemeService } from '../../core/services/theme.service';
import { NotificationBellComponent } from './notification-bell.component';
import { CabinetService } from '../../core/services/cabinet.service';
import { NavModel } from '../../core/services/nav-model.service';
import { clinicNow } from '../../core/utils/clinic-clock';

/**
 * Application header.
 *
 * The section label is derived from the router. It was previously a static
 * `@Input` defaulted to "DASHBOARD" that `main-layout` never set, so every
 * screen in the product — Patients, Billing, Stock — was captioned
 * "DASHBOARD" (audit VIII.8).
 *
 * The top bar of the steel design: the day's destinations as pills, the rest
 * under More, then search, help, notifications and the account. Where you are
 * is the page title under it (`app-breadcrumbs`, in the main layout).
 */
@Component({
  selector: 'app-header',
  standalone: true,
  imports: [TranslateModule, IconComponent, BrandMarkComponent, NotificationBellComponent, RouterLink, RouterLinkActive],
  template: `
    <header class="topbar relative z-[25] flex flex-nowrap items-center gap-2 md:gap-3">
      <button
        type="button"
        (click)="menuToggle.emit()"
        class="nav-pill nav-pill-circle shrink-0 min-[1180px]:hidden"
        data-menu-toggle
        [attr.aria-label]="'NAV.MAIN' | translate"
        [attr.aria-expanded]="menuOpen"
      >
        <app-icon name="menu" [size]="17" />
      </button>

      <!-- The practice's mark: home. The narrowest phones have no room for it; their menu starts with Overview. -->
      <a routerLink="/" class="hidden min-[420px]:grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full text-sm font-semibold text-white"
         [class.bg-petrol-900]="!!cabinet.cabinetInfo()?.logoUrl"
         [attr.aria-label]="cabinet.cabinetInfo()?.name || 'Vocaldent'" [title]="cabinet.cabinetInfo()?.name || 'Vocaldent'">
        @if (cabinet.cabinetInfo()?.logoUrl) {
          <img [src]="cabinet.cabinetInfo()?.logoUrl" alt="" class="h-full w-full bg-white object-contain" />
        } @else {
          <app-brand-mark [size]="36" />
        }
      </a>

      <!-- The day's destinations as pills, always with their names; the rest under More. The drawer under 1180 px. -->
      <nav class="hidden min-w-0 items-center gap-1.5 min-[1180px]:flex" [attr.aria-label]="'NAV.MAIN' | translate" data-tour="nav">
        @for (item of nav.primaryItems(); track item.path) {
          <a [routerLink]="item.path" routerLinkActive="is-active" ariaCurrentWhenActive="page"
             [routerLinkActiveOptions]="{ exact: item.exact ?? false }" class="nav-pill" [title]="item.key | translate">
            <app-icon [name]="item.icon" [size]="14" class="hidden min-[1480px]:inline-flex" />
            <span>{{ item.key | translate }}</span>
            @if (nav.count(item.badge); as n) { <span class="nav-badge">{{ n > 99 ? '99+' : n }}</span> }
          </a>
        }
        @if (nav.moreGroups().length) {
          <div class="relative">
            <button type="button" class="nav-pill" [class.is-active]="nav.inMore()" (click)="toggleMore($event)"
                    [attr.aria-expanded]="moreOpen()" aria-controls="nav-more-menu" [title]="'NAV.MORE' | translate">
              <span>{{ 'NAV.MORE' | translate }}</span>
              @if (nav.moreWaiting()) { <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-critical-500" data-testid="more-waiting"></span><span class="sr-only">{{ 'NAV.MORE_WAITING' | translate }}</span> }
              <app-icon [name]="moreOpen() ? 'chevron-up' : 'chevron-down'" [size]="12" />
            </button>
            @if (moreOpen()) {
              <div id="nav-more-menu" class="animate-scale-in absolute start-0 top-11 z-40 grid w-[34rem] max-w-[calc(100vw-4rem)] grid-cols-2 gap-x-5 gap-y-4 rounded-card bg-card p-4 shadow-lg"
                   (click)="$event.stopPropagation()">
                @for (group of nav.moreGroups(); track group.key) {
                  <div>
                    <p class="caption px-3 pb-1.5" [id]="'more-group-' + $index">{{ group.key | translate }}</p>
                    <ul role="list" [attr.aria-labelledby]="'more-group-' + $index">
                      @for (item of group.items; track item.path) {
                        <li>
                          <a [routerLink]="item.path" routerLinkActive="bg-surface shadow-xs" ariaCurrentWhenActive="page" (click)="moreOpen.set(false)"
                             class="flex h-9 items-center gap-2.5 rounded-full px-3 text-base font-medium text-ink-900 no-underline hover:bg-surface">
                            <app-icon [name]="item.icon" [size]="15" />
                            <span class="truncate">{{ item.key | translate }}</span>
                            @if (nav.count(item.badge); as n) { <span class="nav-badge">{{ n > 99 ? '99+' : n }}</span> }
                          </a>
                        </li>
                      }
                    </ul>
                  </div>
                }
              </div>
            }
          </div>
        }
      </nav>

      <div class="ms-auto flex shrink-0 flex-nowrap items-center gap-1.5 sm:gap-2">
        <!-- Quick actions: only the title shows; the list opens over the page on a press. -->
        <!-- On a phone the panel is placed by the bar, not by this button: it takes the whole width. -->
        <div class="sm:relative">
          <button type="button" class="nav-pill" (click)="toggleQuick($event)" aria-haspopup="menu"
                  [attr.aria-expanded]="quickOpen()" aria-controls="quick-actions-menu">
            <app-icon name="zap" [size]="14" />
            <!-- On a phone, and between these widths where the navigation's labels need the room: read out, not shown. -->
            <span class="sr-only sm:not-sr-only min-[1180px]:sr-only min-[1600px]:not-sr-only">{{ 'DASHBOARD.QUICK_ACTIONS' | translate }}</span>
            <span class="hidden sm:inline-flex"><app-icon [name]="quickOpen() ? 'chevron-up' : 'chevron-down'" [size]="12" /></span>
          </button>
          @if (quickOpen()) {
            <div id="quick-actions-menu" role="menu" class="animate-scale-in absolute inset-x-0 top-12 z-40 space-y-1.5 sm:inset-x-auto sm:end-0 sm:top-11 sm:w-[17rem] sm:max-w-[calc(100vw-2rem)] rounded-card bg-card p-2 shadow-lg"
                 (click)="$event.stopPropagation()">
              @for (action of quickActions; track action.key) {
                <a role="menuitem" [routerLink]="action.link" [queryParams]="action.params" (click)="quickOpen.set(false)"
                   class="flex items-center gap-3 rounded-full bg-surface py-1.5 pe-1.5 ps-1.5 no-underline shadow-xs hover:bg-card">
                  <span class="icon-circle bg-card shadow-none"><app-icon [name]="action.icon" [size]="15" /></span>
                  <span class="flex-1 truncate text-sm font-medium text-ink-900">{{ action.key | translate }}</span>
                  <span class="grid h-[1.625rem] w-[1.625rem] place-items-center rounded-full bg-petrol-900 text-white"><app-icon name="arrow-right" [size]="12" class="rtl:rotate-180" /></span>
                </a>
              }
            </div>
          }
        </div>

        <!-- The clinic's own day and time, once for every page; the clinic's name is on its mark, and here when there is room. -->
        <p class="hidden whitespace-nowrap text-end leading-tight min-[1400px]:block" data-testid="clinic-day">
          @if (cabinet.cabinetInfo()?.name; as name) { <span class="hidden max-w-[14rem] truncate text-xs text-ink-700 min-[1760px]:block">{{ name }}</span> }
          <span class="text-sm font-medium text-ink-900">{{ today() }}</span>
        </p>

        <!-- Search is the command palette's affordance. Showing the shortcut
             on the control is how the shortcut gets learned. -->
        <button
          type="button"
          (click)="commandRegistry.open()"
          data-tour="search"
          class="nav-pill hidden w-[15rem] justify-start font-normal text-ink-500 min-[1680px]:flex"
          aria-keyshortcuts="Meta+K Control+K"
        >
          <app-icon name="search" [size]="14" class="text-ink-900" />
          <span class="flex-1 truncate text-start">{{ 'COMMON.SEARCH' | translate }}</span>
          <kbd class="kbd" aria-hidden="true">{{ shortcut }}</kbd>
        </button>

        <button
          type="button"
          (click)="commandRegistry.open()"
          class="btn btn-ghost btn-icon min-[1680px]:hidden"
          [attr.aria-label]="'COMMON.OPEN_SEARCH' | translate"
        >
          <app-icon name="search" [size]="16" />
        </button>

        @if (assistant.offered()) {
          <button type="button" class="btn btn-ghost btn-icon" (click)="assistant.toggle()" [attr.aria-expanded]="assistant.open()" [attr.aria-label]="'ASSISTANT.TITLE' | translate" [title]="'ASSISTANT.TITLE' | translate">
            <app-icon name="sparkle" [size]="16" />
          </button>
        }

        <button type="button" class="btn btn-ghost btn-icon hidden sm:inline-flex" data-tour="theme" (click)="theme.toggle()" [attr.aria-label]="'COMMON.TOGGLE_THEME' | translate" [title]="'COMMON.TOGGLE_THEME' | translate">
          <app-icon [name]="theme.effective() === 'dark' ? 'sun' : 'moon'" [size]="16" />
        </button>
        <button type="button" class="btn btn-ghost btn-icon hidden sm:inline-flex" (click)="help.toggle()" [attr.aria-label]="'COMMON.HELP' | translate" [title]="'COMMON.HELP' | translate"
          data-tour="help">
          <app-icon name="help-circle" [size]="16" />
        </button>
        <app-notification-bell data-tour="bell" />

        <!-- Account -->
        <a routerLink="/account" class="flex items-center gap-2.5 rounded-full no-underline" [title]="displayName()">
          <span class="sr-only">{{ 'NAV.ACCOUNT' | translate }}</span>
          <div
            class="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-periwinkle text-xs font-semibold text-petrol-900 ring-2 ring-white"
            aria-hidden="true"
          >
            {{ initials() }}
          </div>
          <div class="hidden min-w-0 leading-tight min-[1760px]:block">
            <p class="truncate text-sm font-semibold text-ink-900">{{ displayName() }}</p>
            @if (roleLabel(); as role) {
              <!-- The role in the person's language, not the server's code (UI V2 audit M5). -->
              <p class="truncate text-2xs text-ink-700">{{ ('SET.USERS.ROLES.' + role) | translate }}</p>
            }
          </div>
        </a>
        <button
          type="button"
          (click)="logout()"
          class="btn btn-ghost btn-icon"
          [attr.aria-label]="'COMMON.LOGOUT' | translate"
          [title]="'COMMON.LOGOUT' | translate"
        >
          <app-icon name="log-out" [size]="16" />
        </button>
      </div>
    </header>
  `,
  styles: [`
    /* A 320px phone, with the assistant on: seven controls, so they stand closer and reach a little nearer the
       edges, or signing out is off the screen. */
    @media (max-width: 359.98px) {
      .topbar { gap: .125rem; margin-inline: -.375rem; }
      .topbar > div { gap: .125rem; }
    }
  `],
})
export class HeaderComponent {
  /** Whether the navigation drawer is out, on a screen small enough to have one. */
  @Input() menuOpen = false;
  @Output() menuToggle = new EventEmitter<void>();

  private auth = inject(AuthService);
  private router = inject(Router);
  private translate = inject(TranslateService);
  readonly commandRegistry = inject(CommandRegistryService);
  readonly theme = inject(ThemeService);
  readonly help = inject(HelpPanelService);
  readonly assistant = inject(AssistantPanelService);
  readonly nav = inject(NavModel);
  readonly cabinet = inject(CabinetService);
  private readonly lang = toSignal(this.translate.onLangChange.pipe(map((e) => e.lang)),
    { initialValue: this.translate.currentLang || this.translate.getDefaultLang() || 'fr' });
  private readonly tick = signal(0);

  constructor() {
    const timer = setInterval(() => this.tick.update(n => n + 1), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  /** "jeu. 29 oct. · 11:40" in the person's language, on the clinic's clock whatever this computer's says. */
  protected readonly today = computed(() => {
    this.tick();
    const now = clinicNow();
    const day = new Intl.DateTimeFormat(this.lang(), { weekday: 'short', day: '2-digit', month: 'short' }).format(now);
    const time = new Intl.DateTimeFormat(this.lang(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
    return `${day} · ${time}`;
  });

  /** The More menu is out. */
  readonly moreOpen = signal(false);

  /** The Quick actions list is out. */
  readonly quickOpen = signal(false);
  /** Shortcuts to the most frequent starts, from any screen. */
  readonly quickActions: { key: string; link: string; params?: Record<string, number>; icon: IconName }[] = [
    { key: 'DASHBOARD.ACTION_NEW_PATIENT', link: '/patients/register', icon: 'user-plus' },
    { key: 'DASHBOARD.ACTION_SCHEDULE', link: '/schedule', params: { new: 1 }, icon: 'calendar' },
    { key: 'DASHBOARD.ACTION_NEW_INVOICE', link: '/billing/invoices/create', icon: 'receipt' },
    { key: 'DASHBOARD.ACTION_STOCK', link: '/stock', icon: 'box' },
  ];

  protected toggleMore(event: Event): void {
    event.stopPropagation();
    this.quickOpen.set(false);
    this.moreOpen.update(open => !open);
  }

  protected toggleQuick(event: Event): void {
    event.stopPropagation();
    this.moreOpen.set(false);
    this.quickOpen.update(open => !open);
  }

  /** A press anywhere else, or Escape, puts the More menu and the Quick actions away. */
  @HostListener('document:click')
  @HostListener('document:keydown.escape')
  protected closeMore(): void {
    this.moreOpen.set(false);
    this.quickOpen.set(false);
  }
  /** ⌘K on a Mac, iPhone or iPad; Ctrl K everywhere else (UI V2 audit L3). */
  readonly shortcut = /Mac|iPhone|iPad|iPod/i.test((typeof navigator !== 'undefined' && (navigator.platform || navigator.userAgent)) || '') ? '⌘K' : 'Ctrl K';

  readonly displayName = computed(() => {
    const user = this.auth.currentUser();
    return user ? `${user.firstName} ${user.lastName}`.trim() : this.translate.instant('COMMON.WELCOME');
  });

  readonly initials = computed(() => {
    const user = this.auth.currentUser();
    if (!user) return '—';
    return `${user.firstName?.[0] ?? ''}${user.lastName?.[0] ?? ''}`.toUpperCase() || '—';
  });

  readonly roleLabel = computed(() => this.auth.currentUser()?.role ?? '');

  logout(): void {
    this.auth.logout();
    this.router.navigate(['/login']);
  }
}
