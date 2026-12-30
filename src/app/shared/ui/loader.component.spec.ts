import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { LoaderComponent } from './loader.component';

describe('LoaderComponent', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [LoaderComponent, TranslateModule.forRoot()] }));

  const render = (inputs: Record<string, unknown> = {}) => {
    const fixture = TestBed.createComponent(LoaderComponent);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('is decoration beside a text, and announces itself as a block', () => {
    const inline = render();
    expect(inline.getAttribute('aria-hidden')).toBe('true');
    expect(inline.getAttribute('role')).toBeNull();
    expect(inline.textContent?.trim()).toBe('');

    const block = render({ block: '', label: 'ALERTS.LOADING' });
    expect(block.getAttribute('role')).toBe('status');
    expect(block.getAttribute('aria-hidden')).toBeNull();
    expect(block.querySelector('.sr-only')?.textContent).toBe('ALERTS.LOADING');
  });

  it('is the logo, bar for bar, and every movement it names is in index.html', () => {
    const index = readFileSync(join(process.cwd(), 'src/index.html'), 'utf-8');
    const bars = [...render().querySelectorAll('rect')];
    expect(bars.map(b => ['x', 'y', 'height'].map(a => Number(b.getAttribute(a))))).toEqual(
      [[0, 8, 9], [5.2, 0, 28], [10.4, 2, 18], [15.6, 4.5, 13], [20.8, 2, 18], [26, 0, 28], [31.2, 8, 9]]);
    for (const bar of bars) {
      const voice = bar.style.getPropertyValue('--v');
      const shift = bar.style.getPropertyValue('--x').replace(/^(-?)0\./, '$1.');
      expect(index).toContain(`@keyframes ${voice}{`);
      expect(index).toContain(`--x:${shift.replace(/\.0px$/, 'px')};--v:${voice}`);
    }
  });
});
