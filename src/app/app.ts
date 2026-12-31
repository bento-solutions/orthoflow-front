import { Component, HostListener, Injector, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs/operators';
import { LanguageService } from './core/services/language.service';
import { ToastContainerComponent } from './shared/components/toast/toast-container.component';
import { ConfirmDialogComponent } from './shared/components/confirm-dialog/confirm-dialog.component';
import { CommandPaletteComponent } from './shared/components/command-palette/command-palette.component';
import { LiveRegionComponent } from './shared/components/live-region/live-region.component';
import { SessionExpiryBannerComponent } from './shared/components/session-expiry/session-expiry-banner.component';
import { UploadProgressComponent } from './shared/components/upload-progress/upload-progress.component';
import { EmergencyButtonComponent } from './shared/components/emergency-button/emergency-button.component';
import { CommandRegistryService } from './core/services/command-registry.service';
import { registerAppCommands } from './core/services/register-app-commands';
import { HelpPanelService } from './core/services/help-panel.service';
import { ThemeService } from './core/services/theme.service';
import { ScrollRegionsService } from './core/services/scroll-regions.service';
import { FocusRecoveryService } from './core/services/focus-recovery.service';
import { AuthService } from './core/services/auth.service';
import type { VoiceOrchestratorService } from './core/voice/voice-orchestrator.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    RouterOutlet,
    ToastContainerComponent,
    ConfirmDialogComponent,
    CommandPaletteComponent,
    LiveRegionComponent,
    SessionExpiryBannerComponent,
    EmergencyButtonComponent,
    UploadProgressComponent,
  ],
  // The voice HUD is deliberately *not* here. It used to be mounted at the
  // app root, which put a listening indicator and a live microphone on every
  // screen in the application. Dictation only means anything inside a patient
  // dossier — that is the only context in which "add a finding to sixteen"
  // has a referent — so the HUD lives there now, and the session cannot be
  // started from anywhere else.
  // The emergency button comes before the page: on a phone it takes its place at the top of it.
  template: `@if (showStandaloneEmergency()) {
      <!-- Backed with the page's own colour, so the strip it takes on a phone reads as part of the page. -->
      <app-emergency-button class="block" [class]="emergencyBackdrop()" />
    }
    <router-outlet />
    <app-toast-container />
    <app-confirm-dialog />
    <app-command-palette />
    <app-live-region />
    <app-session-expiry-banner />
    <app-upload-progress />`,
})
export class App {
  private readonly injector = inject(Injector);
  private readonly auth = inject(AuthService);
  /** The voice engine, once {@link loadVoice} has fetched it. Nothing can be listening before that. */
  private voice: VoiceOrchestratorService | null = null;
  private voiceLoad: Promise<VoiceOrchestratorService> | null = null;
  private readonly currentUrl = signal('');
  // PublicShellComponent already renders <app-emergency-button /> for /book and /public/*;
  // this mounts it on the other public entry pages (/landing, /login, password recovery).
  protected readonly showStandaloneEmergency = computed(() => {
    const path = this.currentUrl().split(/[?#]/)[0];
    return path === '/landing' || path === '/login' || path === '/forgot-password' || path === '/reset-password';
  });

  protected readonly emergencyBackdrop = computed(() =>
    this.currentUrl().startsWith('/landing') ? 'bg-white' : 'bg-[rgb(var(--ink-50))]');

  constructor(
    private languageService: LanguageService,
    private commandRegistry: CommandRegistryService,
    private router: Router,
    help: HelpPanelService,
    theme: ThemeService,
  ) {
    this.currentUrl.set(this.router.url);
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      takeUntilDestroyed(),
    ).subscribe(e => {
      this.currentUrl.set(e.urlAfterRedirects);
      // The first screen is up: fetch the voice engine now, before anyone can start a consultation.
      if (this.auth.isAuthenticated()) this.loadVoice().catch(err => console.error('Voice engine not loaded', err));
    });
    registerAppCommands(this.commandRegistry, this.router, help, theme);
    inject(ScrollRegionsService).start();
    inject(FocusRecoveryService).start();
  }

  /** Fetched once. After a failure (offline), the next screen opened tries again. */
  private loadVoice(): Promise<VoiceOrchestratorService> {
    return this.voiceLoad ??= import('./core/voice/start-voice').then(
      m => (this.voice = m.startVoice(this.injector)),
      err => { this.voiceLoad = null; throw err; },
    );
  }

  /**
   * ⌘K opens the command palette; ⌘⇧V toggles one-shot listening, which is
   * still useful outside an examination (and on a machine where the dentist
   * is at the keyboard). During an examination the wake word is the trigger,
   * because their hands are not free. Enter and Escape answer a pending
   * confirmation without reaching for the mouse.
   */
  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    const mod = event.metaKey || event.ctrlKey;

    if (mod && event.shiftKey && event.key.toLowerCase() === 'v') {
      event.preventDefault();
      void this.loadVoice().then(voice => voice.toggleListening(), () => undefined);
      return;
    }

    if (mod && !event.shiftKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.commandRegistry.toggle();
      return;
    }

    if (this.voice?.confirmation()) {
      // Only when focus isn't in a text field, so typing a note that happens
      // to end with Enter cannot confirm a clinical write by accident.
      const target = event.target as HTMLElement | null;
      const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
      if (typing) return;

      if (event.key === 'Enter') {
        event.preventDefault();
        void this.voice.confirmPending();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        void this.voice.rejectPending();
      }
    }
  }
}
