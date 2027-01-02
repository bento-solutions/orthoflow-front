import { IconComponent } from '../../../../shared/ui/icon.component';
import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { RouterModule, Router, ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { InvoiceService } from '../../services/invoice.service';
import { PatientService } from '../../../../core/services/patient.service';
import { PatientApiService } from '../../../../core/services/patient-api.service';
import { PatientPickerComponent, PickedPatient } from '../../../../shared/ui/patient-picker.component';
import { InvoiceDraftLine, CreateInvoiceRequest, PaymentFrequency, PaymentTermsRequest } from '../../models/billing.model';
import { PaymentChoice, after, isoDay, previewSchedule } from '../../utils/payment-schedule';
import { AppDatePipe } from '../../../../shared/pipes/app-date.pipe';
import { OnInit } from '@angular/core';
import { finalize, firstValueFrom } from 'rxjs';
import { ToastService } from '../../../../core/services/toast.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MoneyPipe } from '../../../../shared/pipes/money.pipe';
import { QuoteApi, linesToInvoice } from '../../../../core/services/quote-api.service';
import { PatientTreatmentService } from '../../../../core/services/patient-treatment.service';
import { StockService } from '../../../../core/services/stock.service';
import { Treatment } from '../../../../core/models/stock.model';
import { PermissionService } from '../../../../core/services/permission.service';
import { PractitionerService } from '../../../../core/services/practitioner.service';
import { clinicNow } from '../../../../core/utils/clinic-clock';
import { LoaderComponent } from '../../../../shared/ui/loader.component';

@Component({
  selector: 'app-invoice-create',
  standalone: true,
  imports: [LoaderComponent, IconComponent, MoneyPipe, AppDatePipe, TranslateModule, CommonModule, RouterModule, FormsModule, PatientPickerComponent],
  template: `
    <div class="create-invoice-container">
      <div class="form-grid">
        <div class="main-form">
          <section class="form-section">
            <h2>{{ 'BILLING.FORM.PATIENT_INFO' | translate }}</h2>
            <div class="field-group">
              <!-- Searched on the server as you type: a dropdown of every patient stopped at the first 200 (audit P1). -->
              <span class="field-label label-required" id="invoice-create-patient-label">{{ 'BILLING.FORM.SELECT_PATIENT' | translate }}</span>
              <app-patient-picker [value]="pickedPatient()" (valueChange)="pickPatient($event)"
                [label]="'BILLING.FORM.SELECT_PATIENT' | translate" [invalid]="tried() && !pickedPatient()" describedBy="invoice-patient-error" />
              @if (tried() && !pickedPatient()) { <span class="field-error" id="invoice-patient-error">{{ 'BILLING.FORM.NEED_PATIENT' | translate }}</span> }
            </div>
          </section>

          @if (fromQuote(); as q) {
            <p class="from-quote" role="status"><app-icon name="file-text" [size]="16" /> {{ 'QUOTE.INVOICING_FROM' | translate: { number: q.number } }}</p>
          }
          <section class="form-section">
            <div class="section-header">
              <h2>{{ 'BILLING.FORM.LINES' | translate }}</h2>
              <div class="header-line-actions">
                @if (catalogueLoading() || prefilling()) { <app-loader /> }
                <select class="form-control treatment-select" [ngModel]="selectedTreatmentToAdd()" (ngModelChange)="onAddTreatmentFromCatalog($event)" [attr.aria-label]="'BILLING.FORM.ADD_TREATMENT_DROPDOWN' | translate">
                  <option value="" disabled selected>{{ 'BILLING.FORM.ADD_TREATMENT_DROPDOWN' | translate }}</option>
                  @for (t of treatmentsCatalogue(); track t.id) {
                    <option [value]="t.id">{{ t.name }} ({{ t.code }}) — {{ t.basePrice | money }}</option>
                  }
                </select>
                <button type="button" class="btn-text" (click)="addLine()">
                  <app-icon class="mi" name="add" size="1em" /> {{ 'BILLING.FORM.ADD_LINE' | translate }}
                </button>
              </div>
            </div>
            
            <div class="line-items-table">
              <div class="table-header">
                <span class="col-treatment">{{ 'BILLING.FORM.TREATMENT' | translate }}</span>
                <span class="col-act label-required">{{ 'BILLING.FORM.ACT_CODE' | translate }}</span>
                <span class="col-desc label-required">{{ 'BILLING.FORM.DESCRIPTION' | translate }}</span>
                <span class="col-qty">{{ 'BILLING.FORM.QTY' | translate }}</span>
                <span class="col-price">{{ 'BILLING.FORM.UNIT_PRICE' | translate }}</span>
                <span class="col-discount">{{ 'BILLING.FORM.DISCOUNT_PCT' | translate }}</span>
                <span class="col-total">{{ 'COMMON.TOTAL' | translate }}</span>
                <span class="col-action"></span>
              </div>

              @for (line of lines(); track $index) {
                <div class="line-item-row">
                  <span class="line-field col-treatment"><span class="line-label" aria-hidden="true">{{ 'BILLING.FORM.TREATMENT' | translate }}</span><select class="form-control" [ngModel]="line.treatmentId" (ngModelChange)="onLineTreatmentSelect($index, $event)" [attr.aria-label]="'BILLING.FORM.TREATMENT' | translate">
                    <option [ngValue]="undefined">{{ 'BILLING.FORM.CUSTOM_LINE' | translate }}</option>
                    @for (t of treatmentsCatalogue(); track t.id) {
                      <option [value]="t.id">{{ t.name }} ({{ t.code }})</option>
                    }
                  </select></span>
                  <span class="line-field col-act"><span class="line-label" aria-hidden="true">{{ 'BILLING.FORM.ACT_CODE' | translate }}</span><input type="text" [attr.aria-label]="'BILLING.FORM.ACT_CODE' | translate" [(ngModel)]="line.actCode" [placeholder]="'BILLING.FORM.ACT_CODE_HINT' | translate" class="form-control" required [attr.aria-invalid]="tried() && !line.actCode?.trim() ? true : null"></span>
                  <span class="line-field col-desc"><span class="line-label" aria-hidden="true">{{ 'BILLING.FORM.DESCRIPTION' | translate }}</span><input type="text" [attr.aria-label]="'BILLING.FORM.DESCRIPTION' | translate" [(ngModel)]="line.label" [placeholder]="'BILLING.FORM.DESCRIPTION_HINT' | translate" class="form-control" required [attr.aria-invalid]="tried() && !line.label?.trim() ? true : null"></span>
                  <span class="line-field col-qty"><span class="line-label" aria-hidden="true">{{ 'BILLING.FORM.QTY' | translate }}</span><input type="number" [attr.aria-label]="'BILLING.FORM.QTY' | translate" [(ngModel)]="line.quantity" (ngModelChange)="calculateTotal()" class="form-control"></span>
                  <span class="line-field col-price"><span class="line-label" aria-hidden="true">{{ 'BILLING.FORM.UNIT_PRICE' | translate }}</span><input type="number" [attr.aria-label]="'BILLING.FORM.UNIT_PRICE' | translate" [(ngModel)]="line.unitPrice" (ngModelChange)="calculateTotal()" class="form-control"></span>
                  <span class="line-field col-discount"><span class="line-label" aria-hidden="true">{{ 'BILLING.FORM.DISCOUNT_PCT' | translate }}</span><input type="number" [attr.aria-label]="'BILLING.FORM.DISCOUNT_PCT' | translate" [(ngModel)]="line.discountPct" (ngModelChange)="calculateTotal()" class="form-control"></span>
                  <span class="line-field col-total"><span class="line-label" aria-hidden="true">{{ 'COMMON.TOTAL' | translate }}</span>{{ line.lineTotal | money }}</span>
                  <button type="button" class="icon-btn-danger col-action" [attr.aria-label]="'BILLING.FORM.REMOVE_LINE' | translate" (click)="removeLine($index)">
                    <app-icon class="mi" name="delete" size="1em" />
                  </button>
                </div>
              }
            </div>
            @if (tried() && linesError(); as key) { <p class="field-error" role="alert">{{ key | translate }}</p> }
          </section>

          <section class="form-section">
            <h2>{{ 'COMMON.NOTES' | translate }}</h2>
            <textarea [attr.aria-label]="'COMMON.NOTES' | translate" [(ngModel)]="notes" [placeholder]="'BILLING.FORM.NOTES_HINT' | translate" class="form-control" rows="4"></textarea>
          </section>

          <section class="form-section" aria-labelledby="invoice-create-terms">
            <h2 id="invoice-create-terms">{{ 'BILLING.PAYMENT_TERMS.TITLE' | translate }}</h2>
            <div class="terms-choice" role="radiogroup" [attr.aria-label]="'BILLING.PAYMENT_TERMS.TITLE' | translate">
              @for (choice of choices; track choice) {
                <label class="terms-option" [class.selected]="paymentChoice() === choice">
                  <input type="radio" name="invoice-payment-choice" [value]="choice" [checked]="paymentChoice() === choice" (change)="paymentChoice.set(choice)">
                  <span class="terms-name">{{ 'BILLING.PAYMENT_TERMS.' + choice | translate }}</span>
                  <span class="terms-hint">{{ 'BILLING.PAYMENT_TERMS.' + choice + '_HINT' | translate }}</span>
                </label>
              }
            </div>

            @if (paymentChoice() === 'ONE_PAYMENT') {
              <div class="terms-fields">
                <div class="field-group">
                  <label for="invoice-create-deadline">{{ 'BILLING.PAYMENT_TERMS.DEADLINE' | translate }}</label>
                  <input id="invoice-create-deadline" type="date" class="form-control" [min]="today" [ngModel]="singleDeadline()" (ngModelChange)="singleDeadline.set($event)">
                </div>
              </div>
            }
            @if (paymentChoice() === 'INSTALMENTS') {
              <div class="terms-fields">
                <div class="field-group">
                  <label for="invoice-create-parts">{{ 'BILLING.PAYMENT_TERMS.PARTS' | translate }}</label>
                  <input id="invoice-create-parts" type="number" min="2" max="120" class="form-control" [ngModel]="instalmentCount()" (ngModelChange)="instalmentCount.set(+$event); dateOverrides.set({})">
                </div>
                <div class="field-group">
                  <label for="invoice-create-frequency">{{ 'BILLING.PAYMENT_TERMS.FREQUENCY' | translate }}</label>
                  <select id="invoice-create-frequency" class="form-control" [ngModel]="frequency()" (ngModelChange)="frequency.set($event); dateOverrides.set({})">
                    @for (f of frequencies; track f) {
                      <option [value]="f">{{ 'BILLING.PAYMENT_TERMS.FREQ.' + f | translate }}</option>
                    }
                  </select>
                </div>
                <div class="field-group">
                  <label for="invoice-create-first">{{ 'BILLING.PAYMENT_TERMS.FIRST_DEADLINE' | translate }}</label>
                  <input id="invoice-create-first" type="date" class="form-control" [min]="today" [ngModel]="firstDeadline()" (ngModelChange)="firstDeadline.set($event); dateOverrides.set({})">
                </div>
              </div>
            }

            @if (paymentChoice() === 'IMMEDIATE') {
              <p class="terms-note">{{ 'BILLING.PAYMENT_TERMS.NO_DEADLINE' | translate }}</p>
            } @else if (schedule().length) {
              <div class="schedule-preview">
                <h3>{{ 'BILLING.PAYMENT_TERMS.SCHEDULE' | translate }}</h3>
                @if (paymentChoice() === 'INSTALMENTS') {
                  <p class="terms-note schedule-hint">{{ 'BILLING.PAYMENT_TERMS.EDIT_HINT' | translate }}</p>
                }
                <ol>
                  @for (part of schedule(); track part.seq) {
                    <li>
                      <span class="part-name">{{ 'BILLING.PAYMENT_TERMS.PART' | translate: { n: part.seq, count: schedule().length } }}</span>
                      @if (paymentChoice() === 'INSTALMENTS') {
                        <input type="date" class="form-control part-date-input" [min]="today"
                          [attr.aria-label]="'BILLING.PAYMENT_TERMS.PART' | translate: { n: part.seq, count: schedule().length }"
                          [ngModel]="part.dueDate" (ngModelChange)="setPartDate(part.seq, $event)">
                      } @else {
                        <span class="part-date">{{ part.dueDate | appDate }}</span>
                      }
                      <span class="part-amount">{{ part.amount | money }}</span>
                    </li>
                  }
                </ol>
              </div>
            }
            @if (tried() && termsError(); as key) { <p class="field-error" role="alert">{{ key | translate }}</p> }
          </section>
        </div>

        <div class="summary-sidebar">
          <div class="summary-card">
            <h2>{{ 'BILLING.FORM.SUMMARY' | translate }}</h2>
            <div class="summary-row">
              <span>{{ 'BILLING.FORM.SUBTOTAL' | translate }}</span>
              <span>{{ subtotal() | money }}</span>
            </div>
            <div class="summary-row">
              <span>{{ 'BILLING.FORM.DISCOUNT' | translate }}</span>
              <span class="discount-text">-{{ discountAmount() | money }}</span>
            </div>
            <div class="summary-row">
              <span>{{ 'BILLING.FORM.TAX_ZERO' | translate }}</span>
              <span>{{ 0 | money }}</span>
            </div>
            <hr>
            <div class="summary-row total">
              <span>{{ 'COMMON.TOTAL' | translate }}</span>
              <span>{{ total() | money }}</span>
            </div>

            <div class="sidebar-actions">
              <button type="button" class="btn btn-primary full-width" [disabled]="loading()" (click)="saveInvoice()">
                <app-icon class="mi" name="save" size="1em" />
                {{ 'BILLING.FORM.CREATE' | translate }}
              </button>
              <p class="caption"><span class="text-critical-700" aria-hidden="true">*</span> {{ 'COMMON.REQUIRED_FIELDS' | translate }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .create-invoice-container { padding: 0; }

    .icon-btn-danger:focus-visible {
      outline: 2px solid var(--focus-ring);
      outline-offset: 2px;
    }

    .form-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 320px;
      gap: 2rem;
    }

    .form-section {
      background: var(--surface);
      border-radius: var(--radius-xl);
      border: 1px solid rgb(var(--ink-200));
      padding: 1.5rem;
      margin-bottom: 1.5rem;
    }

    .form-section h2 {
      margin: 0 0 1.25rem 0;
      font-size: var(--text-lg);
      font-weight: 600;
      color: rgb(var(--ink-900));
    }

    .section-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 1.25rem;
      gap: 1rem;
      flex-wrap: wrap;
    }

    .header-line-actions {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }

    .treatment-select {
      max-width: 18rem;
      font-size: var(--text-sm);
      padding: 0.5rem 0.75rem;
      cursor: pointer;
    }

    .section-header h2 { margin: 0; }

    .field-group {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .field-error { margin: 0; font-size: var(--text-sm); color: rgb(var(--critical-700)); }
    .line-items-table + .field-error, .schedule-preview + .field-error, .terms-fields + .field-error { margin-top: 0.75rem; }
    .form-control[aria-invalid="true"] { border-color: rgb(var(--critical-600)); }

    label {
      font-size: var(--text-base);
      font-weight: 500;
      color: rgb(var(--ink-700));
    }

    .form-control {
      border: 1px solid var(--field-border);
      border-radius: var(--radius-lg);
      padding: 0.75rem 1rem;
      font-size: var(--text-base);
      outline: none;
      transition: border-color 0.2s;
    }

    textarea.form-control { width: 100%; resize: vertical; }

    .form-control:focus {
      border-color: rgb(var(--petrol-900));
      box-shadow: 0 0 0 3px rgb(var(--petrol-500) / 0.15);
    }

    .line-items-table {
      /* treatment | act code | description | qty | unit price | disc % | total | remove */
      --line-cols: minmax(8.5rem, 1.4fr) minmax(6rem, 0.9fr) minmax(9.5rem, 2fr) 4.2rem 6.5rem 4.2rem 7rem 2.75rem;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .table-header {
      display: grid;
      grid-template-columns: var(--line-cols);
      gap: 0.75rem;
      padding: 0 0.75rem;
      font-size: var(--text-xs);
      font-weight: 600;
      color: rgb(var(--ink-500));
      text-transform: uppercase;
    }

    .line-item-row {
      display: grid;
      grid-template-columns: var(--line-cols);
      gap: 0.75rem;
      align-items: center;
    }

    /* Inputs fill their column exactly, so each one sits under its header (a number input's
       intrinsic width used to push the row's columns out of line with the header's). */
    .line-item-row .form-control {
      width: 100%;
      min-width: 0;
      padding: 0.625rem 0.75rem;
    }

    .table-header .col-total, .line-item-row .col-total { text-align: end; white-space: nowrap; }

    .col-total {
      font-weight: 600;
      color: rgb(var(--ink-900));
      text-align: end;
    }

    .btn-text {
      background: transparent;
      border: none;
      color: rgb(var(--petrol-800));
      font-weight: 600;
      display: flex;
      align-items: center;
      gap: 0.25rem;
      cursor: pointer;
    }

    .icon-btn-danger {
      background: transparent;
      border: none;
      color: rgb(var(--critical-700));
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      min-width: 44px;
      min-height: 44px;
      padding: 0.5rem;
      border-radius: var(--radius-md);
    }

    .icon-btn-danger:hover { background: rgb(var(--critical-50)); }

    .summary-card {
      background: var(--surface);
      border-radius: var(--radius-xl);
      border: 1px solid rgb(var(--ink-200));
      padding: 1.5rem;
      position: sticky;
      top: 2rem;
    }

    .summary-card h2 {
      margin: 0 0 1.25rem 0;
      font-size: var(--text-lg);
      font-weight: 600;
    }

    .summary-row {
      display: flex;
      justify-content: space-between;
      margin-bottom: 0.75rem;
      color: rgb(var(--ink-600));
      font-weight: 500;
    }

    .summary-row.total {
      margin-top: 1rem;
      font-size: var(--text-lg);
      font-weight: 700;
      color: rgb(var(--ink-900));
    }

    .discount-text { color: rgb(var(--positive-700)); }

    .sidebar-actions {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      margin-top: 1.5rem;
    }

    .full-width { width: 100%; justify-content: center; }

    .terms-choice {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.75rem;
    }
    .terms-option {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      padding: 0.875rem 1rem;
      border: 1px solid rgb(var(--ink-200));
      border-radius: var(--radius-lg);
      cursor: pointer;
      position: relative;
    }
    .terms-option input { position: absolute; opacity: 0; pointer-events: none; }
    .terms-option:focus-within { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .terms-option.selected { border-color: rgb(var(--petrol-800)); background: rgb(var(--petrol-500) / 0.08); }
    .terms-name { font-weight: 600; color: rgb(var(--ink-900)); }
    .terms-hint { font-size: var(--text-sm); color: rgb(var(--ink-500)); }
    .terms-fields {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
      gap: 1rem;
      margin-top: 1.25rem;
    }
    .terms-note { margin: 1rem 0 0; color: rgb(var(--ink-600)); }
    .schedule-preview { margin-top: 1.25rem; }
    .schedule-preview h3 {
      margin: 0 0 0.5rem;
      font-size: var(--text-sm);
      font-weight: 600;
      color: rgb(var(--ink-500));
      text-transform: uppercase;
    }
    .schedule-preview ol { list-style: none; margin: 0; padding: 0; }
    .schedule-preview li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto 8rem;
      gap: 1rem;
      padding: 0.5rem 0;
      border-bottom: 1px solid rgb(var(--ink-100));
    }
    .part-name { color: rgb(var(--ink-700)); }
    .part-date { color: rgb(var(--ink-900)); font-weight: 500; }
    .schedule-preview li { align-items: center; }
    .part-date-input { padding: 0.375rem 0.625rem; width: 11rem; }
    .schedule-hint { margin: 0 0 0.5rem; font-size: var(--text-sm); }
    .part-amount { text-align: end; font-weight: 600; color: rgb(var(--ink-900)); }
    @media (max-width: 720px) {
      .terms-choice { grid-template-columns: 1fr; }
    }

    /* The lines are a table: on a narrow screen it scrolls on its own, and the page does not. */
    .form-grid > * { min-width: 0; }
    .line-items-table { overflow-x: auto; }
    .line-items-table > * { min-width: 55rem; }

    /* Below this width the summary moves under the form, so a whole line still fits
       side by side instead of the line table having to scroll. */
    .from-quote { display: flex; align-items: center; gap: .5rem; margin: 0 0 1rem; padding: .625rem .875rem; border-radius: var(--radius-md);
      background: var(--status-active-tint, rgb(var(--petrol-50))); color: rgb(var(--ink-800)); font-weight: 600; }
    @media (max-width: 1360px) {
      .form-grid { grid-template-columns: 1fr; }
      .summary-card { position: static; }
    }

    /* The column headings name the fields on a wide screen; on a phone each field carries its own. */
    .line-field { display: contents; }
    .line-label { display: none; }
    .line-field.col-total { display: block; }
    @media (max-width: 767.98px) {
      .form-grid { grid-template-columns: minmax(0, 1fr); gap: 1rem; }
      .form-section, .summary-card { padding: 1rem; }
      .form-section { margin-bottom: 1rem; }
      .header-line-actions { flex-wrap: wrap; width: 100%; }
      .treatment-select { flex: 1 1 100%; max-width: none; min-width: 0; }
      .btn-text { min-height: 2.75rem; }
      .line-items-table { overflow: visible; gap: 1rem; }
      .line-items-table > * { min-width: 0; }
      .table-header { display: none; }
      .line-item-row {
        position: relative; grid-template-columns: repeat(6, minmax(0, 1fr)); align-items: end; gap: 0.75rem;
        padding: 0.875rem; border: 1px solid rgb(var(--ink-200)); border-radius: var(--radius-md);
      }
      .line-field { display: flex; flex-direction: column; gap: 0.25rem; min-width: 0; grid-column: span 6; }
      .line-label { display: block; font-size: var(--text-xs); font-weight: 500; color: rgb(var(--ink-600)); }
      .line-field.col-qty, .line-field.col-discount { grid-column: span 2; }
      .line-field.col-price { grid-column: span 4; }
      .line-field.col-total { display: flex; grid-column: span 4; padding-bottom: 0.625rem; font-size: var(--text-lg); }
      .line-item-row > .icon-btn-danger { grid-column: span 6; justify-self: end; margin-top: -0.5rem; }
      .schedule-preview li { grid-template-columns: minmax(0, 1fr) auto; }
      .schedule-preview .part-date-input { grid-column: 1; width: 100%; min-width: 0; }
    }
  `]
})
export class InvoiceCreateComponent implements OnInit {
  private readonly translate = inject(TranslateService);
  invoiceService = inject(InvoiceService);
  patientService = inject(PatientService);
  router = inject(Router);
  route = inject(ActivatedRoute);
  private toast = inject(ToastService);
  private readonly page = inject(DOCUMENT);

