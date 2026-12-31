import '@angular/compiler';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { PhoneScreenService } from '../../../core/services/phone-screen.service';
import { PatientDirectoryApi } from '../patient-directory-api.service';
import { PatientListComponent } from './patient-list.component';

const patients = ['Ghita', 'Omar', 'Hind'].map((firstName, i) => ({
  id: `p${i}`, firstName, lastName: 'Test', patientCode: `P-${i}`, age: 30, status: 'ACTIVE', progress: 0, phone: '', email: '', balanceDue: 0, credit: 0,
}));

describe('PatientListComponent', () => {
  const small = signal(true);
  let listed = patients;
  let fixture: ComponentFixture<PatientListComponent>;
  const el = () => fixture.nativeElement as HTMLElement;
  const sheet = () => document.querySelector('[aria-modal=true]');
  const settle = async () => {
    for (let i = 0; i < 3; i++) { fixture.detectChanges(); await fixture.whenStable(); }
  };
  const open = async () => {
    fixture = TestBed.createComponent(PatientListComponent);
    await settle();
  };

  beforeEach(() => {
    listed = patients;
    TestBed.configureTestingModule({
      imports: [PatientListComponent, TranslateModule.forRoot()],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: PhoneScreenService, useValue: { small, phone: small } },
        { provide: PatientDirectoryApi, useValue: {
          list: async () => ({ content: listed, number: 0, size: 25, totalElements: listed.length, totalPages: 1 }),
          kpis: async () => ({ total: 3, active: 3 }), insurers: async () => [], duplicates: async () => [],
        } }],
    });
  });

  it('shows the first patient beside the list on a computer', async () => {
    small.set(false);
    await open();
    expect(el().querySelector('aside.card')?.getAttribute('aria-label')).toBe('Ghita Test');
    expect(sheet()).toBeNull();
  });

  it('opens the patient tapped in a sheet on a phone', async () => {
    small.set(true);
    await open();
    expect(el().querySelector('aside.card')).toBeNull();
    expect(sheet()).toBeNull();
    el().querySelectorAll<HTMLElement>('tr.row-clickable')[1].click();
    await settle();
    expect(sheet()?.querySelector('h2')?.textContent).toContain('Omar Test');
  });

  it('closes the sheet when its patient leaves the list, rather than showing another one', async () => {
    small.set(true);
    await open();
    el().querySelectorAll<HTMLElement>('tr.row-clickable')[1].click();
    await settle();
    listed = [patients[0], patients[2]];
    (fixture.componentInstance as unknown as { status: { set(v: string): void } }).status.set('ACTIVE');
    await settle();
    expect(el().querySelectorAll('tr.row-clickable')).toHaveLength(2);
    expect(sheet()).toBeNull();
  });
});
