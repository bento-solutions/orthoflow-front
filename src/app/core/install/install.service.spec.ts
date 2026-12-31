import '@angular/compiler';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsultationService } from '../consultation/consultation.service';
import { AuthService } from '../services/auth.service';
import { PhoneScreenService } from '../services/phone-screen.service';
import { AGAIN_MS, InstallService, OFFER_DELAY_MS, installsByShare } from './install.service';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';

describe('InstallService', () => {
  const phone = signal(true);
  const visible = signal(false);
  const user = signal<{ id: string } | null>({ id: 'u' });
  let service: InstallService;

  const start = () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { currentUser: user } },
        { provide: ConsultationService, useValue: { visible, intro: signal(false) } },
        { provide: PhoneScreenService, useValue: { phone } },
      ],
    });
    service = TestBed.inject(InstallService);
    TestBed.tick();
  };
  const wait = async (ms: number) => { TestBed.tick(); await vi.advanceTimersByTimeAsync(ms); TestBed.tick(); };
  /** Chrome says the app can be installed. */
  const offered = (outcome: 'accepted' | 'dismissed' = 'accepted') => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: vi.fn(async () => undefined), userChoice: Promise.resolve({ outcome }) });
    window.dispatchEvent(event);
    return event;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: false })); // in the browser, not installed
    localStorage.clear();
    phone.set(true);
    visible.set(false);
    user.set({ id: 'u' });
    start();
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('offers itself on a phone once the browser allows it, and not before', async () => {
    await wait(OFFER_DELAY_MS + 10);
    expect([service.way(), service.open()]).toEqual([null, false]);
    const event = offered();
    expect(event.defaultPrevented).toBe(true);
    await wait(OFFER_DELAY_MS + 10);
    expect([service.way(), service.open()]).toEqual(['prompt', true]);
    await service.install();
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect([service.way(), service.open()]).toEqual([null, false]);
  });

  it('never on a computer, before sign-in, or over a consultation', async () => {
    offered();
    phone.set(false);
    await wait(OFFER_DELAY_MS + 10);
    expect([service.way(), service.open()]).toEqual([null, false]);
    phone.set(true);
    user.set(null);
    await wait(OFFER_DELAY_MS + 10);
    expect(service.open()).toBe(false);
    user.set({ id: 'u' });
    visible.set(true);
    await wait(OFFER_DELAY_MS + 10);
    expect(service.open()).toBe(false);
    visible.set(false);
    await wait(OFFER_DELAY_MS + 10);
    expect(service.open()).toBe(true);
  });

  it('is offered once more two weeks after "Later", then only from the menu', async () => {
    const visit = async () => { start(); offered(); await wait(OFFER_DELAY_MS + 10); return service.open(); };
    expect(await visit()).toBe(true);
    service.later();
    expect(await visit()).toBe(false);
    vi.setSystemTime(Date.now() + AGAIN_MS + 1000);
    expect(await visit()).toBe(true);
    service.later();
    vi.setSystemTime(Date.now() + AGAIN_MS * 10);
    expect(await visit()).toBe(false);
    service.show();
    expect(service.open()).toBe(true);
  });

  it('has nothing to offer once it runs as an installed app', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    start();
    offered();
    await wait(OFFER_DELAY_MS + 10);
    expect([service.way(), service.open()]).toEqual([null, false]);
  });

  it('shows an iPhone the Share gestures, except in another app’s browser', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(`${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`);
    start();
    expect(service.way()).toBe('share');
    expect(installsByShare(`${IPHONE} CriOS/140.0 Mobile/15E148 Safari/604.1`)).toBe(true);
    expect(installsByShare(`${IPHONE} Mobile/15E148 Instagram 390.0`)).toBe(false);
  });
});