  selectedPatientId = '';
  readonly pickedPatient = signal<PickedPatient | null>(null);
  private readonly patientApi = inject(PatientApiService);

  pickPatient(patient: PickedPatient | null): void {
    this.pickedPatient.set(patient);
    this.selectedPatientId = patient?.id ?? '';
  }
  treatmentPlanId = '';
  notes = '';
  // An invoice starts with one empty line, not a sample one somebody has to notice and delete.
  lines = signal<InvoiceDraftLine[]>([emptyLine(0)]);
  /** Opened from a devis ("Facturer"): its accepted lines are billed and marked billed on it. */
  readonly fromQuote = signal<{ id: string; number: string; lineIds: string[] } | null>(null);
  private readonly quoteApi = inject(QuoteApi);
  private readonly patientTreatments = inject(PatientTreatmentService);
  private readonly stockService = inject(StockService);
  private readonly permissions = inject(PermissionService, { optional: true });
  private readonly practitioners = inject(PractitionerService, { optional: true });

  readonly treatmentsCatalogue = signal<Treatment[]>([]);
  readonly catalogueLoading = signal(true);
  /** The lines of a devis or of the plan are on their way. */
  readonly prefilling = signal(false);
  readonly selectedTreatmentToAdd = signal<string>('');

  loading = signal(false);
  /** Create was pressed: from now on each fault is written beside its field, until it is put right. */
  readonly tried = signal(false);

