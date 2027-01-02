import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { debounceTime, distinctUntilChanged, skip } from 'rxjs';
import { ApiErrors } from '../../core/services/api-error.service';
import { DownloadService } from '../../core/services/download.service';
import { LanguageService } from '../../core/services/language.service';
import { issueAndDownloadInvoicePdf } from '../../core/utils/invoice-pdf';
import { PageLabelService } from '../../core/services/page-label.service';
import { PhoneScreenService } from '../../core/services/phone-screen.service';
import { PermissionService } from '../../core/services/permission.service';
import { PracticeProfileService } from '../../core/services/practice-profile.service';
import { ToastService } from '../../core/services/toast.service';
import { formatMoney } from '../../core/utils/format';
import { AppDatePipe } from '../../shared/pipes/app-date.pipe';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { AssistantPillComponent } from '../../shared/ui/assistant-pill.component';
import { CardHeaderComponent } from '../../shared/ui/card-header.component';
import { DetailPanelComponent } from '../../shared/ui/detail-panel.component';
import { FolderTab, FolderTabsComponent } from '../../shared/ui/folder-tabs.component';
import { IconComponent } from '../../shared/ui/icon.component';
import { MoneyBarComponent } from '../../shared/ui/money-bar.component';
import { PageHeaderComponent } from '../../shared/ui/page-header.component';
import { Invoice, InvoiceMoneyState, PaymentMethod } from '../billing/models/billing.model';
import { InvoiceService } from '../billing/services/invoice.service';
import { clinicNow } from '../../core/utils/clinic-clock';
import { LoaderComponent } from '../../shared/ui/loader.component';

/** How the reference reads an invoice: money in, money still to come, money late. */
type MoneyState = 'paid' | 'pending' | 'overdue' | 'draft' | 'cancelled';
type Tab = 'all' | MoneyState;
const TABS: readonly Tab[] = ['all', 'pending', 'overdue', 'paid', 'draft', 'cancelled'];

const PILL: Record<MoneyState, string> = {
  paid: 'pill-done',
  pending: 'pill-attention',
  overdue: 'pill-critical',
  draft: 'pill-idle',
  cancelled: 'pill-cancelled',
};

/** How many invoices are fetched and listed at a time; on a phone each one is a card. */
export const PAGE = 50;
export const PHONE_PAGE = 25;

const METHODS: PaymentMethod[] = ['CASH', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'INSURANCE'];

