/**
 * Wire types for full-consultation recording.
 *
 * Hand-written, like `voice-api.service.ts`: these endpoints post-date the
 * generated `api-types.d.ts`, and the contract file's rule ("never hand-write a
 * field name") applies to types that already exist there. When the OpenAPI
 * document is next regenerated, these can be derived instead.
 */

export type ConsultationStatus = 'INTAKE' | 'EXAMINATION' | 'REVIEW' | 'COMPLETED' | 'ABANDONED';

/**
 * When what is said turns into commands. DEFERRED (the default): nothing acts while recording;
 * when the consultation ends the whole conversation is replayed through the commands and read by
 * the model, for the doctor to validate. LIVE: the chart commands act while the doctor speaks.
 */
export type ConsultationMode = 'LIVE' | 'DEFERRED';

/** A receipt's methods a consultation can propose (INSURANCE is the insurer paying, not the patient). */
export type ConsultationPaymentMethod = 'CASH' | 'CARD' | 'CHEQUE' | 'BANK_TRANSFER';

/** The recording kept with a consultation; `GET /consultations/{id}/audio` serves it. */
export interface ConsultationAudioDto {
  fileId: string;
  contentType: string;
  sizeBytes: number;
  /** When recording started: a line's `at` minus this is its place in the audio. */
  startedAt: string | null;
  durationMs: number | null;
}

/** A value and the words it was taken from. */
export interface Quoted<T> {
  value: T;
  quote: string;
}

export interface DraftPatientFields {
  firstName: Quoted<string> | null;
  lastName: Quoted<string> | null;
  age: Quoted<number> | null;
  dateOfBirth: Quoted<string> | null;
  gender: Quoted<string> | null;
  phone: Quoted<string> | null;
  cin: Quoted<string> | null;
  insuranceProvider: Quoted<string> | null;
  insuranceNumber: Quoted<string> | null;
}

export type PatientFieldName = keyof DraftPatientFields;

export type ActiveTreatmentType = 'MEDICATION' | 'DENTAL' | 'OTHER';
export type HistoryCategory =
  | 'CONDITION' | 'MEDICATION' | 'SURGERY' | 'DENTAL_HISTORY' | 'FAMILY' | 'LIFESTYLE' | 'OTHER';
export type AllergySeverity = 'MILD' | 'MODERATE' | 'SEVERE';

export interface DraftActiveTreatment {
  key: string;
  label: string;
  detail: string | null;
  type: ActiveTreatmentType;
  quote: string;
}

export interface DraftAllergy {
  key: string;
  substance: string;
  reaction: string | null;
  severity: AllergySeverity | null;
  quote: string;
}

export interface DraftHistoryEntry {
  key: string;
  category: HistoryCategory;
  label: string;
  detail: string | null;
  quote: string;
}

export interface DraftPlanItem {
  key: string;
  label: string;
  treatmentId: string | null;
  treatmentCode: string | null;
  teeth: string | null;
  price: number | null;
  priceSource: 'SPOKEN' | 'CATALOG' | null;
  notes: string | null;
  quote: string;
  /** Done during the consultation rather than proposed for later. Absent on an older server. */
  performed?: boolean;
}

/** Money the patient handed over during the consultation, said in figures. */
export interface DraftPayment {
  key: string;
  amount: number;
  method: ConsultationPaymentMethod | null;
  quote: string;
}

export interface DraftNextAppointment {
  date: string | null;
  time: string | null;
  inDays: number | null;
  reason: string | null;
  quote: string;
}

/** What the system believes the conversation established — a proposal, never the record. */
export interface ConsultationDraftDto {
  patient: DraftPatientFields;
  chiefComplaint: Quoted<string> | null;
  activeTreatments: DraftActiveTreatment[];
  allergies: DraftAllergy[];
  medicalHistory: DraftHistoryEntry[];
  treatmentPlan: DraftPlanItem[];
  nextAppointment: DraftNextAppointment | null;
  /** `rules`, or `vendor:model` when a model read the conversation. */
  source: string;
  /** Absent on an older server. */
  payments?: DraftPayment[];
}

export interface ExtractionResponseDto {
  draft: ConsultationDraftDto;
  /** `extraction-disabled` / `extraction-failed` when only the rule-based reading is here. */
  error: string | null;
  truncated: boolean;
  /** Findings on a tooth the reader heard: staged "à confirmer" or listed, never saved by themselves. */
  chartMentions?: ChartMentionDto[];
  /** A tail reading's corrections of what was already read. */
  corrections?: CorrectionDto[];
  mode?: 'full' | 'tail';
}