  protected linesError(): string | null {
    if (!this.lines().length) return 'BILLING.FORM.NEED_LINE';
    return this.lines().some(l => !l.actCode?.trim() || !l.label?.trim()) ? 'BILLING.FORM.LINE_INCOMPLETE' : null;
  }

  protected termsError(): string | null {
    const terms = this.paymentTerms();
    return typeof terms === 'string' ? terms : null;
  }

  // ── Payment terms ──
  readonly choices: PaymentChoice[] = ['IMMEDIATE', 'ONE_PAYMENT', 'INSTALMENTS'];
  readonly frequencies: PaymentFrequency[] = ['MONTHLY', 'BIWEEKLY', 'WEEKLY', 'QUARTERLY'];
  readonly today = isoDay(clinicNow());
  readonly paymentChoice = signal<PaymentChoice>('IMMEDIATE');
  readonly singleDeadline = signal(after(this.today, 'MONTHLY', 1));
  readonly instalmentCount = signal(3);
  readonly frequency = signal<PaymentFrequency>('MONTHLY');
  readonly firstDeadline = signal(after(this.today, 'MONTHLY', 1));
  /** Deadlines changed by hand, by part number; cleared when the count, frequency or first deadline change. */
  readonly dateOverrides = signal<Record<number, string>>({});

