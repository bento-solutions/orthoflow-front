import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { describe, expect, it } from 'vitest';
import { PermissionService } from '../../core/services/permission.service';
import { PhoneScreenService } from '../../core/services/phone-screen.service';
import { AnalyticsLayoutComponent } from './analytics-layout.component';
import { AnalyticsOverviewComponent } from './analytics-overview.component';
import { RevenueCompareComponent } from './revenue-compare.component';

@Component({ selector: 'app-analytics-overview', template: '' })
class OverviewStub {}
@Component({ selector: 'app-revenue-compare', template: '' })
class CompareStub {}

function order(small: boolean): string[] {
  TestBed.configureTestingModule({
    imports: [AnalyticsLayoutComponent, TranslateModule.forRoot()],
    providers: [provideRouter([]), { provide: PhoneScreenService, useValue: { small: signal(small) } }, { provide: PermissionService, useValue: { can: () => true } }],
  }).overrideComponent(AnalyticsLayoutComponent, { remove: { imports: [AnalyticsOverviewComponent, RevenueCompareComponent] }, add: { imports: [OverviewStub, CompareStub] } });
  const fixture = TestBed.createComponent(AnalyticsLayoutComponent);
  fixture.detectChanges();
  return [...(fixture.nativeElement as HTMLElement).querySelectorAll('app-analytics-overview, app-revenue-compare, nav, router-outlet')].map(e => e.tagName.toLowerCase());
}

describe('AnalyticsLayoutComponent', () => {
  it('starts with the overview on a computer', () => {
    expect(order(false)).toEqual(['app-analytics-overview', 'app-revenue-compare', 'nav', 'router-outlet']);
  });
  it('starts with the tabs and the report asked for on a phone', () => {
    expect(order(true)).toEqual(['nav', 'router-outlet', 'app-analytics-overview', 'app-revenue-compare']);
  });
});
