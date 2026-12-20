import { Injectable, Injector, computed, effect, inject, signal, untracked } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, timeout } from 'rxjs';
import { ConsultationApiService } from './consultation-api.service';
import {
  AppointmentChoice,
  emptyReview,
  fromStoredReview,
  mergeDraft,
  pendingCount,
  PatientRecord,
  ReviewState,
  toCommitRequest,
  toStoredReview,
  validateAll,
} from './consultation-draft';
import {
  buildAssistantSheetHtml,
  buildDocumentRequest,
  buildReportHtml,
  ConsultationDocumentKind,
  DocumentInput,
  printHtml,
  printPdf,
} from './consultation-documents';
import { isBeginExaminationCommand, isBeginExaminationPhrase } from './consultation-phrases';
import { chartLine } from './consultation-chart';
import {
  ChartMentionDto, CommitConsultationDto, ConsultationDto, ConsultationConfigDto, ConsultationLinePayload, ConsultationMode,
  InsuranceFormIssuedDto,
} from './consultation.model';
import { ConsultationRecorderService, ConsultationRecording } from './consultation-recorder.service';
import { canChart, suggestFromSentence, suggestionGrammarText } from './consultation-suggestion';
import { InputLanguageService } from '../voice/input-language.service';
import { InputLanguage } from '../voice/language-filter';
import { HeardMeta, ReplayUnresolved } from '../voice/voice-orchestrator.service';
import { VoiceApiService } from '../voice/voice-api.service';
import { RealtimeTranscriptionService } from '../voice/realtime-transcription.service';
import { VoiceOrchestratorService } from '../voice/voice-orchestrator.service';
import { VoiceSessionService } from '../voice/voice-session.service';
import { VoiceContextService } from '../voice/voice-context.service';
import { SpeechFeedbackService } from '../voice/speech-feedback.service';
import { EarconService } from '../voice/earcon.service';
import { VoiceFeedbackService } from '../voice/voice-feedback.service';
import { UtteranceEvent, UtteranceVerdict } from '../voice/voice-intent.model';
import { ConsultationFocusService } from './consultation-focus.service';
import { StockService } from '../services/stock.service';
import { Treatment } from '../models/stock.model';
import { applyCorrections, normalizeKeyText, ReviewItem, reviewKey } from './consultation-draft';
import { IntakeSink } from '../voice/voice-orchestrator.service';
import { Spoken } from '../voice/voice-vocabulary';
import { ReviewChange, actionFromChanges, actionFromUtterance, describeChanges, diffReview } from './consultation-events';
import { isStopPhrase } from '../voice/voice-wake';
import { spokenLanguage, synthesisLocale } from '../voice/voice-vocabulary';
import { PatientService } from '../services/patient.service';
import { ClinicalRecordService } from '../services/clinical-record.service';
import { ScheduleService } from '../services/schedule.service';
import { CabinetService } from '../services/cabinet.service';
import { AuthService } from '../services/auth.service';
import { LanguageService } from '../services/language.service';
import { ToastService } from '../services/toast.service';
import { ReadingForCheck, checkReplay } from './replay-check';
import {
  RecordingReading, checkNumbers, conversationText, linesToReplay, lostSentences, readingOf, toRecordingReading,
} from './recording-reading';
import { Patient } from '../models/patient.model';

/**
 * A recorded consultation, from the first word to the printed paper.
 *
 * ── The phases, and what is always on ───────────────────────────────────
 *
 * **From the first second, the microphone is both things at once**: it keeps
 * everything said (the doctor's questions, the patient's answers — read every
 * few seconds, so the side panel fills in who the patient is, allergies,
 * history, what they take) *and* it is listening for chart commands, exactly as
 * in a dictated examination: "dent 16, carie", "la 13 et 14 amalgame", or
 * anything after "Calypso", staged and read back. There is no spoken step the
 * doctor must remember before the chart starts to listen. An earlier version
 * had one — commands were ignored until "Calypso, consultation" — and a doctor
 * who believed the consultation was running while their commands went nowhere
 * lost findings without a sound.
 *
 * **Intake → examination** is therefore only a label that says whether a chart
 * command has been given yet: the first staged command moves it (silently), and
 * "Calypso, consultation" still does so on request. It changes nothing about
 * what is heard.
 *
 * **Review.** The doctor ends it ("fin de la consultation"). The microphone
 * stops and everything the system caught is put in front of them: each item is
 * validated, corrected or removed. Nothing reaches the patient's record until
 * they save, and the save is blocked while anything is still undecided.
 *
 * ── What this service does not do ───────────────────────────────────────
 *
 * It does not capture audio, transcribe, or stage chart findings — that is the
 * voice pipeline, reused unchanged. It taps every transcribed utterance
 * ({@link VoiceOrchestratorService.setTranscriptListener}) and owns the part
 * that is new: the conversation, what is read from it, and the review.
 */

export type ConsultationPhase = 'intake' | 'examination' | 'review' | 'saved';

export interface TranscriptLine {
  id: number;
  text: string;
  /** When it was heard (ms since the epoch); 0 for a line restored from a consultation that was never timed. */
  at: number;
  /** Typed in, not heard. */
  typed: boolean;
  /** The phase it was said in: it decides whether the log shows it as the intake or the examination. */
  phase: 'INTAKE' | 'EXAMINATION';
  /** What became of it — acted on, proposed, kept, not understood — once the pipeline has said. */
  verdict?: UtteranceVerdict | null;
  /** The result in the doctor's words: "Dent 16 : carie occlusale.", "Allergie : ananas". */
  summary?: string | null;
  /** ms from the end of speech to the verdict, when known. */
  latencyMs?: number | null;
  /** ms the recogniser took. */
  sttMs?: number | null;
  /** The same clip read by a second recogniser: compared at the end, in this tab only. */
  secondText?: string | null;
}

/** What a finished consultation keeps for printing and for the saved screen. */
export interface SavedConsultation {
  record: CommitConsultationDto;
  patient: Patient;
  chartLines: string[];
  date: Date;
  appointmentText: string | null;
  /** The saved consultation, for the documents written after it (an ordonnance). */
  consultationId: string;
  /** The insurer forms the save sent to the front desk, and why none were made if it failed to. */
  insuranceForms: InsuranceFormIssuedDto[];
  insuranceFormError: string | null;
  /** The draft invoice made for the acts done today, and how many payments became receipts. */
  invoiceId: string | null;
  invoiceNumber: string | null;
  receipts: number;
}

/**
 * Where the end-of-consultation analysis is (the deferred mode): the last sentences being
 * transcribed, every sentence through the commands (`done` of `total`), the model reading the
 * whole conversation, the report.
 */
export interface ConsultationAnalysis {
  step: 'finishing' | 'recording' | 'commands' | 'reading' | 'report';
  done: number;
  total: number;
}

/**
 * How long the finished recording may take to be read: the server gives up before this, and answers.
 * Past it the live lines are analysed instead.
 */
const RETRANSCRIBE_TIMEOUT_MS = 75_000;

/** What became of the consultation's recording. */
export type ConsultationAudioState = 'off' | 'recording' | 'uploading' | 'kept' | 'failed';

/**
 * While a deferred consultation records, the conversation is kept on the server this long after
 * the last sentence (and never later than {@link LINE_SAVE_MAX_WAIT_MS} after the first one not
 * kept yet), so a crashed tab loses at most a few sentences although nothing is read yet.
 */
export const LINE_SAVE_DEBOUNCE_MS = 4_000;
export const LINE_SAVE_MAX_WAIT_MS = 15_000;

/**
 * Wait this long after the doctor's last change before keeping the review on the
 * server — long enough to batch a run of ticks, short enough that a reload right
 * after loses at most a click or two.
 */
export const REVIEW_SAVE_DEBOUNCE_MS = 1_500;

/** Wait this long after the last utterance before reading the conversation again. */
export const EXTRACT_DEBOUNCE_MS = 4_000;
/** ...and never read more often than this, whatever is said: a model call costs money. */
export const EXTRACT_MIN_INTERVAL_MS = 9_000;
/** The longest wait between readings, however long the conversation or however many have failed. */
export const EXTRACT_MAX_INTERVAL_MS = 60_000;
/**
 * Each reading sends the *whole* conversation, so a long one costs more every
 * time. On a plan with a tokens-per-minute ceiling (8 000 on a free Groq key) a
 * twenty-minute consultation read every nine seconds would never get an answer.
 * The wait grows with the conversation instead: this much more per thousand
 * characters said.
 */
export const EXTRACT_MS_PER_1000_CHARS = 1_500;

/**
 * With tail reading on: a reading of the conversation's end shortly after the
 * last sentence, at most a few seconds after the first one nobody has read yet
 * (even while people keep talking), never more often than every 2.5 s; and a
 * full reading every 75 s and at the end, which may correct the tail's.
 */
export const TAIL_DEBOUNCE_MS = 900;
export const TAIL_MAX_WAIT_MS = 4_000;
export const TAIL_MIN_GAP_MS = 2_500;
export const FULL_EVERY_MS = 75_000;
/** Tail reading off: the full reading still starts at most this long after the first unread sentence. */
export const FULL_MAX_WAIT_MS = 12_000;

/**
 * How long to leave between readings: the minimum, more for a long conversation,
 * and doubled for each reading in a row that failed — an API that is refusing us
 * is not helped by being asked again sooner.
 */
export function extractionInterval(transcriptChars: number, consecutiveFailures: number): number {
  const grown = EXTRACT_MIN_INTERVAL_MS + (transcriptChars / 1000) * EXTRACT_MS_PER_1000_CHARS;
  const backedOff = grown * 2 ** Math.min(consecutiveFailures, 4);
  return Math.min(EXTRACT_MAX_INTERVAL_MS, Math.round(backedOff));
}

const SPOKEN = {
  fr: {
    started: 'Consultation démarrée. Les commandes sont actives.',
    startedDeferred: 'Consultation démarrée. J’écoute ; tout sera analysé à la fin.',
    examination: 'Consultation en cours. Les commandes sont actives.',
    examinationDeferred: 'Consultation en cours. Tout sera analysé à la fin.',
    ended: 'Consultation terminée. Relisez et validez à l’écran.',
    analysing: 'Consultation terminée. J’analyse la conversation.',
    analysed: 'Analyse terminée. Relisez et validez à l’écran.',
    continued: 'Consultation reprise. Les commandes sont actives.',
    continuedDeferred: 'Consultation reprise. J’écoute ; ce qui est ajouté sera analysé à la fin.',
    saved: 'Consultation enregistrée.',
  },
  en: {
    started: 'Consultation started. Commands are active.',
    startedDeferred: 'Consultation started. I am listening; everything will be analysed at the end.',
    examination: 'Consultation running. Commands are active.',
    examinationDeferred: 'Consultation running. Everything will be analysed at the end.',
    ended: 'Consultation ended. Please review and validate on screen.',
    analysing: 'Consultation ended. Analysing the conversation.',
    analysed: 'Analysis done. Please review and validate on screen.',
    continued: 'Consultation resumed. Commands are active.',
    continuedDeferred: 'Consultation resumed. I am listening; what you add will be analysed at the end.',
    saved: 'Consultation saved.',
  },
} as const;