  setPartDate(seq: number, day: string): void {
    this.dateOverrides.update(o => ({ ...o, [seq]: day }));
  }

  /** The parts and their deadlines as the server will create them. */
  readonly schedule = computed(() => {
    switch (this.paymentChoice()) {
      case 'IMMEDIATE': return [];
      case 'ONE_PAYMENT': return this.singleDeadline() ? previewSchedule(this.total(), 1, 'MONTHLY', this.singleDeadline()) : [];
      case 'INSTALMENTS': {
        const n = this.instalmentCount();
        if (!this.firstDeadline() || n < 2 || n > 120) return [];
        const overrides = this.dateOverrides();
        return previewSchedule(this.total(), n, this.frequency(), this.firstDeadline())
          .map(part => ({ ...part, dueDate: overrides[part.seq] ?? part.dueDate }));
      }
    }
  });

  /** The terms to send, or the key of what is missing. */
  private paymentTerms(): PaymentTermsRequest | string {
    switch (this.paymentChoice()) {
      case 'IMMEDIATE':
        return { mode: 'IMMEDIATE' };
      case 'ONE_PAYMENT': {
        const due = this.singleDeadline();
        if (!due) return 'BILLING.PAYMENT_TERMS.NEED_DEADLINE';
        if (due < this.today) return 'BILLING.PAYMENT_TERMS.DEADLINE_PAST';
        return { mode: 'INSTALMENTS', instalmentCount: 1, frequency: 'MONTHLY', firstDueDate: due };
      }
      case 'INSTALMENTS': {
        const first = this.firstDeadline();
        const n = this.instalmentCount();
        if (!Number.isInteger(n) || n < 2 || n > 120) return 'BILLING.PAYMENT_TERMS.NEED_PARTS';
        if (!first) return 'BILLING.PAYMENT_TERMS.NEED_DEADLINE';
        if (first < this.today) return 'BILLING.PAYMENT_TERMS.DEADLINE_PAST';
        const dates = this.schedule().map(p => p.dueDate);
        if (dates.some(d => !d)) return 'BILLING.PAYMENT_TERMS.NEED_DEADLINE';
        if (dates.some(d => d < this.today)) return 'BILLING.PAYMENT_TERMS.DEADLINE_PAST';
        if (dates.some((d, i) => i > 0 && d < dates[i - 1])) return 'BILLING.PAYMENT_TERMS.DEADLINES_ORDER';
        const edited = Object.keys(this.dateOverrides()).length > 0;
        return { mode: 'INSTALMENTS', instalmentCount: n, frequency: this.frequency(), firstDueDate: dates[0],
          ...(edited ? { dueDates: dates } : {}) };
      }
    }
  }

