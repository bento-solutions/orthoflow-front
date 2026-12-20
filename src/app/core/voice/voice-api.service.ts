import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { PatientClinicalRecord } from '../models/clinical-record.model';
import { CommandOutcome, ConfirmationStatus, ResolverKind, RiskTier } from './voice-intent.model';

export interface IntentDescriptorDto {
  id: string;
  description: string;
  args: Record<string, string>;
  examples: string[];
}

export interface InterpretRequestDto {
  transcript: string;
  locale: string;
  module: string;
  selectedFdi: string | null;
  patientContext: boolean;
  chartType: string;
  recentUtterances: string[];
  availableIntents: IntentDescriptorDto[];
  findingCodes: string[];
  sessionId: string | null;
}

export interface InterpretResponseDto {
  intent: string | null;
  entities: Record<string, unknown>;
  confidence: number;
  clarification: string | null;
  resolver: string;
  provider: string;
  error: string | null;
}

export interface RecordVoiceCommandDto {
  patientId: string | null;
  sessionId: string | null;
  transcript: string;
  locale: string;
  intent: string;
  entities: string;
  resolver: ResolverKind;
  confidence: number | null;
  module: string;
  riskTier: RiskTier;
  confirmationStatus: ConfirmationStatus;
  outcome: CommandOutcome;
  targetType?: string | null;
  targetId?: string | null;
  previousValue?: string | null;
  newValue?: string | null;
  errorMessage?: string | null;
}

export interface VoiceCommandAuditDto extends RecordVoiceCommandDto {
  id: string;
  actorId: string;
  occurredAt: string;
  undoneAt: string | null;
}

/** Server intents the audit row can be executed as on confirmation. */
export type ServerIntent =
  | 'clinical.addFindings'
  | 'clinical.retractFindings'
  | 'clinical.addNote'
  | 'clinical.addAllergy'
  | 'clinical.addMedicalHistory'
  | 'tasks.create';

export interface TranscriptionDto {
  text: string;
  /**
   * The transcript respelled into the command vocabulary — tooth numbers as
   * digits, near-miss terms as the grammar spells them. Parsed first; absent
   * from older servers and from providers that do not produce one.
   */
  normalized?: string | null;
  provider: string;
  model: string;
  language: string | null;
  durationSeconds: number | null;
  /** Non-null when no transcript was produced — fall back, do not fail. */
  error: string | null;
  /** How long the recogniser took, in ms. Absent from an older server. */
  sttMs?: number | null;
  /** The same clip read by a second recogniser: asked for with `check`, and only for a clip with a number in it. */
  secondText?: string | null;
}

/** Live text while someone speaks: what the browser needs to open its own connection to the recogniser. */
export interface RealtimeTokenDto {
  available: boolean;
  error: string | null;
  /** Single use, and good for minutes: never the clinic's key. */
  token: string | null;
  url: string | null;
  model: string | null;
  language: string | null;
  keyterms: string[] | null;
}

/** A voice the server can read confirmations with. */
export interface SpeechVoiceDto {
  id: string;
  name: string;
}

export interface SessionSummaryDto {
  summary: string;
  provider: string;
  model: string;
  commandCount: number;
  truncated: boolean;
  /**
   * True for a model-written narrative that matched the records; false for
   * the structured report the server writes from the records themselves.
   */
  generated?: boolean;
  error: string | null;
}

export interface CommitAmendmentDto {
  originalAuditId: string;
  intent: string;
  /** JSON object, same shape the audit row holds. */
  entities: string;
}

export interface CommitVoiceSessionDto {
  approvedAuditIds: string[];
  rejectedAuditIds: string[];
  amendments: CommitAmendmentDto[];
  summary: string;
}

export interface CommitResultDto {
  session: VoiceSessionDto;
  executed: number;
  rejected: number;
  amended: number;
  /** Dictated commands that were on neither list, so were never reviewed or saved. */
  notReviewed?: number;
  failed: { auditId: string; intent: string; errorMessage: string }[];
}

export interface VoiceSessionDto {
  id: string;
  patientId: string | null;
  actorId: string;
  status: 'ACTIVE' | 'PENDING_REVIEW' | 'COMPLETED' | 'ABANDONED';
  locale: string | null;
  summary: string | null;
  startedAt: string;
  endedAt: string | null;
  confirmedAt: string | null;
}

/** MediaRecorder reports `audio/webm;codecs=opus`; the container is the part that matters. */
function extensionFor(mimeType: string): string {
  const bare = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (bare === 'audio/ogg') return 'ogg';
  if (bare === 'audio/mp4') return 'mp4';
  if (bare === 'audio/wav' || bare === 'audio/wave') return 'wav';
  if (bare === 'audio/mpeg') return 'mp3';
  return 'webm';
}

