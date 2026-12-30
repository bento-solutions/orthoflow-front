import '@angular/compiler';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DownloadService } from '../../../../core/services/download.service';
import { LanguageService } from '../../../../core/services/language.service';
import { PatientService } from '../../../../core/services/patient.service';
import { PracticeProfileService } from '../../../../core/services/practice-profile.service';
import { screenMocks } from '../../../../testing/screen-mocks';
import { InvoiceService } from '../../services/invoice.service';
import { InvoiceDetailComponent } from './invoice-detail.component';

const PATIENT_ID = '7b1f0f3e-5a55-4a0e-9a44-0d9f3c1b2a10';
const invoice = {
  id: 'inv1', patientId: PATIENT_ID, patientName: 'Imane Chaoui', invoiceNumber: 'FA-2026-001', status: 'PARTIALLY_PAID', issueDate: '2026-12-01', currency: 'MAD',
  subtotal: 1000, discountAmount: 0, taxAmount: 0, total: 1000, balanceDue: 600, lines: [], payments: [{ id: 'p1', amount: 400, method: 'CASH', paymentDate: '2026-12-02', reference: '' }],
};

describe('InvoiceDetailComponent', () => {
  beforeEach(async () => {
    document.body.innerHTML = '';
    TestBed.configureTestingModule({
      imports: [InvoiceDetailComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'inv1' }) } } },
        { provide: InvoiceService, useValue: { getInvoice: () => of(invoice) } },
        { provide: PatientService, useValue: { nameFor: () => undefined } },
        { provide: PracticeProfileService, useValue: { name: signal('Cabinet'), profile: signal(null), currency: signal('MAD') } },
        { provide: DownloadService, useValue: { download: vi.fn() } },
        { provide: LanguageService, useValue: { currentLang: () => 'fr' } },
        ...screenMocks().providers,
      ],
    });
    const fixture = TestBed.createComponent(InvoiceDetailComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('bills the patient by name, never by internal id', () => {
    const billTo = document.querySelector('.patient-card .info-group')!;
    expect(billTo.textContent).toContain('Imane Chaoui');
    expect(document.body.textContent).not.toContain(PATIENT_ID);
  });

  it('shows a payment with its date and nothing after it: the server does not say who took it', () => {
    const meta = document.querySelector('.payment-meta')!.textContent!;
    expect(meta).toContain('2026');
    expect(meta).not.toMatch(/By|•/);
  });
});