  ngOnInit() {
    this.stockService.getTreatments().pipe(finalize(() => this.catalogueLoading.set(false))).subscribe(list => this.treatmentsCatalogue.set(list));
    this.route.queryParams.subscribe(params => {
      if (params['patientId']) {
        const id = params['patientId'];
        this.selectedPatientId = id;
        this.patientApi.getPatient(id).subscribe({
          next: (p) => this.pickedPatient.set({ id: p.id, name: `${p.firstName} ${p.lastName}`.trim(), phone: p.phone || undefined }),
          error: () => this.pickedPatient.set(null),
        });
        if (params['quoteId']) void this.prefillFromQuote(params['quoteId'], String(params['quoteLines'] ?? '').split(',').filter(Boolean));
        else if (params['treatmentIds']) this.prefillFromTreatments(id, String(params['treatmentIds']).split(',').filter(Boolean));
      }
    });
    this.calculateTotal();
  }

  /** The accepted lines of the devis not invoiced yet (or those asked for), at the devis's prices. */
  private async prefillFromQuote(quoteId: string, lineIds: string[]): Promise<void> {
    this.prefilling.set(true);
    try {
      const quote = await this.quoteApi.get(quoteId);
      const wanted = linesToInvoice(quote).filter(l => !lineIds.length || lineIds.includes(l.id));
      if (!wanted.length) {
        this.toast.error(this.translate.instant('QUOTE.NOTHING_TO_INVOICE'));
        return;
      }
      this.fromQuote.set({ id: quote.id, number: quote.quoteNumber, lineIds: wanted.map(l => l.id) });
      this.notes = this.notes || this.translate.instant('QUOTE.INVOICE_NOTE', { number: quote.quoteNumber });
      this.lines.set(wanted.map((l, i) => ({
        actCode: l.actCode || 'ACTE',
        label: l.teeth ? `${l.label} (${this.translate.instant('QUOTE.TOOTH')} ${l.teeth})` : l.label,
        quantity: l.quantity, unitPrice: l.unitPrice, discountPct: l.discountPct, lineTotal: l.lineTotal, sortOrder: i,
      })));
      this.calculateTotal();
    } catch {
      this.toast.error(this.translate.instant('QUOTE.LOAD_FAILED'));
    } finally {
      this.prefilling.set(false);
    }
  }