const todayIso = () => {
  const d = clinicNow();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * The clinic's invoices, all of them on one page: the money billed, collected, still to come and
 * late, then the list, searched and sorted out by the server, with the selected invoice's payment
 * beside it. The figures and the counts on the tabs cover every invoice, not the ones listed: they
 * were once added up from the newest 200 (UX audit C1). It replaced the separate billing list, which
 * showed the same invoices with other words, other colours and the month's figures only (H3).
 */
@Component({
  selector: 'app-finance-invoices',
  standalone: true,
  imports: [LoaderComponent, FormsModule, RouterLink, TranslateModule, AppDatePipe, MoneyPipe, PageHeaderComponent, FolderTabsComponent, CardHeaderComponent,
    MoneyBarComponent, AssistantPillComponent, IconComponent, DetailPanelComponent],
  template: `
    <app-page-header />

    <div class="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_22.9375rem]">
      <app-folder-tabs class="min-w-0" [tabs]="tabs()" [active]="tab()" (activeChange)="setTab($event)">
        <ng-container tabs-end>
          <a routerLink="/billing/quotes" class="btn btn-secondary btn-sm no-underline"><app-icon name="file-text" [size]="15" /> {{ 'BILLING.QUOTES' | translate }}</a>
          @if (canWrite()) {
            <a routerLink="/billing/invoices/create" class="btn btn-primary btn-sm no-underline"><app-icon name="plus" [size]="15" /> {{ 'FIN.INV.ISSUE' | translate }}</a>
          }
        </ng-container>
        <div class="min-h-[35rem] pb-4">
          <div class="px-4 pt-3.5">
            <app-card-header icon="wallet" [title]="'FIN.TABS.COLLECTIONS' | translate"
                             [subtitle]="'FIN.INV.COLLECTIONS_SUB' | translate: { billed: money(totals().billed), rate: totals().rate }">
              @if (totals().overdueCount > 0) {
                <app-assistant-pill (run)="setTab('overdue')" [label]="'FIN.INV.REVIEW_OVERDUE' | translate: { count: totals().overdueCount }" />
              }
            </app-card-header>
            <app-money-bar class="mt-4" [collected]="totals().collected" [pending]="totals().pending" [overdue]="totals().overdue"
                           [collectedLabel]="('DASH.COLLECTED_LABEL' | translate) + ' · ' + money(totals().collected)"
                           [pendingLabel]="money(totals().pending)" [overdueLabel]="money(totals().overdue)" />
            <p class="caption mt-2.5 flex gap-5">
              <span>{{ 'FIN.INV.PENDING' | translate }} <span class="ms-1 font-medium text-ink-900">{{ totals().pending | money }}</span></span>
              <span>{{ 'FIN.INV.OVERDUE' | translate }} <span class="ms-1 font-medium text-ink-900">{{ totals().overdue | money }}</span> · {{ totals().overdueCount }}</span>
            </p>
          </div>

          <div class="mt-5 px-4">
            <app-card-header icon="file-text" [title]="'BILLING.INVOICES' | translate" [subtitle]="'FIN.INV.LIST_SUB' | translate: { count: total() }">
              <label class="search w-72 max-w-full">
                <span class="sr-only">{{ 'COMMON.SEARCH' | translate }}</span>
                <app-icon name="search" [size]="15" />
                <input class="input input-sm" type="search" [attr.aria-label]="'BILLING.SEARCH_PLACEHOLDER' | translate" [placeholder]="'BILLING.SEARCH_PLACEHOLDER' | translate" [ngModel]="query()" (ngModelChange)="query.set($event)" />
              </label>
            </app-card-header>
          </div>
          <div class="table-wrap table-plain mt-1" [attr.aria-busy]="loading()">
            <div class="table-scroll">
              <table class="data-table table-cards">
                <thead>
                  <tr>
                    <th scope="col">{{ 'COMMON.PATIENT' | translate }}</th>
                    <th scope="col">{{ 'BILLING.INVOICE_NUMBER' | translate }}</th>
                    <th scope="col">{{ 'BILLING.ISSUE_DATE' | translate }}</th>
                    <th scope="col">{{ 'BILLING.DUE' | translate }}</th>
                    <th scope="col" class="cell-num">{{ 'FIN.INV.AMOUNT' | translate }}</th>
                    <th scope="col">{{ 'COMMON.STATUS' | translate }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of rows(); track r.inv.id) {
                    <tr class="row-clickable" [class.is-selected]="selected()?.inv?.id === r.inv.id" [attr.aria-selected]="selected()?.inv?.id === r.inv.id" (click)="openInvoice(r.inv.id)">
                      <td>
                        <span class="block leading-tight">
                          <!-- The row is a larger target for this button, which is what the keyboard uses. -->
                          <button type="button" class="row-name" (click)="openInvoice(r.inv.id); $event.stopPropagation()">{{ r.inv.patientName || '—' }}</button>
                          <span class="caption block truncate">{{ r.what }}</span>
                        </span>
                      </td>
                      <td [attr.data-label]="'BILLING.INVOICE_NUMBER' | translate"><span class="ltr-data">{{ r.inv.invoiceNumber }}</span></td>
                      <td [attr.data-label]="'BILLING.ISSUE_DATE' | translate">@if (r.inv.issueDate) { {{ r.inv.issueDate | appDate }} } @else { — }</td>
                      <td [attr.data-label]="'BILLING.DUE' | translate"><span [class.text-critical-700]="r.state === 'overdue'">@if (r.inv.dueDate) { {{ r.inv.dueDate | appDate }} } @else { — }</span></td>
                      <td [attr.data-label]="'FIN.INV.AMOUNT' | translate" class="cell-num">
                        <span class="block font-semibold">{{ r.inv.total | money }}</span>
                        @if (r.left > 0 && r.left < (r.inv.total ?? 0)) { <span class="caption block">{{ 'FIN.INV.LEFT' | translate: { amount: money(r.left) } }}</span> }
                      </td>
                      <td [attr.data-label]="'COMMON.STATUS' | translate"><span class="pill" [class]="'pill ' + pill(r.state)">{{ 'FIN.INV.STATE.' + r.state | translate }}</span></td>
                    </tr>
                  } @empty {
                    @if (loading()) { <tr><td colspan="6"><app-loader block /></td></tr> }
                    @else if (failed()) {
                      <tr><td colspan="6" class="py-10 text-center">
                        <p role="alert" class="text-ink-700">{{ 'FIN.INV.LOAD_FAILED' | translate }}</p>
                        <button type="button" class="btn btn-secondary btn-sm mt-3" (click)="reload()">{{ 'COMMON.RETRY' | translate }}</button>
                      </td></tr>
                    } @else { <tr><td colspan="6" class="py-10 text-center text-ink-500">{{ 'FIN.INV.NONE' | translate }}</td></tr> }
                  }
                </tbody>
              </table>
            </div>
          </div>
          @if (rows().length && rows().length < total()) {
            <div class="mt-2 grid justify-items-center gap-2 px-4">
              <p class="caption" role="status">{{ 'FIN.INV.SHOWN_OF' | translate: { shown: rows().length, count: total() } }}</p>
              <button type="button" class="btn btn-secondary" [disabled]="loading()" (click)="showMore()">{{ 'FIN.INV.SHOW_MORE' | translate }}</button>
            </div>
          }
        </div>
      </app-folder-tabs>

      @if (selected(); as s) {
        <app-detail-panel [title]="s.inv.invoiceNumber" [open]="detailOpen() && s.inv.id === selectedId()" (closed)="detailOpen.set(false)"><ng-template>
          <div class="px-1">
            <div class="flex items-center justify-between gap-2">
              <p class="eyebrow text-ink-500">{{ 'FIN.INV.PAYMENT' | translate }} · <span class="ltr-data">{{ s.inv.invoiceNumber }}</span></p>
              <span class="pill" [class]="'pill ' + pill(s.state)">{{ 'FIN.INV.STATE.' + s.state | translate }}</span>
            </div>
            <p class="hero-figure mt-4">{{ s.inv.total | money }}</p>
            <p class="card-sub mt-2">
              @switch (s.state) {
                @case ('paid') { {{ 'FIN.INV.PAID_BY' | translate: { method: methodLabel(s.method) } }} }
                @case ('overdue') { {{ 'FIN.INV.WAS_DUE' | translate }} {{ s.inv.dueDate | appDate }} }
                @default { @if (s.inv.dueDate) { {{ 'BILLING.DUE' | translate }} {{ s.inv.dueDate | appDate }} } }
              }
            </p>
          </div>

          <dl class="mt-5 border-t border-ink-900/[0.08] px-1 pt-2">
            <div class="detail"><dt>{{ 'COMMON.PATIENT' | translate }}</dt><dd>{{ s.inv.patientName || '—' }}</dd></div>
            <div class="detail"><dt>{{ 'FIN.INV.FOR' | translate }}</dt><dd>{{ s.what }}</dd></div>
            <div class="detail"><dt>{{ 'BILLING.ISSUE_DATE' | translate }}</dt><dd>@if (s.inv.issueDate) { {{ s.inv.issueDate | appDate }} } @else { — }</dd></div>
            <div class="detail"><dt>{{ 'BILLING.DUE' | translate }}</dt><dd>@if (s.inv.dueDate) { {{ s.inv.dueDate | appDate }} } @else { — }</dd></div>
            <div class="detail"><dt>{{ 'BILLING.TOTAL_COLLECTED' | translate }}</dt><dd>{{ s.inv.amountPaid | money }}</dd></div>
            <div class="detail"><dt>{{ 'BILLING.REMAINING_BALANCE' | translate }}</dt><dd [class.text-critical-700]="s.state === 'overdue'">{{ s.inv.balanceDue | money }}</dd></div>
            <div class="detail"><dt>{{ 'BILLING.METHOD' | translate }}</dt><dd>{{ s.method ? methodLabel(s.method) : ('FIN.INV.NOT_PAID' | translate) }}</dd></div>
          </dl>

          <div class="mt-5 flex flex-wrap items-center gap-2 px-1">
            @if (canWrite() && (s.state === 'pending' || s.state === 'overdue')) {
              <label class="sr-only" for="fin-pay-method">{{ 'BILLING.METHOD' | translate }}</label>
              <select id="fin-pay-method" class="select select-sm w-auto" [ngModel]="method()" (ngModelChange)="method.set($event)">
                @for (m of methods; track m) { <option [value]="m">{{ methodLabel(m) }}</option> }
              </select>
              <button type="button" class="btn btn-primary btn-sm" [disabled]="paying()" (click)="markPaid(s.inv)">{{ 'FIN.INV.MARK_PAID' | translate }}</button>
            }
            <a class="btn btn-secondary btn-sm no-underline" [routerLink]="['/billing/invoices', s.inv.id]">{{ 'FIN.INV.OPEN' | translate }}</a>
            <button type="button" class="btn btn-secondary btn-sm" [disabled]="printing()" (click)="downloadPdf(s.inv)"><app-icon name="download" [size]="15" /> {{ 'BILLING.DOWNLOAD_PDF' | translate }}</button>
          </div>
        </ng-template></app-detail-panel>
      }
    </div>
  `,
  styles: [`
    .table-plain { background: transparent; box-shadow: none; border-radius: 0; }
    .data-table tbody tr.is-selected td { background: var(--surface-raised); }
    .data-table tbody tr.is-selected td:first-child { border-start-start-radius: var(--radius-md); border-end-start-radius: var(--radius-md); }
    .data-table tbody tr.is-selected td:last-child { border-start-end-radius: var(--radius-md); border-end-end-radius: var(--radius-md); }
    .row-name { display: block; max-width: 100%; padding: 0; border: 0; background: none; font: inherit; font-size: var(--text-sm); font-weight: 600; color: var(--text); text-align: start; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
    .detail { display: flex; align-items: baseline; justify-content: space-between; gap: 0.75rem; padding-block: 0.625rem; font-size: var(--text-sm); box-shadow: 0 1px 0 rgb(var(--ink-900) / 0.06); }
    .detail dt { color: var(--text-muted); }
    .detail dd { margin: 0; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .input-sm { min-height: 2rem; }
    .select-sm { min-height: 1.875rem; padding-block: 0; font-size: var(--text-sm); }
  `],
})
export class FinanceInvoicesComponent {
  protected readonly invoices = inject(InvoiceService);
  private readonly permissions = inject(PermissionService);
  private readonly profile = inject(PracticeProfileService);
  private readonly translate = inject(TranslateService);
  private readonly toast = inject(ToastService);
  private readonly pageLabel = inject(PageLabelService);
  private readonly small = inject(PhoneScreenService).small;
  private readonly downloads = inject(DownloadService);
  private readonly language = inject(LanguageService);
  private readonly errors = inject(ApiErrors);

  /** `?state=overdue` opens the list on that tab, for a link from elsewhere. */
  protected readonly tab = signal<Tab>(TABS.find(t => t === inject(ActivatedRoute, { optional: true })?.snapshot?.queryParamMap?.get('state')) ?? 'all');
  protected readonly query = signal('');
  protected readonly selectedId = signal<string | null>(null);
  /** The sheet a phone opens for the invoice tapped. */
  protected readonly detailOpen = signal(false);
  protected readonly method = signal<PaymentMethod>('CASH');
  protected readonly methods = METHODS;
  protected readonly paying = signal(false);
  protected readonly printing = signal(false);

  /** The invoices fetched so far for this tab and search, and how many there are in all. */
  private readonly list = signal<Invoice[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  /** Each request carries its number: an answer that a newer request has overtaken is dropped. */
  private asked = 0;
  protected readonly canWrite = computed(() => this.permissions.can('BILLING_WRITE'));
  private readonly langTick = signal(0);

  constructor() {
    const sub = this.translate.onLangChange.subscribe(() => this.langTick.update(n => n + 1));
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      this.pageLabel.clear(this);
    });
    this.reload();
    this.refreshTotals();
    // Typing asks the server once it pauses; a tab asks at once.
    toObservable(this.query).pipe(skip(1), debounceTime(250), distinctUntilChanged(), takeUntilDestroyed()).subscribe(() => this.reload());
    // "Finance, 42 600 billed": the muted half of the page title.
    effect(() => {
      this.langTick();
      const billed = this.money(this.totals().billed);
      untracked(() => this.pageLabel.set(this.translate.instant('NAV.FINANCE') + ',', this, this.translate.instant('FIN.INV.BILLED', { amount: billed })));
    });
  }

  /** Each invoice listed, with its state in the page's words and what it is for. */
  protected readonly rows = computed(() => {
    const today = todayIso();
    return this.list().map(inv => {
      const open = (inv.balanceDue ?? 0) > 0;
      const state: MoneyState = inv.status === 'CANCELLED' ? 'cancelled'
        : inv.status === 'DRAFT' ? 'draft'
        : inv.status === 'PAID' || !open ? 'paid'
        : inv.dueDate && String(inv.dueDate).slice(0, 10) < today ? 'overdue' : 'pending';
      const lines = inv.lines ?? [];
      const what = lines.length ? (lines[0].label ?? '') + (lines.length > 1 ? ` +${lines.length - 1}` : '') : '—';
      const payments = inv.payments ?? [];
      const left = state === 'pending' || state === 'overdue' ? inv.balanceDue ?? 0 : 0;
      return { inv, state, what, left, method: (payments[payments.length - 1]?.method ?? null) as PaymentMethod | null };
    });
  });

  /** Counted by the server over every invoice the clinic has. */
  protected readonly totals = computed(() => {
    const t = this.invoices.totals();
    const billed = t?.billed ?? 0;
    return {
      billed, collected: t?.collected ?? 0, pending: t?.pending ?? 0, overdue: t?.overdue ?? 0,
      overdueCount: t?.byState?.['OVERDUE'] ?? 0,
      rate: billed ? Math.round(((t?.collected ?? 0) / billed) * 100) : 0,
    };
  });

  protected readonly selected = computed(() => this.rows().find(r => r.inv.id === this.selectedId()) ?? this.rows()[0] ?? null);

  protected readonly tabs = computed<FolderTab[]>(() => {
    this.langTick();
    const t = this.invoices.totals();
    const counted = (tab: Tab) => tab === 'all' ? t?.count : t?.byState?.[tab.toUpperCase()];
    return TABS
      // Drafts and cancelled invoices get a tab only when there are some.
      .filter(tab => (tab !== 'draft' && tab !== 'cancelled') || tab === this.tab() || !!counted(tab))
      .map(tab => ({ value: tab, label: this.translate.instant(tab === 'all' ? 'FIN.INV.ALL' : 'FIN.INV.STATES.' + tab), count: counted(tab) ?? '' }));
  });

  protected openInvoice(id: string): void {
    this.selectedId.set(id);
    this.detailOpen.set(true);
  }

  private pageSize(): number {
    return this.small() ? PHONE_PAGE : PAGE;
  }

  /** The first page again: another tab, another search, or a payment that moved an invoice. */
  protected reload(): void {
    this.fetch(0);
  }

  protected showMore(): void {
    this.fetch(Math.floor(this.list().length / this.pageSize()));
  }

  private fetch(page: number): void {
    const ask = ++this.asked;
    const tab = this.tab();
    if (page === 0) this.list.set([]);
    this.loading.set(true);
    this.failed.set(false);
    this.invoices.searchInvoices({ q: this.query(), state: tab === 'all' ? null : tab.toUpperCase() as InvoiceMoneyState, page, size: this.pageSize() }).subscribe({
      next: answer => {
        if (ask !== this.asked) return;
        const known = new Set(page === 0 ? [] : this.list().map(i => i.id));
        // An invoice issued meanwhile shifts the pages by one: never list the same one twice.
        this.list.update(list => [...(page === 0 ? [] : list), ...answer.content.filter(i => !known.has(i.id))]);
        this.total.set(answer.totalElements);
        this.loading.set(false);
      },
      error: () => {
        if (ask !== this.asked) return;
        this.loading.set(false);
        this.failed.set(true);
      },
    });
  }

  private refreshTotals(): void {
    this.invoices.refreshTotals().subscribe({ error: () => undefined });
  }

  protected setTab(value: string): void {
    const tab = TABS.find(t => t === value);
    if (!tab || tab === this.tab()) return;
    this.tab.set(tab);
    this.reload();
  }

  /** The PDF handed to the patient. Printing a draft issues it: what leaves the clinic is never a draft. */
  protected async downloadPdf(invoice: Invoice): Promise<void> {
    this.printing.set(true);
    try {
      const printed = await issueAndDownloadInvoicePdf(id => this.invoices.issueInvoice(id), this.downloads, invoice, this.language.currentLang());
      if (printed.status !== invoice.status) this.refreshAfterWrite();
    } catch (error) {
      this.errors.report(error, 'COMMON.EXPORT_FAILED');
    } finally {
      this.printing.set(false);
    }
  }

  private refreshAfterWrite(): void {
    this.reload();
    this.refreshTotals();
  }

  protected pill(state: MoneyState): string {
    return PILL[state];
  }

  protected money(amount: number | null | undefined): string {
    return formatMoney(amount ?? 0, this.profile.currency(), this.translate.currentLang || this.translate.getDefaultLang() || 'fr');
  }

  protected methodLabel(method: PaymentMethod | null): string {
    this.langTick();
    return method ? this.translate.instant('FIN.INV.METHOD.' + method) : '';
  }

  /** Records a payment of everything still owed on the invoice, today, by the chosen method. */
  protected markPaid(inv: Invoice): void {
    const amount = inv.balanceDue ?? 0;
    if (amount <= 0 || this.paying()) return;
    this.paying.set(true);
    this.invoices.recordPayment(inv.id, { amount, method: this.method(), paymentDate: todayIso() }).subscribe({
      next: () => {
        this.paying.set(false);
        this.toast.success(this.translate.instant('FIN.INV.PAID_TOAST'));
        this.refreshAfterWrite();
      },
      error: (err) => {
        this.paying.set(false);
        this.errors.report(err, 'FIN.INV.PAY_FAILED');
      },
    });
  }
}
