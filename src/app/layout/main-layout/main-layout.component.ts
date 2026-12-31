import { Component, DestroyRef, ElementRef, HostListener, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs/operators';
import { AnnouncerService } from '../../core/services/announcer.service';
import { NavCounts } from '../../core/services/nav-counts.service';
import { SidebarComponent } from '../sidebar/sidebar.component';
import { HeaderComponent } from '../header/header.component';
import { BreadcrumbsComponent } from '../breadcrumbs/breadcrumbs.component';
import { TranslateModule } from '@ngx-translate/core';
import { HelpPanelComponent } from '../help-panel/help-panel.component';
import { AssistantPanelComponent } from '../assistant-panel/assistant-panel.component';
import { AssistantPanelService } from '../../core/assistant/assistant-panel.service';
import { HandsFreeBarComponent } from '../hands-free-bar/hands-free-bar.component';
import { DocumentViewerComponent } from '../document-viewer/document-viewer.component';
import { DocumentViewerService } from '../../core/assistant/document-viewer.service';
import { HandsFreePreferencesService } from '../../core/hands-free/hands-free-preferences.service';
import { FirstRunService } from '../../core/help/first-run';
import { InstallService } from '../../core/install/install.service';
import { PhoneScreenService } from '../../core/services/phone-screen.service';
import { InstallPromptComponent } from '../install-prompt/install-prompt.component';
import { TalkButtonComponent } from '../talk-button/talk-button.component';
import { FirstRunDialogComponent } from '../first-run-dialog/first-run-dialog.component';

@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [RouterLink, RouterOutlet, SidebarComponent, HeaderComponent, BreadcrumbsComponent, HelpPanelComponent, DocumentViewerComponent, AssistantPanelComponent, HandsFreeBarComponent, TalkButtonComponent, InstallPromptComponent, FirstRunDialogComponent, TranslateModule],
  template: `
    <!-- A real link would leave the app: the address has a <base>, so #main-content would resolve against it. -->
    <a href="#main-content" class="skip-link" (click)="skipToContent($event)">{{ 'COMMON.SKIP_TO_CONTENT' | translate }}</a>

    <div class="app-backdrop relative">
      <!-- The navigation is the top bar's pills from 1024 px; below, this drawer. -->
      <app-sidebar #sidebar class="no-print hidden" [class.mobile-open]="isMobileMenuOpen()" [drawer]="true" (helpAsked)="closeMobileMenu()" />

      @if (isMobileMenuOpen()) {
        <!-- One level under the drawer: at the same level it came later in the page, and took every press on the menu. -->
        <div
          class="animate-fade fixed inset-0 z-[29] bg-black/50 backdrop-blur-[2px] lg:hidden"
          (click)="closeMobileMenu()"
          aria-hidden="true"
        ></div>
      }

      <div class="app-frame">
        <app-header class="no-print" [menuOpen]="isMobileMenuOpen()" (menuToggle)="toggleMobileMenu()" />
        <main #main id="main-content" tabindex="-1">
          <app-breadcrumbs class="no-print mb-[1.875rem] mt-8 md:mt-11" />
          @if (counts.urgentInbox() > 0) {
            <div role="alert" data-testid="urgent-whatsapp-banner"
                 class="no-print hatch-ember mb-4 flex flex-wrap items-center justify-between gap-3 rounded-card px-5 py-3 text-sm text-ink-900">
              <div class="flex items-center gap-2 font-semibold">
                <span class="rounded-full bg-critical-600 px-2.5 py-0.5 text-2xs font-semibold uppercase text-white">{{ 'COM.INBOX.URGENT_BADGE' | translate }}</span>
                <span>{{ 'COM.INBOX.URGENT_BANNER' | translate: { count: counts.urgentInbox() } }}</span>
              </div>
              <a routerLink="/communication" class="btn btn-sm btn-primary no-underline">
                {{ 'COM.INBOX.VIEW_INBOX' | translate }}
              </a>
            </div>
          }
          <router-outlet />
        </main>
      </div>
    </div>
    <app-help-panel class="no-print" />
    <!-- A document the assistant shows; before the assistant, which stays above it. -->
    @defer (when documents.shown()) {
      <app-document-viewer class="no-print" />
    }
    <!-- The assistant: fetched the first time someone opens it, then kept, so its conversation stays. -->
    @defer (when assistant.open()) {
      <app-assistant-panel class="no-print" />
    }
    <!-- The same assistant without hands, for someone who turned it on at this computer. -->
    @defer (when handsFree.enabled() && assistant.offered() && !phone()) {
      @if (handsFree.enabled() && assistant.offered() && !phone()) { <app-hands-free-bar class="no-print" /> }
    }
    <!-- On a phone, the assistant under the thumb: nothing to turn on, the microphone is open only while it is pressed. -->
    @defer (when phone() && assistant.offered()) {
      @if (phone() && assistant.offered()) { <app-talk-button class="no-print" [away]="isMobileMenuOpen()" /> }
    }
    @defer (when install.open()) {
      <app-install-prompt class="no-print" />
    }
    <!-- The first-login guide's welcome card: its code is only fetched for someone it is offered to. -->
    @defer (when firstRun.offer()) {
      <app-first-run-dialog class="no-print" />
    }
  `,
  styles: [`
    :host ::ng-deep .mobile-open {
      display: block !important;
      position: fixed;
      inset-inline-start: 0;
      top: 0;
      bottom: 0;
      z-index: var(--z-drawer);
      width: 248px;
      /* The drawer docks at inset-inline-start, which resolves to the right
         edge in RTL — so "off-screen" is +100% in RTL and -100% in LTR.
         translateX has no logical equivalent, so direction is picked from
         the document dir instead. */
      --slide-offset: -100%;
      animation: slide-in var(--dur-4) var(--ease-out);
    }

    :host-context([dir='rtl']) ::ng-deep .mobile-open {
      --slide-offset: 100%;
    }

    @keyframes slide-in {
      from { transform: translateX(var(--slide-offset)); }
      to   { transform: translateX(0); }
    }

    @media (prefers-reduced-motion: reduce) {
      :host ::ng-deep .mobile-open { animation: none; }
    }
  `],
})
export class MainLayoutComponent {
  readonly isMobileMenuOpen = signal(false);

  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');
  private readonly sidebar = viewChild.required('sidebar', { read: ElementRef<HTMLElement> });
  private readonly announcer = inject(AnnouncerService);
  protected readonly counts = inject(NavCounts);
  protected readonly firstRun = inject(FirstRunService);
  protected readonly assistant = inject(AssistantPanelService);
  protected readonly documents = inject(DocumentViewerService);
  protected readonly handsFree = inject(HandsFreePreferencesService);
  protected readonly install = inject(InstallService);
  protected readonly phone = inject(PhoneScreenService).phone;
  private currentPath = '';

