import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { PhoneScreenService } from '../../core/services/phone-screen.service';
import { InvoiceService } from '../billing/services/invoice.service';
import { FinanceInvoicesComponent, PHONE_PAGE } from './finance-invoices.component';

const invoices = Array.from({ length: 60 }, (_, i) => ({
  id: `i${i}`, invoiceNumber: `INV-${i}`, patientName: i < 30 ? `Ghita ${i}` : `Omar ${i}`, status: 'PAID', total: 100, amountPaid: 100, balanceDue: 0,
}));

describe('FinanceInvoicesComponent', () => {
  const small = signal(true);
  let fixture: ComponentFixture<FinanceInvoicesComponent>;
  const el = () => fixture.nativeElement as HTMLElement;
  const rows = () => el().querySelectorAll('tr.row-clickable').length;
  const more = () => [...el().querySelectorAll('button')].find(b => b.textContent?.includes('FIN.INV.SHOW_MORE'));
  const open = () => {
    fixture = TestBed.createComponent(FinanceInvoicesComponent);
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [FinanceInvoicesComponent, TranslateModule.forRoot()],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: PhoneScreenService, useValue: { small, phone: small } },
        { provide: InvoiceService, useValue: { invoices: signal(invoices), loading: signal(false), refreshInvoices: () => undefined } }],
    });
  });

  it('lists every invoice on a computer', () => {
    small.set(false);
    open();
    expect(rows()).toBe(60);
    expect(more()).toBeUndefined();
  });

  it('lists a page at a time on a phone, and more when asked', () => {
    small.set(true);
    open();
    expect(rows()).toBe(PHONE_PAGE);
    more()!.click();
    fixture.detectChanges();
    expect(rows()).toBe(PHONE_PAGE * 2);
    more()!.click();
    fixture.detectChanges();
    expect(rows()).toBe(60);
    expect(more()).toBeUndefined();
  });

  it('starts again at the first page when the search changes', () => {
    small.set(true);
    open();
    more()!.click();
    (fixture.componentInstance as unknown as { query: { set(v: string): void } }).query.set('ghita');
    fixture.detectChanges();
    expect(rows()).toBe(PHONE_PAGE);
  });

  it('opens the invoice tapped in a sheet', async () => {
    small.set(true);
    open();
    expect(document.querySelector('[aria-modal=true]')).toBeNull();
    el().querySelectorAll<HTMLElement>('tr.row-clickable')[2].click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.querySelector('[aria-modal=true]')?.textContent).toContain('INV-2');

    // It leaves the list: the sheet closes rather than turning to the first invoice.
    (fixture.componentInstance as unknown as { query: { set(v: string): void } }).query.set('omar');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.querySelector('[aria-modal=true]')).toBeNull();
  });
});