  /** Treatments from the patient's file, at the catalogue price. */
  private prefillFromTreatments(patientId: string, ids: string[]): void {
    this.prefilling.set(true);
    this.patientTreatments.getPatientTreatments(patientId).pipe(finalize(() => this.prefilling.set(false))).subscribe(list => {
      const picked = list.filter(t => t.id && ids.includes(t.id) && t.treatment);
      if (!picked.length) return;
      this.lines.set(picked.map((t, i) => {
        const price = t.treatment.basePrice ?? 0;
        return {
          actCode: t.treatment.actCode || t.treatment.code || 'ACTE',
          label: t.teeth ? `${t.treatment.name} (${this.translate.instant('QUOTE.TOOTH')} ${t.teeth})` : t.treatment.name,
          quantity: 1, unitPrice: price, discountPct: 0, lineTotal: price, sortOrder: i,
        };
      }));
      this.calculateTotal();
    });
  }

  subtotal = signal(0);
  discountAmount = signal(0);
  total = signal(0);

  addLine() {
    this.lines.update(l => [...l, emptyLine(l.length)]);
  }

  onAddTreatmentFromCatalog(treatmentId: string): void {
    if (!treatmentId) return;
    const t = this.treatmentsCatalogue().find(item => item.id === treatmentId);
    if (!t) return;
    const newLine: InvoiceDraftLine = {
      treatmentId: t.id,
      actCode: t.actCode || t.code || 'ACTE',
      label: t.name,
      quantity: 1,
      unitPrice: t.basePrice || 0,
      discountPct: 0,
      lineTotal: t.basePrice || 0,
      sortOrder: this.lines().length,
    };
    if (this.lines().length === 1 && !this.lines()[0].actCode && !this.lines()[0].label && !this.lines()[0].unitPrice) {
      this.lines.set([newLine]);
    } else {
      this.lines.update(l => [...l, newLine]);
    }
    this.selectedTreatmentToAdd.set('');
    this.calculateTotal();
  }