  constructor() {
    inject(Router).events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      takeUntilDestroyed(inject(DestroyRef)),
    ).subscribe((event) => this.onNavigated(event));
  }

  /**
   * A browser moves focus and reads the title when a page loads; a route change does neither on
   * its own, and focus would stay on a link in the rail, or be lost with a button that is gone.
   * The very first navigation is a real page load, which the browser has already taken care of.
   * A change of query alone is the same screen.
   */
  private onNavigated(event: NavigationEnd): void {
    const path = event.urlAfterRedirects.split(/[?#]/)[0];
    const samePage = path === this.currentPath;
    this.currentPath = path;
    if (!samePage) {
      // Once the screen has drawn, so the welcome card does not arrive before the page it talks about.
      setTimeout(() => void this.firstRun.consider(event.urlAfterRedirects), 800);
    }
    if (samePage || event.id === 1) return;
    this.isMobileMenuOpen.set(false);
    this.main().nativeElement.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    this.announcer.announce(document.title);
  }

  protected skipToContent(event: Event): void {
    event.preventDefault();
    this.main().nativeElement.focus();
  }

  toggleMobileMenu(): void {
    if (this.isMobileMenuOpen()) {
      this.closeMobileMenu();
      return;
    }
    this.isMobileMenuOpen.set(true);
    // Into the drawer, which comes first in the page and would otherwise be behind where focus is.
    queueMicrotask(() => this.sidebar().nativeElement.querySelector('a')?.focus());
  }

  @HostListener('document:keydown.escape')
  protected closeMobileMenu(): void {
    if (!this.isMobileMenuOpen()) return;
    this.isMobileMenuOpen.set(false);
    document.querySelector<HTMLElement>('[data-menu-toggle]')?.focus();
  }
}
