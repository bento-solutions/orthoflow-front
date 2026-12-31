import { Component, DestroyRef, computed, inject } from '@angular/core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AssistantPanelService } from '../../core/assistant/assistant-panel.service';
import { AssistantService } from '../../core/assistant/assistant.service';
import { HandsFreePreferencesService } from '../../core/hands-free/hands-free-preferences.service';
import { HandsFreeService } from '../../core/hands-free/hands-free.service';
import { HotkeyLabelPipe } from '../../shared/pipes/hotkey-label.pipe';
import { IconComponent, IconName } from '../../shared/ui/icon.component';
import { AssistantStepsComponent } from '../assistant-panel/assistant-steps.component';

/**
 * The assistant used hands-free: a small bar in the corner that says whether the microphone is open
 * and what for, and opens by itself when the assistant is called. What it did, or asks to do, is shown
 * with every value, like in the panel; the two share one conversation.
 */
@Component({
  selector: 'app-hands-free-bar',
  standalone: true,
  imports: [TranslateModule, IconComponent, AssistantStepsComponent, HotkeyLabelPipe],
  template: `
    <section class="hf" [attr.aria-label]="'HANDS_FREE.TITLE' | translate">
      @if (open()) {
        <div class="hf-card animate-scale-in space-y-2 rounded-card bg-card p-4 shadow-xl">
          <div class="flex items-start gap-2">
            <p class="min-w-0 flex-1 text-sm text-ink-600" dir="auto">
              @if (service.heard()) { « {{ service.heard() }} » } @else { {{ 'HANDS_FREE.SAY_IT' | translate }} }
            </p>
            <button type="button" class="btn btn-ghost btn-icon btn-icon-xs" (click)="panel.show()" [attr.aria-label]="'HANDS_FREE.OPEN_CHAT' | translate" [title]="'HANDS_FREE.OPEN_CHAT' | translate"><app-icon name="message" [size]="13" /></button>
            @if (service.state() !== 'thinking' && !pending()) {
              <button type="button" class="btn btn-ghost btn-icon btn-icon-xs" (click)="service.dismiss()" [attr.aria-label]="'COMMON.CLOSE' | translate"><app-icon name="close" [size]="13" /></button>
            }
          </div>
          @if (service.reply(); as r) {
            <div class="hf-answer space-y-2">
              @if (r.error) {
                <p class="flex items-start gap-2 text-base text-critical-700"><app-icon name="alert-circle" [size]="14" class="mt-0.5" />{{ errorKey(r.error) | translate }}</p>
              }
              @if (r.text) { <p class="whitespace-pre-line text-base text-ink-900" dir="auto">{{ r.text }}</p> }
              @for (failed of failures(); track $index) {
                <p class="flex items-start gap-2 text-sm text-critical-700"><app-icon name="alert-circle" [size]="13" class="mt-0.5" /><span dir="auto">{{ failed.message || ('ASSISTANT.' + (failed.skipped ? 'NOT_RUN' : 'NOT_DONE') | translate) }}</span></p>
              }
              @if (r.ran; as ran) { <app-assistant-steps [steps]="ran.steps" heading="ASSISTANT.RAN" /> }
              @if (r.proposal; as p) {
                @if (pending()) {
                  <app-assistant-steps [steps]="p.steps" heading="ASSISTANT.WILL_WRITE">
                    <div class="mt-3 flex gap-2">
                      <button type="button" class="btn btn-primary btn-sm flex-1" [disabled]="chat.busy()" (click)="service.confirm()"><app-icon name="check" [size]="13" /> {{ 'COMMON.CONFIRM' | translate }}</button>
                      <button type="button" class="btn btn-secondary btn-sm flex-1" [disabled]="chat.busy()" (click)="service.decline()">{{ 'COMMON.CANCEL' | translate }}</button>
                    </div>
                  </app-assistant-steps>
                }
              }
            </div>
          }
        </div>
      }
      <div class="hf-pill rounded-full bg-card shadow-lg" [class.is-open]="service.state() === 'listening'">
        <button type="button" class="hf-talk" [disabled]="service.state() === 'thinking' || service.state() === 'standby'" (click)="service.talk()"
          [attr.aria-label]="'HANDS_FREE.KEY.TALK' | translate" [title]="('HANDS_FREE.KEY.TALK' | translate) + ' · ' + (prefs.preferences().hotkeys.talk | hotkeyLabel)">
          <span class="hf-ring" [style.transform]="'scale(' + ring() + ')'" aria-hidden="true"></span>
          <app-icon [name]="icon()" [size]="16" />
        </button>
        <p class="min-w-0 flex-1 text-sm leading-tight text-ink-900" role="status">{{ status() | translate: { name: prefs.preferences().name } }}</p>
        <button type="button" class="btn btn-ghost btn-icon btn-icon-xs" [attr.aria-pressed]="prefs.here().listening" (click)="service.act('listen')"
          [attr.aria-label]="'HANDS_FREE.KEY.LISTEN' | translate" [title]="('HANDS_FREE.KEY.LISTEN' | translate) + ' · ' + (prefs.preferences().hotkeys.listen | hotkeyLabel)">
          <app-icon [name]="prefs.here().listening ? 'pause-circle' : 'play'" [size]="14" />
        </button>
        <button type="button" class="btn btn-ghost btn-icon btn-icon-xs" (click)="prefs.setHere({ enabled: false })" [attr.aria-label]="'HANDS_FREE.TURN_OFF' | translate" [title]="'HANDS_FREE.TURN_OFF' | translate"><app-icon name="close" [size]="13" /></button>
      </div>
    </section>
  `,
  styles: [`
    .hf { position: fixed; z-index: var(--z-drawer); inset-inline-start: var(--space-5); bottom: calc(var(--space-5) + var(--consultation-drawer-height) + env(safe-area-inset-bottom, 0px)); width: min(22rem, calc(100vw - 2.5rem)); display: grid; grid-template-columns: minmax(0, 1fr); gap: .5rem; pointer-events: none; }
    .hf > * { pointer-events: auto; }
    .hf-answer { max-height: min(24rem, 50vh); overflow-y: auto; overscroll-behavior: contain; }
    .hf-pill { display: flex; align-items: center; gap: .375rem; width: fit-content; max-width: 100%; padding: .25rem .5rem .25rem .25rem; border: 1px solid transparent; }
    [dir='rtl'] .hf-pill { padding: .25rem .25rem .25rem .5rem; }
    .hf-pill.is-open { border-color: var(--action); }
    .hf-talk { position: relative; flex: none; display: grid; place-items: center; width: 2.25rem; height: 2.25rem; border-radius: var(--radius-full); background: var(--surface-inverse); color: var(--text-inverse); }
    .hf-talk:disabled { cursor: default; opacity: .7; }
    .is-open .hf-talk { background: var(--action); }
    .hf-ring { position: absolute; inset: 0; border-radius: inherit; background: rgb(var(--petrol-500) / .25); z-index: -1; transition: transform 80ms linear; }
    @media (prefers-reduced-motion: reduce) { .hf-ring { display: none; } }
    @media print { .hf { display: none; } }
  `],
})
export class HandsFreeBarComponent {
  protected readonly service = inject(HandsFreeService);
  protected readonly prefs = inject(HandsFreePreferencesService);
  protected readonly chat = inject(AssistantService);
  protected readonly panel = inject(AssistantPanelService);
  private readonly translate = inject(TranslateService);

