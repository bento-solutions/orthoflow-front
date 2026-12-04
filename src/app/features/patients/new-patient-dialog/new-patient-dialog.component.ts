import { Component, ElementRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { ConsultationService } from '../../../core/consultation/consultation.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { PatientApiService } from '../../../core/services/patient-api.service';
import { PatientService } from '../../../core/services/patient.service';
import { ToastService } from '../../../core/services/toast.service';
import { Patient } from '../../../core/models/patient.model';
import { IconComponent } from '../../../shared/ui/icon.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { DirectoryRow, Insurer, PatientDirectoryApi } from '../patient-directory-api.service';

function notInFuture(control: AbstractControl): ValidationErrors | null {
  if (!control.value) return null;
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  return new Date(control.value) > today ? { futureDate: true } : null;
}

/** Years between a birth date (yyyy-mm-dd) and today; null when there is none. */
function ageOf(dob: string | null | undefined): number | null {
  if (!dob) return null;
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  if (now.getMonth() < birth.getMonth() || (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate())) age--;
  return age;
}

type Mode = 'quick' | 'full';

/**
 * Registering a patient, over the list rather than on a page of its own.
 *
 * Two ways in, one form: "Quick add" asks for the name alone (someone is in the chair; the rest is
 * learned in the consultation), "Full record" asks for what the front desk files. The name is
 * shared, so switching never loses what was typed. While the name is typed, a patient of the same
 * name is shown with a link to their file, before a second record is made.
 */
@Component({
  selector: 'app-new-patient-dialog',
  standalone: true,
  imports: [ModalComponent, ReactiveFormsModule, TranslateModule, IconComponent],
  template: `
    <app-modal [open]="open()" [title]="'PATIENTS.ADD' | translate" [size]="mode() === 'quick' ? 'md' : 'lg'" (closed)="requestClose()">
      <form id="new-patient-form" [formGroup]="form" (ngSubmit)="submit(false)" novalidate>
        <div class="mb-4 flex flex-wrap items-center gap-3">
          <div class="seg seg-period" role="group" [attr.aria-label]="'PAT.NEW.MODE' | translate">
            <button type="button" class="seg-item" [class.is-active]="mode() === 'quick'" [attr.aria-pressed]="mode() === 'quick'" (click)="setMode('quick')">
              <app-icon name="zap" [size]="13" /> {{ 'PATIENTS.QUICK_ADD.BUTTON' | translate }}
            </button>
            <button type="button" class="seg-item" [class.is-active]="mode() === 'full'" [attr.aria-pressed]="mode() === 'full'" (click)="setMode('full')">
              <app-icon name="file-text" [size]="13" /> {{ 'PAT.NEW.FULL' | translate }}
            </button>
          </div>
          <p class="caption min-w-0 flex-1 basis-56">{{ (mode() === 'quick' ? 'PATIENTS.QUICK_ADD.HINT' : 'PAT.NEW.FULL_HINT') | translate }}</p>
        </div>

        <!-- The name: all that Quick add needs, and the first line of the full record. -->
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="field">
            <span class="label label-required">{{ 'PATIENTS.DOSSIER.FIRST_NAME' | translate }}</span>
            <input #firstName class="input" formControlName="firstName" autocomplete="off" maxlength="255" [attr.aria-invalid]="invalid('firstName')" />
            @if (invalid('firstName')) { <span class="field-error">{{ 'PATIENTS.DOSSIER.UI.FIELD_REQUIRED' | translate: { field: ('PATIENTS.DOSSIER.FIRST_NAME' | translate) } }}</span> }
          </label>
          <label class="field">
            <span class="label label-required">{{ 'PATIENTS.DOSSIER.LAST_NAME' | translate }}</span>
            <input class="input" formControlName="lastName" autocomplete="off" maxlength="255" [attr.aria-invalid]="invalid('lastName')" />
            @if (invalid('lastName')) { <span class="field-error">{{ 'PATIENTS.DOSSIER.UI.FIELD_REQUIRED' | translate: { field: ('PATIENTS.DOSSIER.LAST_NAME' | translate) } }}</span> }
          </label>
        </div>

        @if (duplicate(); as d) {
          <div class="dup-hint mt-3" role="status">
            <app-icon name="alert-circle" [size]="15" class="mt-px shrink-0" />
            <p class="min-w-0 flex-1">
              {{ 'PAT.NEW.DUPLICATE' | translate: { name: d.firstName + ' ' + d.lastName } }}
              <span class="text-ink-600"> · <span class="ltr-data">{{ d.patientCode }}</span>@if (d.age !== null && d.age !== undefined) { · {{ d.age }} {{ 'PAT.YEARS' | translate }} }</span>
            </p>
            <button type="button" class="btn btn-secondary btn-sm shrink-0" (click)="openExisting(d)">{{ 'PAT.PANEL.OPEN_FILE' | translate }}</button>
          </div>
        }

        @if (mode() === 'full') {
          <section class="mt-6" aria-labelledby="np-identity">
            <h3 id="np-identity" class="section-label">{{ 'PATIENTS.DOSSIER.IDENTITY' | translate }}</h3>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="field">
                <span class="label label-required">{{ 'PATIENTS.DOSSIER.DOB' | translate }}</span>
                <input class="input" type="date" formControlName="dateOfBirth" autocomplete="bday" [max]="today" [attr.aria-invalid]="invalid('dateOfBirth')" />
                @if (form.controls.dateOfBirth.hasError('futureDate') && form.controls.dateOfBirth.touched) {
                  <span class="field-error">{{ 'PATIENTS.DOSSIER.UI.DOB_FUTURE' | translate }}</span>
                } @else if (invalid('dateOfBirth')) {
                  <span class="field-error">{{ 'PATIENTS.DOSSIER.UI.DOB_REQUIRED' | translate }}</span>
                } @else if (age() !== null) {
                  <span class="caption">{{ age() }} {{ 'PAT.YEARS' | translate }}@if (minor()) { · {{ 'PAT.NEW.MINOR' | translate }} }</span>
                }
              </label>
              <div class="field">
                <span class="label label-required" id="np-gender">{{ 'PATIENTS.DOSSIER.GENDER' | translate }}</span>
                <div class="seg w-full" role="radiogroup" aria-labelledby="np-gender" [class.seg-invalid]="invalid('gender')" [attr.aria-invalid]="invalid('gender')" tabindex="-1">
                  @for (g of genders; track g.value) {
                    <button type="button" role="radio" class="seg-item flex-1" [class.is-active]="form.controls.gender.value === g.value"
                            [attr.aria-checked]="form.controls.gender.value === g.value" (click)="form.controls.gender.setValue(g.value); form.markAsDirty()">{{ g.key | translate }}</button>
                  }
                </div>
                @if (invalid('gender')) { <span class="field-error">{{ 'PATIENTS.DOSSIER.UI.FIELD_REQUIRED' | translate: { field: ('PATIENTS.DOSSIER.GENDER' | translate) } }}</span> }
              </div>
              <label class="field">
                <span class="label">{{ 'PATIENTS.DOSSIER.CIN' | translate }} <span class="text-ink-500">· {{ 'COMMON.RECOMMENDED' | translate }}</span></span>
                <input class="input" formControlName="cin" autocomplete="off" [placeholder]="'PATIENTS.DOSSIER.CIN_PLACEHOLDER' | translate" />
              </label>
            </div>
            <!-- A guardian is asked for when the birth date says the patient is a child. -->
            @if (minor() || showGuardian()) {
              <div class="mt-3 grid gap-3 rounded-tab bg-card p-3 sm:grid-cols-2">
                <label class="field">
                  <span class="label">{{ 'PATIENTS.DOSSIER.UI.GUARDIAN_NAME' | translate }}</span>
                  <input class="input" formControlName="guardianName" autocomplete="off" />
                </label>
                <label class="field">
                  <span class="label">{{ 'PATIENTS.DOSSIER.UI.GUARDIAN_PHONE' | translate }}</span>
                  <input class="input" type="tel" formControlName="guardianPhone" autocomplete="off" />
                </label>
              </div>
            } @else {
              <button type="button" class="btn btn-ghost btn-sm -ms-2 mt-2" (click)="showGuardian.set(true)"><app-icon name="plus" [size]="13" /> {{ 'PAT.NEW.ADD_GUARDIAN' | translate }}</button>
            }
          </section>

          <section class="mt-6" aria-labelledby="np-contact">
            <h3 id="np-contact" class="section-label">{{ 'PATIENTS.DOSSIER.CONTACT_INFO' | translate }}</h3>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="field">
                <span class="label label-required">{{ 'PATIENTS.DOSSIER.PHONE' | translate }}</span>
                <input class="input" type="tel" formControlName="phone" autocomplete="off" [placeholder]="'PATIENTS.DOSSIER.PHONE_PLACEHOLDER' | translate" [attr.aria-invalid]="invalid('phone')" />
                @if (invalid('phone')) { <span class="field-error">{{ 'PATIENTS.DOSSIER.UI.PHONE_REQUIRED' | translate }}</span> }
              </label>
              <label class="field">
                <span class="label">{{ 'PATIENTS.DOSSIER.EMAIL' | translate }}</span>
                <input class="input" type="email" formControlName="email" autocomplete="off" [placeholder]="'PATIENTS.DOSSIER.EMAIL_PLACEHOLDER' | translate" [attr.aria-invalid]="invalid('email')" />
                @if (invalid('email')) { <span class="field-error">{{ 'PATIENTS.DOSSIER.UI.EMAIL_INVALID' | translate }}</span> }
              </label>
              <label class="field sm:col-span-2">
                <span class="label">{{ 'PATIENTS.DOSSIER.ADDRESS' | translate }}</span>
                <input class="input" formControlName="address" autocomplete="off" [placeholder]="'PATIENTS.DOSSIER.ADDRESS_PLACEHOLDER' | translate" />
              </label>
            </div>
          </section>

          <section class="mt-6" aria-labelledby="np-insurance">
            <h3 id="np-insurance" class="section-label">{{ 'PATIENTS.DOSSIER.INSURANCE' | translate }}</h3>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="field">
                <span class="label">{{ 'PATIENTS.DOSSIER.INSURANCE' | translate }}</span>
                <select class="select" formControlName="insurerId">
                  <option value="">{{ 'PATIENTS.DOSSIER.INSURANCE_NONE' | translate }}</option>
                  @for (i of insurers(); track i.id) { <option [value]="i.id">{{ i.name }}</option> }
                </select>
              </label>
              @if (insured()) {
                <label class="field">
                  <span class="label">{{ 'PATIENTS.DOSSIER.INSURED_RELATION' | translate }}</span>
                  <select class="select" formControlName="insuredRelation">
                    <option value="SELF">{{ 'PATIENTS.DOSSIER.RELATION_SELF' | translate }}</option>
                    <option value="CHILD">{{ 'PATIENTS.DOSSIER.RELATION_CHILD' | translate }}</option>
                    <option value="SPOUSE">{{ 'PATIENTS.DOSSIER.RELATION_SPOUSE' | translate }}</option>
                  </select>
                </label>
                <label class="field">
                  <span class="label">{{ 'PATIENTS.DOSSIER.POLICY_NUMBER' | translate }}</span>
                  <input class="input" formControlName="insuranceNumber" autocomplete="off" maxlength="100" />
                </label>
                <label class="field">
                  <span class="label">{{ 'PATIENTS.DOSSIER.AFFILIATION_NUMBER' | translate }}</span>
                  <input class="input" formControlName="insuranceAffiliationNumber" autocomplete="off" maxlength="50" />
                </label>
                @if (relation() !== 'SELF') {
                  <label class="field">
                    <span class="label">{{ 'PATIENTS.DOSSIER.INSURED_NAME' | translate }}</span>
                    <input class="input" formControlName="insuredName" autocomplete="off" maxlength="255" />
                  </label>
                  <label class="field">
                    <span class="label">{{ 'PATIENTS.DOSSIER.INSURED_CIN' | translate }}</span>
                    <input class="input" formControlName="insuredCin" autocomplete="off" maxlength="50" />
                  </label>
                }
              }
            </div>
          </section>

          <label class="mt-6 flex cursor-pointer items-start gap-3 rounded-tab bg-card p-3.5">
            <input type="checkbox" class="mt-0.5 h-4 w-4 shrink-0 accent-[rgb(var(--petrol-900))]" formControlName="consentGiven" />
            <span class="min-w-0">
              <span class="block text-base font-medium text-ink-900">{{ 'PATIENTS.DOSSIER.CONSENT_TEXT' | translate }}</span>
              <span class="caption mt-0.5 block">{{ 'PATIENTS.DOSSIER.CONSENT_HINT' | translate }}</span>
            </span>
          </label>
        }
      </form>

      <div modal-footer class="flex w-full flex-wrap items-center gap-2">
        @if (mode() === 'full') {
          <p class="caption me-auto"><span class="text-critical-700" aria-hidden="true">*</span> {{ 'COMMON.REQUIRED_FIELDS' | translate }}</p>
        } @else {
          <button type="button" class="btn btn-ghost btn-sm me-auto -ms-2" (click)="setMode('full')">{{ 'PAT.NEW.ADD_DETAILS' | translate }} <app-icon name="arrow-right" [size]="13" class="rtl:rotate-180" /></button>
        }
        <button type="button" class="btn btn-secondary" (click)="requestClose()">{{ 'COMMON.CANCEL' | translate }}</button>
        @if (mode() === 'quick') {
          <button type="submit" form="new-patient-form" class="btn" [class.btn-secondary]="consultation.available()" [class.btn-primary]="!consultation.available()" [disabled]="busy()">
            {{ 'PATIENTS.QUICK_ADD.SUBMIT' | translate }}
          </button>
          @if (consultation.available()) {
            <button type="button" class="btn btn-primary" (click)="submit(true)" [disabled]="busy()">
              <app-icon name="mic" [size]="14" /> {{ 'PATIENTS.QUICK_ADD.SUBMIT_CONSULT' | translate }}
            </button>
          }
        } @else {
          <button type="submit" form="new-patient-form" class="btn btn-primary" [disabled]="busy()">{{ 'PATIENTS.FORM.CREATE' | translate }}</button>
        }
      </div>
    </app-modal>
  `,
  styles: [`
    .section-label { margin-bottom: 0.625rem; font-size: var(--text-sm); font-weight: 600; color: var(--text); }
    .field-error { font-size: var(--text-xs); color: rgb(var(--critical-700)); }
    /* On the white dialog the switches need a track of their own. */
    .seg { background: rgb(var(--ink-900) / 0.05); box-shadow: none; border-radius: var(--radius-full); }
    .seg.w-full { display: flex; }
    .seg-invalid { box-shadow: inset 0 0 0 1px rgb(var(--critical-500)); }
    .seg-item { display: inline-flex; align-items: center; justify-content: center; gap: 0.375rem; }
    .dup-hint {
      display: flex; align-items: center; gap: 0.625rem; padding: 0.625rem 0.75rem 0.625rem 0.875rem;
      border-radius: var(--radius-tab); background: rgb(var(--butter) / 0.45); font-size: var(--text-sm); color: var(--text);
    }
  `],
})
export class NewPatientDialogComponent {
  readonly open = input(false);
  readonly closed = output<void>();

  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly translate = inject(TranslateService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly patients = inject(PatientService);
  private readonly patientApi = inject(PatientApiService);
  private readonly directory = inject(PatientDirectoryApi);
  protected readonly consultation = inject(ConsultationService);

  private readonly firstInput = viewChild<ElementRef<HTMLInputElement>>('firstName');
  protected readonly mode = signal<Mode>('quick');
  protected readonly busy = signal(false);
  protected readonly showGuardian = signal(false);
  protected readonly insurers = signal<Insurer[]>([]);
  protected readonly duplicate = signal<DirectoryRow | null>(null);
  protected readonly today = new Date().toISOString().slice(0, 10);
  protected readonly genders = [
    { value: 'F', key: 'PATIENTS.DOSSIER.GENDER_F' },
    { value: 'M', key: 'PATIENTS.DOSSIER.GENDER_M' },
    { value: 'O', key: 'PATIENTS.DOSSIER.GENDER_O' },
  ] as const;

  protected readonly form = this.fb.nonNullable.group({
    firstName: ['', Validators.required],
    lastName: ['', Validators.required],
    dateOfBirth: ['', [Validators.required, notInFuture]],
    gender: ['', Validators.required],
    cin: [''],
    guardianName: [''],
    guardianPhone: [''],
    phone: ['', Validators.required],
    email: ['', Validators.email],
    address: [''],
    insurerId: [''],
    insuranceNumber: [''],
    insuranceAffiliationNumber: [''],
    insuredRelation: ['SELF'],
    insuredName: [''],
    insuredCin: [''],
    consentGiven: [false],
  });

  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  protected readonly age = computed(() => ageOf(this.value().dateOfBirth));
  protected readonly minor = computed(() => { const a = this.age(); return a !== null && a < 18; });
  protected readonly insured = computed(() => !!this.value().insurerId);
  protected readonly relation = computed(() => this.value().insuredRelation);

  constructor() {
    // Fresh each time it opens.
    effect(() => {
      if (this.open()) {
        untracked(() => {
          this.reset();
          void this.consultation.loadConfig();
          if (!this.insurers().length) this.directory.insurers().then(list => this.insurers.set(list)).catch(() => undefined);
          // The name is what is typed first, not the mode switch above it.
          setTimeout(() => this.firstInput()?.nativeElement.focus(), 30);
        });
      }
    });

    // A patient of the same name, looked up after a pause in typing.
    effect(onCleanup => {
      const first = (this.value().firstName ?? '').trim();
      const last = (this.value().lastName ?? '').trim();
      untracked(() => this.duplicate.set(null));
      if (first.length < 2 || last.length < 2) return;
      const timer = setTimeout(async () => {
        try {
          const page = await this.directory.list({ search: last, size: 50 });
          const same = (a?: string | null, b?: string) => (a ?? '').trim().toLowerCase() === (b ?? '').toLowerCase();
          this.duplicate.set(page.content.find(p => same(p.firstName, first) && same(p.lastName, last)) ?? null);
        } catch {
          /* a hint, not a gate */
        }
      }, 400);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected setMode(mode: Mode): void {
    this.mode.set(mode);
  }

  protected invalid(name: keyof typeof this.form.controls): boolean {
    const c = this.form.controls[name];
    return c.invalid && c.touched;
  }

  private reset(): void {
    this.form.reset();
    this.mode.set('quick');
    this.busy.set(false);
    this.showGuardian.set(false);
    this.duplicate.set(null);
  }

  /** Closing with a full record half typed asks first; a name alone is not worth a question. */
  protected async requestClose(): Promise<void> {
    if (this.busy()) return;
    const typed = this.form.getRawValue();
    const detailsTyped = this.mode() === 'full' && Object.entries(typed)
      .some(([k, v]) => !['firstName', 'lastName', 'insuredRelation', 'consentGiven'].includes(k) && !!v);
    if (detailsTyped) {
      const discard = await this.confirm.confirm(this.translate.instant('PAT.NEW.DISCARD'), { confirmLabel: this.translate.instant('PAT.NEW.DISCARD_CONFIRM') });
      if (!discard) return;
    }
    this.closed.emit();
  }

  protected openExisting(p: DirectoryRow): void {
    this.closed.emit();
    void this.router.navigate(['/patients', p.id]);
  }

  protected async submit(thenConsult: boolean): Promise<void> {
    if (this.busy()) return;
    const quick = this.mode() === 'quick';
    const needed = quick ? (['firstName', 'lastName'] as const) : (Object.keys(this.form.controls) as (keyof typeof this.form.controls)[]);
    needed.forEach(k => this.form.controls[k].markAsTouched());
    if (needed.some(k => this.form.controls[k].invalid)) {
      // To the first field that needs something, so a long form never fails out of sight.
      setTimeout(() => document.querySelector<HTMLElement>('#new-patient-form [aria-invalid="true"]')?.focus());
      return;
    }

    const v = this.form.getRawValue();
    let data: Partial<Patient>;
    if (quick) {
      data = { firstName: v.firstName.trim(), lastName: v.lastName.trim() };
    } else {
      const insurer = this.insurers().find(i => i.id === v.insurerId);
      const self = v.insuredRelation === 'SELF';
      data = {
        firstName: v.firstName.trim(), lastName: v.lastName.trim(), dateOfBirth: v.dateOfBirth, gender: v.gender,
        cin: v.cin, guardianName: v.guardianName, guardianPhone: v.guardianPhone,
        phone: v.phone, email: v.email, address: v.address,
        insurerId: insurer?.id ?? null, insuranceProvider: insurer?.name ?? '',
        insuranceNumber: insurer ? v.insuranceNumber : '', insuranceAffiliationNumber: insurer ? v.insuranceAffiliationNumber : '',
        insuredRelation: insurer ? v.insuredRelation : 'SELF',
        insuredName: insurer && !self ? v.insuredName : '', insuredCin: insurer && !self ? v.insuredCin : '',
        status: 'ACTIVE',
      } as unknown as Partial<Patient>;
    }

    this.busy.set(true);
    try {
      const created = await firstValueFrom(this.patients.addPatient(data));
      if (!quick && v.consentGiven && created?.id) {
        // Best effort: the patient is saved; a failed consent is said on its own.
        this.patientApi.recordConsent(created.id).subscribe({ error: () => this.toast.error(this.translate.instant('PATIENTS.DOSSIER.UI.CONSENT_FAILED')) });
      }
      this.toast.success(this.translate.instant('PATIENTS.DOSSIER.UI.PATIENT_REGISTERED'));
      this.busy.set(false);
      this.closed.emit();
      await this.router.navigate(['/patients', created.id], thenConsult ? { queryParams: { consultation: 1 } } : {});
    } catch (err: unknown) {
      this.busy.set(false);
      const e = err as { error?: { detail?: string; message?: string } };
      this.toast.error(e?.error?.detail || e?.error?.message || this.translate.instant('PATIENTS.DOSSIER.UI.REGISTER_FAILED'));
    }
  }
}
