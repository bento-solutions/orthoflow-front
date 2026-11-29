import { DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime } from 'rxjs';
import { LiveEventsService } from './live-events.service';

export const CRITICAL_POLL_INTERVAL_MS = 60_000;

/**
 * Runs {@link refresh} when the server says one of {@link types} changed, for as long as the
 * calling component lives. A burst of events (a receipt and its allocations, a merge touching
 * many records) becomes one refetch. Call from a constructor or field initialiser.
 */
export function refreshOnLive(types: string[], refresh: () => void, quietMs = 300): void {
  inject(LiveEventsService)
    .of(...types)
    .pipe(debounceTime(quietMs), takeUntilDestroyed())
    .subscribe(() => refresh());
}

/**
 * Polls {@link refresh} every {@link intervalMs} (default 1 minute) while the calling component
 * or service is alive and the browser tab is visible, and triggers a catch-up refresh when
 * returning to a stale tab. Call from a constructor or field initialiser.
 */
export function pollEvery(refresh: () => void, intervalMs = CRITICAL_POLL_INTERVAL_MS): void {
  const destroyRef = inject(DestroyRef);
  let lastRunAt = Date.now();
  const tick = () => {
    lastRunAt = Date.now();
    refresh();
  };

  const timer = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) {
      return;
    }
    tick();
  }, intervalMs);

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && !document.hidden && Date.now() - lastRunAt >= intervalMs) {
      tick();
    }
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  destroyRef.onDestroy(() => {
    clearInterval(timer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  });
}
