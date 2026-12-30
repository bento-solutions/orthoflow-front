import { IconComponent } from '../../ui/icon.component';
import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { VoiceContextService } from '../../../core/voice/voice-context.service';
import { VoiceOrchestratorService, pendingSummary } from '../../../core/voice/voice-orchestrator.service';
import { VoiceSessionService } from '../../../core/voice/voice-session.service';
import { spokenLanguage, spokenQuestion } from '../../../core/voice/voice-vocabulary';
import { sessionStatusKey } from './voice-session-panel.component';

/**
 * The recording control, pinned to the bottom of the screen for as long as a
 * session runs.
 *
 * It replaces the floating voice HUD, which on a phone sat on top of the
 * dossier's content, expanded into a panel taller than the viewport, and put
 * the microphone button where a thumb could not reliably reach it. The dock
 * is one row: a microphone button whose ring moves with the input level (the
 * proof, at a glance, that it hears), what the assistant is doing and last
 * understood, and End. It is the persistent recording indicator the room
 * needs, and it stays reachable from any tab of the dossier.
 */
@Component({
  selector: 'app-voice-session-dock',
  standalone: true,
  imports: [IconComponent, TranslateModule],
  template: `
    @if (session.isActive()) {
      <div class="dock no-print" role="region" [attr.aria-label]="'VOICE.PANEL_TITLE' | translate">
        <button type="button" class="dock-mic"
                [class.live]="live()" [class.off]="!voice.examinationMode() || voice.paused()"
                [style.--level]="live() ? voice.inputLevel() : 0"
                (click)="toggle()"
                [attr.aria-label]="micLabel() | translate">
          <app-icon class="mi" [name]="micIcon()" size="1em" />
        </button>

        <button type="button" class="dock-status" (click)="openPanel.emit()"
                [attr.aria-current]="onVoiceTab() ? 'page' : null">
          <span class="dock-line1">{{ statusKey() | translate }}</span>
          @if (ticker(); as text) {
            <span class="dock-line2">{{ text }}</span>
          }
        </button>

        <span class="dock-wave" [class.live]="live()" aria-hidden="true">
          @for (h of bars; track $index) { <span [style.height.px]="h" [style.animation-delay.s]="($index % 9) * -0.13"></span> }
        </span>

        @if (voice.buffered().length) {
          <span class="dock-count" [attr.aria-label]="'VOICE.ENTRIES' | translate: { count: voice.buffered().length }">
            {{ voice.buffered().length }}
          </span>
        }

        <button type="button" class="dock-end" (click)="end()" [disabled]="session.busy()">
          <app-icon class="mi" name="stop" size="1em" />
          <span class="dock-end-label">{{ (session.busy() ? 'VOICE.ENDING' : 'VOICE.END') | translate }}</span>
        </button>
      </div>
    }
  `,
  styles: [`
    /* The floating voice bar of the steel design: an ink pill at the bottom centre. */
    .dock {
      position: fixed; z-index: 1100;
      inset-inline: .5rem; bottom: calc(1.5rem + env(safe-area-inset-bottom, 0px));
      margin-inline: auto; max-width: 37.75rem;
      display: flex; align-items: center; gap: .75rem;
      height: 2.75rem; padding-inline: .25rem .375rem; border-radius: var(--radius-full);
      background: var(--surface-inverse); color: var(--text-inverse);
      box-shadow: var(--shadow-md);
    }

    .dock-mic {
      --level: 0;
      width: 2.25rem; height: 2.25rem; border-radius: 50%; border: none; flex-shrink: 0; cursor: pointer;
      display: flex; align-items: center; justify-content: center;
      background: rgb(var(--periwinkle)); color: rgb(21 22 23);
      box-shadow: 0 0 0 calc(2px + var(--level) * 6px) rgb(var(--periwinkle) / .35);
      transition: box-shadow 80ms linear, background .15s;
    }
    .dock-mic.off { background: rgb(var(--on-inverse) / .15); color: rgb(var(--on-inverse)); box-shadow: none; }
    .dock-mic app-icon.mi { font-size: var(--text-lg); }

    .dock-status {
      flex: 0 1 auto; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: .125rem;
      background: none; border: none; color: inherit; cursor: pointer; text-align: start; padding: 0;
      justify-content: center;
    }
    .dock-line1 { font-weight: 600; font-size: var(--text-3xs); letter-spacing: .18em; text-transform: uppercase; color: rgb(var(--periwinkle)); line-height: 1; }
    .dock-line2 {
      font-size: var(--text-sm); color: rgb(var(--on-inverse)); line-height: 1.2; max-width: 100%;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }

    /* Moves only while the microphone is live: it means "listening", and stops when listening stops. */
    .dock-wave { flex: 1 1 3rem; min-width: 0; height: 1.5rem; display: flex; align-items: center; justify-content: center; gap: 2px; overflow: hidden; }
    .dock-wave span { width: 1.5px; flex: none; border-radius: var(--radius-full); background: rgb(var(--on-inverse) / .55); transform-origin: center; }
    .dock-wave.live span { animation: dock-wave 1.2s var(--ease-in-out) infinite; }
    @keyframes dock-wave { 0%, 100% { transform: scaleY(.35); } 50% { transform: scaleY(1); } }

    .dock-count {
      height: 2rem; border-radius: var(--radius-full); padding: 0 .75rem; flex-shrink: 0;
      display: inline-flex; align-items: center; gap: .375rem;
      background: rgb(var(--on-inverse) / .1); color: rgb(var(--on-inverse)); font-weight: 500; font-size: var(--text-xs); font-variant-numeric: tabular-nums;
    }
    .dock-count::before { content: ''; width: 5px; height: 5px; border-radius: 50%; background: rgb(var(--ember)); }

    .dock-end {
      display: inline-flex; align-items: center; gap: .375rem; flex-shrink: 0; cursor: pointer;
      height: 2rem; padding: 0 .75rem; border-radius: var(--radius-full); border: none;
      background: rgb(var(--on-inverse) / .1); color: rgb(var(--on-inverse)); font-weight: 500; font-size: var(--text-xs);
    }
    .dock-end:hover { background: rgb(var(--on-inverse) / .2); }
    .dock-end:disabled { opacity: .7; cursor: default; }
    .dock-end app-icon.mi { font-size: var(--text-md); }

    .dock button:focus-visible { outline: 2px solid rgb(var(--on-inverse)); outline-offset: 2px; }

    @media (max-width: 520px) { .dock-end-label, .dock-wave { display: none; } .dock-status { flex: 1; } }
    @media (prefers-reduced-motion: reduce) { .dock-mic { transition: none; } .dock-wave.live span { animation: none; } }
  `],
})
export class VoiceSessionDockComponent {
  voice = inject(VoiceOrchestratorService);
  session = inject(VoiceSessionService);
  private context = inject(VoiceContextService);