@Injectable({ providedIn: 'root' })
export class VoiceApiService {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/api/v1/voice`;

  /**
   * Fallback interpretation for an utterance the on-device grammar declined.
   * Returns a *proposed* intent or a question — never a performed action.
   */
  interpret(request: InterpretRequestDto): Observable<InterpretResponseDto> {
    return this.http.post<InterpretResponseDto>(`${this.base}/interpret`, request);
  }

  /**
   * Logs one interpreted command.
   *
   * For a SAFE command (navigation, reads) the client has already acted by
   * the time this is called. For a CONFIRM command this must carry
   * `confirmationStatus: 'PENDING'` and **nothing has been written yet** —
   * the server refuses any other status on that tier. The write happens in
   * {@link confirmCommand}, re-derived from this row.
   */
  recordCommand(entry: RecordVoiceCommandDto): Observable<VoiceCommandAuditDto> {
    return this.http.post<VoiceCommandAuditDto>(`${this.base}/commands`, entry);
  }

  /**
   * Executes a pending command from its own audit row.
   *
   * The client deliberately sends no payload: the server replays exactly what
   * it recorded and showed the doctor, so what executes cannot drift from
   * what was previewed and confirmed.
   */
  confirmCommand(auditId: string): Observable<VoiceCommandAuditDto> {
    return this.http.post<VoiceCommandAuditDto>(`${this.base}/commands/${auditId}/confirm`, {});
  }

  rejectCommand(auditId: string): Observable<VoiceCommandAuditDto> {
    return this.http.post<VoiceCommandAuditDto>(`${this.base}/commands/${auditId}/reject`, {});
  }

  auditForPatient(patientId: string): Observable<VoiceCommandAuditDto[]> {
    return this.http.get<VoiceCommandAuditDto[]>(`${this.base}/commands`, { params: { patientId } });
  }

  startSession(patientId: string | null, locale: string): Observable<VoiceSessionDto> {
    return this.http.post<VoiceSessionDto>(`${this.base}/sessions`, { patientId, locale });
  }

  /** One session's current state — used to check a recovered buffer is still live. */
  getSession(sessionId: string): Observable<VoiceSessionDto> {
    return this.http.get<VoiceSessionDto>(`${this.base}/sessions/${sessionId}`);
  }

  completeSession(
    sessionId: string,
    body: { status: 'PENDING_REVIEW' | 'COMPLETED' | 'ABANDONED'; summary?: string; confirmed: boolean },
  ): Observable<VoiceSessionDto> {
    return this.http.post<VoiceSessionDto>(`${this.base}/sessions/${sessionId}/end`, body);
  }

  /** Read back from the clinical tables — what the session actually persisted. */
  sessionSummary(sessionId: string): Observable<PatientClinicalRecord> {
    return this.http.get<PatientClinicalRecord>(`${this.base}/sessions/${sessionId}/summary`);
  }

  /**
   * Transcribes one recorded clip.
   *
   * The primary capture path. A response carrying `error` means no transcript
   * was produced — switched off, unconfigured, or the provider was
   * unreachable — and the caller falls back to the browser's own recogniser
   * rather than losing the utterance.
   *
   * @param prompt bias text (the patient's name, terms the open tab makes
   *   likely) used for spelling only; it never becomes part of the transcript.
   * @param check have a second recogniser read it too when it holds a number
   */
  transcribe(clip: Blob, language: string, prompt?: string, check = false): Observable<TranscriptionDto> {
    const form = new FormData();
    // The extension matters: some providers infer the container from it.
    form.append('file', clip, `utterance.${extensionFor(clip.type)}`);
    if (language) form.append('language', language);
    if (prompt) form.append('prompt', prompt);
    if (check) form.append('check', 'true');
    return this.http.post<TranscriptionDto>(`${this.base}/transcribe`, form);
  }

  /** A pass to the live recogniser. `available: false` when the clinic has not switched live text on. */
  realtimeToken(language: string): Observable<RealtimeTokenDto> {
    return this.http.post<RealtimeTokenDto>(`${this.base}/realtime-token`, null, { params: { language } });
  }

  /** The server's voices for spoken confirmations; none when it has no speech service. */
  voices(): Observable<SpeechVoiceDto[]> {
    return this.http.get<SpeechVoiceDto[]>(`${this.base}/voices`);
  }

  /** One short sentence read aloud; null (204) when the server cannot, and the computer's own voice reads it. */
  speak(text: string, language: string, voice: string): Observable<Blob | null> {
    return this.http.post(`${this.base}/speak`, { text, language, voice }, { responseType: 'blob', observe: 'response' })
      .pipe(map(response => (response.status === 204 || !response.body?.size ? null : response.body)));
  }

  /**
   * The generated consultation narrative, built server-side from the session's
   * own audit trail. Persists nothing, so the review page may call it again
   * every time the dentist changes what is included.
   *
   * @param auditIds the entries still included at review, so the narrative
   *   never describes one the dentist removed
   */
  summarizeSession(
    sessionId: string,
    auditIds?: string[],
    correctedTeeth?: Record<string, string>,
  ): Observable<SessionSummaryDto> {
    const body: { auditIds?: string[]; correctedTeeth?: Record<string, string> } = {};
    // An empty list is sent as empty: it means "nothing included", not "everything".
    if (auditIds) body.auditIds = auditIds;
    if (correctedTeeth && Object.keys(correctedTeeth).length > 0) body.correctedTeeth = correctedTeeth;
    return this.http.post<SessionSummaryDto>(`${this.base}/sessions/${sessionId}/summarize`, body);
  }

  /**
   * Writes a reviewed examination to the clinical record — the only path by
   * which a buffered session reaches the clinical tables.
   *
   * Commands are named by audit id rather than resent as values, so what
   * executes is re-derived from what the server itself recorded and showed.
   */
  commitSession(sessionId: string, body: CommitVoiceSessionDto): Observable<CommitResultDto> {
    return this.http.post<CommitResultDto>(`${this.base}/sessions/${sessionId}/commit`, body);
  }

  lexicon(): Observable<{ codes: string[]; definitions: unknown[] }> {
    return this.http.get<{ codes: string[]; definitions: unknown[] }>(`${this.base}/lexicon`);
  }
}