  onLineTreatmentSelect(index: number, treatmentId?: string): void {
    const line = this.lines()[index];
    if (!line) return;
    if (!treatmentId) {
      line.treatmentId = undefined;
      return;
    }
    const t = this.treatmentsCatalogue().find(item => item.id === treatmentId);
    if (!t) return;
    line.treatmentId = t.id;
    line.actCode = t.actCode || t.code || 'ACTE';
    line.label = t.name;
    line.unitPrice = t.basePrice || 0;
    this.calculateTotal();
  }

  protected currentDoctorName(): string {
    const currentPracId = this.permissions?.practitionerId();
    const currentUserId = this.permissions?.me()?.id;
    const match = this.practitioners?.active().find(p =>
      (currentPracId && p.id === currentPracId) ||
      (currentUserId && p.userId === currentUserId)
    );
    if (match) return match.displayName;
    return this.practitioners?.active()[0]?.displayName || '';
  }

  private async syncTreatmentsToPlan(patientId: string): Promise<void> {
    const linesWithTreatment = this.lines().filter(l => l.treatmentId);
    if (!linesWithTreatment.length) return;

    const defaultDoctor = this.currentDoctorName();
    const currentPracId = this.permissions?.practitionerId() || undefined;

    for (const line of linesWithTreatment) {
      const catalogTreatment = this.treatmentsCatalogue().find(t => t.id === line.treatmentId);
      const teeth = (catalogTreatment?.type === 'GENERAL') ? 'ALL' : '';
      try {
        await firstValueFrom(this.patientTreatments.createPatientTreatment(patientId, {
          treatmentId: line.treatmentId!,
          teeth: teeth || undefined,
          doctorName: defaultDoctor || undefined,
          practitionerId: currentPracId,
          status: 'PLANNED',
          progress: 0,
          notes: line.label,
        }));
      } catch (e) {
        console.warn('Could not auto-add treatment to patient plan:', e);
      }
    }
    this.toast.success(this.translate.instant('BILLING.FORM.TREATMENT_ADDED_TO_PLAN'));
  }