/** `codes`: the chart states the reading named (absent on an older server, empty when it named none). */
export interface ChartMentionDto { teeth: string | null; finding: string; codes?: string[]; quote: string }
export interface CorrectionDto {
  list: 'allergies' | 'medicalHistory' | 'activeTreatments' | 'treatmentPlan';
  was: string;
  nowLabel: string | null;
  nowCategory: string | null;
  quote: string;
}

/** One utterance of a consultation, as the server keeps it. */
export interface ConsultationLineDto {
  seq: number;
  /** When it was heard; null only on a consultation recorded before lines were timed. */
  at: string | null;
  phase: 'INTAKE' | 'EXAMINATION' | null;
  /** Typed by the doctor, not heard. */
  typed: boolean;
  text: string;
  /** What became of it; absent on a line recorded before verdicts were kept. */
  verdict?: string | null;
  latencyMs?: number | null;
  /** How long the recogniser took of that, in ms. */
  sttMs?: number | null;
  /** Only on a sentence read from the recording: whose voice it was, null when that could not be told. */
  speaker?: 'DOCTOR' | 'OTHER' | null;
}

/** The finished recording read again as one piece. `error`: why not, and the live lines are used. */
export interface RetranscriptionDto {
  error: string | null;
  from: string | null;
  until: string | null;
  lines: ConsultationLineDto[];
}

/** What the browser sends of a line: the same, with the time always known. */
export interface ConsultationLinePayload {
  seq: number;
  at: string;
  phase: 'INTAKE' | 'EXAMINATION';
  typed: boolean;
  text: string;
  verdict?: string | null;
  latencyMs?: number | null;
  /** How long the recogniser took of that, in ms. */
  sttMs?: number | null;
}

/** One command the examination understood, as the audit trail kept it. */
export interface ConsultationLogCommandDto {
  id: string;
  occurredAt: string;
  /** What was said; null where the deployment does not keep command utterances. */
  transcript: string | null;
  intent: string;
  /** JSON of the resolved entities. */
  entities: string | null;
  resolver: string;
  confidence: number | null;
  confirmationStatus: 'AUTO' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED' | 'PENDING';
  outcome: 'EXECUTED' | 'REJECTED' | 'FAILED' | 'CLARIFICATION' | 'UNDONE';
  targetType: string | null;
  previousValue: string | null;
  newValue: string | null;
  errorMessage: string | null;
  undoneAt: string | null;
}

/** The consultation log: what was said and when, the commands, and what the doctor validated. */
export interface ConsultationLogDto {
  consultationId: string;
  patientId: string;
  status: ConsultationStatus;
  locale: string | null;
  patientInformedAt: string;
  startedAt: string;
  examinationStartedAt: string | null;
  endedAt: string | null;
  completedAt: string | null;
  /** False when this deployment erases the conversation on save: `lines` is then empty. */
  transcriptKept: boolean;
  lines: ConsultationLineDto[];
  /** The same conversation read from the recording, with who spoke; empty when it was not. */
  retranscribed?: ConsultationLineDto[] | null;
  commands: ConsultationLogCommandDto[];
  reviewed: CommitConsultationDto | null;
  report: string | null;
  mode?: ConsultationMode;
  audio?: ConsultationAudioDto | null;
}

export interface ConsultationConfigDto {
  enabled: boolean;
  modelExtraction: boolean;
  /** The timestamped conversation is kept in the patient's file once saved, for the doctor to check later. */
  retainTranscript: boolean;
  /** The one-screen cockpit while recording; false brings back the two panels. Absent on an older server: on. */
  cockpit?: boolean;
  /** The fast "tail" reading of the conversation's last sentences. */
  tailReading?: boolean;
  /** How a consultation acts on what is said unless the doctor picks the other. Absent on an older server: live. */
  defaultMode?: 'deferred' | 'live';
  /** The audio of the conversation is recorded and kept with its transcript. */
  keepAudio?: boolean;
  maxAudioMegabytes?: number;
  /** The finished recording is read again, with who said what, before the analysis. */
  retranscribe?: boolean;
  /** The words appear while they are said. */
  liveText?: boolean;
  /** A clip with a number in it is read by a second recogniser, and the two are compared at the end. */
  secondReading?: boolean;
}

