import { formatDate } from '../../../core/utils/format';
import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { VoiceSessionService } from '../../../core/voice/voice-session.service';
import { VoiceContextService } from '../../../core/voice/voice-context.service';
import { VoiceOrchestratorService, BufferedEntry, writtenSummary } from '../../../core/voice/voice-orchestrator.service';
import { spokenLanguage } from '../../../core/voice/voice-vocabulary';
import { SessionBufferService } from '../../../core/voice/session-buffer.service';
import { ToastService } from '../../../core/services/toast.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { PatientService } from '../../../core/services/patient.service';
import { ScheduleService } from '../../../core/services/schedule.service';
import { PatientTreatmentService } from '../../../core/services/patient-treatment.service';
import { ClinicalRecordService } from '../../../core/services/clinical-record.service';
import { InvoiceService } from '../../billing/services/invoice.service';
import { entityString, stagedFindingCodes } from '../../../core/voice/voice-intent.model';
import { findingLabel } from '../../../core/clinical/finding-options';
import { isValidFdi } from '../../../core/voice/tooth-lexicon';
import { CommitAmendmentDto } from '../../../core/voice/voice-api.service';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { LoaderComponent } from '../../../shared/ui/loader.component';

/**
 * Where a dictated examination becomes part of the record — or doesn't.
 *
 * ── Two ways in ─────────────────────────────────────────────────────────
 *
 * Normally **embedded** in the patient dossier's voice panel: ending a
 * session switches that panel into review, beside the chart the findings
 * were dictated onto, without leaving the dossier. The route
 * `/patients/:id/session/:sessionId/review` still renders it standalone, for
 * a link or a reload, with the patient context the dossier would otherwise
 * provide.
 *
 * ── What the dentist is looking at ──────────────────────────────────────
 *
 * The **staged findings** are the record: each one is a command that was
 * dictated, is included by default, and is written when they save. The
 * **narrative** is generated prose to help read the consultation back; it is
 * editable, saved as a note, and not what the clinical tables are built
 * from. Confusing the two would let a model's sentence become a finding.
 */
