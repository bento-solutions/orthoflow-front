import { IconComponent } from '../../ui/icon.component';
import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { VoiceOrchestratorService, BufferedEntry, PendingConfirmation, pendingSummary, writtenSummary } from '../../../core/voice/voice-orchestrator.service';
import { VoiceSessionService } from '../../../core/voice/voice-session.service';
import { VoiceContextService } from '../../../core/voice/voice-context.service';
import { InputLanguageService } from '../../../core/voice/input-language.service';
import { INPUT_LANGUAGES } from '../../../core/voice/language-filter';
import { SpeechFeedbackService } from '../../../core/voice/speech-feedback.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { COMMAND_EXAMPLES, spokenFindingLabel, spokenLanguage, spokenQuestion } from '../../../core/voice/voice-vocabulary';
import { entityString, stagedFindingCodes, stagedFindingDetails } from '../../../core/voice/voice-intent.model';
import { stagedToothFindings } from '../../../core/voice/voice-chart-marks';
import { findingKind } from '../../../core/voice/clinical-lexicon';
import { isValidFdi } from '../../../core/voice/tooth-lexicon';
import { Dental3dChartComponent } from '../../../features/dental-3d/dental-3d-chart.component';
import { DentalChartComponent } from '../../../features/dental-chart/dental-chart.component';
import { SessionReviewComponent } from '../../../features/patients/session-review/session-review.component';
import { DentalChartState } from '../../../core/models/patient.model';
import { ToothFinding } from '../../../core/models/clinical-record.model';
import { PatientTreatment } from '../../../core/models/patient-treatment.model';
import { LoaderComponent } from '../../ui/loader.component';

/**
 * The status line both the panel and the dock show, as a translation key.
 * One function so the two can never disagree about what the microphone is
 * doing.
 */
export function sessionStatusKey(voice: VoiceOrchestratorService, awake: boolean): string {
  if (!voice.examinationMode()) return 'VOICE.STATUS_MIC_OFF';
  if (voice.state() === 'error') return 'VOICE.STATUS_ERROR';
  if (voice.microphoneSuspended()) return 'VOICE.STATUS_SUSPENDED';
  if (voice.pausedByVoice()) return 'VOICE.STATUS_PAUSED_VOICE';
  if (voice.paused()) return 'VOICE.STATUS_PAUSED';
  if (voice.confirmation()) return 'VOICE.STATUS_CONFIRM';
  if (voice.clarification()) return 'VOICE.STATUS_QUESTION';
  if (voice.userSpeaking()) return 'VOICE.STATUS_HEARING';
  if (voice.pendingTranscriptions() > 0 || voice.state() === 'processing') return 'VOICE.STATUS_TRANSCRIBING';
  return awake ? 'VOICE.STATUS_AWAKE' : 'VOICE.STATUS_LISTENING';
}

type Phase = 'consent' | 'idle' | 'interrupted' | 'live' | 'review' | 'saved' | 'consultation-review';
interface ToothGroup {
  fdi: string;
  entries: BufferedEntry[];
}

/**
 * Where a dictated examination is shown — all of it, inside the dossier.
 *
 * Voice used to scatter its results: a selected tooth switched the dossier
 * to its Clinical tab and the 3D viewer, and ending the session navigated to
 * a separate review page. For a dentist who cannot touch the screen that is
 * the worst possible behaviour — the view they were verifying against moved
 * without them. This panel keeps one stable workspace for the whole
 * consultation: the chart with what is staged drawn on it, the list of what
 * was dictated grouped by tooth, whatever the assistant is asking, and then
 * the review, in the same place.
 *
 * Mobile-first: one column, large targets, the chart first because it is
 * what a glance should confirm. The controls a dentist needs mid-examination
 * live in the dock pinned to the bottom of the screen.
 */