export interface ConsultationDto {
  id: string;
  patientId: string;
  actorId: string;
  voiceSessionId: string | null;
  status: ConsultationStatus;
  locale: string | null;
  patientInformedAt: string;
  /** Null in a list. */
  transcript: string | null;
  /** The same conversation line by line with the time of each; null in a list, absent from an older server. */
  lines?: ConsultationLineDto[] | null;
  /** The sentences read from the recording, when it was. */
  retranscribed?: ConsultationLineDto[] | null;
  draft: ConsultationDraftDto | null;
  /** The doctor's decisions on the panel so far (see `StoredReview`); null in a list and once saved. */
  reviewState?: unknown | null;
  /** What the doctor signed off — present once saved. */
  reviewed: CommitConsultationDto | null;
  report: string | null;
  appointmentId: string | null;
  mode?: ConsultationMode;
  /** The draft invoice the save made for the acts done during the consultation. */
  invoiceId?: string | null;
  audio?: ConsultationAudioDto | null;
  startedAt: string;
  examinationStartedAt: string | null;
  endedAt: string | null;
  completedAt: string | null;
}

// ── Saving ──────────────────────────────────────────────────────────────

export interface CommitPatientChangesDto {
  firstName?: string;
  lastName?: string;
  dateOfBirth?: string;
  gender?: string;
  phone?: string;
  cin?: string;
  insuranceProvider?: string;
  insuranceNumber?: string;
}

export interface CommitAllergyDto {
  substance: string;
  reaction?: string | null;
  severity?: AllergySeverity | null;
}

export interface CommitHistoryDto {
  category: HistoryCategory;
  label: string;
  detail?: string | null;
}

export interface CommitActiveTreatmentDto {
  label: string;
  detail?: string | null;
  type: ActiveTreatmentType;
}

export interface CommitPlanLineDto {
  label: string;
  treatmentId?: string | null;
  teeth?: string | null;
  price?: number | null;
  quantity: number;
  notes?: string | null;
  /** Done in this session: reported on the insurer's form as executed rather than proposed. */
  performed?: boolean;
}

export interface CommitAppointmentDto {
  dateTime: string;
  durationMinutes?: number | null;
  type?: string | null;
  chairId?: string | null;
  notes?: string | null;
}

export interface CommitAmendmentDto {
  originalAuditId: string;
  intent: string;
  entities: string;
}

export interface CommitConsultationDto {
  patient?: CommitPatientChangesDto | null;
  allergies: CommitAllergyDto[];
  medicalHistory: CommitHistoryDto[];
  activeTreatments: CommitActiveTreatmentDto[];
  chiefComplaint?: string | null;
  treatmentPlan: CommitPlanLineDto[];
  nextAppointment?: CommitAppointmentDto | null;
  report?: string | null;
  /** Make a draft invoice of the plan lines done today with a price. */
  createInvoice?: boolean;
  /** Money handed over, as the doctor validated it: one receipt each. */
  payments?: CommitPaymentDto[];
  approvedAuditIds: string[];
  rejectedAuditIds: string[];
  amendments: CommitAmendmentDto[];
}

export interface CommitPaymentDto {
  amount: number;
  method: ConsultationPaymentMethod;
  reference?: string | null;
}

export interface CommitConsultationResultDto {
  consultation: ConsultationDto;
  /** False when a chart finding failed to write: nothing else was written either. */
  saved: boolean;
  executed: number;
  rejected: number;
  amended: number;
  notReviewed: number;
  failed: { auditId: string; intent: string; errorMessage: string }[];
  appointmentId: string | null;
  /** The insurer care forms the save filled and sent to the front desk. */
  insuranceForms?: InsuranceFormIssuedDto[];
  /** Set when the record saved but its insurance forms could not be made. */
  insuranceFormError?: string | null;
  invoiceId?: string | null;
  invoiceNumber?: string | null;
  /** How many payments were recorded as receipts. */
  receipts?: number;
}

/** A care form a saved consultation produced, as the save reports it. */
export interface InsuranceFormIssuedDto {
  id: string;
  number: string;
  insurerName: string | null;
  formName: string;
  purpose: 'EXECUTION' | 'PRIOR_AGREEMENT';
  lines: number;
  total: number;
  sent: boolean;
}
