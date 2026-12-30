import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, isDevMode, output, signal, untracked, viewChild } from '@angular/core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { ConsultationApiService } from '../../../core/consultation/consultation-api.service';
import { buildTimeline, TimelineRow } from '../../../core/consultation/consultation-log';
import { ConsultationLogDto } from '../../../core/consultation/consultation.model';
import { spokenLanguage } from '../../../core/voice/voice-vocabulary';
import { ModalComponent } from '../../ui/modal.component';
import { ConsultationAudioPlayerComponent } from './consultation-audio-player.component';
import { ConsultationSuggestionComponent } from './consultation-suggestion.component';
import { environment } from '../../../../environments/environment';
import { AppDatePipe } from '../../pipes/app-date.pipe';
import { clinicDate } from '../../../core/utils/clinic-clock';
import { LoaderComponent } from '../../ui/loader.component';

/**
 * The consultation log: what was said and when, the commands the examination
 * understood and what became of them, and what the doctor validated — for
 * checking, afterwards, what the proposals were read from. Read-only.
 *
 * Times are the browser's own clock at the moment each sentence was transcribed
 * (the server holds them to the consultation's span), so a line is a few
 * seconds after it was spoken, not at its first word.
 */
@Component({
  selector: 'app-consultation-log',
  standalone: true,
  imports: [LoaderComponent, AppDatePipe, DatePipe, TranslateModule, ModalComponent, ConsultationAudioPlayerComponent, ConsultationSuggestionComponent],
  template: `
    <app-modal [open]="!!consultationId()" [title]="'CONSULTATION.LOG.TITLE' | translate" size="lg" (closed)="closed.emit()">
      @if (loading()) {
        <app-loader block label="CONSULTATION.LOG.LOADING" />
      } @else if (error()) {
        <p class="text-sm text-critical-700" role="alert">{{ 'CONSULTATION.LOG.ERROR' | translate }}</p>
      } @else if (log(); as l) {
        <p class="mb-3 text-sm text-ink-500">
          {{ l.startedAt | appDate:'datetime' }}
          · {{ 'CONSULTATION.LOG.INFORMED_AT' | translate }} {{ onClinicClock(l.patientInformedAt) | date: 'HH:mm:ss' }}
          @if (l.mode) { · {{ (l.mode === 'DEFERRED' ? 'CONSULTATION.MODE_LABEL_DEFERRED' : 'CONSULTATION.MODE_LABEL_LIVE') | translate }} }
        </p>
        <!-- The recording beside its transcript: each line can be heard where it was said. -->
        @if (l.audio) {
          <section class="mb-4 rounded-md border border-ink-200 p-3" data-log-audio>
            <h3 class="mb-2 text-sm font-bold text-ink-900">{{ 'CONSULTATION.LOG_AUDIO' | translate }}</h3>
            <app-consultation-audio-player #player [consultationId]="l.consultationId" [audio]="l.audio" />
          </section>
        }

        @if (!l.transcriptKept) {
          <p class="mb-3 rounded-md border border-ink-200 bg-ink-50 p-3 text-sm text-ink-700">{{ 'CONSULTATION.LOG.NOT_KEPT' | translate }}</p>
        }

        @if (l.retranscribed?.length) {
          <p class="mb-2 text-sm text-ink-500" data-log-from-recording>{{ 'CONSULTATION.LOG.FROM_RECORDING' | translate }}</p>
        }
        <ol class="space-y-1" aria-label="{{ 'CONSULTATION.LOG.TITLE' | translate }}">
          @for (row of timeline(); track $index) {
            @switch (row.kind) {
              @case ('milestone') {
                <li class="flex items-center gap-3 border-t border-ink-100 pt-2 text-xs font-semibold uppercase tracking-wide text-ink-500">
                  <time class="w-16 shrink-0 tabular-nums">{{ onClinicClock(row.at) | date: 'HH:mm:ss' }}</time>
                  <span>{{ 'CONSULTATION.LOG.MILESTONE.' + row.key | translate }}</span>
                </li>
              }
              @case ('line') {
                <li class="flex gap-3 text-sm">
                  @if (l.audio && row.at && inRecording(row.at)) {
                    <button type="button" class="w-16 shrink-0 text-start tabular-nums text-petrol-700 underline decoration-dotted"
                            (click)="playFrom(row.at)" data-log-seek
                            [attr.aria-label]="'CONSULTATION.LOG_PLAY_FROM' | translate: { time: (onClinicClock(row.at) | date: 'HH:mm:ss') }">
                      <time>{{ onClinicClock(row.at) | date: 'HH:mm:ss' }}</time>
                    </button>
                  } @else {
                    <time class="w-16 shrink-0 tabular-nums text-ink-500">{{ row.at ? (onClinicClock(row.at) | date: 'HH:mm:ss') : '—' }}</time>
                  }
                  <span class="text-ink-900">
                    @if (row.line.speaker) {
                      <span class="font-semibold" [class]="row.line.speaker === 'DOCTOR' ? 'text-petrol-700' : 'text-ink-600'" [attr.data-speaker]="row.line.speaker">{{ 'CONSULTATION.LOG.SPEAKER_' + row.line.speaker | translate }} :</span>
                    }
                    {{ row.line.text }}
                    @if (row.line.typed) {
                      <span class="ms-1 rounded bg-ink-100 px-1.5 text-xs text-ink-600">{{ 'CONSULTATION.LOG.TYPED' | translate }}</span>
                    }
                    @if (row.line.verdict === 'unsure') {
                      <!-- Not settled by the analysis: what it most likely meant, to be confirmed. -->
                      <span class="ms-1 block"><app-consultation-suggestion [sentence]="row.line.text" /></span>
                    } @else if (row.line.verdict && row.line.verdict !== 'heard') {
                      <span class="ms-1 rounded px-1.5 text-xs font-semibold" [class]="verdictClass(row.line.verdict)">{{ 'COCKPIT.VERDICT.' + verdictKey(row.line.verdict) | translate }}</span>
                    }
                  </span>
                </li>
              }
              @case ('command') {
                <li class="ms-16 rounded-md border border-ink-200 bg-ink-50 px-3 py-2 text-sm" [attr.data-outcome]="row.command.outcome">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-medium text-ink-900">{{ row.text }}</span>
                    <span class="rounded px-1.5 text-xs font-semibold" [class]="outcomeClass(row.command.outcome)">
                      {{ 'CONSULTATION.LOG.OUTCOME.' + row.command.outcome | translate }}
                    </span>
                    @if (row.decision !== 'undecided') {
                      <span class="rounded bg-ink-100 px-1.5 text-xs text-ink-700">{{ 'CONSULTATION.LOG.DECISION.' + row.decision | translate }}</span>
                    }
                  </div>
                  @if (row.command.transcript) {
                    <p class="mt-1 text-xs text-ink-500">« {{ row.command.transcript }} »</p>
                  }
                  @if (row.command.errorMessage) {
                    <p class="mt-1 text-xs text-critical-700">{{ row.command.errorMessage }}</p>
                  }
                </li>
              }
            }
          }
        </ol>

        @if (l.reviewed) {
          @if (counts(); as n) {
            <p class="mt-4 border-t border-ink-100 pt-3 text-xs text-ink-600" data-log-counts>
              {{ 'CONSULTATION.LOG.COUNTS' | translate: { sentences: n.sentences, acted: n.acted, proposed: n.proposed, unsure: n.unsure } }}
              @if (n.median !== null) { · {{ 'CONSULTATION.LOG.MEDIAN' | translate: { ms: n.median } }} }
            </p>
          }
          @if (devBuild && log()?.lines?.length) {
            <p class="mt-2"><button type="button" class="btn btn-secondary btn-sm" (click)="exportScenario()">{{ 'CONSULTATION.LOG.EXPORT_SCENARIO' | translate }}</button>
              <span class="ms-2 text-xs text-ink-500">{{ 'CONSULTATION.LOG.EXPORT_HINT' | translate }}</span></p>
          }
          <section class="mt-5 border-t border-ink-100 pt-4">
            <h3 class="mb-2 text-sm font-bold text-ink-900">{{ 'CONSULTATION.LOG.VALIDATED' | translate }}</h3>
            <dl class="space-y-1 text-sm">
              @if (l.reviewed.chiefComplaint) {
                <div><dt class="inline font-medium">{{ 'CONSULTATION.LOG.V_COMPLAINT' | translate }} : </dt><dd class="inline">{{ l.reviewed.chiefComplaint }}</dd></div>
              }
              @if (l.reviewed.allergies.length) {
                <div><dt class="inline font-medium">{{ 'CONSULTATION.LOG.V_ALLERGIES' | translate }} : </dt><dd class="inline">{{ names(l.reviewed.allergies, 'substance') }}</dd></div>
              }
              @if (l.reviewed.medicalHistory.length) {
                <div><dt class="inline font-medium">{{ 'CONSULTATION.LOG.V_HISTORY' | translate }} : </dt><dd class="inline">{{ names(l.reviewed.medicalHistory, 'label') }}</dd></div>
              }
              @if (l.reviewed.treatmentPlan.length) {
                <div><dt class="inline font-medium">{{ 'CONSULTATION.LOG.V_PLAN' | translate }} : </dt><dd class="inline">{{ names(l.reviewed.treatmentPlan, 'label') }}</dd></div>
              }
              @if (l.reviewed.nextAppointment) {
                <div><dt class="inline font-medium">{{ 'CONSULTATION.LOG.V_APPOINTMENT' | translate }} : </dt><dd class="inline">{{ l.reviewed.nextAppointment.dateTime | appDate:'datetime' }}</dd></div>
              }
              @if (l.report) {
                <div><dt class="font-medium">{{ 'CONSULTATION.LOG.V_REPORT' | translate }}</dt><dd class="mt-1 whitespace-pre-line text-ink-700">{{ l.report }}</dd></div>
              }
            </dl>
          </section>
        }
      }
    </app-modal>
  `,
})
export class ConsultationLogComponent {
  private api = inject(ConsultationApiService);
  private translate = inject(TranslateService);