  removeLine(index: number) {
    this.lines.update(l => l.filter((_, i) => i !== index));
    this.calculateTotal();
  }

  calculateTotal() {
    let sub = 0;
    let disc = 0;

    const updatedLines = this.lines().map(line => {
      const lineSub = line.quantity * line.unitPrice;
      const lineDisc = (lineSub * line.discountPct) / 100;
      const lineTotal = lineSub - lineDisc;
      
      sub += lineSub;
      disc += lineDisc;

      return { ...line, lineTotal };
    });

    this.lines.set(updatedLines);
    this.subtotal.set(sub);
    this.discountAmount.set(disc);
    this.total.set(sub - disc);
  }

  saveInvoice() {
    // actCode and label are @NotBlank on the server's InvoiceLineRequest: caught here, beside the line.
    this.tried.set(true);
    const payment = this.paymentTerms();
    if (!this.selectedPatientId || this.linesError() || typeof payment === 'string') {
      setTimeout(() => {
        const first = this.page.querySelector<HTMLElement>('app-invoice-create [aria-invalid="true"], app-invoice-create .field-error');
        first?.scrollIntoView({ block: 'center' });
        first?.focus();
      });
      return;
    }

    this.loading.set(true);
    // Only fields the backend's CreateInvoiceRequest actually accepts are
    // sent — status, issue/due dates, subtotal, tax and totals are computed
    // server-side, which is authoritative (previously the client computed
    // and displayed these while the server silently discarded them and
    // computed different values — audit III.8).
    const invoiceData: CreateInvoiceRequest = {
      practiceId: '00000000-0000-0000-0000-000000000001', // Mock practice ID until multi-tenancy exists
      patientId: this.selectedPatientId,
      treatmentPlanId: this.treatmentPlanId || undefined,
      currency: 'MAD',
      regionCode: 'MA',
      notes: this.notes,
      payment,
      lines: this.lines(),
    };

    const quote = this.fromQuote();
    if (quote) {
      if (invoiceData.patientId !== this.route.snapshot.queryParamMap.get('patientId')) {
        this.loading.set(false);
        this.toast.error(this.translate.instant('QUOTE.WRONG_PATIENT'));
        return;
      }
      this.quoteApi.invoice(quote.id, { quoteLineIds: quote.lineIds, invoice: invoiceData })
        .then(async created => {
          await this.syncTreatmentsToPlan(this.selectedPatientId);
          this.toast.success(this.translate.instant('BILLING.FORM.CREATED'));
          void this.router.navigate(['/billing/invoices', created.id]);
        }, err => this.toast.error(err?.error?.detail || this.translate.instant('QUOTE.INVOICE_FAILED')))
        .finally(() => this.loading.set(false));
      return;
    }

    this.invoiceService.createInvoice(invoiceData)
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: async () => {
          await this.syncTreatmentsToPlan(this.selectedPatientId);
          this.toast.success(this.translate.instant('BILLING.FORM.CREATED'));
          this.router.navigate(['/finance']);
        },
        error: (err) => {
          console.error('Failed to create invoice', err);
          this.toast.error(err.error?.detail || this.translate.instant('BILLING.CREATE_FAILED'));
        }
      });
  }
}

function emptyLine(sortOrder: number): InvoiceDraftLine {
  return { actCode: '', label: '', quantity: 1, unitPrice: 0, discountPct: 0, lineTotal: 0, sortOrder };
}