  /** The voice tab is showing, so the status button is already where it leads. */
  onVoiceTab = input(false);
  openPanel = output<void>();
  /** The microphone is off and the dentist tapped it — resume, inside the tap. */
  resume = output<void>();

  /** Heights of the waveform's ticks: fixed, so it looks the same every time. */
  protected readonly bars = Array.from({ length: 46 }, (_, i) => 4 + Math.round(16 * Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.23))));

  private now = signal(Date.now());

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  live = computed(() => this.voice.examinationMode() && !this.voice.paused() && !this.voice.microphoneSuspended());

  statusKey = computed(() =>
    sessionStatusKey(this.voice, (this.voice.awakeUntil() ?? 0) > this.now()));

  /** The last result if it is fresh, otherwise what was last heard. */
  ticker = computed(() => {
    const language = spokenLanguage(this.context.locale());
    const question = this.voice.clarification()?.question;
    if (question) return spokenQuestion(question, language).text;
    const pending = this.voice.confirmation();
    if (pending) return pendingSummary(pending, language);
    const outcome = this.voice.outcome();
    if (outcome && this.now() - outcome.at < 12_000) return outcome.message;
    return this.voice.transcript() || null;
  });

  micIcon = computed(() => {
    if (!this.voice.examinationMode()) return 'mic_off';
    if (this.voice.microphoneSuspended()) return 'touch_app';
    return this.voice.paused() ? 'play_arrow' : 'mic';
  });

  micLabel = computed(() => {
    if (!this.voice.examinationMode()) return 'VOICE.RESUME';
    if (this.voice.microphoneSuspended()) return 'VOICE.MIC_SUSPENDED';
    return this.voice.paused() ? 'VOICE.RESUME_SHORT' : 'VOICE.PAUSE';
  });

  toggle(): void {
    if (!this.voice.examinationMode()) {
      this.resume.emit();
      return;
    }
    if (this.voice.microphoneSuspended()) {
      this.voice.resumeMicrophone();
      return;
    }
    this.voice.setPaused(!this.voice.paused());
  }

  end(): void {
    this.openPanel.emit();
    void this.session.end();
  }
}