  /** The consultation to show; null keeps the dialog closed. */
  readonly consultationId = input<string | null>(null);
  readonly closed = output<void>();

  readonly log = signal<ConsultationLogDto | null>(null);
  private readonly player = viewChild<ConsultationAudioPlayerComponent>('player');

  /**
   * Whether a line falls inside the recording. A consultation continued after its end keeps its
   * first recording only: what was said after it has a time but nothing to play.
   */
  inRecording(at: Date | string | number): boolean {
    const audio = this.log()?.audio;
    const started = audio?.startedAt ? Date.parse(audio.startedAt) : NaN;
    const ms = at instanceof Date ? at.getTime() : typeof at === 'number' ? at : Date.parse(at);
    if (!audio?.durationMs || Number.isNaN(started) || Number.isNaN(ms)) return true;
    return ms <= started + audio.durationMs + 5_000;
  }

  /** Plays the recording from where this line was said. */
  playFrom(at: Date | string | number): void {
    const ms = at instanceof Date ? at.getTime() : typeof at === 'number' ? at : Date.parse(at);
    if (!Number.isNaN(ms)) void this.player()?.playFrom(ms);
  }
  readonly loading = signal(false);
  readonly error = signal(false);

  readonly timeline = computed<TimelineRow[]>(() => {
    const l = this.log();
    if (!l) return [];
    return buildTimeline(l, spokenLanguage(l.locale ?? this.translate.currentLang ?? 'fr'),
      this.translate.instant('CONSULTATION.DOC.TOOTH'));
  });

