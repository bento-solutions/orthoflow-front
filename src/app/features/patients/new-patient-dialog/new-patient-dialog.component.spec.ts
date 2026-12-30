import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsultationService } from '../../../core/consultation/consultation.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { PatientApiService } from '../../../core/services/patient-api.service';
import { PatientDirectoryApi } from '../patient-directory-api.service';
import { PatientService } from '../../../core/services/patient.service';
import { screenMocks } from '../../../testing/screen-mocks';
import { NewPatientDialogComponent } from './new-patient-dialog.component';

describe('NewPatientDialogComponent', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('keeps the file number apart from the name in the possible-duplicate notice', async () => {
    TestBed.configureTestingModule({
      imports: [NewPatientDialogComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: ConfirmDialogService, useValue: { confirm: vi.fn() } },
        { provide: PatientService, useValue: {} },
        { provide: PatientApiService, useValue: {} },
        { provide: PatientDirectoryApi, useValue: { insurers: async () => [], list: vi.fn(() => of({ content: [] })) } },
        { provide: ConsultationService, useValue: { loadConfig: async () => undefined, available: () => false } },
        ...screenMocks().providers,
      ],
    });
    TestBed.inject(TranslateService).setTranslation('fr', { PAT: { NEW: { DUPLICATE: '{{name}} est déjà enregistré(e)' } } });
    TestBed.inject(TranslateService).use('fr');
    const fixture = TestBed.createComponent(NewPatientDialogComponent);
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    await fixture.whenStable();
    (fixture.componentInstance as unknown as { duplicate: { set(value: unknown): void } }).duplicate
      .set({ id: 'p2', firstName: 'Sara', lastName: 'Benziane', patientCode: 'P-2', age: 36 });
    fixture.detectChanges();
    const notice = document.querySelector('.dup-hint p') ?? fixture.nativeElement.querySelector('.dup-hint p');
    expect(notice!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Sara Benziane est déjà enregistré(e) · P-2 · 36 PAT.YEARS');
  });
});
