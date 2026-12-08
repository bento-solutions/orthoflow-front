import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { describe, expect, it } from 'vitest';
import { DayTimelineComponent, TimelineVisit } from './day-timeline.component';

const visit = (id: string, start: number, end: number, row = 'r'): TimelineVisit => ({ id, row, start, end, state: 'booked', name: id });

function render(visits: TimelineVisit[], large = false) {
  TestBed.configureTestingModule({ imports: [DayTimelineComponent, TranslateModule.forRoot()] });
  const fixture = TestBed.createComponent(DayTimelineComponent);
  fixture.componentRef.setInput('rows', [{ id: 'r', label: 'Row' }]);
  fixture.componentRef.setInput('visits', visits);
  fixture.componentRef.setInput('large', large);
  fixture.detectChanges();
  const slots = Array.from(fixture.nativeElement.querySelectorAll('.slot')) as HTMLElement[];
  return { tops: slots.map(s => parseFloat(s.style.top)), fixture };
}

describe('DayTimelineComponent', () => {
  it('stacks visits whose times overlap instead of drawing one over the other', () => {
    const { tops } = render([visit('a', 600, 660), visit('b', 630, 690), visit('c', 700, 730)]);
    // a and b overlap: two lanes, one under the other. c is alone and centred like a lone chip.
    expect(tops[0]).not.toBe(tops[1]);
    expect(Math.abs(tops[0] - tops[1])).toBeGreaterThanOrEqual(2.25);
  });

  it('keeps visits that only touch on the same line', () => {
    const { tops } = render([visit('a', 600, 630), visit('b', 630, 660)]);
    expect(tops[0]).toBe(tops[1]);
  });

  it('grows the row to hold the stacked visits', () => {
    const { fixture } = render([visit('a', 600, 660), visit('b', 600, 660), visit('c', 600, 660)], true);
    const row = fixture.nativeElement.querySelector('.slot').parentElement as HTMLElement;
    expect(parseFloat(row.style.height)).toBeGreaterThanOrEqual(3 * 3.5);
  });
});