  constructor() {
    effect(() => {
      const id = this.consultationId();
      untracked(() => void this.load(id));
    });
  }

  private async load(id: string | null): Promise<void> {
    this.log.set(null);
    this.error.set(false);
    if (!id) return;
    this.loading.set(true);
    try {
      const loaded = await firstValueFrom(this.api.log(id));
      // A slower answer for a consultation closed meanwhile must not show over the next one.
      if (this.consultationId() === id) this.log.set(loaded);
    } catch {
      if (this.consultationId() === id) this.error.set(true);
    } finally {
      if (this.consultationId() === id) this.loading.set(false);
    }
  }

  names<T extends object>(items: T[], key: keyof T): string {
    return items.map(item => String(item[key])).join(', ');
  }

  /** Development builds only: a bad session becomes a replay fixture. */
  readonly devBuild = isDevMode() && !environment.production;

  /** The consultation in numbers: what was said, what was acted on, read, left to confirm, and how fast. */
  readonly counts = computed(() => {
    const lines = this.log()?.lines ?? [];
    if (!lines.some(line => line.verdict)) return null;
    const latencies = lines.map(line => line.latencyMs).filter((ms): ms is number => typeof ms === 'number').sort((a, b) => a - b);
    return {
      sentences: lines.length,
      acted: lines.filter(line => line.verdict === 'acted').length,
      proposed: lines.filter(line => line.verdict === 'proposed').length,
      unsure: lines.filter(line => line.verdict === 'unsure').length,
      median: latencies.length ? latencies[Math.floor(latencies.length / 2)] : null,
    };
  });

  verdictKey(verdict: string): string {
    return verdict.replace('-', '_').toUpperCase();
  }

  /** Angular's own date pipe reads the computer's clock; this hands it the clinic's. */
  protected readonly onClinicClock = clinicDate;

  verdictClass(verdict: string): string {
    switch (verdict) {
      case 'acted': return 'bg-positive-100 text-positive-800';
      case 'proposed': return 'bg-petrol-100 text-petrol-900';
      case 'unsure': return 'bg-caution-100 text-caution-900';
      default: return 'bg-ink-100 text-ink-700';
    }
  }

  /** The lines and their times as a fixture file for the session replay (consultation-replay.testing.ts). */
  exportScenario(): void {
    const l = this.log();
    if (!l) return;
    const rows = l.lines.filter(line => line.text).map(line => {
      const time = line.at ? clinicDate(line.at).toTimeString().slice(0, 8) : '00:00:00';
      return `  { time: '${time}', text: ${JSON.stringify(line.text)} },`;
    });
    const body = [
      '// Exported from the consultation log. Replace every name, number and identity before committing.',
      "import { ReplayLine } from '../consultation-replay.testing';",
      '',
      `export const SESSION: ReplayLine[] = [`,
      ...rows,
      '];',
      '',
    ].join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([body], { type: 'text/plain' }));
    link.download = `session-${l.consultationId.slice(0, 8)}.testing.ts`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  outcomeClass(outcome: string): string {
    switch (outcome) {
      case 'EXECUTED': return 'bg-positive-100 text-positive-800';
      case 'FAILED': return 'bg-critical-100 text-critical-800';
      default: return 'bg-ink-100 text-ink-700';
    }
  }
}
