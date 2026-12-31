import { DestroyRef, Injectable, inject, signal } from '@angular/core';

/** A phone, either way up: worked with a finger, and too small one way for the desktop's layout. */
export const PHONE_SCREEN = '(pointer: coarse) and (max-width: 767.98px), (pointer: coarse) and (max-height: 500px)';

/** Whether the app is on a phone. A narrow window on a computer is not one: it has a keyboard. */
@Injectable({ providedIn: 'root' })
export class PhoneScreenService {
  private readonly query = typeof window !== 'undefined' ? window.matchMedia?.(PHONE_SCREEN) : undefined;
  private readonly matches = signal(this.query?.matches ?? false);
  readonly phone = this.matches.asReadonly();

  constructor() {
    const listener = (e: MediaQueryListEvent) => this.matches.set(e.matches);
    this.query?.addEventListener?.('change', listener);
    inject(DestroyRef).onDestroy(() => this.query?.removeEventListener?.('change', listener));
  }
}