@Component({
  selector: 'app-voice-session-panel',
  standalone: true,
  imports: [LoaderComponent, IconComponent, CommonModule, FormsModule, TranslateModule, Dental3dChartComponent, DentalChartComponent, SessionReviewComponent],
  template: `
    <section class="vs" [attr.data-phase]="phase()">
      <header class="vs-head">
        <div class="vs-title">
          <span class="vs-dot" [class.live]="phase() === 'live' && !voice.paused()" aria-hidden="true"></span>
          <h2>{{ (phase() === 'review' ? 'VOICE.REVIEW_TITLE' : 'VOICE.PANEL_TITLE') | translate }}</h2>
          @if (elapsed(); as time) {
            <span class="vs-elapsed">{{ time }}</span>
          }
        </div>
        <div class="vs-head-actions">
          <button type="button" class="icon-btn" (click)="feedback.toggle()"
                  [attr.aria-label]="(feedback.enabled() ? 'VOICE.AUDIO_ON' : 'VOICE.AUDIO_OFF') | translate"
                  [attr.aria-pressed]="feedback.enabled()"
                  [title]="(feedback.enabled() ? 'VOICE.AUDIO_ON' : 'VOICE.AUDIO_OFF') | translate">
            <app-icon class="mi" [name]="feedback.enabled() ? 'volume_up' : 'volume_off'" size="1em" />
          </button>
          <button type="button" class="icon-btn" [class.active]="showHelp()" (click)="showHelp.set(!showHelp())"
                  [attr.aria-label]="'VOICE.HELP' | translate" [attr.aria-expanded]="showHelp()"
                  [title]="'VOICE.HELP' | translate">
            <app-icon class="mi" name="help_outline" size="1em" />
          </button>
        </div>
      </header>

      @if (showHelp()) {
        <div class="card vs-help">
          <p class="vs-help-title">{{ 'VOICE.HELP_TITLE' | translate }}</p>
          <ul class="vs-examples">
            @for (example of examples(); track example) {
              <li>“{{ example }}”</li>
            }
          </ul>
          <p class="vs-note"><app-icon class="mi" name="record_voice_over" size="1em" />{{ 'VOICE.HOW_WAKE' | translate }}</p>
          <p class="vs-note"><app-icon class="mi" name="bolt" size="1em" />{{ 'VOICE.HOW_DIRECT' | translate }}</p>
          @if (!voice.needsConsent() && phase() !== 'live') {
            <button type="button" class="link-btn" (click)="voice.revokeMicrophoneConsent()">{{ 'VOICE.REVOKE' | translate }}</button>
          }
        </div>
      }

      @switch (phase()) {
        @case ('consent') {
          <div class="card vs-intro">
            <app-icon class="mi vs-intro-icon" name="mic" size="1em" />
            <h3>{{ 'VOICE.CONSENT_TITLE' | translate }}</h3>
            <p>{{ 'VOICE.CONSENT_BODY' | translate }}</p>
            <p class="vs-note vs-notice"><app-icon class="mi" name="info" size="1em" />{{ 'VOICE.PATIENT_NOTICE' | translate }}</p>
            <ul class="vs-how">
              <li>{{ 'VOICE.HOW_WAKE' | translate }}</li>
              <li>{{ 'VOICE.HOW_DIRECT' | translate }}</li>
            </ul>
            <button type="button" class="btn-big primary" (click)="consent()" [disabled]="starting()">
              <app-icon class="mi" name="mic" size="1em" />
              {{ (starting() ? 'VOICE.STARTING' : 'VOICE.CONSENT_ACCEPT') | translate }}
            </button>
            <p class="vs-note">{{ 'VOICE.CONSENT_ONCE' | translate }}</p>
          </div>
        }

        @case ('idle') {
          <!-- The language, Start and the one thing to tell the patient. How to dictate is behind
               "What can I say?" in the header, for whoever wants it. -->
          <div class="card vs-intro" data-idle>
            <p class="vs-note vs-notice"><app-icon class="mi" name="info" size="1em" />{{ 'VOICE.PATIENT_NOTICE' | translate }}</p>
            <fieldset class="vs-lang">
              <legend>{{ 'VOICE.LANG_TITLE' | translate }}</legend>
              <div class="vs-lang-options" role="radiogroup" [attr.aria-label]="'VOICE.LANG_TITLE' | translate">
                @for (lang of inputLanguages; track lang) {
                  <button type="button" role="radio" [attr.aria-checked]="inputLanguage.language() === lang"
                    [class.on]="inputLanguage.language() === lang" (click)="inputLanguage.set(lang)">
                    {{ 'VOICE.LANG.' + lang | translate }}
                  </button>
                }
              </div>
              <p class="vs-lang-hint">
                {{ (inputLanguage.isPinned() ? 'VOICE.LANG_HINT_PINNED' : 'VOICE.LANG_HINT_DEFAULT') | translate }}
                @if (inputLanguage.isPinned()) {
                  <button type="button" class="link-btn" (click)="inputLanguage.set(null)">{{ 'VOICE.LANG_FOLLOW_APP' | translate }}</button>
                }
              </p>
            </fieldset>
            <button type="button" class="btn-big primary" (click)="begin.emit()" [disabled]="starting()">
              <app-icon class="mi" name="mic" size="1em" />
              {{ (starting() ? 'VOICE.STARTING' : 'VOICE.START') | translate }}
            </button>
            @if (voice.error(); as error) {
              <p class="vs-alert critical" role="alert">{{ error }}</p>
            }
          </div>
        }

        @case ('saved') {
          <div class="card vs-intro done">
            <app-icon class="mi vs-intro-icon" name="task_alt" size="1em" />
            <h3>{{ 'VOICE.SAVED_TITLE' | translate }}</h3>
            <p>{{ 'VOICE.SAVED_BODY' | translate }}</p>
            <button type="button" class="btn-big primary" (click)="begin.emit()" [disabled]="starting()">
              <app-icon class="mi" name="mic" size="1em" />
              {{ (starting() ? 'VOICE.STARTING' : 'VOICE.NEW_SESSION') | translate }}
            </button>
          </div>
          <ng-container *ngTemplateOutlet="chartCard" />
        }

        @case ('interrupted') {
          <div class="card vs-intro warn">
            <app-icon class="mi vs-intro-icon" name="mic_off" size="1em" />
            <h3>{{ 'VOICE.INTERRUPTED_TITLE' | translate }}</h3>
            <p>{{ 'VOICE.INTERRUPTED_BODY' | translate }}</p>
            @if (voice.error(); as error) {
              <p class="vs-alert critical" role="alert">{{ error }}</p>
            }
            <div class="vs-actions">
              <button type="button" class="btn-big primary" (click)="begin.emit()" [disabled]="starting()">
                <app-icon class="mi" name="mic" size="1em" />
                {{ (starting() ? 'VOICE.STARTING' : 'VOICE.RESUME') | translate }}
              </button>
              <button type="button" class="btn-big" (click)="endSession()" [disabled]="session.busy()">
                <app-icon class="mi" name="fact_check" size="1em" />
                {{ 'VOICE.END_AND_REVIEW' | translate }}
              </button>
            </div>
            <button type="button" class="link-btn danger" (click)="discardSession()">{{ 'VOICE.DISCARD' | translate }}</button>
          </div>
          <ng-container *ngTemplateOutlet="workspace" />
        }

        @case ('live') {
          @if (voice.microphoneSuspended()) {
            <button type="button" class="vs-alert action" (click)="voice.resumeMicrophone()">
              <app-icon class="mi" name="touch_app" size="1em" />
              {{ 'VOICE.MIC_SUSPENDED' | translate }}
            </button>
          }
          @if (voice.audioWarning() === 'no-voice') {
            <p class="vs-alert caution" role="status">
              <app-icon class="mi" name="volume_off" size="1em" />{{ 'VOICE.NO_VOICE_WARNING' | translate }}
            </p>
          }
          @if (voice.transcriptionIssue(); as issue) {
            <p class="vs-alert caution" role="status">
              <app-icon class="mi" name="cloud_off" size="1em" />{{ issue }}
            </p>
          }
          @if (voice.error(); as error) {
            <p class="vs-alert critical" role="alert">
              <app-icon class="mi" name="error" size="1em" />{{ error }}
            </p>
          }

          <!-- A question outranks everything else on screen. -->
          @if (voice.confirmation(); as pending) {
            <div class="card vs-prompt confirm" role="alert">
              <p class="vs-prompt-text">{{ pendingText(pending) }}</p>
              <div class="vs-actions">
                <button type="button" class="btn-big positive" (click)="voice.confirmPending()">
                  <app-icon class="mi" name="check" size="1em" />{{ 'VOICE.CONFIRM' | translate }}
                </button>
                <button type="button" class="btn-big" (click)="voice.rejectPending()">
                  <app-icon class="mi" name="close" size="1em" />{{ 'VOICE.REJECT' | translate }}
                </button>
              </div>
              <p class="vs-hint">{{ 'VOICE.STATUS_CONFIRM' | translate }}</p>
            </div>
          }
          @if (voice.clarification(); as question) {
            <div class="card vs-prompt question" role="alert">
              <p class="vs-prompt-text">{{ questionText(question.question) }}</p>
              @if (question.options.length) {
                <div class="vs-options">
                  @for (option of question.options; track option.value) {
                    <button type="button" class="vs-option" (click)="voice.answerClarificationOption(option.value)">
                      {{ optionText(option) }}
                    </button>
                  }
                </div>
              }
              <button type="button" class="link-btn" (click)="voice.dismissClarification()">{{ 'VOICE.NEVER_MIND' | translate }}</button>
            </div>
          }

          <div class="card vs-live" aria-live="polite">
            <div class="vs-live-top">
              <div class="vs-meter" aria-hidden="true">
                <span [style.transform]="'scaleX(' + (voice.paused() ? 0 : voice.inputLevel()) + ')'"></span>
              </div>
              <p class="vs-status">{{ statusKey() | translate }}</p>
            </div>
            @if (voice.transcript()) {
              <p class="vs-line"><span class="vs-label">{{ 'VOICE.HEARD' | translate }}</span>{{ voice.transcript() }}</p>
            }
            @if (recentOutcome(); as outcome) {
              <p class="vs-line outcome" [class.bad]="!outcome.ok">
                <span class="vs-label">{{ 'VOICE.UNDERSTOOD' | translate }}</span>{{ outcome.message }}
              </p>
            }
            @if (voice.ignoredUtterance(); as ignored) {
              <p class="vs-line ignored">{{ 'VOICE.IGNORED' | translate: { text: ignored } }}</p>
            }
            @if (voice.languageNoiseCount() > 0) {
              <p class="vs-line ignored">{{ 'VOICE.LANG_NOISE' | translate: { count: voice.languageNoiseCount(), language: ('VOICE.LANG.' + inputLanguage.language() | translate) } }}</p>
            }
            @if (voice.undoAvailable()) {
              <button type="button" class="vs-undo" (click)="voice.undoLast()">
                <app-icon class="mi" name="undo" size="1em" />{{ 'VOICE.UNDO' | translate }}
              </button>
            }
          </div>

          <ng-container *ngTemplateOutlet="workspace" />

          <!-- The identical pipeline, for a moment when speaking is not an option. -->
          <form class="vs-typed" (submit)="submitTyped($event)">
            <input type="text" [(ngModel)]="typed" name="typed" autocomplete="off" enterkeyhint="send"
                   [placeholder]="'VOICE.TYPE_PLACEHOLDER' | translate"
                   [attr.aria-label]="'VOICE.TYPE_PLACEHOLDER' | translate" />
            <button type="submit" class="icon-btn solid" [attr.aria-label]="'VOICE.SEND' | translate">
              <app-icon class="mi" name="send" size="1em" />
            </button>
          </form>
        }

        @case ('consultation-review') {
          <ng-container *ngTemplateOutlet="chartCard" />
          <!-- The same findings on the 2D schema: what is waiting to be validated is marked on both. -->
          @if (chart(); as state) {
            <div class="card vs-chart vs-chart-2d" data-review-2d>
              <div class="vs-card-head">
                <h3>{{ 'CONSULTATION.CHART_2D' | translate }}</h3>
                @if (stagedTeeth().length) {
                  <div class="vs-legend"><span><i class="swatch staged"></i>{{ 'VOICE.LEGEND_STAGED' | translate }}</span></div>
                }
              </div>
              <app-dental-chart
                [chartType]="state.chartType"
                [patientId]="state.patientId"
                [teeth]="state.teeth"
                [interactive]="false"
                [statusMenu]="false"
                [summary]="true"
                [patientTreatments]="treatments()"
                [findings]="findings()"
                [stagedTeeth]="stagedTeeth()"
                [highlightTeeth]="stagedTeeth()"
              />
            </div>
          }
        }

        @case ('review') {
          <div class="vs-grid">
            <ng-container *ngTemplateOutlet="chartCard" />
            <div class="card">
              <app-session-review [sessionId]="session.session()?.id ?? null" [patientId]="patientId()"
                                  [embedded]="true" (finished)="onReviewFinished($event)" />
            </div>
          </div>
        }
      }

      <ng-template #chartCard>
        <div class="card vs-chart">
          <div class="vs-card-head">
            <h3>{{ 'DENTAL_CHART.TITLE' | translate }}</h3>
            @if (stagedTeeth().length || focusFdi()) {
              <div class="vs-legend">
                <span><i class="swatch staged"></i>{{ 'VOICE.LEGEND_STAGED' | translate }}</span>
                <span><i class="swatch focus"></i>{{ 'VOICE.LEGEND_FOCUS' | translate }}</span>
              </div>
            }
          </div>
          @if (chart(); as state) {
            @defer (on immediate) {
              <app-dental-3d-chart
                [chart]="state"
                [findings]="findings()"
                [treatments]="treatments()"
                [staged]="phase() === 'saved' ? [] : stagedFindings()"
                [focusFdi]="phase() === 'saved' ? null : focusFdi()"
                [selected]="phase() === 'saved' ? null : focusFdi()"
                [sidePanel]="false"
                (selectedChange)="onToothPicked($event)"
              />
            } @placeholder {
              <app-loader block class="vs-chart-placeholder" />
            }
          }
          @if (phase() === 'live' || phase() === 'interrupted') {
            <p class="vs-hint">{{ 'VOICE.TAP_TOOTH_HINT' | translate }}</p>
          }
        </div>
      </ng-template>

      <ng-template #workspace>
        <div class="vs-grid">
          <ng-container *ngTemplateOutlet="chartCard" />

          <div class="card vs-staged">
            <div class="vs-card-head">
              <h3>{{ 'VOICE.STAGED_TITLE' | translate }}</h3>
              <span class="vs-count">{{ 'VOICE.ENTRIES' | translate: { count: voice.buffered().length } }}</span>
            </div>
            <p class="vs-hint">{{ 'VOICE.STAGED_HINT' | translate }}</p>

            @if (voice.buffered().length === 0) {
              <p class="vs-empty">{{ 'VOICE.STAGED_EMPTY' | translate }}</p>
            }

            <ul class="vs-teeth">
              @for (group of groups().teeth; track group.fdi) {
                <li class="vs-tooth" [class.focus]="group.fdi === focusFdi()">
                  <button type="button" class="vs-fdi" (click)="selectTooth(group.fdi)"
                          [attr.aria-label]="'VOICE.TOOTH' | translate: { fdi: group.fdi }"
                          [title]="'TOOTH_NAME.' + group.fdi | translate">
                    {{ group.fdi }}
                  </button>
                  <ul class="vs-entries">
                    @for (entry of group.entries; track entry.auditId) {
                      <li class="vs-entry">
                        <div class="vs-entry-body">
                          <div class="vs-chips">
                            @for (chip of chipsFor(entry); track $index) {
                              <span class="vs-chip" [attr.data-kind]="chip.kind" [class.suspected]="chip.suspected">{{ chip.label }}@if (chip.measure) { · {{ chip.measure }}}@if (chip.suspected) { · {{ 'TOOTH_DETAIL.CERTAINTY.SUSPECTED_BADGE' | translate }}}</span>
                            }
                          </div>
                          @if (entry.transcript) {
                            <p class="vs-heard">“{{ entry.transcript }}”</p>
                          }
                        </div>
                        <button type="button" class="icon-btn" (click)="remove(entry)"
                                [attr.aria-label]="('VOICE.REMOVE' | translate) + ' — ' + entryText(entry)">
                          <app-icon class="mi" name="close" size="1em" />
                        </button>
                      </li>
                    }
                  </ul>
                </li>
              }
            </ul>

            @if (groups().other.length) {
              <p class="vs-subtitle">{{ 'VOICE.STAGED_OTHER' | translate }}</p>
              <ul class="vs-entries">
                @for (entry of groups().other; track entry.auditId) {
                  <li class="vs-entry">
                    <div class="vs-entry-body">
                      <p class="vs-entry-text">{{ entryText(entry) }}</p>
                      @if (entry.transcript) {
                        <p class="vs-heard">“{{ entry.transcript }}”</p>
                      }
                    </div>
                    <button type="button" class="icon-btn" (click)="remove(entry)"
                            [attr.aria-label]="('VOICE.REMOVE' | translate) + ' — ' + entryText(entry)">
                      <app-icon class="mi" name="close" size="1em" />
                    </button>
                  </li>
                }
              </ul>
            }
          </div>
        </div>
      </ng-template>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .vs { display: flex; flex-direction: column; gap: .75rem; }

    .card {
      background: var(--surface); border: 1px solid rgb(var(--ink-200)); border-radius: var(--radius-lg);
      padding: .875rem 1rem; min-width: 0;
    }

    .vs-head { display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
    .vs-title { display: flex; align-items: center; gap: .5rem; min-width: 0; }
    .vs-title h2 { margin: 0; font-size: var(--text-lg); font-weight: 700; color: rgb(var(--ink-900)); }
    .vs-elapsed {
      font-variant-numeric: tabular-nums; font-size: var(--text-sm); font-weight: 600;
      color: rgb(var(--ink-600)); background: rgb(var(--ink-100)); border-radius: var(--radius-full); padding: .125rem .5rem;
    }
    .vs-dot { width: .625rem; height: .625rem; border-radius: 50%; background: rgb(var(--ink-300)); flex-shrink: 0; }
    .vs-dot.live { background: rgb(var(--critical-600)); animation: vs-pulse 1.6s ease-in-out infinite; }
    .vs-head-actions { display: flex; gap: .25rem; }

    .icon-btn {
      display: inline-flex; align-items: center; justify-content: center;
      width: 2.75rem; height: 2.75rem; border-radius: var(--radius-lg); border: none; background: transparent;
      color: rgb(var(--ink-600)); cursor: pointer; flex-shrink: 0;
    }
    .icon-btn:hover, .icon-btn.active { background: rgb(var(--ink-100)); color: rgb(var(--ink-900)); }
    .icon-btn.solid { background: rgb(var(--petrol-600)); color: rgb(var(--on-inverse)); }
    .icon-btn.solid:hover { background: rgb(var(--petrol-700)); }
    .icon-btn:focus-visible, .btn-big:focus-visible, .vs-option:focus-visible, .vs-fdi:focus-visible {
      outline: 2px solid var(--focus-ring); outline-offset: 2px;
    }

    .link-btn {
      background: none; border: none; padding: .5rem 0; cursor: pointer;
      color: rgb(var(--ink-600)); font-size: var(--text-sm); text-decoration: underline; align-self: flex-start;
    }
    .link-btn.danger { color: rgb(var(--critical-700)); }

    .btn-big {
      display: inline-flex; align-items: center; justify-content: center; gap: .5rem;
      min-height: 3rem; padding: .625rem 1.125rem; border-radius: var(--radius-lg); font-size: var(--text-base); font-weight: 600;
      border: 1px solid rgb(var(--ink-300)); background: var(--surface); color: rgb(var(--ink-800)); cursor: pointer;
    }
    .btn-big:disabled { opacity: .6; cursor: default; }
    .btn-big.primary { background: rgb(var(--petrol-600)); border-color: transparent; color: rgb(var(--on-inverse)); }
    .btn-big.primary:hover:not(:disabled) { background: rgb(var(--petrol-700)); }
    .btn-big.positive { background: rgb(var(--positive-600)); border-color: transparent; color: rgb(var(--on-inverse)); }
    .btn-big app-icon.mi { font-size: var(--text-lg); }

    .vs-intro { display: flex; flex-direction: column; align-items: flex-start; gap: .625rem; }
    .vs-intro h3 { margin: 0; font-size: var(--text-md); }
    .vs-intro p { margin: 0; color: rgb(var(--ink-700)); line-height: 1.5; font-size: var(--text-base); }
    .vs-intro-icon {
      font-size: var(--text-2xl); color: rgb(var(--petrol-700)); background: rgb(var(--petrol-50));
      border-radius: var(--radius-lg); padding: .5rem;
    }
    .vs-intro.warn .vs-intro-icon { color: rgb(var(--caution-700)); background: rgb(var(--caution-50)); }
    .vs-intro.done .vs-intro-icon { color: rgb(var(--positive-700)); background: rgb(var(--positive-50)); }
    .vs-how { margin: 0; padding-inline-start: 1.125rem; color: rgb(var(--ink-600)); font-size: var(--text-sm); line-height: 1.55; }
    .vs-actions { display: flex; flex-wrap: wrap; gap: .5rem; width: 100%; }
    .vs-actions .btn-big { flex: 1 1 12rem; }

    .vs-alert {
      display: flex; align-items: flex-start; gap: .5rem; margin: 0; padding: .75rem .875rem;
      border-radius: var(--radius-lg); font-size: var(--text-base); line-height: 1.45; text-align: start; width: 100%;
    }
    .vs-alert app-icon.mi { font-size: var(--text-lg); flex-shrink: 0; }
    .vs-alert.caution { background: rgb(var(--caution-50)); border: 1px solid rgb(var(--caution-200)); color: rgb(var(--caution-800)); }
    .vs-alert.critical { background: rgb(var(--critical-50)); border: 1px solid rgb(var(--critical-200)); color: rgb(var(--critical-700)); }
    .vs-alert.action {
      background: rgb(var(--petrol-600)); color: rgb(var(--on-inverse)); border: none; cursor: pointer;
      font-weight: 600; min-height: 3rem; align-items: center;
    }

    .vs-prompt { display: flex; flex-direction: column; gap: .625rem; }
    .vs-prompt.confirm { border-color: rgb(var(--caution-300)); background: rgb(var(--caution-50)); }
    .vs-prompt.question { border-color: rgb(var(--petrol-300)); background: rgb(var(--petrol-50)); }
    .vs-prompt-text { margin: 0; font-size: var(--text-md); font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
    .vs-options { display: flex; flex-wrap: wrap; gap: .5rem; }
    .vs-option {
      min-height: 2.75rem; padding: .5rem .875rem; border-radius: var(--radius-full); cursor: pointer;
      border: 1px solid rgb(var(--petrol-300)); background: var(--surface); color: rgb(var(--petrol-800)); font-weight: 600;
    }

    .vs-live { display: flex; flex-direction: column; gap: .375rem; }
    .vs-live-top { display: flex; align-items: center; gap: .75rem; }
    .vs-meter {
      width: 4.5rem; height: .5rem; border-radius: var(--radius-full); background: rgb(var(--ink-100));
      overflow: hidden; flex-shrink: 0;
    }
    .vs-meter span {
      display: block; height: 100%; background: rgb(var(--positive-500));
      transform-origin: left center; transition: transform 80ms linear;
    }
    :host-context([dir='rtl']) .vs-meter span { transform-origin: right center; }
    .vs-status { margin: 0; font-weight: 600; color: rgb(var(--ink-800)); font-size: var(--text-base); }
    .vs-line { margin: 0; font-size: var(--text-base); line-height: 1.45; color: rgb(var(--ink-800)); overflow-wrap: anywhere; }
    .vs-line.outcome { color: rgb(var(--positive-700)); font-weight: 600; }
    .vs-line.outcome.bad { color: rgb(var(--caution-800)); }
    .vs-lang { border: 0; margin: .75rem 0 0; padding: 0; }
    .vs-lang legend { padding: 0; margin-bottom: .375rem; font-size: var(--text-sm); font-weight: 700; color: var(--text); }
    .vs-lang-options { display: inline-flex; border: 1px solid var(--border-strong); border-radius: var(--radius-md); overflow: hidden; }
    .vs-lang-options button { padding: .4375rem .875rem; font: inherit; font-size: var(--text-base); border: 0; background: var(--surface); color: var(--text); cursor: pointer; }
    .vs-lang-options button + button { border-inline-start: 1px solid var(--border-strong); }
    .vs-lang-options button.on { background: var(--action); color: var(--text-inverse); font-weight: 700; }
    .vs-lang-options button:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
    .vs-lang-hint { margin: .375rem 0 0; font-size: var(--text-xs); color: var(--text-muted); }
    .vs-line.ignored { color: rgb(var(--ink-500)); font-size: var(--text-sm); font-style: italic; }
    .vs-label {
      display: inline-block; margin-inline-end: .375rem; font-size: var(--text-xs); font-weight: 700;
      text-transform: uppercase; letter-spacing: .05em; color: rgb(var(--ink-500));
    }
    .vs-undo {
      display: inline-flex; align-items: center; gap: .375rem; align-self: flex-start; min-height: 2.5rem;
      padding: .375rem .75rem; border-radius: var(--radius-lg); border: 1px dashed rgb(var(--ink-300));
      background: rgb(var(--ink-50)); color: rgb(var(--ink-700)); font-weight: 600; cursor: pointer;
    }
    .vs-undo app-icon.mi { font-size: var(--text-lg); }

    .vs-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: .75rem; }
    @media (min-width: 1024px) {
      .vs-grid { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); align-items: start; }
    }

    .vs-card-head { display: flex; align-items: center; justify-content: space-between; gap: .5rem; flex-wrap: wrap; margin-bottom: .25rem; }
    .vs-card-head h3 { margin: 0; font-size: var(--text-base); font-weight: 700; }
    .vs-count { font-size: var(--text-xs); font-weight: 700; color: rgb(var(--ink-600)); background: rgb(var(--ink-100)); border-radius: var(--radius-full); padding: .125rem .5rem; }
    .vs-legend { display: flex; flex-wrap: wrap; gap: .375rem .75rem; font-size: var(--text-xs); color: rgb(var(--ink-600)); }
    .vs-legend span { display: inline-flex; align-items: center; gap: .25rem; }
    .swatch { display: inline-block; width: .75rem; height: .75rem; border-radius: 3px; border: 2px solid; }
    .swatch.staged { border-color: var(--voice-staged); }
    .swatch.focus { border-color: var(--voice-focus); box-shadow: var(--shadow-md); }
    .vs-hint { margin: .25rem 0 0; font-size: var(--text-sm); color: rgb(var(--ink-500)); line-height: 1.4; }
    .vs-chart-placeholder { height: clamp(22rem, 58vh, 40rem); border-radius: var(--radius-lg); background: var(--surface-hover); }
    .vs-empty { margin: .5rem 0 0; font-size: var(--text-base); color: rgb(var(--ink-600)); }
    .vs-subtitle { margin: .75rem 0 .25rem; font-size: var(--text-xs); font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: rgb(var(--ink-500)); }

    .vs-teeth, .vs-entries { list-style: none; margin: 0; padding: 0; }
    .vs-tooth {
      display: flex; gap: .625rem; align-items: flex-start; padding: .625rem 0;
      border-bottom: 1px solid rgb(var(--ink-100));
    }
    .vs-tooth:last-child { border-bottom: none; }
    .vs-fdi {
      min-width: 2.75rem; height: 2.75rem; border-radius: var(--radius-lg); border: 2px solid var(--voice-staged);
      background: var(--surface)eb; color: rgb(var(--ink-900)); font-weight: 800; font-size: var(--text-md); cursor: pointer;
      font-variant-numeric: tabular-nums; flex-shrink: 0;
    }
    .vs-tooth.focus .vs-fdi { border-color: var(--voice-focus); background: rgb(var(--petrol-50)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--voice-focus) calc(.18 * 100%), transparent); }
    .vs-entries { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: .25rem; }
    .vs-entry { display: flex; align-items: flex-start; gap: .25rem; }
    .vs-entry-body { flex: 1; min-width: 0; padding-top: .25rem; }
    .vs-entry-text { margin: 0; font-size: var(--text-base); font-weight: 600; overflow-wrap: anywhere; }
    .vs-chips { display: flex; flex-wrap: wrap; gap: .25rem; }
    .vs-chip {
      font-size: var(--text-sm); font-weight: 600; padding: .1875rem .5rem; border-radius: var(--radius-sm);
      background: rgb(var(--ink-100)); color: rgb(var(--ink-800));
    }
    .vs-chip[data-kind='CONDITION'] { background: rgb(var(--critical-50)); color: rgb(var(--critical-700)); }
    .vs-chip[data-kind='TREATMENT_REQUIRED'] { background: rgb(var(--caution-50)); color: rgb(var(--caution-800)); }
    .vs-chip[data-kind='EXISTING'] { background: rgb(var(--petrol-50)); color: rgb(var(--petrol-800)); }
    /* Said with a doubt: not a fact yet, so it does not look like one. */
    .vs-chip.suspected { background: transparent; color: rgb(var(--ink-700)); outline: 1.5px dashed currentColor; outline-offset: -1.5px; }
    .vs-heard { margin: .125rem 0 0; font-size: var(--text-xs); color: rgb(var(--ink-500)); font-style: italic; overflow-wrap: anywhere; }

    .vs-help { display: flex; flex-direction: column; gap: .375rem; }
    .vs-help-title { margin: 0; font-weight: 700; font-size: var(--text-sm); color: rgb(var(--ink-700)); }
    .vs-examples { margin: 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: .375rem; }
    .vs-examples li {
      font-size: var(--text-sm); background: rgb(var(--ink-50)); border: 1px solid rgb(var(--ink-200));
      border-radius: var(--radius-md); padding: .25rem .5rem; color: rgb(var(--ink-800));
    }
    .vs-note { display: flex; gap: .375rem; margin: 0; font-size: var(--text-sm); color: rgb(var(--ink-600)); line-height: 1.45; }
    .vs-note app-icon.mi { font-size: var(--text-md); color: rgb(var(--petrol-700)); flex-shrink: 0; }
    .vs-notice { font-weight: 500; color: rgb(var(--ink-700)); }

    .vs-typed { display: flex; gap: .5rem; }
    .vs-typed input {
      flex: 1; min-width: 0; min-height: 2.75rem; border: 1px solid rgb(var(--ink-300)); border-radius: var(--radius-lg);
      padding: .5rem .75rem; font: inherit; font-size: var(--text-md); color: rgb(var(--ink-900)); background: var(--surface);
    }
    .vs-typed input:focus { outline: 2px solid rgb(var(--petrol-300)); outline-offset: -1px; border-color: rgb(var(--petrol-400)); }

    @keyframes vs-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
    @media (prefers-reduced-motion: reduce) {
      .vs-dot.live { animation: none; }
      .vs-meter span { transition: none; }
    }
  `],
})
export class VoiceSessionPanelComponent {
  voice = inject(VoiceOrchestratorService);
  session = inject(VoiceSessionService);
  feedback = inject(SpeechFeedbackService);
  private context = inject(VoiceContextService);
  inputLanguage = inject(InputLanguageService);
  inputLanguages = INPUT_LANGUAGES;
  private confirmDialog = inject(ConfirmDialogService);

