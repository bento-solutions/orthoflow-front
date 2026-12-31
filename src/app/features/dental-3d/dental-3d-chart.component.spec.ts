import { ComponentRef, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TranslateModule } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PhoneScreenService } from '../../core/services/phone-screen.service';
import { DentalChartState } from '../../core/models/patient.model';
import { Dental3dChartComponent } from './dental-3d-chart.component';

const chart: DentalChartState = {
  patientId: 'p1',
  chartType: 'adult',
  lastUpdated: '2026-11-03T10:00:00Z',
  teeth: { '16': { id: '16', status: 'caries' } },
};

/**
 * What can be checked here is what must hold when the graphics card cannot be used,
 * which is also what this test environment is: charting carries on with the 2D chart.
 * The drawing itself is checked in a browser (see docs/DENTAL-3D-CHART.md).
 */
describe('Dental3dChartComponent without WebGL', () => {
  let fixture: ComponentFixture<Dental3dChartComponent>;
  let ref: ComponentRef<Dental3dChartComponent>;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [Dental3dChartComponent, TranslateModule.forRoot()],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(Dental3dChartComponent);
    ref = fixture.componentRef;
    ref.setInput('chart', chart);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('falls back to the interactive 2D chart and says why', () => {
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('app-dental-chart')).not.toBeNull();
    expect(element.querySelector('.d3-note')?.textContent).toContain('DENTAL_3D.UNAVAILABLE');
    expect(element.querySelector('.d3-stage')).toBeNull();
  });

  it('credits the author of the 3D teeth wherever they are shown, without opening anything', () => {
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('.d3-credit')).toBeNull(); // the 2D chart is our own drawing
    (fixture.componentInstance as unknown as { fallback: { set(value: boolean): void } }).fallback.set(false);
    for (const compact of [false, true]) {
      ref.setInput('compact', compact);
      fixture.detectChanges();
      const credits = [...element.querySelectorAll('.d3-credit')];
      expect(credits, `compact: ${compact}`).toHaveLength(1);
      expect(credits[0].textContent).toContain('University of Dundee');
      expect([...credits[0].querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
        expect.stringContaining('sketchfab.com/3d-models/permanent-dentition'), 'https://creativecommons.org/licenses/by/4.0/',
      ]);
    }
  });

  it('takes the whole height in the chart\'s own window', () => {
    const element: HTMLElement = fixture.nativeElement;
    expect(element.classList.contains('d3-fill')).toBe(false);
    ref.setInput('fill', true);
    fixture.detectChanges();
    expect(element.classList.contains('d3-fill')).toBe(true);
  });
});

/** A phone has no room beside the mouth: the tooth tapped comes up as a sheet over it. */
describe('Dental3dChartComponent on a phone', () => {
  const small = signal(true);
  const sheet = () => document.querySelector<HTMLElement>('[aria-modal=true]');

  // The test page cannot scroll.
  beforeEach(() => { Element.prototype.scrollIntoView = () => undefined; });
  afterEach(() => { delete (Element.prototype as Partial<Element>).scrollIntoView; });

  const show = (inputs: Record<string, unknown> = {}) => {
    TestBed.configureTestingModule({
      imports: [Dental3dChartComponent, TranslateModule.forRoot()],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: PhoneScreenService, useValue: { small, phone: small } }],
    });
    const fixture = TestBed.createComponent(Dental3dChartComponent);
    fixture.componentRef.setInput('chart', chart);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    // No graphics card here, so the 3D chart gave way to the 2D one, which has its own menu.
    (fixture.componentInstance as unknown as { fallback: { set(value: boolean): void } }).fallback.set(false);
    fixture.detectChanges();
    return fixture;
  };

  it('opens the tooth in hand in a sheet, not in the panel under the mouth', () => {
    small.set(true);
    const fixture = show();
    expect(sheet()).toBeNull();
    fixture.componentRef.setInput('selected', '16');
    fixture.detectChanges();
    expect(sheet()?.querySelector('h2')?.textContent).toContain('16');
    expect(sheet()?.querySelector('app-tooth-detail')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.d3-panel app-tooth-detail')).toBeNull();
  });

  it('puts the tooth down when the sheet closes, so that tapping it again opens it again', () => {
    small.set(true);
    const fixture = show({ selected: '16' });
    sheet()!.querySelector<HTMLElement>('header button')!.click();
    fixture.detectChanges();
    expect(sheet()).toBeNull();
    expect(fixture.componentInstance.selected()).toBeNull();
  });

  it('makes way for the assign form', () => {
    small.set(true);
    const fixture = show({ selected: '16' });
    const asked: string[] = [];
    fixture.componentInstance.assignTreatment.subscribe((fdi) => asked.push(fdi));
    sheet()!.querySelector<HTMLElement>('[modal-footer] .btn-primary')!.click();
    fixture.detectChanges();
    expect(asked).toEqual(['16']);
    expect(sheet()).toBeNull();
  });

  it('opens nothing where a tap only names a tooth, as in the voice session', () => {
    small.set(true);
    show({ sidePanel: false, selected: '16' });
    expect(sheet()).toBeNull();
  });

  it('keeps the panel beside the mouth on a computer', () => {
    small.set(false);
    const fixture = show({ selected: '16' });
    expect(sheet()).toBeNull();
    expect(fixture.nativeElement.querySelector('.d3-panel app-tooth-detail')).not.toBeNull();
  });
});
