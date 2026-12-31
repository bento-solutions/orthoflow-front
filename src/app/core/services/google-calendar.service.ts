import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { api } from '../api/url';
import type { Req, Wire } from '../api/wire';

export type GoogleCalendarStatus = Wire<'GoogleCalendarStatus'>;
export type GoogleCalendarOptions = Req<'GoogleCalendarOptions'>;

/** Why Google could not be linked, as the server names it, plus the person saying no on Google's own page. */
export const GOOGLE_LINK_PROBLEMS = ['NOT_CONFIGURED', 'NOT_ALLOWED', 'EXPIRED', 'REFUSED', 'CALENDAR_UNTICKED', 'UNREACHABLE', 'DENIED'] as const;
export type GoogleLinkProblem = (typeof GOOGLE_LINK_PROBLEMS)[number];

/** Why the last exchange with Google failed. */
export const GOOGLE_SYNC_ERRORS = ['UNREACHABLE', 'LIMIT', 'RECONNECT', 'REFUSED'] as const;

/** The reason a refused link gives, or null when the error is about something else. */
export function googleLinkProblem(error: unknown): GoogleLinkProblem | null {
  const code = error instanceof HttpErrorResponse ? (error.error as { code?: unknown } | null)?.code : null;
  return GOOGLE_LINK_PROBLEMS.find(p => p === code) ?? null;
}

/** The signed-in person's own Google Calendar: whether it is linked, and to which agenda. */
@Injectable({ providedIn: 'root' })
export class GoogleCalendarService {
  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);

  /** Null until the server has answered. */
  readonly status = signal<GoogleCalendarStatus | null>(null);

  refresh(): Promise<void> {
    return this.keep(this.http.get<GoogleCalendarStatus>(api('/me/google-calendar')));
  }

  /** Leaves for Google's own page, where the person signs in; Google sends them back to "My account". */
  async signIn(practitionerId: string | null): Promise<void> {
    const params: Record<string, string> = practitionerId ? { practitionerId } : {};
    const { url } = await firstValueFrom(this.http.get<Wire<'GoogleCalendarConsent'>>(api('/me/google-calendar/consent'), { params }));
    this.document.location.assign(url);
  }

  /** What Google gave back, handed to the server, which finishes the link. */
  finish(code: string, state: string): Promise<void> {
    return this.keep(this.http.post<GoogleCalendarStatus>(api('/me/google-calendar/callback'), { code, state }));
  }

  change(options: GoogleCalendarOptions): Promise<void> {
    return this.keep(this.http.put<GoogleCalendarStatus>(api('/me/google-calendar'), options));
  }

  syncNow(): Promise<void> {
    return this.keep(this.http.post<GoogleCalendarStatus>(api('/me/google-calendar/sync'), null));
  }

  unlink(): Promise<void> {
    return this.keep(this.http.delete<GoogleCalendarStatus>(api('/me/google-calendar')));
  }

  private async keep(answer: Observable<GoogleCalendarStatus>): Promise<void> {
    this.status.set(await firstValueFrom(answer));
  }
}
