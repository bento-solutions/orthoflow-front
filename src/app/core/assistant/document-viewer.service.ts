import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Router, NavigationStart } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { api } from '../api/url';
import { AuthService } from '../services/auth.service';
import { filenameFromDisposition, toParams } from '../services/download.service';
import { LanguageService } from '../services/language.service';

/** The documents the assistant may show (backend ScreenTools). */
export const DOCUMENT_KINDS = ['QUOTE', 'INVOICE', 'PRESCRIPTION', 'INSURANCE_FORM', 'LAB_ORDER', 'FILE', 'TREATMENT_PLAN', 'DENTAL_CHART'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** `sendWhatsApp` must be said: left out, the server sends the PDF to the patient as well. */
const SHOWN_ONLY = { sendWhatsApp: false };
const SOURCES: Record<DocumentKind, (id: string) => { path: string; query?: Record<string, boolean> }> = {
  QUOTE: id => ({ path: `/quotes/${id}/pdf`, query: SHOWN_ONLY }),
  INVOICE: id => ({ path: `/invoices/${id}/pdf`, query: SHOWN_ONLY }),
  PRESCRIPTION: id => ({ path: `/prescriptions/${id}/file` }),
  INSURANCE_FORM: id => ({ path: `/insurance-forms/${id}/file` }),
  LAB_ORDER: id => ({ path: `/lab-orders/${id}/document` }),
  FILE: id => ({ path: `/files/${id}` }),
  TREATMENT_PLAN: id => ({ path: `/patients/${id}/clinical-record/passport/download.pdf`, query: SHOWN_ONLY }),
  DENTAL_CHART: id => ({ path: `/patients/${id}/clinical-record/passport/chart.pdf` }),
};

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export interface ShownDocument {
  kind: DocumentKind;
  name: string;
  url: string;
  /** A PDF in a frame or a picture; nothing else is drawn, as it could be a page with a script in it. */
  as: 'pdf' | 'image';
}

/**
 * A document put on the screen without a press: a new tab would be blocked as a pop-up. The page
 * stays as it is underneath, and the assistant beside it.
 */
@Injectable({ providedIn: 'root' })
export class DocumentViewerService {
  private readonly http = inject(HttpClient);
  private readonly language = inject(LanguageService);

  readonly shown = signal<ShownDocument | null>(null);
  /** Changes with each request: a slow document never opens over a newer one, or after Close. */
  private request = 0;

  constructor() {
    inject(AuthService).onSignOut(() => this.close());
    inject(Router).events.subscribe(e => {
      if (e instanceof NavigationStart && e.navigationTrigger === 'popstate') this.close();
    });
  }

  /** Shows it, and returns null; or why it cannot be shown, for the assistant to say. */
  async show(kind: string, id: string): Promise<string | null> {
    if (!(DOCUMENT_KINDS as readonly string[]).includes(kind) || !UUID.test(id)) return 'no such document';
    const request = ++this.request;
    const { path, query } = SOURCES[kind as DocumentKind](id);
    let response;
    try {
      response = await firstValueFrom(this.http.get(api(path), {
        params: toParams({ lang: this.language.currentLang(), ...query }), responseType: 'blob', observe: 'response',
      }));
    } catch (e) {
      const status = e instanceof HttpErrorResponse ? e.status : 0;
      return status === 404 ? 'no such document' : status === 403 ? 'this person may not see it' : 'the document could not be made';
    }
    if (request !== this.request) return 'another document was asked for';
    const type = (response.body?.type ?? '').split(';')[0].trim().toLowerCase();
    const as = type === 'application/pdf' ? 'pdf' : type.startsWith('image/') ? 'image' : null;
    if (!response.body || !as) return `this kind of file (${type || 'unknown'}) cannot be shown here, only downloaded from the patient's documents`;
    this.drop();
    this.shown.set({
      kind: kind as DocumentKind, as, url: URL.createObjectURL(new Blob([response.body], { type })),
      name: kind === 'FILE' ? filenameFromDisposition(response.headers.get('Content-Disposition'), '') : '',
    });
    return null;
  }

  close(): void {
    this.request++;
    this.drop();
  }

  private drop(): void {
    const open = this.shown();
    if (!open) return;
    this.shown.set(null);
    URL.revokeObjectURL(open.url);
  }
}
