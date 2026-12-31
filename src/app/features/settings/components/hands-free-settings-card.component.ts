import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { HandsFreePreferencesService } from '../../../core/hands-free/hands-free-preferences.service';
import { DEFAULT_HOTKEYS, HOTKEY_ACTIONS, Hotkey, HotkeyAction, HotkeyProblem, LoneModifierPress, hotkeyOf, hotkeyProblem, isMac, loneModifier } from '../../../core/hands-free/hotkeys';
import { LocalSpeech, NameSpotter, nameLocale } from '../../../core/hands-free/name-spotter';
import { nameProblem } from '../../../core/hands-free/wake-name';
import { LanguageService } from '../../../core/services/language.service';
import { HotkeyLabelPipe } from '../../../shared/pipes/hotkey-label.pipe';
import { IconComponent } from '../../../shared/ui/icon.component';

/** The hands-free assistant, on one's own page: whether it is on here, its name, its keys, and what listens for it. */
@Component({
  selector: 'app-hands-free-settings-card',
  standalone: true,
  imports: [TranslateModule, HotkeyLabelPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card card-pad space-y-5" aria-labelledby="hands-free-title">
      <div>
        <h2 id="hands-free-title" class="text-lg font-bold text-ink-900">{{ 'HANDS_FREE.TITLE' | translate }}</h2>
        <p class="text-sm text-ink-500">{{ 'HANDS_FREE.HINT' | translate: { name: prefs.preferences().name } }}</p>
      </div>

      <label class="flex items-start gap-2">
        <input type="checkbox" [checked]="prefs.enabled()" (change)="prefs.setHere({ enabled: $any($event.target).checked, listening: true })" />
        <span><span class="font-semibold">{{ 'HANDS_FREE.ENABLED' | translate }}</span><span class="block text-sm text-ink-500">{{ 'HANDS_FREE.ENABLED_HINT' | translate }}</span></span>
      </label>

      <label class="field">
        <span class="label">{{ 'HANDS_FREE.NAME' | translate }}</span>
        <input #name class="input" type="text" maxlength="20" autocomplete="off" [value]="prefs.preferences().name" (change)="rename(name)" [attr.aria-invalid]="!!nameError()" />
        <span class="hint" [class.text-critical-700]="nameError()">{{ (nameError() ? 'HANDS_FREE.NAME_ERROR.' + nameError() : 'HANDS_FREE.NAME_HINT') | translate }}</span>
      </label>

      <fieldset class="field">
        <legend class="label">{{ 'HANDS_FREE.HEAR' | translate }}</legend>
        <div class="space-y-2">
          <label class="flex items-start gap-2">
            <input type="radio" name="hands-free-hear" [checked]="prefs.here().hear === 'device'" (change)="prefs.setHere({ hear: 'device' })" />
            <span><span class="font-semibold">{{ 'HANDS_FREE.HEAR_DEVICE' | translate }}</span><span class="block text-sm text-ink-500">{{ 'HANDS_FREE.HEAR_DEVICE_HINT' | translate }}</span></span>
          </label>
          @if (prefs.here().hear === 'device') {
            @if (local(); as state) {
              <div class="ms-6 flex flex-wrap items-center gap-2 text-sm" role="status">
                <span [class.text-critical-700]="state === 'unavailable'">{{ 'HANDS_FREE.LOCAL.' + state.toUpperCase() | translate }}</span>
                @if (state === 'downloadable') {
                  <button type="button" class="btn btn-secondary btn-sm" (click)="install()"><app-icon name="download" [size]="13" /> {{ 'HANDS_FREE.INSTALL' | translate }}</button>
                }
              </div>
            }
          }
          <label class="flex items-start gap-2">
            <input type="radio" name="hands-free-hear" [checked]="prefs.here().hear === 'server'" (change)="prefs.setHere({ hear: 'server' })" />
            <span><span class="font-semibold">{{ 'HANDS_FREE.HEAR_SERVER' | translate }}</span><span class="block text-sm text-ink-500">{{ 'HANDS_FREE.HEAR_SERVER_HINT' | translate }}</span></span>
          </label>
        </div>
      </fieldset>

      <label class="flex items-start gap-2">
        <input type="checkbox" [checked]="prefs.preferences().speak" (change)="prefs.set({ speak: $any($event.target).checked })" />
        <span><span class="font-semibold">{{ 'HANDS_FREE.SPEAK' | translate }}</span><span class="block text-sm text-ink-500">{{ 'HANDS_FREE.SPEAK_HINT' | translate }}</span></span>
      </label>

      <div class="field">
        <span class="label">{{ 'HANDS_FREE.HOTKEYS' | translate }}</span>
        <p class="text-sm text-ink-500">{{ 'HANDS_FREE.HOTKEYS_HINT' | translate }}</p>
        <ul class="space-y-1.5">
          @for (action of actions; track action) {
            <li class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-base text-ink-900">{{ 'HANDS_FREE.KEY.' + action.toUpperCase() | translate }}</span>
              <button type="button" class="btn btn-secondary btn-sm" [class.is-active]="editing() === action" (click)="edit(action, $event)" (blur)="editing.set(null)" (keydown)="onKey($event, action)" (keyup)="onKeyUp($event, action)"
                [attr.aria-label]="('HANDS_FREE.KEY.' + action.toUpperCase() | translate) + ' : ' + (prefs.preferences().hotkeys[action] | hotkeyLabel)">
                @if (editing() === action) { {{ 'HANDS_FREE.PRESS' | translate }} } @else { <kbd>{{ prefs.preferences().hotkeys[action] | hotkeyLabel }}</kbd> }
              </button>
            </li>
          }
        </ul>
        @if (keyError(); as e) { <p class="text-sm text-critical-700" role="alert">{{ 'HANDS_FREE.KEY_ERROR.' + e | translate }}</p> }
        <div><button type="button" class="btn btn-ghost btn-sm -ms-2" (click)="resetKeys()">{{ 'HANDS_FREE.RESET' | translate }}</button></div>
      </div>
    </section>
  `,
})
export class HandsFreeSettingsCardComponent {
  protected readonly prefs = inject(HandsFreePreferencesService);
  private readonly language = inject(LanguageService);
  private readonly spotter = inject(NameSpotter);

  protected readonly actions = HOTKEY_ACTIONS;
  protected readonly editing = this.prefs.choosingKeys;
  protected readonly keyError = signal<HotkeyProblem | null>(null);
  protected readonly nameError = signal<ReturnType<typeof nameProblem>>(null);
  /** Null until the browser has answered. */
  protected readonly local = signal<LocalSpeech | null>(null);
  private readonly lone = new LoneModifierPress();
  private readonly locale = computed(() => nameLocale(this.language.currentLang()));

  constructor() {
    inject(DestroyRef).onDestroy(() => this.editing.set(null));
    effect(() => {
      const locale = this.locale();
      untracked(() => void this.spotter.support(locale).then(state => this.local.set(state)));
    });
  }

  protected rename(box: HTMLInputElement): void {
    const name = box.value.trim();
    this.nameError.set(nameProblem(name));
    if (!this.nameError()) this.prefs.set({ name: name.charAt(0).toUpperCase() + name.slice(1) });
  }

  protected async install(): Promise<void> {
    this.local.set('downloading');
    const ready = await this.spotter.install(this.locale());
    this.local.set(ready ? 'ready' : await this.spotter.support(this.locale()));
    // Listening starts at once: the choice is saved again for whoever waits on it.
    if (ready) this.prefs.setHere({});
  }

  protected edit(action: HotkeyAction, event: Event): void {
    // Safari does not focus a button that is clicked, and the keys go to whatever has the focus.
    (event.currentTarget as HTMLElement).focus();
    this.keyError.set(null);
    this.editing.set(action);
  }

  /** The next keys pressed become the hotkey. Escape and Tab keep their usual meaning. */
  protected onKey(event: KeyboardEvent, action: HotkeyAction): void {
    if (this.editing() !== action || event.key === 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    this.lone.down(event);
    if (event.key === 'Escape') {
      this.editing.set(null);
      return;
    }
    const hotkey = hotkeyOf(event);
    if (!hotkey) return;
    const { hotkeys } = this.prefs.preferences();
    const problem = hotkeyProblem(event, action, hotkeys);
    this.keyError.set(problem);
    if (problem) return;
    this.choose(action, hotkey);
  }

  /** Ctrl, Alt, Shift or Cmd pressed and released alone, which only talking may be. */
  protected onKeyUp(event: KeyboardEvent, action: HotkeyAction): void {
    const code = this.lone.up(event);
    if (this.editing() !== action || action !== 'talk' || !code) return;
    event.preventDefault();
    // The Windows key opens the Start menu.
    if (loneModifier(code)?.key === 'Meta' && !isMac()) return this.keyError.set('RESERVED');
    this.keyError.set(null);
    this.choose(action, { combo: code, label: code });
  }

  private choose(action: HotkeyAction, hotkey: Hotkey): void {
    this.prefs.set({ hotkeys: { ...this.prefs.preferences().hotkeys, [action]: hotkey } });
    this.editing.set(null);
  }

  protected resetKeys(): void {
    this.keyError.set(null);
    this.prefs.set({ hotkeys: DEFAULT_HOTKEYS });
  }
}
