import { Injectable, signal, computed, effect, inject, untracked } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Invoice, InvoiceMoneyState, InvoiceRegisterTotals, Payment, Quote, BillingSummary,
         CreateInvoiceRequest, RecordPaymentRequest } from '../models/billing.model';
import type { SpringPage } from '../../../core/api/contract';
import { Observable, BehaviorSubject, map, tap, finalize, switchMap, shareReplay, from, of } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ToastService } from '../../../core/services/toast.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionService } from '../../../core/services/permission.service';
import { TranslateService } from '@ngx-translate/core';

@Injectable({
  providedIn: 'root'
})
export class InvoiceService {
  private readonly translate = inject(TranslateService);
  private http = inject(HttpClient);
  private toast = inject(ToastService);
  private auth = inject(AuthService);
  private permissions = inject(PermissionService);
  private readonly apiUrl = `${environment.apiUrl}/api/v1/invoices`;

  // Signals for UI state
  private invoicesSignal = signal<Invoice[]>([]);
  private summarySignal = signal<BillingSummary | null>(null);
  private loadingSignal = signal<boolean>(false);
  private quotesSignal = signal<Quote[]>([]);
  private errorSignal = signal<string | null>(null);
  private totalsSignal = signal<InvoiceRegisterTotals | null>(null);
  /** How many list refreshes are on their way. */
  private refreshing = 0;

  // Computed selectors for components
  invoices = computed(() => this.invoicesSignal());
  summary = computed(() => this.summarySignal());
  loading = computed(() => this.loadingSignal());
  quotes = computed(() => this.quotesSignal());
  error = computed(() => this.errorSignal());
  /** The money of every invoice, counted by the server: the list above is only the newest ones. */
  totals = computed(() => this.totalsSignal());

  constructor() {
    // The first load waits for a signed-in session: this service is created at start-up (the voice
    // commands inject it), and asking for invoices before login only produced an error toast on
    // the sign-in page. A session that ends clears what was loaded.
    effect(() => {
      const token = this.auth.token();
      untracked(() => {
        if (token) {
          this.refreshInvoices();
        } else {
          this.invoicesSignal.set([]);
          this.summarySignal.set(null);
          this.quotesSignal.set([]);
          this.totalsSignal.set(null);
        }
      });
    });
  }

  /**
   * Refreshes the list of invoices and the global billing summary.
   *
   * `joinRunning` settles for a refresh already on its way: a screen opening wants the list, and the
   * service's own first load may be bringing it. After a write, never: that answer may predate it.
   */
  refreshInvoices(options?: { joinRunning?: boolean }): void {
    if (options?.joinRunning && this.refreshing > 0) return;
    this.refreshing++;
    this.loadingSignal.set(true);
    this.errorSignal.set(null);
    this.http.get<SpringPage<Invoice>>(this.apiUrl)
      .pipe(
        map(page => page.content),
        tap(invoices => this.invoicesSignal.set(invoices)),
        // The clinic's totals are finance data (FINANCE_VIEW): asked for only by someone who may see
        // them, or every assistant, and now every doctor, met an error toast after signing in.
        switchMap(() => from(this.permissions.ready())),
        switchMap(() => this.permissions.can('FINANCE_VIEW') ? this.getBillingSummary() : of(null)),
        tap(summary => this.summarySignal.set(summary)),
        finalize(() => { this.refreshing--; this.loadingSignal.set(false); })
      )
      .subscribe({
        error: (err) => {
          console.error('Failed to refresh billing data', err);
          this.errorSignal.set('Failed to load billing data.');
          // A session that has just ended (401) is the sign-in page's business, and a refusal (403)
          // is not something the person can retry their way out of.
          if (err?.status !== 401 && err?.status !== 403) {
            this.toast.error(this.translate.instant('BILLING.FORM.LOAD_FAILED'));
          }
        }
      });
  }

  /**
   * One page of the clinic's invoices, newest first, searched and sorted out by the server over every
   * invoice it has. Nothing here is kept: an older invoice is found however many came after it.
   */
  searchInvoices(query: { q?: string; state?: InvoiceMoneyState | null; page?: number; size?: number }): Observable<SpringPage<Invoice>> {
    let params = new HttpParams().set('page', query.page ?? 0).set('size', query.size ?? 50);
    if (query.q?.trim()) params = params.set('q', query.q.trim());
    if (query.state) params = params.set('state', query.state);
    return this.http.get<SpringPage<Invoice>>(this.apiUrl, { params });
  }

  /** What was billed, collected and is still owed, over every invoice. */
  refreshTotals(): Observable<InvoiceRegisterTotals> {
    return this.http.get<InvoiceRegisterTotals>(`${this.apiUrl}/totals`).pipe(tap(totals => this.totalsSignal.set(totals)));
  }

  /**
   * Fetches invoices for a specific patient.
   */
  getPatientInvoices(patientId: string): Observable<Invoice[]> {
    const params = new HttpParams().set('patientId', patientId).set('size', '200');
    return this.http.get<SpringPage<Invoice>>(this.apiUrl, { params }).pipe(
      map(page => page.content),
      shareReplay(1)
    );
  }

  /**
   * Fetches a single invoice by ID.
   */
  getInvoice(id: string): Observable<Invoice> {
    return this.http.get<Invoice>(`${this.apiUrl}/${id}`);
  }

  /**
   * Issues a draft ("Émettre"): it becomes SENT, the invoice handed to the patient. An invoice
   * already issued or paid comes back unchanged. The list is kept in step.
   */
  issueInvoice(id: string): Observable<Invoice> {
    return this.http.post<Invoice>(`${this.apiUrl}/${id}/issue`, {}).pipe(
      tap(issued => this.invoicesSignal.update(list => list.map(i => (i.id === issued.id ? { ...i, status: issued.status } : i)))),
    );
  }

  /**
   * Creates a new invoice and updates the internal state.
   */
  createInvoice(invoice: CreateInvoiceRequest): Observable<Invoice> {
    this.loadingSignal.set(true);
    return this.http.post<Invoice>(this.apiUrl, invoice).pipe(
      tap(newInvoice => {
        this.invoicesSignal.update(invoices => [newInvoice, ...invoices]);
        this.refreshSummary();
      }),
      finalize(() => this.loadingSignal.set(false))
    );
  }

  /**
   * Records a payment for an invoice.
   */
  recordPayment(invoiceId: string, payment: RecordPaymentRequest): Observable<Payment> {
    this.loadingSignal.set(true);
    return this.http.post<Payment>(`${this.apiUrl}/${invoiceId}/payments`, payment).pipe(
      tap(() => {
        // Refresh both the specific invoice and the summary
        this.refreshInvoices();
      }),
      finalize(() => this.loadingSignal.set(false))
    );
  }

  /**
   * Fetches the billing summary (total invoiced, collected, etc.).
   */
  getBillingSummary(): Observable<BillingSummary> {
    return this.http.get<BillingSummary>(`${this.apiUrl}/summary`);
  }

  private refreshSummary(): void {
    if (!this.permissions.can('FINANCE_VIEW')) return;
    this.getBillingSummary().subscribe({ next: summary => this.summarySignal.set(summary), error: () => undefined });
  }
}
