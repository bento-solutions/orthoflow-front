import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { throwError } from 'rxjs';
import { isApiRequest } from '../interceptors/auth.interceptor';

/**
 * While the assistant works the screen, nothing it presses or fills can save: requests that write are
 * refused here, whatever the button was called. The names of buttons are checked too (screen-bridge),
 * but some screens save as soon as a choice changes, and only this stops those.
 *
 * The person's own hand lifts it at once: a real key press or click is never taken for the assistant's.
 */
@Injectable({ providedIn: 'root' })
export class ScreenGuard {
  /** Requests refused since the last {@link arm}. */
  blocked = 0;
  private until = 0;

  constructor() {
    const lift = (e: Event) => {
      if (e.isTrusted) this.until = 0;
    };
    for (const type of ['pointerdown', 'keydown'] as const) document.addEventListener(type, lift, true);
  }

  arm(ms: number): void {
    this.until = Date.now() + ms;
  }

  get armed(): boolean {
    return Date.now() < this.until;
  }
}

const READS = ['GET', 'HEAD', 'OPTIONS'];

export const screenGuardInterceptor: HttpInterceptorFn = (req, next) => {
  const guard = inject(ScreenGuard);
  if (!guard.armed || READS.includes(req.method) || !isApiRequest(req.url) || /\/api\/v1\/(auth|assistant)\//.test(req.url)) {
    return next(req);
  }
  guard.blocked++;
  return throwError(() => new HttpErrorResponse({
    status: 423, url: req.url, error: { detail: inject(TranslateService).instant('ASSISTANT.LOCKED') },
  }));
};
