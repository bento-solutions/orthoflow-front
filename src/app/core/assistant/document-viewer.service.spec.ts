import '@angular/compiler';
import { HttpErrorResponse, HttpHeaders, HttpParams, HttpResponse } from '@angular/common/http';
import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { NavigationStart, Router } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../services/auth.service';
import { LanguageService } from '../services/language.service';
import { DOCUMENT_KINDS, DocumentViewerService } from './document-viewer.service';

const ID = '11111111-2222-4333-8444-555555555555';
const file = (type: string, name = '') => new HttpResponse({
  body: new Blob(['x'], { type }), headers: new HttpHeaders(name ? { 'Content-Disposition': `inline; filename="${name}"` } : {}),
});

describe('DocumentViewerService', () => {
  let get: ReturnType<typeof vi.fn>;
  let events: Subject<unknown>;
  let signOut: () => void;
  let viewer: DocumentViewerService;
  let made = 0;

  beforeEach(() => {
    get = vi.fn(() => of(file('application/pdf')));
    events = new Subject();
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++made}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ providers: [
      { provide: HttpClient, useValue: { get } },
      { provide: Router, useValue: { events } },
      { provide: AuthService, useValue: { onSignOut: (f: () => void) => { signOut = f; } } },
      { provide: LanguageService, useValue: { currentLang: () => 'fr' } },
    ] });
    viewer = TestBed.inject(DocumentViewerService);
  });
  afterEach(() => vi.restoreAllMocks());

  it('never sends the patient what it only shows', async () => {
    for (const kind of DOCUMENT_KINDS) {
      expect(await viewer.show(kind, ID), kind).toBeNull();
      const [url, { params }] = get.mock.calls.at(-1) as [string, { params: HttpParams }];
      expect(url).toContain(ID);
      if (/\/(quotes|invoices)\/|passport\/download/.test(url)) expect(params.get('sendWhatsApp'), kind).toBe('false');
    }
  });

  it('shows a picture under its name, and refuses what could be a page with a script', async () => {
    get.mockReturnValue(of(file('image/jpeg', 'radio.jpg')));
    await viewer.show('FILE', ID);
    expect(viewer.shown()).toMatchObject({ as: 'image', name: 'radio.jpg' });
    get.mockReturnValue(of(file('text/html', 'page.html')));
    expect(await viewer.show('FILE', ID)).toContain('text/html');
    expect(viewer.shown()?.name).toBe('radio.jpg');
  });

  it('says why a document cannot be shown', async () => {
    expect(await viewer.show('PASSWORDS', ID)).toBe('no such document');
    expect(await viewer.show('QUOTE', '../users')).toBe('no such document');
    expect(get).not.toHaveBeenCalled();
    get.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 403 })));
    expect(await viewer.show('QUOTE', ID)).toContain('may not see');
    expect(viewer.shown()).toBeNull();
  });

  it('drops a slow document once it was closed', async () => {
    const slow = new Subject<HttpResponse<Blob>>();
    get.mockReturnValue(slow);
    const showing = viewer.show('QUOTE', ID);
    viewer.close();
    slow.next(file('application/pdf'));
    slow.complete();
    expect(await showing).toContain('another');
    expect(viewer.shown()).toBeNull();
  });

  it('is put away by Back and at sign-out, and its copy is let go', async () => {
    for (const leave of [() => events.next(new NavigationStart(1, '/', 'popstate')), () => signOut()]) {
      await viewer.show('QUOTE', ID);
      const { url } = viewer.shown()!;
      events.next(new NavigationStart(1, '/', 'imperative'));
      expect(viewer.shown()).not.toBeNull();
      leave();
      expect(viewer.shown()).toBeNull();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith(url);
    }
  });
});
