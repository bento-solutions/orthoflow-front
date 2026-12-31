import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { ConsultationService } from '../consultation/consultation.service';
import { AuthService } from '../services/auth.service';
import { PhoneScreenService } from '../services/phone-screen.service';

/** Chrome's own install question, kept until someone asks for it. Not in TypeScript's DOM types. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Left on `window` by theme-init.js: the browser may offer it before the app has loaded. */
type InstallWindow = Window & { vocaldentInstall?: InstallPromptEvent | null };

/** How this phone installs the app: the browser asks, or the person goes through the Share menu. */
export type InstallWay = 'prompt' | 'share';

const KEY = 'vocaldent_install';
/** After "Later", it is offered once more, not before this long. */
export const AGAIN_MS = 14 * 24 * 3_600_000;
export const MAX_OFFERS = 2;
/** The first screen is seen before anything covers it. */
export const OFFER_DELAY_MS = 2500;

interface Answered { later: number; at: number }

function answered(): Answered {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Answered> | null;
    return { later: Number(raw?.later) || 0, at: Number(raw?.at) || 0 };
  } catch {
    return { later: 0, at: 0 };
  }
}

export function runsInstalled(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true
    || !!window.matchMedia?.('(display-mode: standalone)').matches;
}

/** An iPhone's real browsers can add to the home screen; the ones inside other apps say no "Safari/" and cannot. */
export function installsByShare(userAgent: string): boolean {
  return /iPhone|iPod/.test(userAgent) && /Safari\//.test(userAgent);
}

/** Offers to put the app on a phone's home screen: by itself the first time, then from the menu. */
@Injectable({ providedIn: 'root' })
export class InstallService {
  private readonly auth = inject(AuthService);
  private readonly consultation = inject(ConsultationService);
  private readonly screen = inject(PhoneScreenService);

  private readonly prompt = signal<InstallPromptEvent | null>((window as InstallWindow).vocaldentInstall ?? null);
  private readonly installed = signal(runsInstalled());
  /** The offer is on the screen. */
  readonly open = signal(false);

  /** Null when it is installed already, or this browser cannot. */
  readonly way = computed<InstallWay | null>(() => {
    if (this.installed() || !this.screen.phone()) return null;
    if (this.prompt()) return 'prompt';
    return installsByShare(navigator.userAgent) ? 'share' : null;
  });

  constructor() {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      this.prompt.set(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      this.installed.set(true);
      this.open.set(false);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    });

    effect(onCleanup => {
      // Never over a consultation; it comes after, if it is still due.
      const free = !this.consultation.visible() && !this.consultation.intro();
      if (!this.auth.currentUser() || !this.way() || !free || !this.due()) return;
      const timer = setTimeout(() => untracked(() => this.due() && this.open.set(true)), OFFER_DELAY_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }

  private due(): boolean {
    const { later, at } = answered();
    return later === 0 || (later < MAX_OFFERS && Date.now() - at > AGAIN_MS);
  }

  /** From the menu, whatever was answered before. */
  show(): void {
    this.open.set(true);
  }

  later(): void {
    this.open.set(false);
    try {
      localStorage.setItem(KEY, JSON.stringify({ later: answered().later + 1, at: Date.now() }));
    } catch {
      /* private mode: asked again at the next visit */
    }
  }

  /** The browser's own question. It can be asked once: the browser offers another when it sees fit. */
  async install(): Promise<void> {
    const prompt = this.prompt();
    if (!prompt) return;
    (window as InstallWindow).vocaldentInstall = null;
    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === 'accepted') this.installed.set(true);
      this.later();
    } catch {
      this.later();
    } finally {
      this.prompt.set(null);
    }
  }
}