/** Where the doctor's choice of mode is remembered, per person on a shared PC. */
const MODE_PREFERENCE_KEY = 'orthoflow.consultation.mode';
/** The doctor has said they tell every patient, so the consent card no longer stands in the way. */
const INTRO_HIDDEN_KEY = 'orthoflow.consultation.introHidden';

/** Keys of the labels the printed documents are built from (`CONSULTATION.DOC.*`). */
export const DOC_LABEL_KEYS = [
  'REPORT_TITLE', 'SHEET_TITLE', 'DOCTOR', 'PATIENT', 'AGE', 'YEARS', 'GENDER', 'PHONE', 'CIN', 'INSURANCE',
  'COMPLAINT', 'ALLERGIES', 'HISTORY', 'ACTIVE_TREATMENTS', 'CHART_FINDINGS', 'REPORT', 'PLAN', 'TOOTH',
  'NEXT_APPOINTMENT', 'DOCTOR_SIGNATURE', 'TREATMENT', 'QUANTITY', 'UNIT_PRICE', 'AMOUNT', 'TOTAL',
  'TOTAL_PARTIAL', 'UNPRICED_NOTE', 'NO_PLAN', 'SEVERITY_MILD', 'SEVERITY_MODERATE', 'SEVERITY_SEVERE',
  'GENDER_M', 'GENDER_F', 'CONFIDENTIAL',
] as const;

