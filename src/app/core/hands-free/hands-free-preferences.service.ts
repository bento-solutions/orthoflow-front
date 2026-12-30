import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { AuthService } from '../services/auth.service';
import { UserPreferencesService } from '../services/user-preferences.service';
import { HotkeyAction, Hotkeys, sanitizeHotkeys } from './hotkeys';

/** Follows the person from one computer to another. */
export interface HandsFreePreferences {
  name: string;
  hotkeys: Hotkeys;
  /** Read the answers aloud. */
  speak: boolean;
}

/** Stays on this computer: a microphone turned on at the front desk must not open on someone's phone. */
export interface HandsFreeHere {
  enabled: boolean;
  /** Waiting for the name; off, only the hotkeys open the microphone. */
  listening: boolean;
  /** What listens for the name: this computer alone, or the clinic's transcription service. */
  hear: 'device' | 'server';
}

const DEFAULT_HERE: HandsFreeHere = { enabled: false, listening: true, hear: 'device' };
const KEY = 'vocaldent_hands_free';

export function sanitizeHandsFree(value: unknown): HandsFreePreferences {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof HandsFreePreferences, unknown>>;
  // As `nameProblem` accepts; said here again so this file, loaded with the app, does not bring the voice code with it.
  const name = typeof raw.name === 'string' && /^[\p{L}'’-]{4,20}$/u.test(raw.name) ? raw.name : 'Calypso';
  return { name, hotkeys: sanitizeHotkeys(raw.hotkeys), speak: raw.speak !== false };
}

function sanitizeHere(value: unknown): HandsFreeHere {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof HandsFreeHere, unknown>>;
  return { enabled: raw.enabled === true, listening: raw.listening !== false, hear: raw.hear === 'server' ? 'server' : 'device' };
}

/** How one person uses the assistant hands-free. Off until they turn it on, on each computer. */
@Injectable({ providedIn: 'root' })
export class HandsFreePreferencesService {
  private readonly auth = inject(AuthService);
  private readonly server = inject(UserPreferencesService);

  /** The hotkey being chosen in the settings: until it is, the keys pressed are the choice, not a command. */
  readonly choosingKeys = signal<HotkeyAction | null>(null);

  private readonly own = signal(sanitizeHandsFree(null));
  private readonly local = signal(DEFAULT_HERE);
  readonly preferences = this.own.asReadonly();
  readonly here = this.local.asReadonly();
  readonly enabled = computed(() => this.local().enabled);

  constructor() {
    // Someone else at this computer has their own choices, and starts with the microphone off.
    effect(() => {
      const user = this.auth.currentUser()?.id;
      untracked(() => {
        this.own.set(sanitizeHandsFree(null));
        this.local.set(user ? this.read(user) : DEFAULT_HERE);
        if (user) void this.adopt(user);
      });
    });
  }

  set(partial: Partial<HandsFreePreferences>): void {
    const next = sanitizeHandsFree({ ...this.own(), ...partial });
    this.own.set(next);
    this.server.patch({ handsFree: next }).catch(() => undefined);
  }

  setHere(partial: Partial<HandsFreeHere>): void {
    this.local.update(here => ({ ...here, ...partial }));
    const user = this.auth.currentUser()?.id;
    try {
      if (user) localStorage.setItem(`${KEY}:${user}`, JSON.stringify(this.local()));
    } catch {
      /* private mode: the choice lasts for this page load */
    }
  }

  private read(user: string): HandsFreeHere {
    try {
      return sanitizeHere(JSON.parse(localStorage.getItem(`${KEY}:${user}`) ?? 'null'));
    } catch {
      return DEFAULT_HERE;
    }
  }

  private async adopt(user: string): Promise<void> {
    try {
      const saved = (await this.server.get())['handsFree'];
      if (saved && this.auth.currentUser()?.id === user) this.own.set(sanitizeHandsFree(saved));
    } catch {
      /* the usual name and keys stand */
    }
  }
}
