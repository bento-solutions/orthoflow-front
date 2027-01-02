import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PhoneScreenService } from '../../core/services/phone-screen.service';
import { InvoiceService } from '../billing/services/invoice.service';
import { FinanceInvoicesComponent, PAGE, PHONE_PAGE } from './finance-invoices.component';

/** More invoices than one page, and than the 200 the page once stopped at. */
const all = Array.from({ length: 260 }, (_, i) => ({
  id: `i${i}`, invoiceNumber: `INV-${i}`, patientName: i < 30 ? `Ghita ${i}` : `Omar ${i}`, status: i % 2 ? 'PAID' : 'SENT', total: 100,
  amountPaid: i % 2 ? 100 : 40, balanceDue: i % 2 ? 0 : 60,
}));
const totals = { billed: 26000, collected: 18200, pending: 7800, overdue: 0, count: 260, byState: { PAID: 130, PENDING: 130 }, largestOverdue: [] };

describe('FinanceInvoicesComponent', () => {
  const small = signal(true);
  let fixture: ComponentFixture<FinanceInvoicesComponent>;
  let searchInvoices: ReturnType<typeof vi.fn>;
  const el = () => fixture.nativeElement as HTMLElement;
  const rows = () => el().querySelectorAll('tr.row-clickable').length;
  const more = () => [...el().querySelectorAll('button')].find(b => b.textContent?.includes('FIN.INV.SHOW_MORE'));
  const open = () => {
    fixture = TestBed.createComponent(FinanceInvoicesComponent);
    fixture.detectChanges();
  };
  const search = (text: string) => {
    (fixture.componentInstance as unknown as { query: { set(v: string): void } }).query.set(text);
    TestBed.tick();
    vi.advanceTimersByTime(300);
    fixture.detectChanges();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    searchInvoices = vi.fn(({ q, state, page, size }: { q?: string; state?: string | null; page: number; size: number }) => {
      const found = all.filter(i => i.patientName.toLowerCase().includes((q ?? '').toLowerCase()) && (!state || (state === 'PAID') === (i.status === 'PAID')));
      return of({ content: found.slice(page * size, (page + 1) * size), totalElements: found.length });
    });
    TestBed.configureTestingModule({
      imports: [FinanceInvoicesComponent, TranslateModule.forRoot()],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: PhoneScreenService, useValue: { small, phone: small } },
        { provide: InvoiceService, useValue: { searchInvoices, totals: signal(totals), refreshTotals: () => of(totals) } }],
    });
  });
  afterEach(() => vi.useRealTimers());

  it('lists a page at a time and more when asked, never the whole register at once', () => {
    small.set(false);
    open();
    expect(rows()).toBe(PAGE);
    more()!.click();
    fixture.detectChanges();
    expect(rows()).toBe(PAGE * 2);
    expect(searchInvoices).toHaveBeenLastCalledWith({ q: '', state: null, page: 1, size: PAGE });
  });

  it('takes a shorter page on a phone', () => {
    small.set(true);
    open();
    expect(rows()).toBe(PHONE_PAGE);
  });

  it('shows the totals and the counts of every invoice, not of the page listed', () => {
    small.set(false);
    open();
    const text = el().textContent!.replace(/[\s\u00a0\u202f]/g, '');
    expect(text).toContain('7,800.00');
    expect(text).toContain('18,200.00');
    expect(text).toContain('260');
  });

  it('asks the server when the search changes, so an old invoice is found too', () => {
    small.set(false);
    open();
    search('ghita');
    expect(searchInvoices).toHaveBeenLastCalledWith({ q: 'ghita', state: null, page: 0, size: PAGE });
    expect(rows()).toBe(30);
    expect(more()).toBeUndefined();
  });

  it('sorts out by state on the server', () => {
    small.set(false);
    open();
    (fixture.componentInstance as unknown as { setTab(v: string): void }).setTab('paid');
    fixture.detectChanges();
    expect(searchInvoices).toHaveBeenLastCalledWith({ q: '', state: 'PAID', page: 0, size: PAGE });
  });

  it('says when the list could not be loaded, and tries again', () => {
    small.set(false);
    searchInvoices.mockReturnValueOnce(throwError(() => new Error('down')));
    open();
    expect(el().querySelector('[role=alert]')?.textContent).toContain('FIN.INV.LOAD_FAILED');
    [...el().querySelectorAll('button')].find(b => b.textContent?.includes('COMMON.RETRY'))!.click();
    fixture.detectChanges();
    expect(rows()).toBe(PAGE);
  });

  it('opens the invoice tapped in a sheet, and closes it when it leaves the list', async () => {
    small.set(true);
    open();
    expect(document.querySelector('[aria-modal=true]')).toBeNull();
    el().querySelectorAll<HTMLElement>('tr.row-clickable')[2].click();
    fixture.detectChanges();
    expect(document.querySelector('[aria-modal=true]')?.textContent).toContain('INV-2');
    search('omar');
    fixture.detectChanges();
    expect(document.querySelector('[aria-modal=true]')).toBeNull();
  });
});