@Injectable({ providedIn: 'root' })
export class ConsultationService {
  private api = inject(ConsultationApiService);
  private voiceApi = inject(VoiceApiService);
  private voice = inject(VoiceOrchestratorService);
  private sessions = inject(VoiceSessionService);
  private context = inject(VoiceContextService);
  private feedback = inject(SpeechFeedbackService);
  private policy = inject(VoiceFeedbackService);
  private earcons = inject(EarconService);
  private focus = inject(ConsultationFocusService);
  private stock = inject(StockService, { optional: true });
  /** The clinic's treatments, for matching a dictated plan line. Loaded once, when a consultation starts. */
  private catalog: Treatment[] = [];
  private patients = inject(PatientService);
  private clinical = inject(ClinicalRecordService);
  private schedule = inject(ScheduleService);
  private cabinet = inject(CabinetService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  private translate = inject(TranslateService);
  private languageService = inject(LanguageService);
  private recorder = inject(ConsultationRecorderService);
  private inputLanguage = inject(InputLanguageService);
  private injector = inject(Injector);

  // ── State ───────────────────────────────────────────────────────────

  private configSignal = signal<ConsultationConfigDto | null>(null);
  private consultationSignal = signal<ConsultationDto | null>(null);
  private linesSignal = signal<TranscriptLine[]>([]);
  private reviewSignal = signal<ReviewState>(emptyReview());
  private startingSignal = signal(false);
  private busySignal = signal(false);
  private savingSignal = signal(false);
  private extractingSignal = signal(false);
  private noteSignal = signal<'extraction-disabled' | 'extraction-failed' | 'truncated' | 'offline' | null>(null);
  private reportSignal = signal('');
  private excludedSignal = signal<Set<string>>(new Set());
  private failuresSignal = signal<{ auditId: string; intent: string; errorMessage: string }[]>([]);
  private savedSignal = signal<SavedConsultation | null>(null);
  private savedVersionSignal = signal(0);
  private introSignal = signal(false);
  private chosenModeSignal = signal<ConsultationMode | null>(null);
  private analysisSignal = signal<ConsultationAnalysis | null>(null);
  private audioStateSignal = signal<ConsultationAudioState>('off');
  private recordingReadingSignal = signal<RecordingReading | null>(null);
  private recordingReadFailedSignal = signal(false);

  config = this.configSignal.asReadonly();
  consultation = this.consultationSignal.asReadonly();
  lines = this.linesSignal.asReadonly();
  review = this.reviewSignal.asReadonly();
  starting = this.startingSignal.asReadonly();
  /** Ending or otherwise changing phase. */
  busy = this.busySignal.asReadonly();
  saving = this.savingSignal.asReadonly();
  /** A reading of the conversation is in flight. */
  extracting = this.extractingSignal.asReadonly();
  /** Why the side panel shows less than it could, when it does. */
  note = this.noteSignal.asReadonly();
  /** The consultation report, as the doctor is editing it. */
  report = this.reportSignal.asReadonly();
  /** Chart findings the doctor unticked at review. */
  excluded = this.excludedSignal.asReadonly();
  /** Chart findings that failed to write on the last save. */
  failures = this.failuresSignal.asReadonly();
  saved = this.savedSignal.asReadonly();
  /** Bumped on every save, so the dossier knows to reload what the save changed. */
  savedVersion = this.savedVersionSignal.asReadonly();

  /** The drawer's "ready" bar is showing: the mode, the language, the attestation, then the first tap. */
  intro = this.introSignal.asReadonly();

  available = computed(() => this.configSignal()?.enabled === true);
  modelExtraction = computed(() => this.configSignal()?.modelExtraction === true);
  /** The cockpit is the rollback-able default: a server that does not say is read as "on". */
  cockpitEnabled = computed(() => this.configSignal()?.cockpit !== false);
  /** Whether the transcript is kept after saving — it decides what the patient is told. */
  retainTranscript = computed(() => this.configSignal()?.retainTranscript === true);
  /** Whether the audio is recorded and kept with the transcript — also part of what the patient is told. */
  keepAudio = computed(() => this.configSignal()?.keepAudio === true);

  /** The clinic's default; an older server that does not say acts live, as it always did. */
  defaultMode = computed<ConsultationMode>(() => this.configSignal()?.defaultMode === 'deferred' ? 'DEFERRED' : 'LIVE');
  /** What the next consultation will be: the doctor's choice in the intro, else the clinic's default. */
  chosenMode = computed<ConsultationMode>(() => this.chosenModeSignal() ?? this.defaultMode());
  /** This consultation keeps everything for the end: nothing acts while it records. */
  deferred = computed(() => this.consultationSignal()?.mode === 'DEFERRED');

  /** The end-of-consultation analysis, while it runs. */
  analysis = this.analysisSignal.asReadonly();
  analyzing = computed(() => this.analysisSignal() !== null);
  /** What became of the recording: being made, being sent, kept, or failed (and can be sent again). */
  audioState = this.audioStateSignal.asReadonly();
  /** The words as they are being said, where the clinic shows them: for the eye only, never acted on. */
  liveText = computed(() => this.configSignal()?.liveText && this.listening() ? this.live().text() : '');
  /** Which text the analysis worked on, where the clinic has recordings read again: null when it does not. */
  analysedFrom = computed<'recording' | 'live' | null>(() =>
    this.recordingReadingSignal() ? 'recording' : this.recordingReadFailedSignal() ? 'live' : null);

  phase = computed<ConsultationPhase | null>(() => {
    switch (this.consultationSignal()?.status) {
      case 'INTAKE': return 'intake';
      case 'EXAMINATION': return 'examination';
      case 'REVIEW': return 'review';
      case 'COMPLETED': return 'saved';
      default: return null;
    }
  });
  /** In progress — recording or waiting to be reviewed. */
  isOpen = computed(() => ['intake', 'examination', 'review'].includes(this.phase() ?? ''));
  isRecording = computed(() => ['intake', 'examination'].includes(this.phase() ?? ''));
  /** The microphone is open for this consultation. */
  listening = computed(() => this.isRecording() && this.voice.examinationMode());

  /**
   * The side panel is showing: a consultation in progress, its review, or the saved screen.
   * Before the start the doctor sees only the drawer along the bottom, so the file keeps its width.
   */
  visible = computed(() => this.phase() !== null);

  transcript = computed(() => this.linesSignal().map(line => line.text).join('\n'));
  /** The conversation as the model reads it: from the recording, with who spoke, once that was read. */
  private conversation = computed(() => conversationText(this.recordingReadingSignal(), this.linesSignal()));

  /** The record as it stands, for deciding what a proposal would change. */
  private record = computed<PatientRecord>(() => {
    const p = this.patients.currentPatient();
    return {
      firstName: p?.firstName, lastName: p?.lastName, dateOfBirth: p?.dateOfBirth, gender: p?.gender,
      phone: p?.phone, cin: p?.cin, insuranceProvider: p?.insuranceProvider, insuranceNumber: p?.insuranceNumber,
    };
  });

  /** How many items still wait for the doctor to validate, correct or remove them. */
  /** Chart findings the reader recovered that the doctor has kept or dropped. */
  private decidedSignal = signal<Set<string>>(new Set());
  decided = this.decidedSignal.asReadonly();

  /**
   * How many items still wait for the doctor — including a chart finding the
   * reader recovered ("à confirmer"), which is undecided until kept or dropped.
   */
  pending = computed(() => pendingCount(this.reviewSignal(), this.record(), new Date())
    + this.voice.buffered().filter(entry => entry.needsConfirmation && !this.decidedSignal().has(entry.auditId)).length);

  /** The chart findings dictated in the examination, with the doctor's ticks applied. */
  chartEntries = computed(() => this.voice.buffered().map(entry => ({
    entry,
    included: !this.excludedSignal().has(entry.auditId),
  })));
  /** The kept chart findings, worded in the doctor's language for the report and the printouts. */
  includedChartLines = computed(() => {
    const language = spokenLanguage(this.context.locale());
    const tooth = this.translate.instant('CONSULTATION.DOC.TOOTH');
    return this.chartEntries().filter(row => row.included).map(row => chartLine(row.entry, language, tooth));
  });

  canSave = computed(() => this.phase() === 'review' && this.pending() === 0 && !this.savingSignal() && !this.busySignal()
    && !this.analyzing());

  // ── Timers and flags ────────────────────────────────────────────────

  private nextLineId = 1;
  private extractTimer: ReturnType<typeof setTimeout> | null = null;
  private lastExtractAt = 0;
  private dirty = false;
  private inFlight = false;
  private ending = false;
  /** Readings in a row that produced nothing — the server refused, or no model answered. */
  private failedReadings = 0;
  private reviewSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private lineSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private firstUnkeptAt = 0;
  /** The dictation language when recording began: a replay starts from it. */
  private languageAtStart: InputLanguage | null = null;
  /**
   * The last line the end-of-consultation analysis turned into commands. A consultation the doctor
   * continued replays only what was said after it: what was replayed before is already staged, and
   * the doctor may have decided on it.
   */
  private analysedThrough = 0;
  /** The last full reading a model made (null when it failed): what the deferred replay is checked against. */
  private lastReading: ReadingForCheck | null = null;
  /** The doctor wrote in the report since it was last written for them: ending again keeps their words. */
  private reportEdited = false;
  /** The recording made, kept until the server has it so a failed upload can be sent again. */
  private pendingRecording: ConsultationRecording | null = null;
  /** Who {@link loadConfig}'s answer is for; undefined when it should be asked again. */
  private configUser: string | null | undefined = undefined;

  constructor() {
    // The first command of the consultation moves the label from "intake" to
    // "examination", without a word: it records when the chart was first
    // spoken to, and changes nothing about what is heard.
    effect(() => {
      if (this.phase() === 'intake' && this.voice.buffered().length > 0 && !this.analysisSignal()) {
        untracked(() => void this.beginExamination({ announce: false }));
      }
    });
  }

  /**
   * The doctor picks how the next consultation acts on what is said, in the intro; the choice is
   * remembered for them (the PC is shared, so per person) until they pick the other.
   */
  chooseMode(mode: ConsultationMode): void {
    this.chosenModeSignal.set(mode);
    try {
      localStorage.setItem(this.modePreferenceKey(), mode);
    } catch {
      // A browser that keeps nothing asks again next time; the clinic's default stands meanwhile.
    }
  }

  private modePreferenceKey(): string {
    return `${MODE_PREFERENCE_KEY}.${this.personKey()}`;
  }

  private personKey(): string {
    const user = this.auth.currentUser();
    return `${user?.id ?? user?.email ?? 'anyone'}`;
  }

  // ── The consent card, once and for all ─────────────────────────────

  /**
   * Whether this doctor asked not to see the consent card again. It is their standing
   * word that every patient is told before the recording starts, so it is kept per person
   * (the clinic PC is shared) and the server still records the attestation at each start.
   */
  private introHiddenVersion = signal(0);
  introHidden = computed(() => {
    this.introHiddenVersion();
    try {
      return localStorage.getItem(`${INTRO_HIDDEN_KEY}.${this.personKey()}`) === 'true';
    } catch {
      return false;
    }
  });

  /** Remembers, or forgets, that the doctor tells every patient before recording. */
  setIntroHidden(hidden: boolean): void {
    try {
      const key = `${INTRO_HIDDEN_KEY}.${this.personKey()}`;
      if (hidden) localStorage.setItem(key, 'true');
      else localStorage.removeItem(key);
    } catch {
      // A browser that keeps nothing shows the card each time, which is the safe side.
    }
    this.introHiddenVersion.update((v) => v + 1);
  }

  /**
   * Starts at once, without the consent card, for a doctor who asked not to see it again:
   * their remembered mode, the same attestation sent to the server. Like {@link start}, it
   * must be reached synchronously from the tap.
   */
  startWithoutIntro(): Promise<boolean> {
    if (!this.available() || this.isOpen()) return Promise.resolve(false);
    this.restoreModePreference();
    return this.start();
  }

  private restoreModePreference(): void {
    try {
      const stored = localStorage.getItem(this.modePreferenceKey());
      this.chosenModeSignal.set(stored === 'LIVE' || stored === 'DEFERRED' ? stored : null);
    } catch {
      this.chosenModeSignal.set(null);
    }
  }

  // ── Availability ────────────────────────────────────────────────────

  /**
   * Asks the server whether the feature is on. Safe to call again: it asks once
   * per signed-in person. The clinic PC is shared, and an assistant's 403 must
   * not hide the button from the doctor who signs in after them; a network
   * failure is not remembered at all, so the next screen asks again.
   */
  async loadConfig(): Promise<void> {
    const user = this.auth.currentUser();
    const askedFor = user?.id ?? user?.email ?? null;
    if (this.configSignal() && this.configUser === askedFor) return;
    try {
      this.configSignal.set(await firstValueFrom(this.api.config()));
      this.configUser = askedFor;
    } catch (error) {
      // Older server, wrong role, or signed out: no button rather than a broken one.
      this.configSignal.set({ enabled: false, modelExtraction: false, retainTranscript: false });
      const status = (error as HttpErrorResponse)?.status;
      this.configUser = status === 401 || status === 403 || status === 404 ? askedFor : undefined;
    }
  }

  // ── Starting, resuming, leaving ─────────────────────────────────────

  openIntro(): void {
    if (!this.available() || this.isOpen()) return;
    this.restoreModePreference();
    this.introSignal.set(true);
  }

  closeIntro(): void {
    this.introSignal.set(false);
  }

  /**
   * Starts recording for the patient whose dossier is open.
   *
   * **The caller opens the microphone first, synchronously from the tap**
   * ({@link VoiceOrchestratorService.openMicrophone}): iOS only lets audio
   * start inside the gesture, and the round trip below outlives it.
   */
  async start(): Promise<boolean> {
    const snapshot = this.context.snapshot();
    if (!snapshot.patientId || this.startingSignal() || this.isOpen()) return false;
    // Before anything is awaited: this is still inside the tap that asked for it.
    const microphone = this.voice.openMicrophone();
    // iOS lets sound start only inside a gesture; the first read-back comes long after.
    this.feedback.unlock();
    this.earcons.unlock();
    this.startingSignal.set(true);
    try {
      // The doctor attested in the dialog before this was called; the server records when.
      const dto = await firstValueFrom(this.api.start(snapshot.patientId, snapshot.locale, true, this.chosenMode()));
      this.attach(dto);
      if (dto.voiceSessionId) {
        await this.sessions.adopt(await firstValueFrom(this.voiceApi.getSession(dto.voiceSessionId)));
      }
      await microphone;
      await this.voice.startExaminationMode({ announce: false });
      this.languageAtStart = this.inputLanguage.language();
      this.startAudio();
      this.introSignal.set(false);
      this.say(this.deferred() ? 'startedDeferred' : 'started');
      return true;
    } catch (error) {
      this.voice.stopListening();
      this.detach();
      this.toast.error(this.describe(error, 'CONSULTATION.ERROR_START'));
      return false;
    } finally {
      this.startingSignal.set(false);
    }
  }

  /**
   * Picks up this patient's unfinished consultation when their dossier opens: a
   * crash, a closed tab, or a doctor who left the room.
   *
   * A consultation that was still recording needs a tap to reopen the
   * microphone — a browser will not do it unprompted — so it comes back with
   * the transcript intact and the microphone off.
   */
  async resumeOpen(patientId: string): Promise<void> {
    await this.loadConfig();
    if (!this.available()) return;
    if (this.consultationSignal()?.patientId === patientId) return;
    let dto: ConsultationDto | null;
    try {
      dto = await firstValueFrom(this.api.open(patientId));
    } catch {
      return;
    }
    if (!dto || this.patients.currentPatient()?.id !== patientId) return;

    this.attach(dto);
    const restored = await this.sessions.resumeIfAvailable(patientId);
    if (restored === null && dto.voiceSessionId) {
      try {
        await this.sessions.adopt(await firstValueFrom(this.voiceApi.getSession(dto.voiceSessionId)));
      } catch {
        // The dictated session is gone; the conversation and what it established are not.
      }
    }
    if (dto.status === 'REVIEW') {
      this.releaseVoice();
      // The report the doctor was editing came back with the rest of their
      // review; writing a fresh narrative over it would lose their words.
      if (!fromStoredReview(dto.reviewState)) await this.regenerateReport();
    }
  }

  /**
   * Reopens the microphone for a consultation that came back from a crash.
   * Must be reached synchronously from a tap, for the same reason as {@link start}.
   */
  async resumeRecording(): Promise<void> {
    if (!this.isRecording()) return;
    const microphone = this.voice.openMicrophone();
    this.feedback.unlock();
    this.earcons.unlock();
    try {
      await microphone;
      this.holdVoice();
      await this.voice.startExaminationMode({ announce: false });
      // What was recorded before the crash is lost with the tab; the rest is kept from here.
      this.startAudio();
    } catch {
      this.voice.stopListening();
    }
  }

  /**
   * The doctor forgot something, or wants to add to the dossier before saving: recording starts
   * again on the same consultation, from the review.
   *
   * Nothing is lost: the conversation goes on from its last line, what was staged stays staged and
   * every decision taken in the review stands. Ending it again reads what was added — in the
   * deferred mode only the sentences said since are replayed as commands — and the review comes
   * back with the new findings beside the old. The audio already kept stays as it is; what is
   * said after continuing is transcribed and timed but not added to the recording.
   *
   * Must be reached synchronously from a tap, for the same reason as {@link start}.
   */
  async continueConsultation(): Promise<boolean> {
    const consultation = this.consultationSignal();
    if (!consultation || this.phase() !== 'review' || this.busySignal() || this.savingSignal() || this.analysisSignal()) return false;
    // Before anything is awaited: this is still inside the tap that asked for it.
    const microphone = this.voice.openMicrophone();
    this.feedback.unlock();
    this.earcons.unlock();
    this.busySignal.set(true);
    try {
      this.flushReviewSave();
      const dto = await firstValueFrom(this.api.continue(consultation.id));
      this.consultationSignal.set({ ...consultation, ...dto, lines: consultation.lines, reviewState: consultation.reviewState });
      await this.sessions.reopen();
      this.holdVoice();
      this.languageAtStart = this.inputLanguage.language();
      await microphone;
      await this.voice.startExaminationMode({ announce: false });
      // A recording already kept (or waiting to be sent) is the consultation's: a second one would replace it.
      if (!dto.audio && !this.pendingRecording) this.startAudio();
      this.say(this.deferred() ? 'continuedDeferred' : 'continued');
      return true;
    } catch (error) {
      this.voice.stopListening();
      this.toast.error(this.describe(error, 'CONSULTATION.ERROR_CONTINUE'));
      return false;
    } finally {
      this.busySignal.set(false);
    }
  }

  /**
   * A sentence the analysis left "to be confirmed", put on the chart as its suggestion reads it —
   * still to validate, like every finding the analysis found. False when it could not be placed
   * (the words do not name a tooth and a finding the chart's grammar reads), and the doctor adds
   * it by hand.
   */
  async chartSuggestion(quote: string): Promise<boolean> {
    if (this.phase() !== 'review') return false;
    const suggestion = suggestFromSentence(quote, this.context.dentition());
    if (!canChart(suggestion)) return false;
    const finding = suggestion.findings.map(suggestionGrammarText).join(' et ');
    const result = await this.voice.stageRecovered?.(suggestion.teeth.join(','), finding, quote) ?? 'rejected';
    if (result === 'rejected') {
      this.toast.error(this.translate.instant('CONSULTATION.SUGGEST.NOT_ADDED'));
      return false;
    }
    this.changeReview(state => ({
      ...state,
      chartMentions: state.chartMentions.filter(mention => !(mention.unresolved && mention.quote === quote)),
    }));
    return true;
  }

  /**
   * Lets go of the consultation in this tab without ending it — the doctor left
   * the dossier. The server keeps it, and offers it back when they return.
   */
  detach(): void {
    this.focus.reset();
    this.flushReviewSave();
    this.flushLineSave();
    this.clearExtractTimer();
    this.clearFullTimer();
    this.recorder.discard();
    this.pendingRecording = null;
    this.audioStateSignal.set('off');
    this.analysisSignal.set(null);
    this.recordingReadingSignal.set(null);
    this.recordingReadFailedSignal.set(false);
    this.releaseVoice();
    this.sessions.setRouting(null);
    this.consultationSignal.set(null);
    this.linesSignal.set([]);
    this.storedSeq = -1;
    this.reviewSignal.set(emptyReview());
    this.reportSignal.set('');
    this.excludedSignal.set(new Set());
    this.analysedThrough = 0;
    this.reportEdited = false;
    this.failuresSignal.set([]);
    this.noteSignal.set(null);
    this.savedSignal.set(null);
    this.introSignal.set(false);
    this.dirty = false;
    this.inFlight = false;
    this.ending = false;
    this.extractingSignal.set(false);
  }

  /** Closes the saved screen. */
  dismiss(): void {
    this.detach();
  }

  private attach(dto: ConsultationDto): void {
    if (this.consultationSignal()?.id !== dto.id) this.focus.reset();
    this.consultationSignal.set(dto);
    this.linesSignal.set(this.restoreLines(dto));
    this.recordingReadingSignal.set(toRecordingReading(dto.retranscribed, dto.audio?.startedAt, dto.audio?.durationMs));
    this.recordingReadFailedSignal.set(false);
    // What came back from the server is stored there already.
    this.storedSeq = Math.max(-1, ...(dto.lines ?? []).map(line => line.seq));
    // What the doctor had decided, when there is any: the server's draft is
    // already folded into it, and rebuilding from the draft alone would undo
    // every validation, correction and removal. The next reading merges as usual.
    const stored = fromStoredReview(dto.reviewState);
    this.reviewSignal.set(stored ? stored.review : dto.draft ? mergeDraft(emptyReview(), dto.draft) : emptyReview());
    this.reportSignal.set(stored?.report ?? '');
    this.excludedSignal.set(new Set(stored?.excluded ?? []));
    this.analysedThrough = stored?.analysedThrough ?? 0;
    this.reportEdited = stored?.reportEdited === true;
    this.failuresSignal.set([]);
    this.noteSignal.set(null);
    this.savedSignal.set(null);
    this.dirty = false;
    this.ending = false;
    this.failedReadings = 0;
    this.lastExtractAt = 0;
    this.firstUnkeptAt = 0;
    this.audioStateSignal.set(dto.audio ? 'kept' : this.recorder.recording() ? 'recording' : 'off');

    // Everything that ends a session — the dock, the header, the spoken "fin de
    // la consultation", the inactivity timeout — now ends the consultation.
    this.sessions.setRouting({
      end: options => this.end(options),
      abandon: () => this.abandon(),
    });
    if (dto.status === 'INTAKE' || dto.status === 'EXAMINATION') this.holdVoice();
  }

  /** The conversation is kept, and the consultation's own phrases are its to answer. */
  private holdVoice(): void {
    // Deferred: everything is kept and nothing acts until the consultation ends.
    this.voice.setDeferred?.(this.deferred());
    this.voice.setSecondReading?.(this.configSignal()?.secondReading === true);
    if (this.configSignal()?.liveText) this.live().enable();
    this.voice.setTranscriptListener((text, meta) => this.onHeard(text, false, meta));
    this.voice.setHandledElsewhere(text => isBeginExaminationCommand(text));
    this.voice.setUtteranceListener(event => this.onVerdict(event));
    this.voice.setIntakeSink?.((intent, entities, quote) => this.intake(intent, entities, quote));
    if (this.catalog.length === 0) {
      this.stock?.getTreatments?.().subscribe({ next: list => { this.catalog = list ?? []; }, error: () => undefined });
    }
  }

  /** Made only where live text is switched on. */
  private live(): RealtimeTranscriptionService {
    return this.injector.get(RealtimeTranscriptionService);
  }

  private releaseVoice(): void {
    if (this.configSignal()?.liveText) this.live().disable();
    this.voice.setDeferred?.(false);
    this.voice.setSecondReading?.(false);
    this.voice.setTranscriptListener(null);
    this.voice.setHandledElsewhere(null);
    this.voice.setUtteranceListener(null);
    this.voice.setIntakeSink?.(null);
  }

  /**
   * What the doctor dictated with the wake word that is not a chart finding,
   * put straight into the review (R8): validated, badged "dicté", with the words
   * it was said in, and keyed exactly as the reader keys the same thing — so a
   * later reading that finds it merges into it instead of adding a second one.
   */
  intake: IntakeSink = (intent, entities, quote) => {
    const language = spokenLanguage(this.context.locale());
    const fr = language === 'fr';
    const say = (text: string): Spoken => ({ text, locale: synthesisLocale(language) });
    // Dictated live, the doctor heard it read back: validated. Found when a deferred consultation is
    // replayed, nobody heard anything yet: it waits for the doctor like everything else.
    const status = this.analysisSignal() ? 'proposed' as const : 'validated' as const;
    const item = <T>(key: string, data: T) => ({ key, data, quote, status, manual: false, edited: false, dictated: true });
    const put = <T>(list: ReadonlyArray<{ key: string; data: T }>, key: string, data: T) => {
      const others = list.filter(existing => existing.key !== key);
      return [...others, item(key, data)];
    };
    const text = (name: string) => String(entities[name] ?? '').trim();

    switch (intent) {
      case 'clinical.addAllergy': {
        const substance = text('substance');
        if (!substance) return null;
        const key = reviewKey('allergies', { substance });
        this.changeReview(state => ({ ...state, allergies: put(state.allergies, key, { substance, reaction: null, severity: null }) as typeof state.allergies }));
        return { list: 'allergies', value: substance, itemKey: key, spoken: say(fr ? `Allergie : ${substance}.` : `Allergy: ${substance}.`) };
      }
      case 'clinical.addMedicalHistory': {
        const label = text('label');
        if (!label) return null;
        const category = text('category') || 'CONDITION';
        if (category === 'MEDICATION') {
          const key = reviewKey('activeTreatments', { label });
          this.changeReview(state => ({ ...state, activeTreatments: put(state.activeTreatments, key, { label, detail: null, type: 'MEDICATION' }) as typeof state.activeTreatments }));
          return { list: 'activeTreatments', value: label, itemKey: key, spoken: say(fr ? `Traitement en cours : ${label}.` : `Current treatment: ${label}.`) };
        }
        const historyCategory = (['CONDITION', 'MEDICATION', 'SURGERY', 'DENTAL_HISTORY', 'FAMILY', 'LIFESTYLE', 'OTHER'].includes(category) ? category : 'OTHER') as 'CONDITION';
        const key = reviewKey('medicalHistory', { category: historyCategory, label });
        this.changeReview(state => ({ ...state, medicalHistory: put(state.medicalHistory, key, { category: historyCategory, label, detail: null }) as typeof state.medicalHistory }));
        return { list: 'medicalHistory', value: label, itemKey: key, spoken: say(fr ? `Antécédent : ${label}.` : `History: ${label}.`) };
      }
      case 'consultation.addPlanItem': {
        const label = text('label');
        if (!label) return null;
        const teeth = text('teeth') || null;
        const spokenPrice = typeof entities['price'] === 'number' ? entities['price'] as number : null;
        const quantity = Math.max(1, Number(entities['quantity'] ?? 1) || 1);
        const match = this.matchTreatment(label);
        const price = spokenPrice ?? match?.basePrice ?? null;
        const key = reviewKey('plan', { label, teeth });
        this.changeReview(state => ({
          ...state,
          plan: put(state.plan, key, {
            label, treatmentId: match?.id ?? null, teeth, price, quantity, notes: null,
            priceSource: spokenPrice !== null ? 'SPOKEN' : price !== null ? 'CATALOG' : null, performed: false,
          }) as typeof state.plan,
        }));
        const where = teeth ? (fr ? ` sur ${teeth.replace(/,/g, ', ')}` : ` on ${teeth.replace(/,/g, ', ')}`) : '';
        const cost = price !== null ? `, ${price * quantity} dirhams` : '';
        return { list: 'plan', value: label, itemKey: key, spoken: say(fr ? `Plan : ${label}${where}${cost}.` : `Plan: ${label}${where}${cost}.`) };
      }
      case 'consultation.setAppointment': {
        const date = text('date');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
        const time = /^\d{2}:\d{2}$/.test(text('time')) ? text('time') : '09:00';
        this.changeReview(state => ({
          ...state,
          appointment: { date, time, durationMinutes: 30, type: state.appointment?.type ?? '', notes: state.appointment?.notes ?? '' },
          appointmentDecision: 'used',
        }));
        const when = this.appointmentText({ date, time, durationMinutes: 30, type: '', notes: '' }) ?? `${date} ${time}`;
        return { list: 'appointment', value: `${date} ${time}`, itemKey: 'appointment', spoken: say(fr ? `Rendez-vous : ${when}.` : `Appointment: ${when}.`) };
      }
      case 'consultation.setField': {
        const field = text('field') as keyof ReviewState['patient'];
        const value = entities['value'];
        if (!field || value === null || value === undefined || value === '') return null;
        this.changeReview(state => ({
          ...state,
          patient: { ...state.patient, [field]: { value: value as string | number, quote, status, manual: false, edited: false, dictated: true } },
        }));
        const label = this.translate.instant(`COCKPIT.FIELD.${String(field).toUpperCase()}`);
        return { list: 'patient', value: String(value), itemKey: String(field), spoken: say(`${label} : ${value}.`) };
      }
      default:
        return null;
    }
  };

  /** A dictated plan line against the clinic's catalogue: the same name, or every word of it said. */
  private matchTreatment(label: string): Treatment | null {
    const wanted = normalizeKeyText(label);
    if (!wanted) return null;
    const active = this.catalog.filter(t => t.active !== false && t.name);
    const exact = active.find(t => normalizeKeyText(t.name) === wanted);
    if (exact) return exact;
    const words = (name: string) => normalizeKeyText(name).split(' ').filter(word => word.length > 2);
    return active.find(t => {
      const needed = words(t.name);
      return needed.length > 0 && needed.every(word => wanted.split(' ').includes(word));
    }) ?? null;
  }

  /** Puts what became of a sentence on its line of the conversation. */
  private onVerdict(event: UtteranceEvent): void {
    // Deferred, a sentence is only kept while it records: what it comes to is decided at the end,
    // and the server fills a line's verdict in once — so "heard" is not put on it now.
    if (event.verdict === 'heard' && this.deferred() && this.isRecording() && !this.analysisSignal()) return;
    if (event.lineId !== null) {
      this.linesSignal.update(lines => lines.map(line => line.id === event.lineId
        ? { ...line, verdict: event.verdict, summary: event.summary, latencyMs: event.latencyMs }
        : line));
      if (event.lineId <= this.storedSeq) this.lateVerdicts.add(event.lineId);
    }
    // What changed goes on the last-action card, and the stage follows it — not during the
    // analysis at the end, which would sweep the screen through the whole consultation.
    if (this.analysisSignal()) return;
    const action = actionFromUtterance(event);
    if (action) this.focus.touch(action);
  }

  /**
   * The conversation as the server holds it. A line keeps its number and its
   * time, so what is sent again after a crash is recognised as already stored;
   * one from before lines were timed has neither, and is never sent as a timed
   * line (it stays in the transcript text only).
   */
  private restoreLines(dto: ConsultationDto): TranscriptLine[] {
    if (dto.lines?.length) {
      const restored = dto.lines.map(line => ({
        id: line.seq,
        text: line.text,
        at: line.at ? Date.parse(line.at) : 0,
        typed: line.typed,
        phase: line.phase ?? (dto.status === 'INTAKE' ? 'INTAKE' as const : 'EXAMINATION' as const),
        verdict: (line.verdict as TranscriptLine['verdict']) ?? undefined,
        latencyMs: line.latencyMs ?? null,
        sttMs: line.sttMs ?? null,
      }));
      this.nextLineId = Math.max(this.nextLineId, ...restored.map(line => line.id + 1));
      return restored;
    }
    return (dto.transcript ?? '').split('\n').map(text => text.trim()).filter(Boolean)
      .map(text => ({
        id: this.nextLineId++, text, at: 0, typed: false,
        phase: dto.status === 'INTAKE' ? 'INTAKE' as const : 'EXAMINATION' as const,
      }));
  }

  /**
   * The highest line number the server is known to have stored. It keeps each line by its number and
   * ignores one it already has, so a line is sent until a request carrying it succeeds and not after:
   * a long visit no longer re-uploads every sentence on every reading (audit P6).
   */
  private storedSeq = -1;

  /** Lines already stored whose verdict came after: sent once more, so the log keeps it. */
  private lateVerdicts = new Set<number>();

  /** The lines with a known time the server does not have yet (or whose verdict it lacks), as it stores them. */
  private timedLines(): ConsultationLinePayload[] {
    return this.linesSignal().filter(line => line.at > 0 && (line.id > this.storedSeq || this.lateVerdicts.has(line.id))).map(line => ({
      seq: line.id,
      at: new Date(line.at).toISOString(),
      phase: line.phase,
      typed: line.typed,
      text: line.text,
      ...(line.verdict ? { verdict: line.verdict } : {}),
      ...(line.latencyMs !== null && line.latencyMs !== undefined ? { latencyMs: Math.round(line.latencyMs) } : {}),
      ...(line.sttMs !== null && line.sttMs !== undefined ? { sttMs: Math.round(line.sttMs) } : {}),
    }));
  }

  private markStored(sent: ConsultationLinePayload[]): void {
    for (const line of sent) {
      this.storedSeq = Math.max(this.storedSeq, line.seq);
      if (line.verdict) this.lateVerdicts.delete(line.seq);
    }
  }

  // ── The conversation ────────────────────────────────────────────────

  /** A line the doctor typed instead of said — the same conversation, for when speaking is not an option. */
  addTyped(text: string): number | null {
    return this.onHeard(text, true);
  }

  /** Adds a line to the conversation and returns its id, or null when nothing is being recorded. */
  private onHeard(text: string, typed = false, meta?: HeardMeta): number | null {
    const clean = text.trim();
    if (!clean || !this.isRecording() || this.analysisSignal()) return null;
    const id = this.nextLineId++;
    this.linesSignal.update(lines => [...lines, {
      id, text: clean, at: Date.now(), typed,
      phase: this.phase() === 'intake' ? 'INTAKE' : 'EXAMINATION',
      verdict: null, summary: null, sttMs: meta?.sttMs ?? null, secondText: meta?.secondText ?? null,
    }]);
    this.sessions.touchSession();
    if (this.deferred()) {
      // Nothing is read until the end; the conversation is only kept, so a crash loses nothing.
      this.scheduleLineSave();
    } else {
      this.markUnread();
      this.scheduleExtraction();
    }

    // Ending is also the voice pipeline's to hear, and it does, with or without
    // the wake word; this is the safety net for a question left open that would
    // otherwise swallow it, and for a line that was typed. Ending twice is a no-op.
    if (isStopPhrase(clean)) {
      void this.end({ waitForClips: false });
    } else if (isBeginExaminationPhrase(clean)) {
      void this.beginExamination();
    }
    return id;
  }

  // ── Reading the conversation ────────────────────────────────────────

  /** The fast reading of the conversation's end, when the server offers it. */
  tailReading = computed(() => this.configSignal()?.tailReading === true);

  private firstUnreadAt = 0;
  private lastLineAt = 0;
  private lastTailAt = 0;
  private fullTimer: ReturnType<typeof setTimeout> | null = null;
  /** Lines heard since the last full reading, so a full reading with nothing new is skipped. */
  private unreadForFull = 0;

  private markUnread(): void {
    const now = Date.now();
    if (!this.dirty) this.firstUnreadAt = now;
    this.lastLineAt = now;
    this.unreadForFull++;
  }

  private scheduleExtraction(immediate = false): void {
    if (!this.consultationSignal()) return;
    // A deferred consultation is read once, at the end (endDeferred); nothing before.
    if (this.deferred() && this.isRecording() && !this.analysisSignal()) return;
    if (!this.dirty && !this.firstUnreadAt) this.firstUnreadAt = Date.now();
    this.dirty = true;
    if (this.inFlight) return; // runs again when this one finishes
    this.clearExtractTimer();
    const now = Date.now();
    if (this.tailReading() && !immediate && this.isRecording() && !this.analysisSignal()) {
      const due = Math.max(
        Math.min(this.lastLineAt + TAIL_DEBOUNCE_MS, this.firstUnreadAt + TAIL_MAX_WAIT_MS),
        this.lastTailAt + TAIL_MIN_GAP_MS,
        now,
      );
      this.extractTimer = setTimeout(() => void this.extractNow('tail'), due - now);
      this.ensureFullReading();
      return;
    }
    const sinceLast = now - this.lastExtractAt;
    const interval = extractionInterval(this.transcript().length, this.failedReadings);
    let wait = immediate ? 0 : Math.max(EXTRACT_DEBOUNCE_MS, interval - sinceLast);
    // However long people keep talking, the panel is not left behind for more
    // than this — unless the model is refusing us, when waiting longer is the point.
    if (this.failedReadings === 0 && this.firstUnreadAt) wait = Math.min(wait, Math.max(0, this.firstUnreadAt + FULL_MAX_WAIT_MS - now));
    this.extractTimer = setTimeout(() => void this.extractNow(), wait);
  }

  /** With tail reading on, a full reading every 75 s (longer for a long conversation, or after failures). */
  private ensureFullReading(): void {
    if (this.fullTimer !== null) return;
    const wait = Math.max(FULL_EVERY_MS, extractionInterval(this.transcript().length, this.failedReadings));
    this.fullTimer = setTimeout(() => {
      this.fullTimer = null;
      if (this.unreadForFull > 0 && this.isRecording()) void this.extractNow('full', true);
    }, wait);
  }

  private clearExtractTimer(): void {
    if (this.extractTimer !== null) clearTimeout(this.extractTimer);
    this.extractTimer = null;
  }

  private clearFullTimer(): void {
    if (this.fullTimer !== null) clearTimeout(this.fullTimer);
    this.fullTimer = null;
  }

  /** The labels already read in this consultation: what a tail reading is told it need not repeat. */
  private knownLabels(): string[] {
    const review = this.reviewSignal();
    const labels = [
      ...review.allergies.map(item => item.data.substance),
      ...review.medicalHistory.map(item => item.data.label),
      ...review.activeTreatments.map(item => item.data.label),
      ...review.plan.map(item => item.data.label),
    ];
    return [...new Set(labels.map(label => label.trim()).filter(Boolean))].slice(0, 50);
  }

  /**
   * What a reading changed, told once: the last-action card and the stage, one
   * batched confirmation, and a "proposé" chip on the lines it was read from.
   * Only while recording — the final reading at the end feeds the review.
   */
  private announceReading(before: ReviewState, after: ReviewState): void {
    if (!this.isRecording()) return;
    const changes = diffReview(before, after).filter(change => change.kind !== 'removed');
    if (changes.length === 0) return;
    const language = spokenLanguage(this.context.locale());
    // The analysis at the end says what it found once, when it is done; the lines still get their chips.
    if (!this.analysisSignal()) {
      const action = actionFromChanges(changes, language);
      if (action) this.focus.touch(action);
      const line = describeChanges(changes, language);
      if (line) this.policy.deliver('proposal', { full: { text: line, locale: synthesisLocale(language) } });
    }

    const quotes = this.quotesOf(after, changes);
    if (quotes.length === 0) return;
    this.linesSignal.update(lines => lines.map(row => {
      if (row.verdict && row.verdict !== 'heard') return row;
      const text = normalizeKeyText(row.text);
      const found = quotes.find(q => q.quote && text.includes(q.quote));
      return found ? { ...row, verdict: 'proposed' as const, summary: found.label } : row;
    }));
  }

  private quotesOf(state: ReviewState, changes: ReviewChange[]): { quote: string; label: string }[] {
    const out: { quote: string; label: string }[] = [];
    for (const change of changes) {
      const list = change.list;
      if (list === 'allergies' || list === 'medicalHistory' || list === 'activeTreatments' || list === 'plan') {
        const item = (state[list] as ReviewItem<unknown>[]).find(candidate => candidate.key === change.key);
        if (item?.quote) out.push({ quote: normalizeKeyText(item.quote), label: change.label });
      } else if (list === 'patient') {
        const field = state.patient[change.key as keyof ReviewState['patient']];
        if (field?.quote) out.push({ quote: normalizeKeyText(field.quote), label: change.label });
      } else if (list === 'appointment' && state.appointmentSuggestion?.quote) {
        out.push({ quote: normalizeKeyText(state.appointmentSuggestion.quote), label: change.label });
      }
    }
    return out;
  }

  /**
   * A finding on a tooth the reader heard and the command path did not take:
   * staged "à confirmer" when its words name every tooth, else listed as a
   * mention the doctor sees at review and that is never saved by itself.
   */
  private async takeChartMentions(mentions: ChartMentionDto[]): Promise<void> {
    if ((!this.isRecording() && !this.analysisSignal()) || mentions.length === 0) return;
    const unstaged: ChartMentionDto[] = [];
    for (const mention of mentions) {
      const result = await this.voice.stageRecovered?.(mention.teeth, mention.finding, mention.quote, mention.codes ?? []) ?? 'rejected';
      if (result === 'rejected') unstaged.push(mention);
    }
    if (unstaged.length === 0) return;
    this.changeReview(state => {
      const known = new Set(state.chartMentions.map(m => normalizeKeyText(m.quote)));
      const added = unstaged.filter(m => !known.has(normalizeKeyText(m.quote)));
      return added.length ? { ...state, chartMentions: [...state.chartMentions, ...added] } : state;
    });
  }

  /**
   * Reads the whole conversation and folds what it finds into the side panel,
   * never over a decision the doctor made ({@link mergeDraft}).
   */
  async extractNow(mode: 'full' | 'tail' = 'full', force = false): Promise<void> {
    const consultation = this.consultationSignal();
    if (!consultation || this.inFlight || (!this.dirty && !force)) return;
    if (!this.transcript().trim()) {
      this.dirty = false;
      return;
    }
    this.clearExtractTimer();
    if (mode === 'full') this.clearFullTimer();
    this.dirty = false;
    this.firstUnreadAt = 0;
    this.inFlight = true;
    this.extractingSignal.set(true);
    const before = this.reviewSignal();
    try {
      const lines = this.timedLines();
      const response = await firstValueFrom(this.api.extract(consultation.id, this.conversation(), lines,
        mode === 'tail' ? { mode: 'tail', known: this.knownLabels() } : {}));
      this.markStored(lines);
      if (mode === 'tail') {
        this.lastTailAt = Date.now();
        // A tail reading only ever adds and corrects: what it does not mention stays.
        if (!response.error) {
          this.reviewSignal.update(state => applyCorrections(mergeDraft(state, response.draft, { partial: true }), response.corrections ?? []));
          this.scheduleReviewSave();
        }
      } else {
        this.unreadForFull = 0;
        // A reading of only the end of a long conversation cannot drop what was
        // said at its start: it corrects and adds, nothing more.
        this.reviewSignal.update(state => mergeDraft(state, response.draft, { partial: response.truncated }));
        this.scheduleReviewSave();
        // Only a model's reading of the whole conversation can question what the replay staged.
        this.lastReading = response.error || response.truncated ? null : {
          chartMentions: response.chartMentions ?? [],
          plan: (response.draft.treatmentPlan ?? []).map(item => ({ label: item.label, quote: item.quote })),
        };
        // "Failed" here is the model not answering (a rate limit, a timeout): the
        // rules' reading arrived instead, and the next try should wait longer.
        this.failedReadings = response.error === 'extraction-failed' ? this.failedReadings + 1 : 0;
        this.noteSignal.set(response.truncated ? 'truncated'
          : response.error === 'extraction-disabled' || response.error === 'extraction-failed' ? response.error : null);
      }
      this.announceReading(before, this.reviewSignal());
      await this.takeChartMentions(response.chartMentions ?? []);
    } catch (error) {
      // A rate limit is the server asking for patience; the next reading carries everything.
      this.failedReadings++;
      this.dirty = true;
      this.noteSignal.set((error as HttpErrorResponse)?.status === 429 ? null : 'offline');
    } finally {
      this.inFlight = false;
      this.extractingSignal.set(false);
      this.lastExtractAt = Date.now();
      if (this.dirty && this.isOpen()) this.scheduleExtraction();
      else if (this.tailReading() && this.isRecording() && this.unreadForFull > 0) this.ensureFullReading();
    }
  }

  // ── Phases ──────────────────────────────────────────────────────────

  /**
   * Marks the examination as begun. The chart was already listening; this
   * records when it was first spoken to, and — asked for out loud — says that
   * commands are active, which is what the doctor who called it wants to hear.
   */
  async beginExamination(options: { announce?: boolean } = {}): Promise<void> {
    const announce = options.announce !== false;
    const consultation = this.consultationSignal();
    if (!consultation || !this.isRecording() || this.busySignal()) return;
    const phrase = this.deferred() ? 'examinationDeferred' : 'examination';
    if (this.phase() === 'examination') {
      if (announce) this.say(phrase);
      return;
    }
    this.busySignal.set(true);
    try {
      this.consultationSignal.set(await firstValueFrom(this.api.beginExamination(consultation.id)));
      if (announce) this.say(phrase);
    } catch (error) {
      if (announce) this.toast.error(this.describe(error, 'CONSULTATION.ERROR_PHASE'));
    } finally {
      this.busySignal.set(false);
    }
  }

  /**
   * Stops recording and puts everything in front of the doctor.
   *
   * By default the last sentences are waited for — what was said just before
   * "fin" is still being transcribed. A spoken stop passes
   * `waitForClips: false`: it is being handled by the very queue a wait would
   * wait on.
   */
  async end(options: { waitForClips?: boolean } = {}): Promise<void> {
    if (this.deferred()) return this.endDeferred(options);
    const consultation = this.consultationSignal();
    if (!consultation || !this.isRecording() || this.ending) return;
    this.ending = true;
    this.busySignal.set(true);
    this.clearExtractTimer();
    this.clearFullTimer();
    try {
      await this.sessions.end({ waitForClips: options.waitForClips, direct: true });
      this.releaseVoice();
      const recording = await this.stopAudio();

      const lines = this.timedLines();
      this.consultationSignal.set(await firstValueFrom(this.api.end(consultation.id, this.transcript(), lines)));
      this.markStored(lines);
      void this.sendAudio(recording);
      // One last, complete reading of the finished conversation.
      this.dirty = true;
      await this.extractNow();
      await this.writeReportUnlessEdited();
      this.say('ended');
    } catch (error) {
      this.toast.error(this.describe(error, 'CONSULTATION.ERROR_END'));
    } finally {
      this.ending = false;
      this.busySignal.set(false);
    }
  }

  /**
   * Ends a deferred consultation and turns the whole of it into what the doctor validates.
   *
   * In this order, each step feeding the next:
   *
   * 1. **The last sentences** are transcribed (what was said just before "fin" is still in
   *    flight), the recording stops, and the conversation is kept on the server.
   *    Where the clinic has recordings read again, the audio is sent now and comes back as one text
   *    with who said what: it replaces the live lines in the steps below ({@link readRecording}).
   * 2. **Every sentence, in order, through the chart commands** ({@link VoiceOrchestratorService.replayConsultation}):
   *    the same wake word, follow-up window, grammar, corrections and removals as a live command,
   *    on each sentence's own time, silently. Findings go to the 3D and 2D chart as staged entries
   *    to validate; what was dictated after the wake word (an allergy, a plan line, the next
   *    appointment, a patient detail) goes to the review as dictated, to validate.
   * 3. **The model reads the whole conversation** — who the patient is, the clinical record, the
   *    plan and what was done today, the next appointment, payments — and the findings on a tooth
   *    the commands did not take come in "à confirmer".
   * 4. **Recording ends** (the voice session and the consultation move to review), the report is
   *    written from the findings, and the audio is sent.
   *
   * A crash part-way leaves a consultation that is still recording on the server, with every line
   * kept: opened again, ending it runs the analysis again, and what was staged the first time is
   * recognised as already noted rather than added twice.
   */
  private async endDeferred(options: { waitForClips?: boolean } = {}): Promise<void> {
    const consultation = this.consultationSignal();
    if (!consultation || !this.isRecording() || this.ending) return;
    this.ending = true;
    this.busySignal.set(true);
    this.clearExtractTimer();
    this.clearFullTimer();
    this.clearLineSaveTimer();
    this.analysisSignal.set({ step: 'finishing', done: 0, total: 0 });
    this.say('analysing');
    let recording: ConsultationRecording | null = null;
    try {
      if (options.waitForClips === false) this.voice.stopListening();
      else await this.voice.finishListening();
      recording = await this.stopAudio();
      await this.keepLinesNow();

      // Typed lines were never commands, live or not: they go to the reading only. A consultation
      // the doctor continued replays only what was added: the rest is already staged.
      if (this.configSignal()?.retranscribe && this.analysedThrough === 0 && (recording || this.consultationSignal()?.audio)) {
        this.analysisSignal.set({ step: 'recording', done: 0, total: 0 });
        const made = recording;
        recording = null;
        await this.readRecording(consultation.id, made);
      }
      const reading = this.recordingReadingSignal();
      const spoken = linesToReplay(reading, this.linesSignal(), this.analysedThrough);
      this.analysisSignal.set({ step: 'commands', done: 0, total: spoken.length });
      const replay = await this.voice.replayConsultation(
        spoken,
        {
          language: this.languageAtStart ?? undefined,
          onProgress: (done, total) => this.analysisSignal.set({ step: 'commands', done, total }),
        },
      );

      this.analysisSignal.set({ step: 'reading', done: 0, total: 0 });
      this.dirty = true;
      this.lastReading = null;
      await this.extractNow('full', true);
      const firstAnalysis = this.analysedThrough === 0;
      this.addUnresolved(replay.unresolved);
      this.checkReplayAgainstReading();
      if (firstAnalysis) this.addLostSentences();
      this.analysedThrough = Math.max(this.analysedThrough, ...this.linesSignal().map(line => line.id));

      await this.sessions.end({ waitForClips: false, direct: true });
      this.releaseVoice();
      const lines = this.timedLines();
      this.consultationSignal.set(await firstValueFrom(this.api.end(consultation.id, this.transcript(), lines)));
      this.markStored(lines);
      void this.sendAudio(recording);
      recording = null;

      this.analysisSignal.set({ step: 'report', done: 0, total: 0 });
      await this.writeReportUnlessEdited();
      this.scheduleReviewSave();
      this.say('analysed');
    } catch (error) {
      // Still recording on the server, every line kept: ending again runs the analysis again.
      if (recording) this.pendingRecording = recording;
      this.toast.error(this.describe(error, 'CONSULTATION.ERROR_END'));
    } finally {
      this.analysisSignal.set(null);
      this.ending = false;
      this.busySignal.set(false);
    }
  }

  /**
   * Sends the recording and has it read again as one piece. Never an obstacle: whatever goes wrong
   * (no connection, the recogniser down, too slow), the sentences heard live are analysed, as they
   * are where recordings are not read, and the review says so.
   */
  private async readRecording(id: string, made: ConsultationRecording | null): Promise<void> {
    if (made) await this.sendAudio(made);
    let reading: RecordingReading | null = null;
    if (this.audioStateSignal() === 'kept') {
      try {
        reading = readingOf(await firstValueFrom(this.api.retranscribe(id).pipe(timeout(RETRANSCRIBE_TIMEOUT_MS))));
      } catch {
        reading = null;
      }
    }
    if (this.consultationSignal()?.id !== id) return;
    this.recordingReadingSignal.set(reading);
    this.recordingReadFailedSignal.set(!reading);
  }

  /** What reading the recording instead of the live lines could have dropped, listed at review. */
  private addLostSentences(): void {
    const lost = lostSentences(this.recordingReadingSignal(), this.linesSignal(), this.context.dentition(), this.reviewSignal().chartChecks ?? {});
    const fr = spokenLanguage(this.context.locale()) === 'fr';
    this.addUnresolved(lost.map(sentence => ({
      lineId: sentence.lineId, text: sentence.text,
      question: sentence.otherVoice
        ? fr ? 'Dit par une autre voix que la vôtre. À ajouter ?' : 'Said in a voice other than yours. Add it?'
        : fr ? 'Entendu pendant la consultation, pas dans l’enregistrement.' : 'Heard during the consultation, not in the recording.',
    })));
  }

  /**
   * What the replay could not settle — a sentence addressed to the app that asked a question
   * nobody answered, or one naming a tooth and a finding the commands did not take — listed with
   * the review's mentions, unless the reader or the commands already put it on the chart.
   */
  private addUnresolved(unresolved: ReplayUnresolved[]): void {
    if (unresolved.length === 0) return;
    const staged = this.voice.buffered().map(entry => normalizeKeyText(entry.transcript));
    this.changeReview(state => {
      const known = state.chartMentions.map(m => normalizeKeyText(m.quote));
      const covered = (text: string) => {
        const said = normalizeKeyText(text);
        return [...known, ...staged].some(quote => !!quote && (said.includes(quote) || quote.includes(said)));
      };
      const added = unresolved
        // A sentence partly on the chart (« 16 et 8 ») is covered by its own entry, and still has a tooth missing.
        .filter(item => item.text.trim() && (item.partly || !covered(item.text)))
        .map(item => ({ teeth: null, finding: item.question ?? '', quote: item.text.trim(), unresolved: true }));
      return added.length ? { ...state, chartMentions: [...state.chartMentions, ...added] } : state;
    });
  }

  // ── Keeping a deferred conversation while it records ────────────────

  private scheduleLineSave(): void {
    const now = Date.now();
    if (!this.firstUnkeptAt) this.firstUnkeptAt = now;
    this.clearLineSaveTimer();
    const due = Math.min(now + LINE_SAVE_DEBOUNCE_MS, this.firstUnkeptAt + LINE_SAVE_MAX_WAIT_MS);
    this.lineSaveTimer = setTimeout(() => void this.keepLinesNow(), Math.max(0, due - now));
  }

  private clearLineSaveTimer(): void {
    if (this.lineSaveTimer !== null) clearTimeout(this.lineSaveTimer);
    this.lineSaveTimer = null;
  }

  /** Sends what is waiting now — the doctor is leaving the dossier. */
  private flushLineSave(): void {
    if (this.lineSaveTimer === null) return;
    this.clearLineSaveTimer();
    void this.keepLinesNow();
  }

  /** Keeps the lines the server does not have yet. Best effort: the next call carries them again. */
  private async keepLinesNow(): Promise<void> {
    this.lineSaveTimer = null;
    const consultation = this.consultationSignal();
    if (!consultation || !this.isOpen()) return;
    const lines = this.timedLines();
    if (lines.length === 0) {
      this.firstUnkeptAt = 0;
      return;
    }
    try {
      await firstValueFrom(this.api.keepLines(consultation.id, this.transcript(), lines));
      this.markStored(lines);
      this.firstUnkeptAt = 0;
    } catch {
      if (this.isRecording() && !this.analysisSignal()) this.scheduleLineSave();
    }
  }

  // ── The recording ───────────────────────────────────────────────────

  private startAudio(): void {
    if (!this.keepAudio() || this.recorder.recording()) {
      if (!this.recorder.recording()) this.audioStateSignal.set('off');
      return;
    }
    const megabytes = this.configSignal()?.maxAudioMegabytes ?? 100;
    const started = this.recorder.start({ maxBytes: megabytes * 1024 * 1024 });
    this.audioStateSignal.set(started ? 'recording' : 'off');
  }

  private async stopAudio(): Promise<ConsultationRecording | null> {
    if (!this.recorder.recording()) return null;
    try {
      return await this.recorder.stop();
    } catch {
      return null;
    }
  }

  /**
   * Sends the recording; kept here until the server has it, so a failure can be sent again from
   * the review ({@link retryAudio}). Twice more on its own, a little later each time.
   */
  private async sendAudio(recording: ConsultationRecording | null): Promise<void> {
    if (recording) this.pendingRecording = recording;
    const pending = this.pendingRecording;
    const consultation = this.consultationSignal();
    if (!pending || !consultation) {
      if (this.audioStateSignal() === 'recording') this.audioStateSignal.set('off');
      return;
    }
    this.audioStateSignal.set('uploading');
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const updated = await firstValueFrom(this.api.uploadAudio(consultation.id, pending.blob, pending.startedAt, pending.durationMs));
        // The answer is the list view of the consultation (no transcript): only its recording is taken.
        this.consultationSignal.update(current => current && current.id === consultation.id ? { ...current, audio: updated.audio ?? null } : current);
        this.pendingRecording = null;
        this.audioStateSignal.set('kept');
        return;
      } catch (error) {
        const status = (error as HttpErrorResponse)?.status;
        // Refused for what it is (too large, not kept here, discarded): sending it again changes nothing.
        if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) break;
        if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 2_000 * (attempt + 1)));
      }
    }
    if (this.consultationSignal()?.id === consultation.id) this.audioStateSignal.set('failed');
  }

  /** The doctor asks for the recording to be sent again. */
  retryAudio(): Promise<void> {
    return this.sendAudio(null);
  }

  /** Throws the consultation away, transcript included. */
  async abandon(): Promise<void> {
    const consultation = this.consultationSignal();
    if (!consultation) return;
    this.busySignal.set(true);
    this.cancelReviewSave();
    this.clearLineSaveTimer();
    try {
      this.voice.stopListening();
      this.recorder.discard();
      this.pendingRecording = null;
      await firstValueFrom(this.api.abandon(consultation.id));
    } catch (error) {
      // Still unfinished on the server; it will be offered again rather than lost.
      // A 409 is a save that already wrote chart findings: only saving finishes it.
      this.toast.error((error as HttpErrorResponse)?.status === 409
        ? this.translate.instant('CONSULTATION.ERROR_DISCARD_PARTLY_SAVED')
        : this.describe(error, 'CONSULTATION.ERROR_DISCARD'));
      return;
    } finally {
      this.busySignal.set(false);
    }
    await this.sessions.abandon({ direct: true });
    this.detach();
  }

  // ── Review ──────────────────────────────────────────────────────────

  /** Applies a change to the review. Every decision the doctor makes goes through here. */
  changeReview(change: (state: ReviewState) => ReviewState): void {
    this.reviewSignal.update(change);
    this.scheduleReviewSave();
  }

  /**
   * Validates everything still waiting, the chart included: the findings the end-of-consultation
   * replay staged and the ones the reader recovered are kept too. An explicit click on a screen
   * that lists each of them.
   */
  validateEverything(): void {
    this.reviewSignal.update(validateAll);
    const waiting = this.voice.buffered().filter(entry => entry.needsConfirmation).map(entry => entry.auditId);
    if (waiting.length) this.decidedSignal.update(set => new Set([...set, ...waiting]));
    this.scheduleReviewSave();
  }

  /** Keeps every chart finding still waiting — the chart section's own "validate all". */
  keepAllChartEntries(): void {
    const waiting = this.voice.buffered().filter(entry => entry.needsConfirmation).map(entry => entry.auditId);
    this.decidedSignal.update(set => new Set([...set, ...waiting]));
  }

  /** Invoice the acts done today as a draft for the front desk, or not. */
  setInvoiceDecision(decision: 'create' | 'skip' | null): void {
    this.changeReview(state => ({ ...state, invoiceDecision: decision }));
  }

  /** Setting one decides a suggestion ("used"); clearing it leaves the suggestion to decide again. */
  setAppointment(choice: AppointmentChoice | null): void {
    this.reviewSignal.update(state => ({
      ...state,
      appointment: choice,
      appointmentDecision: choice ? 'used' : state.appointmentDecision === 'dismissed' ? 'dismissed' : null,
    }));
    this.scheduleReviewSave();
  }

  setReport(text: string): void {
    this.reportSignal.set(text);
    this.reportEdited = true;
    this.scheduleReviewSave();
  }

  /** At the end of a recording: a fresh report, unless the doctor has written in it (a continued consultation). */
  private async writeReportUnlessEdited(): Promise<void> {
    if (this.reportEdited && this.reportSignal().trim()) return;
    await this.regenerateReport();
  }

  /**
   * Asks for the examination narrative again — written from the chart findings
   * the doctor has kept — and puts it in the report. Replaces what they typed.
   *
   * The report is the doctor's own text: remarks and a conclusion, with the
   * narrative of what was found on the chart as a starting point when there is
   * one. It is not a list of everything else on the panel — the allergies,
   * history, plan and appointment are saved and printed in their own sections,
   * and repeating them here printed each of them twice.
   */
  async regenerateReport(): Promise<void> {
    const sessionId = this.consultationSignal()?.voiceSessionId;
    const kept = this.chartEntries().filter(row => row.included).map(row => row.entry.auditId);
    if (!sessionId || kept.length === 0) {
      this.reportSignal.set('');
      this.reportEdited = false;
      return;
    }
    await this.sessions.generateNarrative(sessionId, kept);
    this.reportSignal.set(this.sessions.narrative() ?? '');
    this.reportEdited = false;
    this.scheduleReviewSave();
  }

  /**
   * Marks « à vérifier » each finding the replay staged whose tooth number another hearing of the
   * sentence contradicts (recording-reading.ts), or that the reading of the same sentence
   * disagrees with (replay-check.ts). Nothing is replaced: the doctor keeps it, unticks it, or takes
   * the reading's states ({@link takeReading}).
   */
  private checkReplayAgainstReading(): void {
    const reading = this.lastReading;
    const checks = {
      ...(reading ? checkReplay(this.voice.buffered(), reading, this.decidedSignal()) : {}),
      // Last, so it stands over the reading's: the wrong tooth is the worse mistake.
      ...checkNumbers(this.voice.buffered(), this.recordingReadingSignal(), this.linesSignal(), this.context.dentition(), this.decidedSignal()),
    };
    if (!reading && Object.keys(checks).length === 0) return;
    this.changeReview(state => ({ ...state, chartChecks: { ...(state.chartChecks ?? {}), ...checks } }));
  }

  /**
   * "Prendre la lecture": the replay's finding comes off, and the reading's states for the same
   * sentence are kept instead — the entry the reading's mention staged, or staged now when it was
   * not (already noted at the time, or rejected). Only for a check that named states. For a number
   * heard differently, the same findings go on the other tooth, when it was one tooth.
   */
  async takeReading(auditId: string): Promise<boolean> {
    const check = this.reviewSignal().chartChecks?.[auditId];
    const entry = this.voice.buffered().find(candidate => candidate.auditId === auditId);
    if (!check || !check.codes?.length || !check.quote || !entry) return false;
    if (check.reason !== 'different' && !(check.reason === 'number' && check.teeth?.length === 1)) return false;
    const fdi = check.reason === 'number' ? check.teeth![0] : String(entry.entities['fdi'] ?? '');
    const fromReading = () => this.voice.buffered().filter(candidate => candidate.auditId !== auditId
      && candidate.needsConfirmation && !candidate.deferred && candidate.transcript === check.quote
      && String(candidate.entities['fdi'] ?? '') === fdi);
    if (fromReading().length === 0) {
      await this.voice.stageRecovered?.(fdi, '', check.quote, check.codes);
    }
    const taken = fromReading();
    if (taken.length === 0) return false;
    if (!this.excludedSignal().has(auditId)) this.toggleChartEntry(auditId);
    for (const candidate of taken) this.keepChartEntry(candidate.auditId);
    return true;
  }

  /** Keeps a recovered finding "à confirmer": decided, and on the record at save. */
  keepChartEntry(auditId: string): void {
    this.decidedSignal.update(set => new Set(set).add(auditId));
  }

  toggleChartEntry(auditId: string): void {
    this.decidedSignal.update(set => new Set(set).add(auditId));
    this.excludedSignal.update(set => {
      const next = new Set(set);
      if (next.has(auditId)) next.delete(auditId);
      else next.add(auditId);
      return next;
    });
    this.scheduleReviewSave();
  }

  // ── Keeping the review across a reload ──────────────────────────────

  private scheduleReviewSave(): void {
    if (!this.consultationSignal() || !this.isOpen()) return;
    this.cancelReviewSave();
    this.reviewSaveTimer = setTimeout(() => this.saveReviewNow(), REVIEW_SAVE_DEBOUNCE_MS);
  }

  private cancelReviewSave(): void {
    if (this.reviewSaveTimer !== null) clearTimeout(this.reviewSaveTimer);
    this.reviewSaveTimer = null;
  }

  /** Sends a pending save now — the doctor is leaving the dossier. */
  private flushReviewSave(): void {
    if (this.reviewSaveTimer === null) return;
    this.cancelReviewSave();
    this.saveReviewNow();
  }

  private saveReviewNow(): void {
    this.reviewSaveTimer = null;
    const consultation = this.consultationSignal();
    if (!consultation || !this.isOpen()) return;
    const state = toStoredReview(this.reviewSignal(), this.reportSignal(), this.excludedSignal(),
      { analysedThrough: this.analysedThrough, reportEdited: this.reportEdited });
    // Best effort: a lost save costs the decisions since the last one, never
    // the consultation, and the next change sends everything again.
    this.api.saveReviewState(consultation.id, state).subscribe({ error: () => undefined });
  }

  // ── Saving ──────────────────────────────────────────────────────────

  /**
   * Saves what the doctor validated. Blocked while anything is undecided.
   * Returns true when it is saved.
   */
  async commit(): Promise<boolean> {
    const consultation = this.consultationSignal();
    const patient = this.patients.currentPatient();
    if (!consultation || !patient || !this.canSave()) return false;

    const review = this.reviewSignal();
    const body = toCommitRequest(review, this.record(), new Date(), {
      report: this.reportSignal(),
      appointment: review.appointment
        ? { dateTime: toOffsetIso(review.appointment.date, review.appointment.time) }
        : null,
    });
    body.approvedAuditIds = this.chartEntries().filter(row => row.included).map(row => row.entry.auditId);
    body.rejectedAuditIds = this.chartEntries().filter(row => !row.included).map(row => row.entry.auditId);

    this.savingSignal.set(true);
    this.failuresSignal.set([]);
    // A save erases the stored review; one landing after it would be refused.
    this.cancelReviewSave();
    try {
      const result = await firstValueFrom(this.api.commit(consultation.id, body));
      if (!result.saved) {
        this.scheduleReviewSave();
        // Nothing else was written either: the consultation is still in review.
        this.failuresSignal.set(result.failed);
        this.toast.error(this.translate.instant('CONSULTATION.ERROR_CHART_SAVE', { count: result.failed.length }));
        return false;
      }
      const chartLines = this.includedChartLines();
      this.consultationSignal.set(result.consultation);
      await this.sessions.finishExternally();
      this.releaseVoice();
      this.sessions.setRouting(null);

      // Reload what the save changed, then keep the patient as saved for the printouts.
      const fresh = await firstValueFrom(this.patients.reload(patient.id)).catch(() => patient);
      this.clinical.refresh(patient.id);
      this.schedule.refreshAppointments();
      this.savedSignal.set({
        record: body,
        patient: fresh,
        chartLines,
        date: new Date(),
        appointmentText: this.appointmentText(review.appointment),
        consultationId: consultation.id,
        insuranceForms: result.insuranceForms ?? [],
        insuranceFormError: result.insuranceFormError ?? null,
        invoiceId: result.invoiceId ?? null,
        invoiceNumber: result.invoiceNumber ?? null,
        receipts: result.receipts ?? 0,
      });
      this.savedVersionSignal.update(v => v + 1);
      this.say('saved');
      this.toast.success(this.translate.instant('CONSULTATION.SAVED'));
      return true;
    } catch (error) {
      this.toast.error(this.describe(error, 'CONSULTATION.ERROR_SAVE'));
      this.scheduleReviewSave();
      return false;
    } finally {
      this.savingSignal.set(false);
    }
  }

  // ── Printing ────────────────────────────────────────────────────────

  /**
   * Prints the report as the server lays it out (and keeps it in the
   * patient's documents); prints the plain version when the server cannot.
   */
  printReport(): Promise<boolean> {
    return this.printDocument('REPORT');
  }

  printAssistantSheet(): Promise<boolean> {
    return this.printDocument('ASSISTANT_SHEET');
  }

  private async printDocument(kind: ConsultationDocumentKind): Promise<boolean> {
    const input = this.documentInput();
    const patientId = this.savedSignal()?.patient.id;
    if (!input || !patientId) return false;
    try {
      const pdf = await firstValueFrom(this.api.document(buildDocumentRequest(kind, patientId, input)));
      if (kind === 'REPORT') this.toast.success(this.translate.instant('CONSULTATION.DOC.SAVED_TO_DOCUMENTS'));
      return printPdf(pdf);
    } catch {
      this.toast.error(this.translate.instant('CONSULTATION.DOC.PRINT_FAILED'));
      return printHtml(kind === 'REPORT' ? buildReportHtml(input) : buildAssistantSheetHtml(input));
    }
  }

  /** What the printed documents are built from, or null when nothing has been saved. */
  documentInput(): DocumentInput | null {
    const saved = this.savedSignal();
    if (!saved) return null;
    const user = this.auth.currentUser();
    const clinic = this.cabinet.cabinetInfo();
    const labels = this.docLabels();
    const lang = this.langTag();
    const p = saved.patient;
    return {
      clinic: { name: clinic?.name ?? '', address: clinic?.address ?? null, phone: clinic?.tel ?? null },
      patient: {
        fullName: `${p.firstName} ${p.lastName}`.trim(),
        age: p.dateOfBirth ? ageFrom(p.dateOfBirth) : null,
        gender: p.gender ? labels[`GENDER_${p.gender}`] ?? p.gender : null,
        phone: p.phone ?? null,
        cin: p.cin ?? null,
        insurance: [p.insuranceProvider, p.insuranceNumber].filter(Boolean).join(' · ') || null,
      },
      record: saved.record,
      chartLines: saved.chartLines,
      doctorName: user ? `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || null : null,
      date: saved.date,
      appointmentText: saved.appointmentText,
      labels,
      dir: this.language === 'ar' ? 'rtl' : 'ltr',
      lang,
      currency: 'MAD',
    };
  }

  // ── Helpers ─────────────────────────────────────────────────────────

  private get language(): string {
    return this.languageService.currentLang();
  }

  private langTag(): string {
    return this.language === 'ar' ? 'ar-MA' : this.language === 'en' ? 'en-GB' : 'fr-FR';
  }

  private docLabels(): Record<string, string> {
    const labels: Record<string, string> = {};
    for (const key of DOC_LABEL_KEYS) labels[key] = this.translate.instant(`CONSULTATION.DOC.${key}`);
    return labels;
  }

  private appointmentText(choice: AppointmentChoice | null): string | null {
    if (!choice) return null;
    const when = new Date(`${choice.date}T${choice.time}:00`);
    if (Number.isNaN(when.getTime())) return null;
    try {
      return new Intl.DateTimeFormat(this.langTag(), { dateStyle: 'full', timeStyle: 'short' }).format(when);
    } catch {
      return `${choice.date} ${choice.time}`;
    }
  }

  private say(key: keyof typeof SPOKEN['fr']): void {
    const language = spokenLanguage(this.context.locale());
    this.policy.deliver('confirm', { full: { text: SPOKEN[language][key], locale: synthesisLocale(language) } });
  }

  private describe(error: unknown, fallbackKey: string): string {
    const http = error as HttpErrorResponse | null;
    const detail = http?.error?.detail ?? http?.error?.message;
    if (typeof detail === 'string' && detail && http?.status && http.status < 500) return detail;
    return this.translate.instant(fallbackKey);
  }
}

/** `YYYY-MM-DD` and `HH:mm` in the browser's zone, as an ISO instant with its offset. */
export function toOffsetIso(date: string, time: string): string {
  const local = new Date(`${date}T${time}:00`);
  const offset = -local.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  return `${date}T${time}:00${sign}${pad(offset / 60)}:${pad(offset % 60)}`;
}

function ageFrom(dateOfBirth: string): number | null {
  const born = new Date(dateOfBirth);
  if (Number.isNaN(born.getTime())) return null;
  const now = new Date();
  let years = now.getFullYear() - born.getFullYear();
  const passed = now.getMonth() > born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() >= born.getDate());
  if (!passed) years--;
  return years;
}
