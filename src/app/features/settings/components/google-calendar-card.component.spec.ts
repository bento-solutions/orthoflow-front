import '@angular/compiler';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { GoogleCalendarService, GoogleCalendarStatus, googleLinkProblem } from '../../../core/services/google-calendar.service';
import { screenMocks } from '../../../testing/screen-mocks';
import { GoogleCalendarCardComponent } from './google-calendar-card.component';

const status = (over: Partial<GoogleCalendarStatus> = {}): GoogleCalendarStatus =>
  ({ configured: true, allowed: true, canChooseAgenda: true, state: 'NONE', practitionerId: null, showPatientNames: false, syncing: false, ...over }) as GoogleCalendarStatus;
// jsdom has no layout, so nothing to scroll.
Element.prototype.scrollIntoView = vi.fn();
const settle = () => new Promise(resolve => setTimeout(resolve));

async function open(first: GoogleCalendarStatus, query: Record<string, string> = {}) {
  const mocks = screenMocks({ practitioners: [{ id: 'p1', displayName: 'Dr. A' }, { id: 'p2', displayName: 'Dr. B' }] });
  const navigate = vi.fn().mockResolvedValue(true);
  const confirm = vi.fn().mockResolvedValue(true);
  TestBed.configureTestingModule({
    imports: [GoogleCalendarCardComponent, TranslateModule.forRoot()],
    providers: [...mocks.providers, provideHttpClient(), provideHttpClientTesting(),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query), fragment: null } } },
      { provide: Router, useValue: { navigate } }, { provide: ConfirmDialogService, useValue: { confirm } }],
  });
  const fixture = TestBed.createComponent(GoogleCalendarCardComponent);
  const http = TestBed.inject(HttpTestingController);
  const el = fixture.nativeElement as HTMLElement;
  const show = async () => { await settle(); fixture.detectChanges(); };
  const answer = async (method: string, end: string, body: unknown, failure?: { status: number; statusText: string }) => {
    const call = http.expectOne(r => r.method === method && r.url.endsWith(end));
    call.flush(body as object, failure);
    await show();
    return call.request;
  };
  const button = (key: string) => [...el.querySelectorAll('button')].find(b => b.textContent?.includes(key))!;
  if (!query['code']) await answer('GET', '/me/google-calendar', first);
  return { mocks, navigate, confirm, fixture, http, el, answer, button, show };
}

describe('the Google Calendar card', () => {
  it('shows nothing where Google is not set up, or to someone without an agenda', async () => {
    const page = await open(status({ configured: false }));
    expect(page.el.querySelector('section')).toBeNull();
    TestBed.inject(GoogleCalendarService).status.set(status({ allowed: false }));
    await page.show();
    expect(page.el.querySelector('section')).toBeNull();
  });

  it('asks for the sign-in page of the agenda that was picked', async () => {
    const page = await open(status());
    const select = page.el.querySelector('select')!;
    select.value = 'p2';
    select.dispatchEvent(new Event('change'));
    page.button('GCAL.CONNECT').click();
    const call = page.http.expectOne(r => r.url.endsWith('/consent'));
    expect(call.request.params.get('practitionerId')).toBe('p2');
  });

  it('cleans the address, then hands over what Google gave back', async () => {
    const page = await open(status(), { code: 'c', state: 's' });
    expect(page.navigate).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: {}, replaceUrl: true }));
    const sent = await page.answer('POST', '/callback', status({ state: 'CONNECTED', email: 'dr@example.test' }));
    expect(sent.body).toEqual({ code: 'c', state: 's' });
    expect(page.el.textContent).toContain('dr@example.test');
    expect(page.mocks.toasts).toEqual([{ kind: 'success', message: 'GCAL.LINKED' }]);
  });

  it('says why a link failed, and still offers another try', async () => {
    const page = await open(status(), { code: 'c', state: 's' });
    await page.answer('POST', '/callback', { code: 'CALENDAR_UNTICKED' }, { status: 409, statusText: 'Conflict' });
    await page.answer('GET', '/me/google-calendar', status());
    expect(page.mocks.toasts).toEqual([{ kind: 'error', message: 'GCAL.PROBLEM.CALENDAR_UNTICKED' }]);
    expect(page.button('GCAL.CONNECT')).toBeTruthy();
  });

  it('says so when the person refused on Google\'s page, without calling the server', async () => {
    const page = await open(status(), { error: 'access_denied', state: 's' });
    expect(page.mocks.toasts).toEqual([{ kind: 'error', message: 'GCAL.PROBLEM.DENIED' }]);
    page.http.verify();
  });

  it('keeps the agenda when names are switched on, and the names when the agenda changes', async () => {
    const page = await open(status({ state: 'CONNECTED', practitionerId: 'p1' }));
    page.el.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    expect((await page.answer('PUT', '/me/google-calendar', status({ state: 'CONNECTED', practitionerId: 'p1', showPatientNames: true }))).body).toEqual({ practitionerId: 'p1', showPatientNames: true });
    const select = page.el.querySelector('select')!;
    select.value = '';
    select.dispatchEvent(new Event('change'));
    expect((await page.answer('PUT', '/me/google-calendar', status({ state: 'CONNECTED', showPatientNames: true }))).body).toEqual({ practitionerId: undefined, showPatientNames: true });
  });

  it('unlinks only once confirmed', async () => {
    const page = await open(status({ state: 'CONNECTED', practitionerId: 'p1' }));
    page.confirm.mockResolvedValueOnce(false);
    page.button('GCAL.UNLINK').click();
    await page.show();
    page.http.verify();
    page.button('GCAL.UNLINK').click();
    await page.show();
    await page.answer('DELETE', '/me/google-calendar', status({ state: 'DISCONNECTED' }));
    expect(page.button('GCAL.CONNECT')).toBeTruthy();
  });

  it('knows a refused link from any other error', () => {
    expect(googleLinkProblem(new HttpErrorResponse({ status: 409, error: { code: 'EXPIRED' } }))).toBe('EXPIRED');
    expect(googleLinkProblem(new HttpErrorResponse({ status: 500, error: { code: 'OTHER' } }))).toBeNull();
    expect(googleLinkProblem(new Error('x'))).toBeNull();
  });
});
