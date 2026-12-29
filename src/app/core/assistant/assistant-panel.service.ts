import { HttpClient } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { api } from '../api/url';
import type { Schema } from './wire';
import { AuthService } from '../services/auth.service';
import { CommandRegistryService } from '../services/command-registry.service';
import { HelpPanelService } from '../services/help-panel.service';

/** Why the assistant does not answer this person (the server's verdict), or `OFFLINE` when it could not be asked. */
export type Refusal = NonNullable<Schema<'AssistantStatus'>['refusal']> | 'OFFLINE';

/**
 * Whether this person has the assistant, and whether its panel is open. Kept apart from the panel and
 * its conversation, which are only fetched when it is first opened, so the header can show the button.
 */
@Injectable({ providedIn: 'root' })
export class AssistantPanelService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly help = inject(HelpPanelService);
  private readonly commands = inject(CommandRegistryService);

  readonly open = signal(false);
  readonly state = signal<'unknown' | 'ready' | Refusal>('unknown');
  readonly ready = computed(() => this.state() === 'ready');
  /** Someone who has it keeps the button when the month's budget is spent, and is told so in the panel. */
  readonly offered = computed(() => this.ready() || this.state() === 'BUDGET_REACHED');
  /** Something was typed on this page since it opened: it is not reloaded under the person's hands. */
  readonly pageTouched = signal(false);

  constructor() {
    // Asked again at every sign-in: another person, or another clinic.
    effect(() => {
      const user = this.auth.currentUser()?.id;
      untracked(() => {
        this.state.set('unknown');
        if (user) void this.check();
        else this.open.set(false);
      });
    });
    effect(() => {
      if (this.offered()) {
        untracked(() => this.commands.register({
          id: 'action.assistant', label: 'CMD.ASSISTANT', category: 'action', icon: 'sparkle',
          keywords: ['assistant', 'chat', 'ai', 'ia', 'vocaldent', 'demander', 'ask', 'المساعد'], execute: () => this.show(),
        }));
      } else {
        untracked(() => this.commands.unregister('action.assistant'));
      }
    });
    // One panel at a time on this side of the screen.
    effect(() => {
      if (this.help.open()) untracked(() => this.open.set(false));
    });
    inject(Router).events.subscribe(e => {
      if (e instanceof NavigationEnd) this.pageTouched.set(false);
    });
    document.addEventListener('input', e => {
      if ((e.target as HTMLElement | null)?.closest?.('main, [aria-modal="true"]')) this.pageTouched.set(true);
    }, true);
  }

  async check(): Promise<void> {
    const user = this.auth.currentUser()?.id;
    let state: 'ready' | Refusal;
    try {
      const status = await firstValueFrom(this.http.get<Schema<'AssistantStatus'>>(api('/assistant/status')));
      state = status.refusal ?? (status.available ? 'ready' : 'OFF');
    } catch {
      state = 'OFFLINE';
    }
    if (this.auth.currentUser()?.id === user) this.state.set(state);
  }

  toggle(): void {
    if (this.open()) this.hide();
    else this.show();
  }

  show(): void {
    this.help.hide();
    this.open.set(true);
  }

  hide(): void {
    this.open.set(false);
  }
}
