import { DestroyRef, Injectable, Signal, inject, signal } from '@angular/core';

/** A phone, either way up: worked with a finger, and too small one way for the desktop's layout. */
export const PHONE_SCREEN = '(pointer: coarse) and (max-width: 767.98px), (pointer: coarse) and (max-height: 500px)';

/** Too small for the desktop's layout, whatever it is worked with: a narrow window, or a phone on its side. */
export const SMALL_SCREEN = '(max-width: 768px), (pointer: coarse) and (max-height: 500px)';

/** Whether the app is on a phone. A narrow window on a computer is not one: it has a keyboard. */
@Injectable({ providedIn: 'root' })
export class PhoneScreenService {
  private readonly destroyRef = inject(DestroyRef);
  readonly phone = this.watch(PHONE_SCREEN);
  readonly small = this.watch(SMALL_SCREEN);

  private watch(media: string): Signal<boolean> {
    const query = typeof window !== 'undefined' ? window.matchMedia?.(media) : undefined;
    const matches = signal(query?.matches ?? false);
    const listener = (e: MediaQueryListEvent) => matches.set(e.matches);
    query?.addEventListener?.('change', listener);
    this.destroyRef.onDestroy(() => query?.removeEventListener?.('change', listener));
    return matches.asReadonly();
  }
}