  protected readonly pending = computed(() => {
    const reply = this.service.reply();
    return !!reply && this.chat.log().some(e => e.id === reply.id && e.decision === 'pending');
  });
  /** The panel shows the same exchange when it is open. */
  protected readonly open = computed(() => !this.panel.open() && (!!this.service.heard() || !!this.service.reply() || this.service.state() === 'listening'));
  protected readonly failures = computed(() => (this.service.reply()?.results ?? []).filter(r => !r.ok));
  protected readonly ring = computed(() => (this.service.state() === 'listening' ? 1 + Math.min(1, this.service.level() * 3) * 0.6 : 1).toFixed(2));
  protected readonly icon = computed<IconName>(() => {
    switch (this.service.state()) {
      case 'listening': case 'waiting': return 'mic';
      case 'thinking': return 'hourglass';
      case 'speaking': return 'volume';
      default: return 'mic-off';
    }
  });
  /** A problem matters while nothing is going on; the keys may still work. */
  protected readonly status = computed(() => {
    const state = this.service.state();
    const problem = ['listening', 'thinking', 'speaking'].includes(state) ? null : this.service.problem();
    return problem ? `HANDS_FREE.PROBLEM.${problem}` : `HANDS_FREE.STATE.${state.toUpperCase()}`;
  });

  constructor() {
    // Before anything on the page: these keys must not also press the button that has the focus.
    const onKey = (event: KeyboardEvent) => {
      if (!(event.type === 'keyup' ? this.service.onKeyUp(event) : this.service.onKey(event))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const listening = new AbortController();
    const options = { capture: true, passive: false, signal: listening.signal };
    window.addEventListener('keydown', onKey, options);
    window.addEventListener('keyup', onKey, options);
    for (const other of ['pointerdown', 'wheel', 'blur']) window.addEventListener(other, this.service.forgetKey, { ...options, passive: true });
    inject(DestroyRef).onDestroy(() => listening.abort());
  }

  protected errorKey(code: string): string {
    const key = `ASSISTANT.ERROR.${code}`;
    return this.translate.instant(key) === key ? 'ASSISTANT.ERROR.FAILED' : key;
  }
}
