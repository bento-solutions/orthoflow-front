import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PhoneScreenService } from './phone-screen.service';
import { ScrollRegionsService } from './scroll-regions.service';

/** What the service does with one row, reached directly: this test page has no layout to observe. */
interface Inside { cue(el: HTMLElement): void; reveal(el: HTMLElement): void }

describe('ScrollRegionsService on a phone', () => {
  const small = signal(true);
  let service: Inside;
  let row: HTMLElement;

  const size = (el: HTMLElement, box: Partial<DOMRect>) => (el.getBoundingClientRect = () => box as DOMRect);

  beforeEach(() => {
    small.set(true);
    TestBed.configureTestingModule({ imports: [TranslateModule.forRoot()], providers: [{ provide: PhoneScreenService, useValue: { small, phone: small } }] });
    service = TestBed.inject(ScrollRegionsService) as unknown as Inside;
    row = document.createElement('nav');
    row.className = 'tabs';
    row.style.overflowX = 'auto';
    row.innerHTML = '<a class="tab">1</a><a class="tab">2</a><a class="tab is-active">3</a>';
    document.body.append(row);
    Object.defineProperties(row, { scrollWidth: { value: 900, configurable: true }, clientWidth: { value: 300, configurable: true }, scrollLeft: { value: 0, writable: true } });
    row.scrollBy = vi.fn() as never;
    row.scrollTo = vi.fn() as never;
    size(row, { left: 0, width: 300 });
    size(row.children[2] as HTMLElement, { left: 600, width: 100 });
  });
  afterEach(() => row.remove());

  it('says on which side there is more', () => {
    const at = (left: number) => { row.scrollLeft = left; service.cue(row); return row.getAttribute('data-more'); };
    expect(at(0)).toBe('end');
    expect(at(200)).toBe('both');
    expect(at(600)).toBe('start');
    // Right to left, the distance is counted below zero.
    expect(at(-600)).toBe('start');
  });

  it('says nothing about what fits', () => {
    Object.defineProperty(row, 'scrollWidth', { value: 300 });
    service.cue(row);
    expect(row.hasAttribute('data-more')).toBe(false);
  });

  it('slides to the open tab once, then leaves the row to the person', () => {
    service.reveal(row);
    expect(row.scrollBy).toHaveBeenCalledWith({ left: 500, behavior: 'auto' });
    service.reveal(row);
    expect(row.scrollBy).toHaveBeenCalledTimes(1);
  });

  it('opens at the start when the first tab is the open one', () => {
    row.children[2].classList.remove('is-active');
    row.children[0].classList.add('is-active');
    service.reveal(row);
    expect(row.scrollTo).toHaveBeenCalledWith({ left: 0, behavior: 'auto' });
  });

  it('moves nothing on a computer', () => {
    small.set(false);
    service.reveal(row);
    expect(row.scrollBy).not.toHaveBeenCalled();
  });
});
