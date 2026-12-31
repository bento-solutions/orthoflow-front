import { Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { AssistantPanelService } from '../../core/assistant/assistant-panel.service';
import { HandsFreePreferencesService } from '../../core/hands-free/hands-free-preferences.service';
import { HandsFreeService } from '../../core/hands-free/hands-free.service';
import { HelpPanelService } from '../../core/services/help-panel.service';
import { VoiceSessionService } from '../../core/voice/voice-session.service';
import { IconComponent, IconName } from '../../shared/ui/icon.component';
import { HandsFreeCardComponent } from '../hands-free-bar/hands-free-card.component';

/** Slid this far from where it went down, the finger cancels. */
const CANCEL_PX = 72;
const TIP_KEY = 'vocaldent_talk_tip';
const TEXT_FIELD = 'textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="file"]):not([type="range"])';

function tipSeen(): boolean {
  try { return localStorage.getItem(TIP_KEY) === '1'; } catch { return false; }
}

/**
 * The assistant on a phone: one button under the thumb. Held, it listens until the finger lifts, and
 * sliding away cancels; tapped, it listens until a pause or a second tap. The microphone is open only
 * then. What was understood, done or asked is shown above it, in the conversation the panel shares.
 */
@Component({
  selector: 'app-talk-button',
  standalone: true,
  imports: [TranslateModule, IconComponent, HandsFreeCardComponent],
  template: `
    @if (shown()) {
      <section class="talk" [style.left]="beyond().left" [style.right]="beyond().right" [style.bottom]="beyond().bottom" [attr.aria-label]="'TALK.TITLE' | translate">
        @if (cardOpen()) {
          <app-hands-free-card class="talk-card" [touch]="true" />
        } @else if (tip()) {
          <div class="talk-tip animate-scale-in rounded-card bg-card p-4 shadow-xl">
            <div class="min-w-0 flex-1">
              <p class="text-md font-medium text-ink-900">{{ 'TALK.TIP_TITLE' | translate }}</p>
              <p class="mt-1 text-base text-ink-600">{{ 'TALK.TIP_BODY' | translate }}</p>
            </div>
            <button type="button" class="btn btn-ghost btn-icon -me-2 -mt-2" (click)="closeTip()" [attr.aria-label]="'COMMON.CLOSE' | translate"><app-icon name="close" [size]="15" /></button>
          </div>
        }
        <div class="talk-caption rounded-full bg-card shadow-lg" [class.is-empty]="!caption()" [class.is-problem]="!!problem()">
          <p id="talk-status" class="text-sm font-medium" role="status">@if (caption(); as key) { {{ key | translate: { name: prefs.preferences().name } }} }</p>
          @if (service.turnKind() === 'tapped') {
            <button type="button" class="btn btn-ghost btn-icon -me-2" (click)="service.drop()" [attr.aria-label]="'COMMON.CANCEL' | translate"><app-icon name="close" [size]="14" /></button>
          }
        </div>
        <button type="button" class="talk-button" data-testid="talk-button" [class.is-live]="live()" [class.is-armed]="armed()" [class.is-working]="working()"
          [attr.aria-label]="label() | translate" aria-describedby="talk-status"
          (pointerdown)="down($event)" (pointermove)="move($event)" (pointerup)="up($event)" (pointercancel)="lost()"
          (keydown)="key($event)" (keyup)="key($event)" (click)="click()" (contextmenu)="$event.preventDefault()">
          @if (live()) { <span class="talk-ring" [style.transform]="'scale(' + ring() + ')'" aria-hidden="true"></span> }
          <app-icon [name]="icon()" [size]="26" />
        </button>
      </section>
    }
  `,
  styles: [`
    .talk { position: fixed; z-index: var(--z-drawer); inset-inline: .75rem; bottom: calc(.75rem + var(--consultation-drawer-height) + env(safe-area-inset-bottom, 0px)); display: grid; grid-template-columns: minmax(0, 1fr); justify-items: center; gap: .625rem; pointer-events: none; }
    .talk > * { pointer-events: auto; }
    .talk-card, .talk-tip { width: 100%; max-width: 26rem; }
    .talk-tip { display: flex; align-items: flex-start; gap: .5rem; }
    .talk-caption { display: flex; align-items: center; gap: .25rem; max-width: 100%; min-height: 2.25rem; padding: .375rem 1rem; color: var(--text); text-align: center; }
    /* Kept in the page while empty: a live region is only read out when it was already there. */
    .talk-caption.is-empty { position: absolute; width: 1px; height: 1px; min-height: 0; padding: 0; overflow: hidden; clip-path: inset(50%); }
    .talk-caption.is-problem { color: var(--status-critical-text); }
    .talk-button {
      position: relative; isolation: isolate; display: grid; place-items: center; width: 3.75rem; height: 3.75rem; border-radius: var(--radius-full);
      background: var(--surface-inverse); color: var(--text-inverse); box-shadow: var(--shadow-xl), 0 0 0 4px var(--surface-raised);
      /* The press is ours: no scrolling, no text selection, no long-press menu under the finger. */
      touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent;
      transition: transform var(--dur-2) var(--ease-spring), background-color var(--dur-1) var(--ease-out);
    }
    .talk-button.is-live { transform: scale(1.12); background: var(--action); color: rgb(var(--on-inverse)); }
    .talk-button.is-armed { transform: scale(.94); background: var(--danger); color: rgb(var(--on-inverse)); }
    .talk-button.is-working { opacity: .85; }
    .talk-ring { position: absolute; inset: 0; z-index: -1; border-radius: inherit; background: rgb(var(--petrol-500) / .28); transition: transform 80ms linear; }
    .is-armed .talk-ring { background: rgb(var(--critical-500) / .28); }
    @media (prefers-reduced-motion: reduce) { .talk-ring { display: none; } .talk-button { transition: none; } }
    @media print { .talk { display: none; } }
  `],
})
export class TalkButtonComponent {
  protected readonly service = inject(HandsFreeService);
  protected readonly prefs = inject(HandsFreePreferencesService);
  private readonly panel = inject(AssistantPanelService);
  private readonly help = inject(HelpPanelService);
  private readonly session = inject(VoiceSessionService);

  /** Something of the layout covers the page: the menu. */
  readonly away = input(false);

  private readonly typing = signal(false);
  protected readonly armed = signal(false);
  protected readonly tip = signal(!tipSeen());

  protected readonly live = computed(() => this.service.turnKind() !== null);
  protected readonly working = computed(() => this.service.state() === 'thinking');
  /** Out of the way of the keyboard, the panels, and whatever else has the microphone. */
  protected readonly shown = computed(() => this.live() || this.working()
    ? !this.panel.open()
    : !this.away() && !this.panel.open() && !this.help.open() && !this.typing() && !this.session.isActive() && !['off', 'standby'].includes(this.service.state()));
  protected readonly cardOpen = computed(() => !!this.service.heard() || !!this.service.reply());
  protected readonly ring = computed(() => (1.1 + Math.min(1, this.service.level() * 3) * 0.6).toFixed(2));

  protected readonly problem = computed(() => {
    const problem = this.service.problem();
    // Those about the name and the keys are for the computer's bar.
    return this.live() || this.working() || problem === 'NO_LOCAL' || problem === 'CONSULTATION' ? null : problem;
  });
  protected readonly caption = computed<string | null>(() => {
    if (this.armed()) return 'TALK.LET_GO_CANCEL';
    const turn = this.service.turnKind();
    if (turn) return turn === 'held' ? 'TALK.LET_GO_SEND' : 'TALK.TAP_SEND';
    const problem = this.problem();
    if (problem) return problem === 'NOT_HEARD' ? 'TALK.NOT_HEARD' : `HANDS_FREE.PROBLEM.${problem}`;
    const state = this.service.state();
    return ['thinking', 'speaking', 'waiting', 'listening'].includes(state) ? `HANDS_FREE.STATE.${state.toUpperCase()}` : null;
  });
  protected readonly icon = computed<IconName>(() => (this.armed() ? 'close' : this.working() ? 'stop-circle' : this.service.state() === 'speaking' ? 'volume' : 'mic'));
  protected readonly label = computed(() => (this.working() ? 'HANDS_FREE.KEY.CANCEL' : this.live() ? 'TALK.SEND' : 'TALK.BUTTON'));

  /** How far the visible part of the page ends before the page does, in px; null when it is the whole of it. */
  private readonly outside = signal<{ left: number; right: number; below: number } | null>(null);
  protected readonly beyond = computed(() => {
    const out = this.outside();
    if (!out) return { left: null, right: null, bottom: null };
    return { left: `${Math.round(out.left + 12)}px`, right: `${Math.round(out.right + 12)}px`, bottom: `calc(.75rem + ${Math.max(0, Math.round(out.below))}px + var(--consultation-drawer-height))` };
  });

  private from: { x: number; y: number; stops: boolean } | null = null;
  private touchedAt = 0;

  constructor() {
    this.service.button.set(true);
    const root = document.documentElement.style;
    effect(() => {
      if (this.shown()) root.setProperty('--talk-button-height', '4.5rem');
      else root.removeProperty('--talk-button-height');
    });
    // Felt as well as seen: the thumb covers the button. (iPhones do not vibrate for a page.)
    let was: string | null = null;
    effect(() => {
      const turn = this.service.turnKind();
      if (turn && !was) navigator.vibrate?.(12);
      was = turn;
    });
    // Used once, it needs no explaining.
    effect(() => {
      if (this.service.heard()) untracked(() => this.closeTip());
    });
    const listening = new AbortController();
    // A page wider than the phone makes the browser lay fixed things out on that width, below the edge of the glass.
    const view = window.visualViewport;
    const anchor = () => {
      const out = !!view && view.scale < 1.05 && window.innerWidth - view.width > 1;
      this.outside.set(out ? { left: view.offsetLeft, right: window.innerWidth - view.offsetLeft - view.width, below: window.innerHeight - view.offsetTop - view.height } : null);
    };
    anchor();
    view?.addEventListener('resize', anchor, { signal: listening.signal });
    view?.addEventListener('scroll', anchor, { signal: listening.signal });
    const onFocus = () => this.typing.set(!!document.activeElement?.matches(TEXT_FIELD));
    document.addEventListener('focusin', onFocus, { signal: listening.signal });
    document.addEventListener('focusout', () => queueMicrotask(onFocus), { signal: listening.signal });
    inject(DestroyRef).onDestroy(() => {
      listening.abort();
      root.removeProperty('--talk-button-height');
      this.service.drop();
      this.service.button.set(false);
    });
  }

  protected down(event: PointerEvent): void {
    if (!event.isPrimary || event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    this.armed.set(false);
    this.from = { x: event.clientX, y: event.clientY, stops: this.working() };
    if (!this.from.stops) void this.service.press();
  }

  protected move(event: PointerEvent): void {
    if (!this.from || this.from.stops || !event.isPrimary) return;
    this.armed.set(this.live() && Math.hypot(event.clientX - this.from.x, event.clientY - this.from.y) > CANCEL_PX);
  }

  protected up(event: PointerEvent): void {
    if (!this.from || !event.isPrimary) return;
    const { stops } = this.from;
    const cancels = this.armed();
    this.lift();
    if (stops) this.service.act('cancel');
    else if (cancels) this.service.drop();
    else this.service.release();
  }

  /** The browser took the finger: its permission question on the first press, or a call. */
  protected lost(): void {
    if (!this.from) return;
    const { stops } = this.from;
    this.lift();
    if (!stops) this.service.interrupted();
  }

  private lift(): void {
    this.from = null;
    this.armed.set(false);
    this.touchedAt = Date.now();
  }

  protected key(event: KeyboardEvent): void {
    if (event.code !== 'Space' && event.code !== 'Enter') return;
    event.preventDefault();
    if (event.repeat) return;
    if (event.type === 'keyup') this.service.release();
    else if (this.working()) this.service.act('cancel');
    else void this.service.press();
  }

  /** A screen reader's double tap is a click alone: it starts, and the next one sends. */
  protected click(): void {
    if (Date.now() - this.touchedAt < 700) return;
    if (this.working()) {
      this.service.act('cancel');
      return;
    }
    void this.service.press();
    this.service.release();
  }

  protected closeTip(): void {
    this.tip.set(false);
    try { localStorage.setItem(TIP_KEY, '1'); } catch { /* storage blocked: it stays closed for this visit */ }
  }
}
