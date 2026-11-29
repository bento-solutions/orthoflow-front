import '@angular/compiler';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CRITICAL_POLL_INTERVAL_MS, pollEvery } from './live-refresh';

describe('pollEvery', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('polls on the 1-minute interval while mounted and stops on destroy', () => {
    const spy = vi.fn();

    @Component({ template: '', standalone: true })
    class Host {
      constructor() {
        pollEvery(spy);
      }
    }

    const fixture = TestBed.createComponent(Host);
    expect(CRITICAL_POLL_INTERVAL_MS).toBe(60_000);
    expect(spy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(59_999);
    expect(spy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(spy).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60_000);
    expect(spy).toHaveBeenCalledTimes(2);

    fixture.destroy();
    vi.advanceTimersByTime(120_000);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('skips ticks while the tab is hidden and catches up when returning to a stale tab', () => {
    const spy = vi.fn();
    let hidden = true;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });

    @Component({ template: '', standalone: true })
    class Host {
      constructor() {
        pollEvery(spy, 60_000);
      }
    }

    const fixture = TestBed.createComponent(Host);
    vi.advanceTimersByTime(120_000);
    expect(spy).not.toHaveBeenCalled();

    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(spy).toHaveBeenCalledTimes(1);

    fixture.destroy();
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  });
});
