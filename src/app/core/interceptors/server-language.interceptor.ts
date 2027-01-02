import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { LanguageService } from '../services/language.service';
import { isApiRequest } from './auth.interceptor';

/**
 * Puts a refusal in the person's language before any screen sees it, so that the many places that
 * show `error.detail` all speak French or Arabic (UX audit H6). What the server wrote is kept in
 * `detailOriginal`, for the log and for the few rules that recognise a sentence.
 */
export const serverLanguageInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isApiRequest(req.url)) return next(req);
  const language = inject(LanguageService);
  return next(req).pipe(catchError((error: unknown) => {
    const body = error instanceof HttpErrorResponse ? error.error as Record<string, unknown> | null : null;
    const detail = body && typeof body === 'object' ? body['detail'] : null;
    const lang = language.currentLang();
    if (typeof detail !== 'string' || !detail.trim() || lang === 'en') return throwError(() => error);
    const http = error as HttpErrorResponse;
    return from(import('../errors/translate-server-message').catch(() => null)).pipe(switchMap(module => {
      const said = module ? module.translateServerMessage(detail, lang) : detail;
      return throwError(() => new HttpErrorResponse({
        error: { ...body, detail: said ?? undefined, detailOriginal: detail },
        headers: http.headers, status: http.status, statusText: http.statusText, url: http.url ?? undefined,
      }));
    }));
  }));
};

/** What the server itself wrote, whatever the language it is shown in. */
export function serverDetail(error: unknown): string {
  const body = (error as { error?: { detail?: unknown; detailOriginal?: unknown } } | null)?.error;
  const text = body?.detailOriginal ?? body?.detail;
  return typeof text === 'string' ? text : '';
}
