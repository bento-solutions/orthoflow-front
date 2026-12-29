import '@angular/compiler';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AuthService } from './auth.service';
import { IdlePreloadStrategy } from './idle-preload.strategy';

describe('IdlePreloadStrategy', () => {
  let signedIn: boolean;
  const load = vi.fn(() => of('code'));
  const preload = (data?: Record<string, unknown>) => TestBed.inject(IdlePreloadStrategy).preload({ data }, load).subscribe();

  beforeEach(() => {
    signedIn = true;
    load.mockClear();
    vi.stubGlobal('requestIdleCallback', (go: () => void) => { go(); return 1; });
    vi.stubGlobal('cancelIdleCallback', () => undefined);
    TestBed.configureTestingModule({ providers: [{ provide: AuthService, useValue: { isAuthenticated: () => signedIn } }] });
  });

  it('fetches a marked screen for signed-in staff', () => {
    preload({ preload: true });
    expect(load).toHaveBeenCalledOnce();
  });

  it('fetches nothing for a visitor who is not signed in, such as a patient booking online', () => {
    signedIn = false;
    preload({ preload: true });
    expect(load).not.toHaveBeenCalled();
  });

  it('leaves the other screens to be fetched when they are opened', () => {
    preload(undefined);
    expect(load).not.toHaveBeenCalled();
  });
});
