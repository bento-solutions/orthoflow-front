import { Injectable, inject } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';
import { EMPTY, Observable, switchMap } from 'rxjs';
import { AuthService } from './auth.service';

/**
 * Fetches the code of the screens a clinic opens all day (routes marked `data: { preload: true }`)
 * while the browser has nothing else to do, so opening them does not wait on the network.
 * Only for signed-in staff: a patient on the public booking page has no use for any of it. The
 * router asks again after every navigation, so signing in is enough to start it. Skipped for
 * someone who asked their browser to save data.
 */
@Injectable({ providedIn: 'root' })
export class IdlePreloadStrategy implements PreloadingStrategy {
  private readonly auth = inject(AuthService);

  preload(route: Route, load: () => Observable<unknown>): Observable<unknown> {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (!route.data?.['preload'] || !this.auth.isAuthenticated() || connection?.saveData) return EMPTY;
    return idle().pipe(switchMap(load));
  }
}

function idle(): Observable<void> {
  return new Observable<void>(subscriber => {
    const go = () => { subscriber.next(); subscriber.complete(); };
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(go, { timeout: 10_000 });
      return () => cancelIdleCallback(id);
    }
    // Safari has no requestIdleCallback.
    const id = setTimeout(go, 3000);
    return () => clearTimeout(id);
  });
}
