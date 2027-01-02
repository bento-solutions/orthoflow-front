import { Component, DestroyRef, ElementRef, HostListener, TemplateRef, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { ConsultationService } from '../../../core/consultation/consultation.service';
import { Appointment, Patient } from '../../../core/models/patient.model';
import { ClinicalRecordService } from '../../../core/services/clinical-record.service';
import { PageLabelService } from '../../../core/services/page-label.service';
import { PermissionService } from '../../../core/services/permission.service';
import { VoiceSessionService } from '../../../core/voice/voice-session.service';
import { AlertStripComponent } from '../../../shared/components/medical-alerts/alert-strip.component';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import { IconComponent } from '../../../shared/ui/icon.component';
import { RegistrationInviteComponent } from '../registration-invite.component';
import { ConsultationMenuComponent } from './consultation-menu.component';

/** What the badge beside the name says, read from the same treatments as the summary. */
export interface PatientState {
  key: string;
  pill: 'pill-active' | 'pill-attention' | 'pill-done' | 'pill-idle';
}

/**
 * Whose file this is, what to know before touching them, and what to do next.
 *
 * - The name, the treatment state and the **medical alerts** on every tab (P0-2).
 * - **One main action**, Start consultation, in petrol; one secondary, Book appointment; the rest
 *   (registration link, print, edit, archive) in a More menu, Archive last and in red (P1-9, P0-7).
 * - It **stays in view**: once scrolled, it shrinks to one 48 px row with the name, the age, the
 *   alerts and Consultation, so the screen always says whose file it is (P0-3).
 */
@Component({
  selector: 'app-patient-banner',
  standalone: true,
  imports: [RouterLink, TranslateModule, AlertStripComponent, AppDatePipe, MoneyPipe, IconComponent, RegistrationInviteComponent, ConsultationMenuComponent],
  host: { '[class.is-compact]': 'compact()' },
  template: `
    <header class="pb" data-tour="dossier-banner">
      <div class="pb-row">
        <div class="pb-who">
          <h2 class="pb-name" [title]="fullName()">{{ fullName() }}</h2>
          @if (compact()) {
            @if (age() !== null) { <span class="pb-age">{{ 'PATIENTS.DOSSIER.AGE_SHORT' | translate: { age: age() } }}</span> }
          } @else {
            <span class="pill" [class]="'pill ' + state().pill">{{ state().key | translate }}</span>
          }
        </div>

        <!-- The medical alerts on the name's own row, so the banner is one row high. -->
        <app-alert-strip class="pb-alerts-inline" [alerts]="records.medicalAlerts()" [state]="records.alertsState()" [compact]="compact()"
                         (open)="openHistory.emit()" />

        <div class="pb-actions no-print">
          <!-- Stuck to the top of an upright phone there is no room for the chips: one sign says there are alerts,
               and opens the history. -->
          @if (compact() && records.alertsState() === 'alerts') {
            <button type="button" class="btn btn-icon pb-alert-sign" [class.critical]="hasAllergy()" data-alert-sign
                    (click)="openHistory.emit()" [title]="'ALERTS.OPEN' | translate">
              <app-icon name="alert-triangle" [size]="20" />
              <span class="sr-only">{{ 'ALERTS.TITLE' | translate }}:
                @for (a of records.medicalAlerts(); track a.id) {
                  @if (a.kind === 'ALLERGY') { {{ 'ALERTS.ALLERGY' | translate }} } {{ a.label }},
                }
                {{ 'ALERTS.OPEN' | translate }}</span>
            </button>
          }
          <!-- Recording starts here and nowhere else: Start consultation. While one runs, its state takes the
               button's place; before the start (the drawer's ready bar) the button stays, since nothing records yet. -->
          @if (consultation.phase() === 'review') {
            <button type="button" class="btn btn-primary" data-banner-review (click)="openVoice.emit()">
              <app-icon name="clipboard-check" [size]="18" /> {{ 'CONSULTATION.REVIEW_BUTTON' | translate }}
            </button>
          } @else if (voiceSession.isActive()) {
            <button type="button" class="btn btn-recording" (click)="endSession.emit()" [disabled]="voiceSession.busy()">
              <app-icon name="stop-circle" [size]="18" />
              {{ (voiceSession.busy() ? 'VOICE.ENDING' : 'VOICE.END_AND_REVIEW') | translate }}
            </button>
          } @else if (voiceSession.reviewing()) {
            <button type="button" class="btn btn-primary" (click)="openVoice.emit()">
              <app-icon name="clipboard-check" [size]="18" /> {{ 'VOICE.REVIEWING' | translate }}
            </button>
          } @else if (consultation.isRecording()) {
            <button type="button" class="btn btn-primary" (click)="openVoice.emit()">
              <app-icon name="message" [size]="18" /> {{ 'CONSULTATION.IN_PROGRESS' | translate }}
            </button>
          } @else {
            <app-consultation-menu
              data-tour="dossier-consult"
              [consultationAvailable]="consultation.available()"
              [introHidden]="consultation.introHidden()"
              [starting]="starting()"
              (consultation)="startConsultation.emit()"
              (showIntro)="consultation.setIntroHidden(false)"
            />
          }

          @if (!compact()) {
            @if (canBook()) {
              <button type="button" class="btn btn-secondary" (click)="book.emit()" [attr.aria-label]="'PATIENTS.DOSSIER.BOOK' | translate" [title]="'PATIENTS.DOSSIER.BOOK' | translate">
                <app-icon name="calendar-plus" [size]="16" /><span class="pb-label">{{ 'PATIENTS.DOSSIER.BOOK' | translate }}</span>
              </button>
            }

            <div class="pb-more">
              <button #moreTrigger type="button" class="btn btn-ghost btn-icon" (click)="toggleMore()"
                      aria-haspopup="menu" [attr.aria-expanded]="moreOpen()" [attr.aria-controls]="moreOpen() ? 'patient-more-menu' : null"
                      [attr.aria-label]="'PATIENTS.DOSSIER.MORE' | translate" [title]="'PATIENTS.DOSSIER.MORE' | translate">
                <app-icon name="more" [size]="18" />
              </button>
              @if (moreOpen()) {
                <div #moreMenu id="patient-more-menu" class="pb-menu" role="menu" [attr.aria-label]="'PATIENTS.DOSSIER.MORE' | translate"
                     (keydown)="onMenuKeydown($event)">
                  @if (canWrite()) {
                    <button type="button" role="menuitem" tabindex="-1" class="pb-item" (click)="pick(); invite().create()">
                      <app-icon name="link" [size]="16" />{{ 'PAT.INVITE.BUTTON' | translate }}
                    </button>
                  }
                  <button type="button" role="menuitem" tabindex="-1" class="pb-item" (click)="pick(); print.emit()">
                    <app-icon name="print" [size]="16" />{{ 'COMMON.PRINT' | translate }}
                  </button>
                  @if (canWrite()) {
                    <a role="menuitem" tabindex="-1" class="pb-item" [routerLink]="['edit']" (click)="pick()">
                      <app-icon name="edit" [size]="16" />{{ 'PATIENTS.DOSSIER.EDIT_DETAILS' | translate }}
                    </a>
                  }
                  @if (canDelete()) {
                    <div class="pb-sep" role="separator"></div>
                    <button type="button" role="menuitem" tabindex="-1" class="pb-item pb-danger" (click)="pick(); archive.emit()">
                      <app-icon name="archive" [size]="16" />{{ 'PATIENTS.DOSSIER.UI.ARCHIVE' | translate }}
                    </button>
                  }
                </div>
              }
            </div>
          }
        </div>
      </div>

    </header>

    <!-- The key facts are written beside the page title (the patient's name), not in the banner. -->
    <ng-template #facts>
        <dl class="pb-facts">
          <div [class.says-itself]="age() !== null"><dt>{{ 'PATIENTS.DOSSIER.AGE' | translate }}</dt>
            <dd>@if (age() !== null) { {{ age() }} {{ 'PATIENTS.DOSSIER.YEARS' | translate }} } @else { — }</dd></div>
          <div [class.says-itself]="!!patient().gender"><dt>{{ 'PATIENTS.DOSSIER.GENDER' | translate }}</dt>
            <dd>@if (patient().gender) { {{ 'PATIENTS.DOSSIER.GENDER_' + patient().gender | translate }} } @else { — }</dd></div>
          <div [class.says-itself]="!!patient().phone"><dt>{{ 'PATIENTS.DOSSIER.PHONE' | translate }}</dt><dd><span class="ltr-data">{{ patient().phone || '—' }}</span></dd></div>
          <div><dt>{{ 'PATIENTS.DOSSIER.CIN' | translate }}</dt><dd><span class="ltr-data">{{ patient().cin || '—' }}</span></dd></div>
          <div><dt>{{ 'PATIENTS.DOSSIER.INSURANCE' | translate }}</dt><dd>{{ patient().insuranceProvider || ('PATIENTS.DOSSIER.PRIVATE' | translate) }}</dd></div>
          <div><dt>{{ 'PATIENTS.NEXT_APPOINTMENT' | translate }}</dt>
            <dd>
              @if (nextAppointment(); as appt) {
                {{ appt.dateTime | appDate:'datetime' }}
              } @else if (canBook()) {
                <button type="button" class="pb-link" (click)="book.emit()">{{ 'PATIENTS.DOSSIER.NO_UPCOMING_BOOK' | translate }}</button>
              } @else { <span class="pb-muted">{{ 'PATIENTS.DOSSIER.NO_UPCOMING_APPOINTMENT' | translate }}</span> }
            </dd></div>
          @if (balance() !== null) {
            <div><dt>{{ 'BILLING.OUTSTANDING' | translate }}</dt>
              <dd>
                @if (balance()! > 0) {
                  <button type="button" class="pb-link pb-due" (click)="openBilling.emit()">{{ balance() | money }}</button>
                } @else { <span class="pb-muted">{{ 0 | money }}</span> }
              </dd></div>
          }
          @if (pendingQuotes() > 0) {
            <div><dt>{{ 'QUOTE.TITLE' | translate }}</dt>
              <dd><button type="button" class="pb-link pb-quote" (click)="openBilling.emit()">{{ 'QUOTE.PENDING_BADGE' | translate: { count: pendingQuotes() } }}</button></dd></div>
          }
        </dl>
    </ng-template>

    <app-registration-invite [patientId]="patient().id" [name]="fullName()" [showButton]="false" />
  `,
  styles: [`
    :host { display: block; }
    .pb { padding: .625rem 1.25rem; }
    :host(.is-compact) .pb { padding-block: .375rem; min-height: 3rem; display: flex; align-items: center; }
    :host(.is-compact) .pb-row { width: 100%; margin: 0; }
    .pb-row { display: flex; align-items: center; gap: .75rem; min-width: 0; }
    .pb-who { display: flex; align-items: center; gap: .625rem; min-width: 0; flex: 0 1 auto; }
    /* In the one-row form the name keeps its room; the chips give way first. */
    :host(.is-compact) .pb-who { flex: 0 0 auto; max-width: 45%; }
    :host(:not(.is-compact)) .pb-name { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); }
    .pb-name { margin: 0; font-size: var(--text-2xl); font-weight: 300; letter-spacing: -0.03em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    :host(.is-compact) .pb-name { font-size: var(--text-md); font-weight: 600; letter-spacing: 0; }
    .pb-who .pill { flex: none; }
    .pb-age { flex: none; font-size: var(--text-sm); color: var(--text-muted); font-weight: 500; }
    .pb-alerts-inline { flex: 1 1 auto; min-width: 0; }
    .pb-actions { display: flex; align-items: center; gap: .5rem; margin-inline-start: auto; flex: none; }
    .pb-label { white-space: nowrap; }
    /* Only where the chips are hidden (below). Red when one of the alerts is an allergy, amber otherwise. */
    .pb-alert-sign {
      display: none; flex: none; width: 2.75rem; height: 2.75rem; padding: 0; align-items: center; justify-content: center;
      border: 1px solid rgb(var(--caution-300)); background: var(--status-attention-tint); color: var(--status-attention-text);
    }
    .pb-alert-sign.critical { border-color: rgb(var(--critical-300)); background: var(--status-critical-tint); color: var(--status-critical-text); }
    .btn-recording { background: rgb(var(--critical-600)); color: rgb(var(--on-inverse)); border-color: transparent; }
    .btn-recording app-icon { animation: pb-pulse 1.6s ease-in-out infinite; }
    @keyframes pb-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }
    @media (prefers-reduced-motion: reduce) { .btn-recording app-icon { animation: none; } }

    .pb-more { position: relative; }
    .pb-menu {
      position: absolute; top: calc(100% + .375rem); inset-inline-end: 0; z-index: var(--z-overlay); min-width: 15rem;
      display: flex; flex-direction: column; padding: .375rem; border-radius: var(--radius-lg);
      background: var(--card); box-shadow: var(--shadow-lg);
    }
    .pb-item {
      display: flex; align-items: center; gap: .625rem; width: 100%; min-height: 2.5rem; padding: .5rem .625rem;
      border: 0; border-radius: var(--radius-full); background: transparent; color: var(--text); font: inherit;
      font-size: var(--text-base); text-align: start; text-decoration: none; cursor: pointer;
    }
    .pb-item:hover, .pb-item:focus-visible { background: var(--surface-raised); outline: none; }
    .pb-item:focus-visible { box-shadow: inset 0 0 0 2px var(--focus-ring); }
    .pb-item app-icon { color: var(--text-muted); }
    .pb-danger, .pb-danger app-icon { color: rgb(var(--critical-700)); }
    .pb-sep { height: 1px; margin: .25rem 0; background: var(--border-subtle); }

    /* Beside the page title, on the backdrop: a light strip of their own, so the labels read. */
    .pb-facts {
      display: flex; flex-wrap: wrap; align-items: center; gap: .375rem 0; margin: 0; padding: .5rem .375rem;
      border-radius: var(--radius-tab); box-shadow: var(--shadow-xs);
      /* A light periwinkle, 30% see-through, so the backdrop still shows behind it. */
      background: color-mix(in srgb, color-mix(in srgb, rgb(var(--periwinkle)) 40%, var(--card)) 70%, transparent);
    }
    .pb-facts > div { display: flex; flex-direction: column-reverse; gap: .125rem; min-width: 0; padding-inline: 1rem; }
    .pb-facts > div + div { border-inline-start: 1px solid rgb(var(--ink-900) / .1); }
    .pb-facts dt { font-size: var(--text-xs); font-weight: 500; color: rgb(var(--ink-700)); }
    .pb-facts dd { margin: 0; font-size: var(--text-lg); font-weight: 600; letter-spacing: -0.01em; line-height: 1.2; color: var(--text); white-space: nowrap; }
    .pb-muted { color: rgb(var(--ink-700)); font-weight: 500; }
    .pb-link { padding: 0; border: 0; background: none; font: inherit; font-weight: 600; color: var(--action-text); text-decoration: underline; cursor: pointer; }
    /* What is owed is the ember of the palette; a devis waiting is its butter. */
    .pb-due, .pb-quote { padding: .0625rem .5rem; border-radius: var(--radius-full); color: var(--text); text-decoration: none; }
    .pb-due { background: color-mix(in srgb, rgb(var(--ember)) 30%, var(--card)); box-shadow: inset 0 0 0 1.5px rgb(var(--ember)); }
    .pb-quote { background: rgb(var(--butter)); color: rgb(21 22 23); }

    /* Narrower: Book keeps its icon; on a phone the actions take their own row. */
    @media (max-width: 1279.98px) { .pb-label { display: none; } }
    /* The alerts are safety information: where the row is short of room they take one of their own (audit M1). */
    @media (max-width: 1099.98px) {
      :host(:not(.is-compact)) .pb-row { flex-wrap: wrap; }
      :host(:not(.is-compact)) .pb-alerts-inline { order: 3; flex: 1 1 100%; }
    }
    @media (max-width: 767.98px) {
      .pb { padding: .75rem 1rem; }
      .pb-row { flex-wrap: wrap; }
      :host(:not(.is-compact)) .pb-actions { width: 100%; }
      :host(:not(.is-compact)) .pb-actions app-consultation-menu { flex: 1; min-width: 0; }
      .pb-facts > div { flex: 1 1 40%; }
      .pb-facts dd { white-space: normal; }
      .pb-facts > div + div { border-inline-start: 0; }
      :host(.is-compact) .pb-alerts-inline { display: none; }
      .pb-alert-sign { display: inline-flex; }
    }
    @media (max-width: 359.98px) { .pb-facts > div { padding-inline: .625rem; } .pb-facts dd { font-size: var(--text-base); } }
    /* A phone: the facts run on as lines of text, label before value, instead of a two-column block that filled a
       third of the screen. An age, a sex and a phone number need no label to be read. */
    @media (max-width: 639.98px) {
      .pb { padding: .5rem .75rem; }
      .pb-row { row-gap: .5rem; }
      .pb-facts { gap: .25rem 1rem; padding: .5rem .875rem; }
      .pb-facts > div { flex: 0 1 auto; flex-direction: row; flex-wrap: wrap; align-items: baseline; gap: 0 .375rem; padding-inline: 0; }
      .pb-facts dd { font-size: var(--text-base); }
      .pb-facts > .says-itself dt { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; }
    }
    /* Stuck to the top of a phone: one row, the name giving way to the button, which keeps its microphone only. */
    @media (max-width: 767.98px), (pointer: coarse) and (max-height: 500px) {
      :host(.is-compact) .pb { min-height: 0; padding-block: .25rem; }
      :host(.is-compact) .pb-row { flex-wrap: nowrap; }
    }
    /* Only upright: a phone on its side shows the alerts beside the name, and the name keeps its own width. */
    @media (max-width: 767.98px) { :host(.is-compact) .pb-who { flex: 1 1 0; max-width: none; } }
  `],
})
export class PatientBannerComponent {
  readonly patient = input.required<Patient>();
  readonly state = input.required<PatientState>();
  readonly nextAppointment = input<Appointment | null>(null);
  /** What the patient owes, or null when this person may not see billing. */
  readonly balance = input<number | null>(null);
  /** Devis handed to the patient and still waiting for an answer. */
  readonly pendingQuotes = input(0);
  readonly starting = input(false);
  /** The one-row form, once the page has scrolled. */
  readonly compact = input(false);

  readonly startConsultation = output<void>();
  readonly endSession = output<void>();
  readonly openVoice = output<void>();
  readonly openHistory = output<void>();
  readonly openBilling = output<void>();
  readonly book = output<void>();
  readonly print = output<void>();
  readonly archive = output<void>();

  protected readonly records = inject(ClinicalRecordService);
  protected readonly voiceSession = inject(VoiceSessionService);
  protected readonly consultation = inject(ConsultationService);
  private readonly permissions = inject(PermissionService);

  protected readonly canWrite = computed(() => this.permissions.can('PATIENT_WRITE'));
  protected readonly canDelete = computed(() => this.permissions.can('PATIENT_DELETE'));
  protected readonly canBook = computed(() => this.permissions.can('AGENDA_MANAGE'));

  protected readonly fullName = computed(() => `${this.patient().firstName} ${this.patient().lastName}`.trim());
  protected readonly age = computed(() => ageOn(this.patient().dateOfBirth));
  protected readonly hasAllergy = computed(() => this.records.medicalAlerts().some(a => a.tone === 'critical'));

  protected readonly invite = viewChild.required(RegistrationInviteComponent);
  protected readonly moreOpen = signal(false);
  private readonly moreTrigger = viewChild<ElementRef<HTMLButtonElement>>('moreTrigger');
  private readonly moreMenu = viewChild<ElementRef<HTMLElement>>('moreMenu');
  private readonly host = inject(ElementRef<HTMLElement>);

  private readonly facts = viewChild.required<TemplateRef<unknown>>('facts');
  private readonly pageLabel = inject(PageLabelService);

  constructor() {
    effect(() => this.pageLabel.setBeside(this.facts()));
    inject(DestroyRef).onDestroy(() => this.pageLabel.setBeside(null));
    effect(() => (this.moreMenu()?.nativeElement.querySelector('[role=menuitem]') as HTMLElement | null)?.focus());
    // The compact row has no More menu: it must not stay open behind it.
    effect(() => { if (this.compact()) this.moreOpen.set(false); });
  }

  protected toggleMore(): void {
    this.moreOpen.set(!this.moreOpen());
  }

  protected pick(): void {
    this.moreOpen.set(false);
  }

  protected onMenuKeydown(event: KeyboardEvent): void {
    const items = Array.from(this.moreMenu()?.nativeElement.querySelectorAll<HTMLElement>('[role=menuitem]') ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1 + items.length, Home: 0, End: items.length - 1 };
    if (event.key in go) {
      event.preventDefault();
      items[go[event.key] % items.length]?.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.moreOpen.set(false);
      this.moreTrigger()?.nativeElement.focus();
    } else if (event.key === 'Tab') {
      this.moreOpen.set(false);
    }
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    if (this.moreOpen() && !this.host.nativeElement.querySelector('.pb-more')?.contains(event.target as Node)) this.moreOpen.set(false);
  }
}

/** Whole years on `today`, or null without a usable date of birth. */
export function ageOn(dob: string | null | undefined, today: Date = new Date()): number | null {
  if (!dob) return null;
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return null;
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return age;
}