@Component({
  selector: 'app-session-review',
  standalone: true,
  imports: [LoaderComponent, AppDatePipe, CommonModule, FormsModule, TranslateModule, MoneyPipe],
  template: `
    <div class="review" [class.embedded]="embedded()">
      <header class="review-header">
        <div>
          <p class="sub">
            @if (!embedded()) {
              {{ patient()?.firstName }} {{ patient()?.lastName }}
              <span class="dot">·</span>
            }
            {{ 'VOICE.REVIEW_COUNT' | translate: { included: included().length, total: entries().length } }}
          </p>
        </div>
        <div class="header-actions">
          <button type="button" class="btn btn-ghost" (click)="discardAll()" [disabled]="saving()">
            {{ 'VOICE.REVIEW_DISCARD' | translate }}
          </button>
          <button type="button" class="btn btn-primary" (click)="save()"
                  [disabled]="saving() || entries().length === 0">
            {{ (saving() ? 'VOICE.REVIEW_SAVING' : 'VOICE.REVIEW_SAVE') | translate }}
          </button>
        </div>
      </header>

      @if (failures().length) {
        <div class="banner banner-error" role="alert">
          <strong>{{ 'VOICE.REVIEW_FAILED' | translate: { count: failures().length } }}</strong>
          <ul>
            @for (failure of failures(); track failure.auditId) {
              <li>
                {{ failure.errorMessage }}
                <!-- A failed correction, or a command that never finished, is not
                     on the list above, so unticking cannot leave it out. -->
                @if (isUnseen(failure.auditId)) {
                  <button type="button" class="link-btn" (click)="dismissOutstanding(failure.auditId)">
                    {{ 'VOICE.REVIEW_DISMISS_FAILED' | translate }}
                  </button>
                }
              </li>
            }
          </ul>
        </div>
      }

      <div class="review-grid">
        <!-- ── Staged findings: the record ─────────────────────────── -->
        <section class="panel span-2">
          <h2>{{ 'VOICE.REVIEW_DICTATED' | translate }}</h2>
          <p class="panel-hint">{{ 'VOICE.REVIEW_DICTATED_HINT' | translate }}</p>

          @if (loading()) {
            <app-loader block />
          } @else if (entries().length === 0) {
            <p class="empty">{{ 'VOICE.REVIEW_EMPTY' | translate }}</p>
          } @else {
            <ul class="entry-list">
              @for (entry of entries(); track entry.auditId) {
                <li class="entry" [class.excluded]="!isIncluded(entry.auditId)">
                  <label class="entry-check">
                    <input type="checkbox" [checked]="isIncluded(entry.auditId)"
                           (change)="toggle(entry.auditId)"
                           [attr.aria-label]="entryText(entry)" />
                  </label>
                  <div class="entry-body">
                    <p class="entry-preview">{{ entryText(entry) }}</p>
                    @if (entry.transcript) {
                      <p class="entry-heard">“{{ entry.transcript }}”</p>
                    }
                    <!-- A repaired word is shown, not hidden. If the system
                         acted on a different word than was said, that is
                         exactly what needs checking here. -->
                    @if (entry.corrections.length) {
                      <p class="entry-correction">
                        @for (correction of entry.corrections; track correction.from) {
                          <span class="chip">{{ correction.from }} → {{ correction.to }}</span>
                        }
                      </p>
                    }

                    <!-- The commonest mistake is the wrong tooth. It can be
                         corrected here, not only unticked and dictated again. -->
                    @if (canAmend(entry)) {
                      @if (editingAuditId() === entry.auditId) {
                        <form class="tooth-edit" (submit)="applyTooth(entry, toothInput.value); $event.preventDefault()">
                          <label>
                            {{ 'VOICE.REVIEW_TOOTH_LABEL' | translate }}
                            <input #toothInput type="text" inputmode="numeric" maxlength="2" autocomplete="off"
                                   [value]="fdiOf(entry)" [attr.aria-invalid]="toothInvalid()" />
                          </label>
                          <button type="submit" class="btn btn-sm">{{ 'VOICE.REVIEW_TOOTH_APPLY' | translate }}</button>
                          <button type="button" class="btn btn-ghost btn-sm" (click)="stopEditing()">
                            {{ 'VOICE.REVIEW_TOOTH_CANCEL' | translate }}
                          </button>
                          @if (toothInvalid()) {
                            <span class="tooth-error" role="alert">{{ 'VOICE.REVIEW_TOOTH_INVALID' | translate }}</span>
                          }
                        </form>
                      } @else {
                        <p class="entry-amend">
                          @if (amendedFdi()[entry.auditId]; as fdi) {
                            <span class="chip chip-amended">{{ 'VOICE.REVIEW_AMENDED' | translate: { fdi: fdi } }}</span>
                            <button type="button" class="link-btn" (click)="resetTooth(entry.auditId)">
                              {{ 'VOICE.REVIEW_TOOTH_RESET' | translate }}
                            </button>
                          }
                          <button type="button" class="link-btn" (click)="startEditing(entry.auditId)"
                                  [disabled]="!isIncluded(entry.auditId)">
                            {{ 'VOICE.REVIEW_CHANGE_TOOTH' | translate }}
                          </button>
                        </p>
                      }
                    }
                  </div>
                  <time class="entry-time">{{ entry.at | appDate:'time' }}</time>
                </li>
              }
            </ul>
          }
        </section>

        @if (!embedded()) {
          <!-- ── Teeth ──────────────────────────────────────────────── -->
          <section class="panel">
            <h2>{{ 'VOICE.REVIEW_TEETH' | translate }}</h2>
            @if (stagedTeeth().length === 0) {
              <p class="empty">{{ 'VOICE.REVIEW_NO_TEETH' | translate }}</p>
            } @else {
              <ul class="tooth-list">
                @for (tooth of stagedTeeth(); track tooth.fdi) {
                  <li>
                    <span class="fdi">{{ tooth.fdi }}</span>
                    <div>
                      <p class="tooth-name">{{ tooth.description }}</p>
                      <p class="tooth-findings">
                        @for (label of tooth.labels; track label) {
                          <span class="finding">{{ label }}</span>
                        }
                      </p>
                    </div>
                  </li>
                }
              </ul>
            }
          </section>

          <!-- ── Context ────────────────────────────────────────────── -->
          <section class="panel">
            <h2>{{ 'VOICE.REVIEW_CONTEXT' | translate }}</h2>
            <dl class="context">
              <dt>{{ 'PATIENTS.DOSSIER.ALLERGIES' | translate }}</dt>
              <dd [class.alert]="allergies().length > 0">
                {{ allergies().length ? allergies().join(', ') : '—' }}
              </dd>
              <dt>{{ 'PATIENTS.DOSSIER.ACTIVE_TREATMENTS' | translate }}</dt>
              <dd>{{ activeTreatments().length ? activeTreatments().join(', ') : '—' }}</dd>
              <dt>{{ 'PATIENTS.NEXT_APPOINTMENT' | translate }}</dt>
              <dd>{{ nextAppointment() ?? '—' }}</dd>
              <dt>{{ 'BILLING.OUTSTANDING' | translate }}</dt>
              <dd [class.alert]="outstanding() > 0">
                {{ outstanding() > 0 ? (outstanding() | money) : '—' }}
              </dd>
            </dl>
          </section>
        }

        <!-- ── Narrative ───────────────────────────────────────────── -->
        <section class="panel span-2">
          <div class="panel-head">
            <h2>{{ 'VOICE.REVIEW_REPORT' | translate }}</h2>
            <button type="button" class="btn btn-ghost btn-sm"
                    (click)="regenerate()" [disabled]="regenerating()">
              {{ (regenerating() ? 'VOICE.REVIEW_GENERATING' : 'VOICE.REVIEW_REGENERATE') | translate }}
            </button>
          </div>
          <p class="panel-hint">{{ 'VOICE.REVIEW_REPORT_HINT' | translate }}</p>

          @if (regenerating()) {
            <app-loader block label="VOICE.REVIEW_GENERATING" />
          } @else if (narrativeError()) {
            <p class="narrative-unavailable">
              {{ 'VOICE.REVIEW_REPORT_UNAVAILABLE' | translate: { reason: narrativeError() } }}
            </p>
          } @else if (!narrativeGenerated()) {
            <p class="narrative-unavailable">{{ 'VOICE.REVIEW_REPORT_STRUCTURED' | translate }}</p>
          }
          <textarea class="narrative" rows="10" [(ngModel)]="narrativeText"
                    (ngModelChange)="narrativeEdited = true"
                    [attr.aria-label]="'VOICE.REVIEW_REPORT' | translate"></textarea>
        </section>
      </div>
    </div>
  `,
  styles: [`
    .review { padding: 1.5rem; max-width: 1200px; margin: 0 auto; }
    .review.embedded { padding: 0; max-width: none; }
    .review-header {
      display: flex; justify-content: space-between; align-items: flex-start;
      gap: .75rem 1rem; flex-wrap: wrap; margin-bottom: 1rem;
    }
    .review-header h1 { margin: 0 0 .25rem; font-size: var(--text-xl); }
    .sub { margin: 0; color: rgb(var(--ink-500)); font-size: var(--text-base); }
    .dot { margin: 0 .4rem; opacity: .5; }
    .header-actions { display: flex; gap: .5rem; flex-wrap: wrap; }

    .banner { padding: .875rem 1rem; border-radius: var(--radius-md); margin-bottom: 1rem; font-size: var(--text-base); }
    .banner-error { background: rgb(var(--critical-50)); border: 1px solid rgb(var(--critical-200)); color: rgb(var(--critical-700)); }
    .banner ul { margin: .5rem 0 0; padding-inline-start: 1.25rem; }

    .review-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
    .embedded .review-grid { grid-template-columns: 1fr; }
    .span-2 { grid-column: 1 / -1; }

    .panel { background: var(--surface); border: 1px solid rgb(var(--ink-200)); border-radius: var(--radius-lg); padding: 1rem; }
    .panel h2 { margin: 0 0 .25rem; font-size: var(--text-md); }
    .panel-head { display: flex; justify-content: space-between; align-items: center; gap: .5rem; }
    .panel-hint { margin: 0 0 .75rem; font-size: var(--text-sm); color: rgb(var(--ink-500)); }
    .empty { color: rgb(var(--ink-500)); font-size: var(--text-base); margin: 0; }

    .entry-list { list-style: none; margin: 0; padding: 0; }
    .entry {
      display: flex; gap: .75rem; align-items: flex-start;
      padding: .75rem 0; border-bottom: 1px solid rgb(var(--ink-100));
    }
    .entry:last-child { border-bottom: none; }
    .entry.excluded { opacity: .45; }
    .entry.excluded .entry-preview { text-decoration: line-through; }
    .entry-check input { width: 1.25rem; height: 1.25rem; margin-top: .1rem; }
    .entry-body { flex: 1; min-width: 0; }
    .entry-preview { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
    .entry-heard { margin: .2rem 0 0; font-size: var(--text-sm); color: rgb(var(--ink-500)); font-style: italic; overflow-wrap: anywhere; }
    .entry-correction { margin: .35rem 0 0; display: flex; gap: .35rem; flex-wrap: wrap; }
    .chip {
      font-size: var(--text-xs); padding: .12rem .45rem; border-radius: var(--radius-full);
      background: rgb(var(--caution-50)); color: rgb(var(--caution-700)); border: 1px solid rgb(var(--caution-200));
    }
    .entry-amend { margin: .35rem 0 0; display: flex; gap: .6rem; align-items: center; flex-wrap: wrap; }
    .chip-amended { background: rgb(var(--petrol-50)); color: rgb(var(--petrol-700)); border-color: rgb(var(--petrol-200)); }
    .link-btn { background: none; border: none; padding: 0; font: inherit; font-size: var(--text-sm); color: rgb(var(--petrol-700)); text-decoration: underline; cursor: pointer; }
    .link-btn:disabled { opacity: .5; cursor: default; }
    .tooth-edit { margin: .5rem 0 0; display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; }
    .tooth-edit label { display: flex; gap: .4rem; align-items: center; font-size: var(--text-sm); }
    .tooth-edit input { width: 3.5rem; min-height: 2.25rem; text-align: center; font: inherit; border: 1px solid rgb(var(--ink-300)); border-radius: var(--radius-md); }
    .tooth-edit input[aria-invalid="true"] { border-color: rgb(var(--critical-500)); }
    .tooth-error { font-size: var(--text-sm); color: rgb(var(--critical-700)); flex-basis: 100%; }
    .entry-time { font-size: var(--text-xs); color: rgb(var(--ink-500)); white-space: nowrap; }

    .tooth-list { list-style: none; margin: 0; padding: 0; }
    .tooth-list li { display: flex; gap: .75rem; padding: .5rem 0; align-items: flex-start; }
    .fdi {
      font-weight: 700; min-width: 2.2rem; text-align: center; padding: .15rem .35rem;
      background: rgb(var(--ink-100)); border-radius: var(--radius-sm); font-size: var(--text-sm);
    }
    .tooth-name { margin: 0; font-size: var(--text-sm); }
    .tooth-findings { margin: .2rem 0 0; display: flex; gap: .3rem; flex-wrap: wrap; }
    .finding { font-size: var(--text-xs); padding: .1rem .4rem; border-radius: var(--radius-xs); background: rgb(var(--ink-100)); }

    .context { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: .5rem .875rem; }
    .context dt { font-size: var(--text-sm); color: rgb(var(--ink-500)); }
    .context dd { margin: 0; font-size: var(--text-base); }
    .context dd.alert { color: rgb(var(--critical-700)); font-weight: 600; }

    .narrative {
      width: 100%; box-sizing: border-box; font: inherit; line-height: 1.6;
      padding: .75rem; border: 1px solid rgb(var(--ink-300)); border-radius: var(--radius-md); resize: vertical;
    }
    .narrative-unavailable {
      font-size: var(--text-sm); color: rgb(var(--caution-700)); background: rgb(var(--caution-50));
      border: 1px solid rgb(var(--caution-200)); border-radius: var(--radius-sm); padding: .6rem .75rem; margin: 0 0 .75rem;
    }
    .btn-sm { font-size: var(--text-sm); padding: .3rem .7rem; }

    @media (max-width: 900px) { .review-grid { grid-template-columns: 1fr; } }
    @media (max-width: 640px) {
      .review { padding: 1rem; }
      .review.embedded { padding: 0; }
      .header-actions { width: 100%; }
      .header-actions .btn { flex: 1; justify-content: center; min-height: 2.75rem; }
    }
  `],
})
export class SessionReviewComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private sessions = inject(VoiceSessionService);
  private orchestrator = inject(VoiceOrchestratorService);
  private buffer = inject(SessionBufferService);
  private toast = inject(ToastService);
  private confirmDialog = inject(ConfirmDialogService);
  private patients = inject(PatientService);
  private schedule = inject(ScheduleService);
  private treatments = inject(PatientTreatmentService);
  private clinical = inject(ClinicalRecordService);
  private invoices = inject(InvoiceService);
  private translate = inject(TranslateService);
  private context = inject(VoiceContextService);

  /** Set when embedded; the route supplies both when standalone. */
  sessionIdInput = input<string | null>(null, { alias: 'sessionId' });
  patientIdInput = input<string | null>(null, { alias: 'patientId' });
  /** Rendered inside the dossier, which already shows the chart and context. */
  embedded = input(false);
  /** Emitted once the consultation is saved or thrown away. */
  finished = output<'saved' | 'discarded'>();

  private get sessionId(): string {
    return this.sessionIdInput() ?? this.route.snapshot.paramMap.get('sessionId') ?? '';
  }

  private get patientId(): string {
    return this.patientIdInput() ?? this.route.snapshot.paramMap.get('id') ?? '';
  }

  private entriesSignal = signal<BufferedEntry[]>([]);
  private excludedSignal = signal<Set<string>>(new Set());
  private savingSignal = signal(false);
  private regeneratingSignal = signal(false);
  private failuresSignal = signal<{ auditId: string; errorMessage: string }[]>([]);
  private treatmentsSignal = signal<string[]>([]);
  private nextAppointmentSignal = signal<string | null>(null);
  private outstandingSignal = signal(0);
  /** Teeth the dentist changed at review, by audit id. */
  private amendedSignal = signal<Record<string, string>>({});
  private editingSignal = signal<string | null>(null);
  private toothInvalidSignal = signal(false);
  /**
   * Ids of corrected entries' replacements that failed to write. The dentist
   * never saw these — the server made them at Save — so the next Save has to
   * name them to retry them.
   */
  private replacementIds = new Set<string>();
  /** Outstanding commands the dentist chose to leave out; sent as rejected on the next Save. */
  private dismissedIds = new Set<string>();

  amendedFdi = this.amendedSignal.asReadonly();
  editingAuditId = this.editingSignal.asReadonly();
  toothInvalid = this.toothInvalidSignal.asReadonly();
  entries = this.entriesSignal.asReadonly();
  saving = this.savingSignal.asReadonly();
  regenerating = this.regeneratingSignal.asReadonly();
  failures = this.failuresSignal.asReadonly();
  allergies = computed(() => this.clinical.allergies().map(allergy => allergy.substance));
  activeTreatments = this.treatmentsSignal.asReadonly();
  nextAppointment = this.nextAppointmentSignal.asReadonly();
  outstanding = this.outstandingSignal.asReadonly();
  narrativeError = this.sessions.narrativeError;
  narrativeGenerated = this.sessions.narrativeGenerated;
  patient = this.patients.currentPatient;

  narrativeText = '';
  /**
   * Set once the dentist types in the narrative. Until then it follows what
   * is included — excluding an entry regenerates it, so the report never
   * describes a finding that will not be saved. After an edit it is theirs,
   * and only the Regenerate button replaces it.
   */
  narrativeEdited = false;
  private regenerateTimer: ReturnType<typeof setTimeout> | null = null;

  included = computed(() =>
    this.entriesSignal().filter(entry => !this.excludedSignal().has(entry.auditId)));

  /** Included entries' auditIds, so the dossier chart can mark only what will be saved. */
  includedTeeth = computed(() => [...new Set(this.included()
    .map(entry => this.fdiOf(entry) || null)
    .filter((fdi): fdi is string => !!fdi))]);

  /** The teeth this examination touched, for the at-a-glance panel. */
  stagedTeeth = computed(() => {
    const byTooth = new Map<string, { fdi: string; description: string; labels: string[] }>();
    for (const entry of this.included()) {
      const fdi = this.fdiOf(entry) || null;
      if (!fdi) continue;
      const row = byTooth.get(fdi) ?? { fdi, description: this.translate.instant(`TOOTH_NAME.${fdi}`), labels: [] };
      for (const code of stagedFindingCodes(entry.entities)) {
        const label = findingLabel(this.translate, code);
        if (!row.labels.includes(label)) row.labels.push(label);
      }
      byTooth.set(fdi, row);
    }
    return [...byTooth.values()].sort((a, b) => a.fdi.localeCompare(b.fdi));
  });

  /** What was dictated, as the doctor reads it: every finding, in their language. */
  entryText(entry: BufferedEntry): string {
    return writtenSummary(entry, spokenLanguage(this.context.locale()));
  }

  ngOnInit(): void {
    void this.load();
  }

  protected readonly loading = signal(true);

  private async load(): Promise<void> {
    // The in-memory buffer is authoritative when review was reached by ending
    // a session. IndexedDB is the fallback for a reload or a resumed review.
    const live = this.orchestrator.buffered();
    if (live.length > 0) {
      this.entriesSignal.set(live);
    } else {
      const stored = await this.buffer.get(this.sessionId);
      this.entriesSignal.set(stored?.commands ?? []);
    }
    this.loading.set(false);

    this.narrativeText = this.sessions.narrative() ?? '';
    if (!this.narrativeText && !this.sessions.narrativeError()) {
      await this.regenerate();
    }

    if (!this.embedded()) void this.loadContext();
  }

  /**
   * The context that makes a finding judgeable, for the standalone page. Each
   * source is independent, so one failing must not blank the others.
   */
  private async loadContext(): Promise<void> {
    if (!this.patientId) return;

    if (!this.patients.currentPatient()) {
      this.patients.setCurrentPatient(this.patientId).subscribe({ error: () => undefined });
    }
    this.clinical.refresh(this.patientId);

    try {
      const treatments = await firstValueFrom(this.treatments.getPatientTreatments(this.patientId));
      this.treatmentsSignal.set(treatments
        .filter(treatment => treatment.status === 'ACTIVE' || treatment.status === 'PLANNED')
        .map(treatment => treatment.treatment?.name ?? 'Treatment'));
    } catch { /* leave empty */ }

    try {
      const invoices = await firstValueFrom(this.invoices.getPatientInvoices(this.patientId));
      this.outstandingSignal.set(invoices
        .filter(invoice => invoice.status !== 'PAID' && invoice.status !== 'CANCELLED')
        .reduce((sum, invoice) => sum + (invoice.balanceDue ?? invoice.total), 0));
    } catch { /* leave at zero */ }

    const now = Date.now();
    const next = this.schedule.appointments()
      .filter(appointment => appointment.patientId === this.patientId
        && new Date(appointment.dateTime).getTime() > now)
      .sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime())[0];
    this.nextAppointmentSignal.set(next ? formatDate(next.dateTime, 'datetime', this.translate.currentLang || 'fr') : null);
  }

  // ── Correcting a tooth ──────────────────────────────────────────────

  /** Only a set of findings has a tooth to correct. */
  canAmend(entry: BufferedEntry): boolean {
    return entry.intent === 'clinical.addFindings' && !!entityString(entry.entities, 'fdi');
  }

  /** The tooth this entry will be saved on: the corrected one, else the dictated one. */
  fdiOf(entry: BufferedEntry): string {
    return this.amendedSignal()[entry.auditId] ?? entityString(entry.entities, 'fdi') ?? '';
  }

  startEditing(auditId: string): void {
    this.toothInvalidSignal.set(false);
    this.editingSignal.set(auditId);
  }

  stopEditing(): void {
    this.toothInvalidSignal.set(false);
    this.editingSignal.set(null);
  }

  applyTooth(entry: BufferedEntry, raw: string): void {
    const fdi = raw.trim();
    // A number no tooth has is refused here, where it can be fixed, rather
    // than failing the whole commit on the server.
    if (!isValidFdi(fdi)) {
      this.toothInvalidSignal.set(true);
      return;
    }
    const dictated = entityString(entry.entities, 'fdi');
    this.amendedSignal.update(current => {
      const next = { ...current };
      if (fdi === dictated) delete next[entry.auditId];
      else next[entry.auditId] = fdi;
      return next;
    });
    this.stopEditing();
    this.followNarrative();
  }

  resetTooth(auditId: string): void {
    this.amendedSignal.update(current => {
      const next = { ...current };
      delete next[auditId];
      return next;
    });
    this.followNarrative();
  }

  /** The teeth changed at review, for the narrative — only for entries still included. */
  private correctedTeeth(): Record<string, string> {
    const amended = this.amendedSignal();
    const teeth: Record<string, string> = {};
    for (const entry of this.included()) {
      if (amended[entry.auditId]) teeth[entry.auditId] = amended[entry.auditId];
    }
    return teeth;
  }

  /** Until the dentist edits it, the narrative follows what will be saved. */
  private followNarrative(): void {
    if (this.narrativeEdited) return;
    // Debounced: toggling three entries in a row is one regeneration.
    if (this.regenerateTimer) clearTimeout(this.regenerateTimer);
    this.regenerateTimer = setTimeout(() => void this.regenerate(), 600);
  }

  /** A failure the dentist has no entry for: made by the server at Save, or never finished. */
  isUnseen(auditId: string): boolean {
    return !this.entriesSignal().some(entry => entry.auditId === auditId);
  }

  /** Leaves an outstanding command out of the examination; takes effect on the next Save. */
  dismissOutstanding(auditId: string): void {
    this.dismissedIds.add(auditId);
    this.replacementIds.delete(auditId);
    this.failuresSignal.update(failures => failures.filter(failure => failure.auditId !== auditId));
  }

  isIncluded(auditId: string): boolean {
    return !this.excludedSignal().has(auditId);
  }

  toggle(auditId: string): void {
    this.excludedSignal.update(excluded => {
      const next = new Set(excluded);
      if (next.has(auditId)) next.delete(auditId);
      else next.add(auditId);
      return next;
    });
    this.followNarrative();
  }

  async regenerate(): Promise<void> {
    this.regeneratingSignal.set(true);
    try {
      const included = this.included().map(entry => entry.auditId);
      // Nothing included: say so rather than summarising the whole session.
      if (included.length === 0) {
        this.narrativeText = '';
        return;
      }
      await this.sessions.generateNarrative(this.sessionId, included, this.correctedTeeth());
      const narrative = this.sessions.narrative();
      if (narrative) {
        this.narrativeText = narrative;
        this.narrativeEdited = false;
      }
    } finally {
      this.regeneratingSignal.set(false);
    }
  }

  async save(): Promise<void> {
    // The button is disabled while saving, but a fast second tap lands before
    // the view has caught up. Saving the same consultation twice at once is
    // what the server now refuses; not sending it is kinder.
    if (this.savingSignal()) return;
    this.savingSignal.set(true);
    this.failuresSignal.set([]);
    try {
      const amended = this.amendedSignal();
      const included = this.included();
      // An entry with a corrected tooth is not approved as dictated: the server
      // records the correction as its own command and runs that instead.
      const approved = [
        ...included.filter(entry => !amended[entry.auditId]).map(entry => entry.auditId),
        ...[...this.replacementIds].filter(id => !this.dismissedIds.has(id)),
      ];
      const amendments: CommitAmendmentDto[] = included
        .filter(entry => amended[entry.auditId])
        .map(entry => ({
          originalAuditId: entry.auditId,
          intent: entry.intent,
          entities: JSON.stringify({ ...entry.entities, fdi: amended[entry.auditId] }),
        }));
      const rejected = [
        ...this.entriesSignal()
          .filter(entry => this.excludedSignal().has(entry.auditId))
          .map(entry => entry.auditId),
        ...this.dismissedIds,
      ];

      const result = await this.sessions.commit(this.sessionId, approved, rejected, this.narrativeText, amendments);

      if (result.ok) {
        // A second Save that only had to confirm an earlier one recorded
        // nothing new; "Saved 0" would read as though it had lost something.
        this.toast.success(this.translate.instant(result.executed > 0
          ? 'VOICE.REVIEW_SAVED_N' : 'VOICE.REVIEW_SAVED', { count: result.executed }));
        if (result.notReviewed > 0) {
          // Dictated, but never on this list: it was not saved and the dentist
          // never saw it. Worth a word rather than a silent gap.
          this.toast.error(this.translate.instant('VOICE.REVIEW_NOT_REVIEWED', { count: result.notReviewed }), 12000);
        }
        if (this.patientId) {
          this.clinical.refresh(this.patientId);
        }
        if (this.embedded()) {
          this.finished.emit('saved');
        } else {
          await this.router.navigate(['/patients', this.patientId]);
        }
        return;
      }

      // Partial success. Stay open showing what is left, rather than moving
      // on and leaving the dentist to discover the gap.
      this.failuresSignal.set(result.failed);
      // A failed correction is a command the server made at Save; the next Save
      // has to name it to retry it.
      const known = new Set(this.entriesSignal().map(entry => entry.auditId));
      for (const failure of result.failed) {
        if (!known.has(failure.auditId)) this.replacementIds.add(failure.auditId);
      }
      this.toast.error(this.translate.instant('VOICE.REVIEW_PARTIAL', { count: result.failed.length }));
    } catch (error) {
      // 409: the server is already saving this consultation (or it changed
      // under us). Saying "check the connection" would send the dentist to
      // press Save a third time.
      const status = (error as { status?: number } | null)?.status;
      this.toast.error(this.translate.instant(status === 409
        ? 'VOICE.REVIEW_ALREADY_SAVING' : 'VOICE.REVIEW_NOT_SAVED'));
    } finally {
      this.savingSignal.set(false);
    }
  }

  async discardAll(): Promise<void> {
    const confirmed = await this.confirmDialog.confirm(
      this.translate.instant('VOICE.REVIEW_DISCARD_CONFIRM'),
      { danger: true, confirmLabel: this.translate.instant('VOICE.REVIEW_DISCARD_LABEL') },
    );
    if (!confirmed) return;

    if (this.sessions.session()?.id === this.sessionId) {
      await this.sessions.abandon();
    } else {
      await this.buffer.clear(this.sessionId);
      this.orchestrator.resetBuffer();
    }

    if (this.embedded()) {
      this.finished.emit('discarded');
    } else {
      await this.router.navigate(['/patients', this.patientId]);
    }
  }
}
