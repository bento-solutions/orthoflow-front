import { Component, DestroyRef, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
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
import { Invoice, PaymentMethod } from '../billing/models/billing.model';
import { InvoiceService } from '../billing/services/invoice.service';
import { clinicNow } from '../../core/utils/clinic-clock';
import { LoaderComponent } from '../../shared/ui/loader.component';

/** How the reference reads an invoice: money in, money still to come, money late. */
type MoneyState = 'paid' | 'pending' | 'overdue' | 'draft' | 'cancelled';
type Tab = 'all' | 'paid' | 'pending' | 'overdue';

const PILL: Record<MoneyState, string> = {
  paid: 'pill-active',
  pending: 'pill-pending',
  overdue: 'pill-critical',
  draft: 'pill-idle',
  cancelled: 'pill-noshow',
};

/** How many invoices a phone lists at a time, each one being a card there. */
export const PHONE_PAGE = 25;

const METHODS: PaymentMethod[] = ['CASH', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'INSURANCE'];

const todayIso = () => {
  const d = clinicNow();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Finance as the reference draws it: every invoice in one table with a Paid, Pending or Overdue
 * pill, the collected, pending and overdue money on one bar above it, and the selected invoice's
 * payment beside it. It is the whole of Finance: there are no sub-pages.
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
            <app-card-header icon="file-text" [title]="'BILLING.INVOICES' | translate" [subtitle]="'FIN.INV.LIST_SUB' | translate: { count: rows().length }">
              <label class="search w-56">
                <span class="sr-only">{{ 'COMMON.SEARCH' | translate }}</span>
                <app-icon name="search" [size]="15" />
                <input class="input input-sm" type="search" [placeholder]="'BILLING.SEARCH_PLACEHOLDER' | translate" [ngModel]="query()" (ngModelChange)="query.set($event)" />
              </label>
            </app-card-header>
          </div>
          <div class="table-wrap table-plain mt-1" [attr.aria-busy]="invoices.loading()">
            <div class="table-scroll">
              <table class="data-table table-cards">
                <thead>
                  <tr>
                    <th scope="col">{{ 'COMMON.PATIENT' | translate }}</th>
                    <th scope="col">{{ 'BILLING.INVOICE_NUMBER' | translate }}</th>
                    <th scope="col">{{ 'BILLING.ISSUE_DATE' | translate }}</th>
                    <th scope="col">{{ 'BILLING.DUE' | translate }}</th>
                    <th scope="col">{{ 'FIN.INV.AMOUNT' | translate }}</th>
                    <th scope="col">{{ 'COMMON.STATUS' | translate }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of shown(); track r.inv.id) {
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
                      <td [attr.data-label]="'FIN.INV.AMOUNT' | translate" class="font-semibold">{{ r.inv.total | money }}</td>
                      <td [attr.data-label]="'COMMON.STATUS' | translate"><span class="pill" [class]="'pill ' + pill(r.state)">{{ 'FIN.INV.STATE.' + r.state | translate }}</span></td>
                    </tr>
                  } @empty {
                    @if (invoices.loading()) { <tr><td colspan="6"><app-loader block /></td></tr> }
                    @else { <tr><td colspan="6" class="py-10 text-center text-ink-500">{{ 'FIN.INV.NONE' | translate }}</td></tr> }
                  }
                </tbody>
              </table>
            </div>
          </div>
          @if (shown().length < rows().length) {
            <div class="mt-2 grid justify-items-center gap-2 px-4">
              <p class="caption" role="status">{{ 'FIN.INV.SHOWN_OF' | translate: { shown: shown().length, count: rows().length } }}</p>
              <button type="button" class="btn btn-secondary" (click)="showMore()">{{ 'FIN.INV.SHOW_MORE' | translate }}</button>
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
            <app-assistant-pill [link]="['/billing/invoices', s.inv.id]" [label]="'FIN.INV.OPEN' | translate" />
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

  protected readonly tab = signal<Tab>('all');
  protected readonly query = signal('');
  protected readonly selectedId = signal<string | null>(null);
  /** The sheet a phone opens for the invoice tapped. */
  protected readonly detailOpen = signal(false);
  protected readonly method = signal<PaymentMethod>('CASH');
  protected readonly methods = METHODS;
  protected readonly paying = signal(false);
  protected readonly canWrite = computed(() => this.permissions.can('BILLING_WRITE'));
  private readonly langTick = signal(0);

  constructor() {
    const sub = this.translate.onLangChange.subscribe(() => this.langTick.update(n => n + 1));
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      this.pageLabel.clear(this);
    });
    this.invoices.refreshInvoices();
    // "Finance, 42 600 billed": the muted half of the page title.
    effect(() => {
      this.langTick();
      const billed = this.money(this.totals().billed);
      untracked(() => this.pageLabel.set(this.translate.instant('NAV.FINANCE') + ',', this, this.translate.instant('FIN.INV.BILLED', { amount: billed })));
    });
  }

  /** Every invoice with how the reference would call it and what it is for. */
  private readonly all = computed(() => {
    const today = todayIso();
    return this.invoices.invoices().map(inv => {
      const open = (inv.balanceDue ?? 0) > 0;
      const state: MoneyState = inv.status === 'CANCELLED' ? 'cancelled'
        : inv.status === 'DRAFT' ? 'draft'
        : inv.status === 'PAID' || !open ? 'paid'
        : inv.dueDate && String(inv.dueDate).slice(0, 10) < today ? 'overdue' : 'pending';
      const lines = inv.lines ?? [];
      const what = lines.length ? (lines[0].label ?? '') + (lines.length > 1 ? ` +${lines.length - 1}` : '') : '—';
      const payments = inv.payments ?? [];
      return { inv, state, what, method: (payments[payments.length - 1]?.method ?? null) as PaymentMethod | null };
    });
  });

  protected readonly totals = computed(() => {
    const live = this.all().filter(r => r.state !== 'cancelled' && r.state !== 'draft');
    const sum = (rows: typeof live, pick: (i: Invoice) => number | undefined) => rows.reduce((a, r) => a + (pick(r.inv) ?? 0), 0);
    const billed = sum(live, i => i.total);
    const collected = sum(live, i => i.amountPaid);
    const overdueRows = live.filter(r => r.state === 'overdue');
    return {
      billed, collected,
      pending: sum(live.filter(r => r.state === 'pending'), i => i.balanceDue),
      overdue: sum(overdueRows, i => i.balanceDue),
      overdueCount: overdueRows.length,
      rate: billed ? Math.round((collected / billed) * 100) : 0,
    };
  });

  protected readonly rows = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.all().filter(r =>
      (this.tab() === 'all' || r.state === this.tab())
      && (!q || (r.inv.patientName ?? '').toLowerCase().includes(q) || (r.inv.invoiceNumber ?? '').toLowerCase().includes(q)));
  });

  /** How many a phone lists so far: back to the first ones when the tab or the search changes. */
  private readonly limit = linkedSignal({ source: () => ({ tab: this.tab(), query: this.query() }), computation: () => PHONE_PAGE });
  protected readonly shown = computed(() => (this.small() ? this.rows().slice(0, this.limit()) : this.rows()));

  protected readonly selected = computed(() => this.rows().find(r => r.inv.id === this.selectedId()) ?? this.rows()[0] ?? null);

  protected readonly tabs = computed<FolderTab[]>(() => {
    this.langTick();
    const n = (state: MoneyState) => this.all().filter(r => r.state === state).length;
    const t = (key: string) => this.translate.instant(key);
    return [
      { value: 'all', label: t('FIN.INV.ALL'), count: this.all().length },
      { value: 'paid', label: t('FIN.INV.STATE.paid'), count: n('paid') },
      { value: 'pending', label: t('FIN.INV.STATE.pending'), count: n('pending') },
      { value: 'overdue', label: t('FIN.INV.STATE.overdue'), count: n('overdue') },
    ];
  });

  protected openInvoice(id: string): void {
    this.selectedId.set(id);
    this.detailOpen.set(true);
  }

  protected showMore(): void {
    this.limit.update(n => n + PHONE_PAGE);
  }

  protected setTab(value: string): void {
    if (value === 'all' || value === 'paid' || value === 'pending' || value === 'overdue') this.tab.set(value);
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
      },
      error: (err) => {
        this.paying.set(false);
        this.toast.error(err?.error?.detail || err?.error?.message || 'Could not record the payment.');
      },
    });
  }
}
