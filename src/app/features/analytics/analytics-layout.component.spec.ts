import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { describe, expect, it } from 'vitest';
import { PermissionService } from '../../core/services/permission.service';
import { AnalyticsLayoutComponent } from './analytics-layout.component';

describe('AnalyticsLayoutComponent', () => {
  const draw = (granted: string[]) => {
    TestBed.configureTestingModule({
      imports: [AnalyticsLayoutComponent, TranslateModule.forRoot()],
      providers: [provideRouter([]), { provide: PermissionService, useValue: { can: (...p: string[]) => p.some(x => granted.includes(x)) } }],
    });
    const fixture = TestBed.createComponent(AnalyticsLayoutComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('puts the tabs before the report, and nothing above them (audit H10)', () => {
    const page = draw(['ANALYTICS_VIEW', 'FINANCE_VIEW']);
    expect([...page.children].map(e => e.tagName.toLowerCase())).toEqual(['nav', 'router-outlet']);
    expect(page.querySelector('a')?.getAttribute('href')).toBe('/overview');
  });

  it('leaves out the reports the person may not see', () => {
    const page = draw(['FINANCE_VIEW']);
    expect([...page.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual(['/overview', '/income', '/goals', '/tax']);
  });
});