  chart = input<DentalChartState | null>(null);
  findings = input<ToothFinding[]>([]);
  treatments = input<PatientTreatment[]>([]);
  patientId = input('');
  /** The dossier is opening the microphone and creating the session. */
  starting = input(false);
  /**
   * A recorded consultation owns this session. Its review is the consultation
   * panel's, beside this one, so this panel keeps showing the chart instead of
   * opening the dictated-examination review a second time.
   */
  consultation = input(false);

  /**
   * Start or resume dictation. Emitted synchronously from the tap, so the
   * dossier can open the microphone inside the user gesture iOS requires.
   */
  begin = output<void>();
  /** The reviewed consultation reached the record. */
  saved = output<void>();

  showHelp = signal(false);
  typed = '';

  private translate = inject(TranslateService);
  private now = signal(Date.now());

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  private language = computed(() => spokenLanguage(this.context.locale()));

  phase = computed<Phase>(() => {
    if (this.session.reviewing()) return this.consultation() ? 'consultation-review' : 'review';
    if (this.session.isActive()) return this.voice.examinationMode() ? 'live' : 'interrupted';
    if (this.session.session()?.status === 'COMPLETED') return 'saved';
    return this.voice.needsConsent() ? 'consent' : 'idle';
  });

  elapsed = computed(() => {
    const started = this.session.startedAt();
    if (!started || !this.session.isActive()) return null;
    const seconds = Math.max(0, Math.floor((this.now() - started) / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  });

  private awake = computed(() => (this.voice.awakeUntil() ?? 0) > this.now());
  statusKey = computed(() => sessionStatusKey(this.voice, this.awake()));

  /** An outcome stays on screen long enough to read after glancing up. */
  recentOutcome = computed(() => {
    const outcome = this.voice.outcome();
    return outcome && this.now() - outcome.at < 12_000 ? outcome : null;
  });

  focusFdi = computed(() => this.voice.highlightedFdi() ?? this.context.selectedFdi());

  stagedTeeth = computed(() => [...new Set(this.voice.buffered()
    .map(entry => entityString(entry.entities, 'fdi'))
    .filter((fdi): fdi is string => !!fdi))]);

  stagedFindings = computed(() => stagedToothFindings(this.voice.buffered()));

  /** Newest tooth first — the one just dictated is the one to check. */
  groups = computed(() => {
    const teeth = new Map<string, ToothGroup>();
    const other: BufferedEntry[] = [];
    for (const entry of [...this.voice.buffered()].reverse()) {
      const fdi = entityString(entry.entities, 'fdi');
      if (!fdi || entry.intent !== 'clinical.addFindings') {
        other.push(entry);
        continue;
      }
      const group = teeth.get(fdi) ?? { fdi, entries: [] };
      group.entries.push(entry);
      teeth.set(fdi, group);
    }
    return { teeth: [...teeth.values()], other };
  });

  examples = computed(() => COMMAND_EXAMPLES.map(example => this.language() === 'fr' ? example.fr : example.en));

  /** A dictated line, a held command and a question, each in the doctor's language. */
  entryText(entry: BufferedEntry): string {
    return writtenSummary(entry, this.language());
  }

  pendingText(pending: PendingConfirmation): string {
    return pendingSummary(pending, this.language());
  }

  questionText(question: string): string {
    return spokenQuestion(question, this.language()).text;
  }

  /** A tooth offered as an answer is named in the interface's language. */
  optionText(option: { value: string; label: string }): string {
    return isValidFdi(option.value) ? `${option.value} — ${this.translate.instant('TOOTH_NAME.' + option.value)}` : option.label;
  }

  chipsFor(entry: BufferedEntry): Array<{ label: string; kind: string; suspected: boolean; measure: string }> {
    const codes = stagedFindingCodes(entry.entities);
    if (codes.length === 0) return [{ label: this.entryText(entry), kind: '', suspected: false, measure: '' }];
    const said = stagedFindingDetails(entry.entities);
    return codes.map(code => {
      const label = spokenFindingLabel(code, this.language());
      const detail = said.get(code);
      return {
        label: label.charAt(0).toUpperCase() + label.slice(1),
        kind: findingKind(code) ?? '',
        suspected: detail?.suspected ?? false,
        measure: detail?.measure ?? '',
      };
    });
  }

  consent(): void {
    this.voice.grantMicrophoneConsent();
    this.begin.emit();
  }

  async endSession(): Promise<void> {
    await this.session.end();
  }

  async discardSession(): Promise<void> {
    const confirmed = await this.confirmDialog.confirm(
      'Discard this session? Nothing dictated will be saved.',
      { danger: true, confirmLabel: 'Discard' },
    );
    if (confirmed) await this.session.abandon();
  }

  remove(entry: BufferedEntry): void {
    void this.voice.discardBuffered(entry.auditId);
  }

  /** A tap tells the assistant what "that tooth" means. */
  onToothPicked(fdi: string | null): void {
    this.selectTooth(fdi);
  }

  selectTooth(fdi: string | null): void {
    this.voice.clearHighlight();
    this.context.selectTooth(fdi);
  }

  submitTyped(event: Event): void {
    event.preventDefault();
    const text = this.typed.trim();
    if (!text) return;
    this.typed = '';
    // Typed input is deliberate: no wake word.
    void this.voice.handleTranscript(text, 1, null, false);
  }

  onReviewFinished(result: 'saved' | 'discarded'): void {
    if (result === 'saved') this.saved.emit();
  }
}
