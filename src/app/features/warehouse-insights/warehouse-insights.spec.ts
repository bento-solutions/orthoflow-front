import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { LanguageService } from '../../core/services/language.service';
import { PracticeProfileService } from '../../core/services/practice-profile.service';
import { screenMocks } from '../../testing/screen-mocks';
import { LeakageReportComponent } from './leakage-report.component';
import { OrderForecastComponent } from './order-forecast.component';
import { LeakageReport, OrderForecast, WarehouseInsightsApi } from './warehouse-insights-api.service';

const forecast = {
  month: '2027-01-01', monthsOfHistory: 6, totalEstimatedCost: 900,
  suggestions: ['PIECE', 'BOX', 'MILLILITRE'].map((unitOfMeasure, i) => ({
    stockItemId: `i${i}`, itemName: `Article ${i}`, unitOfMeasure, onHand: 2, minimumStock: 5, forecastDemand: 10, meanMonthly: 10, monthsObserved: 6,
    seasonalFactor: 1, safetyStock: 2, suggestedOrder: 10, estimatedCost: 300, supplierName: '',
  })),
} as unknown as OrderForecast;

const leakage = {
  from: '2026-12-01', to: '2026-12-31', totalUnexplainedCost: 0, totalExplainedCost: 0, totalRetreatmentCost: 0, totalUnattributedCost: 60, attributionCoveragePct: 90,
  doctors: [], unattributed: [{ stockItemId: 'i1', itemName: 'Gants', sourceType: 'SALES_ORDER', quantity: 1, unitOfMeasure: 'BOX', cost: 60 }],
} as unknown as LeakageReport;

/** Read with the real French file: what these guard against is a code of ours where a person reads a word. */
describe('stock insights, in French', () => {
  const mount = async <T>(component: new () => T): Promise<string> => {
    TestBed.configureTestingModule({
      imports: [component as never, TranslateModule.forRoot()],
      providers: [
        { provide: WarehouseInsightsApi, useValue: { forecast: async () => forecast, leakage: async () => leakage } },
        { provide: LanguageService, useValue: { currentLang: () => 'fr' } },
        { provide: PracticeProfileService, useValue: { currency: signal('MAD') } },
        ...screenMocks().providers,
      ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('fr', JSON.parse(readFileSync(join(process.cwd(), 'public', 'i18n', 'fr.json'), 'utf-8')));
    translate.use('fr');
    const fixture = TestBed.createComponent(component);
    document.body.appendChild(fixture.nativeElement);
    for (let i = 0; i < 2; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise(resolve => setTimeout(resolve));
    }
    fixture.detectChanges();
    return document.body.textContent!.replace(/\s+/g, ' ');
  };

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('writes what to order with its unit, never with the unit\'s code', async () => {
    const text = await mount(OrderForecastComponent);
    expect(text).toContain('10 pc');
    expect(text).toContain('10 boîte(s)');
    expect(text).toContain('10 ml');
    expect(text).not.toMatch(/PIECE|\bBOX\b|MILLILITRE/);
  });

  it('names the unit and the origin of stock that left without a treatment', async () => {
    const text = await mount(LeakageReportComponent);
    expect(text).toContain('Vente');
    expect(text).toContain('1 boîte(s)');
    expect(text).not.toMatch(/SALES_ORDER|\bBOX\b/);
  });
});
