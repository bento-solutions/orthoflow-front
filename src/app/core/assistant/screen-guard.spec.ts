import '@angular/compiler';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/url';
import { ScreenGuard, screenGuardInterceptor } from './screen-guard';

describe('ScreenGuard', () => {
  let http: HttpClient;
  let server: HttpTestingController;
  let guard: ScreenGuard;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([screenGuardInterceptor])), provideHttpClientTesting(),
        { provide: TranslateService, useValue: { instant: (k: string) => k } }],
    });
    http = TestBed.inject(HttpClient);
    server = TestBed.inject(HttpTestingController);
    guard = TestBed.inject(ScreenGuard);
  });

  it('refuses what would save while the assistant works the screen, and lets reading through', () => {
    guard.arm(1000);
    const failed = vi.fn();
    http.patch(api('/appointments/1'), {}).subscribe({ error: failed });
    server.expectNone(api('/appointments/1'));
    expect(failed).toHaveBeenCalled();
    expect(guard.blocked).toBe(1);
    http.get(api('/patients')).subscribe();
    server.expectOne(api('/patients'));
    http.post(api('/assistant/screen-result'), {}).subscribe();
    server.expectOne(api('/assistant/screen-result'));
  });

  it('does nothing the rest of the time', () => {
    http.post(api('/tasks'), {}).subscribe();
    server.expectOne(api('/tasks'));
    guard.arm(-1);
    http.post(api('/tasks'), {}).subscribe();
    server.expectOne(api('/tasks'));
  });
});
