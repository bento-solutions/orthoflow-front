import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  CommitConsultationDto,
  CommitConsultationResultDto,
  ConsultationConfigDto,
  ConsultationDto,
  ConsultationLinePayload,
  ConsultationLogDto,
  ConsultationMode,
  ExtractionResponseDto,
  RetranscriptionDto,
} from './consultation.model';
import { ConsultationDocumentRequest } from './consultation-documents';

/** The server side of full-consultation recording. See {@link ConsultationService}. */
@Injectable({ providedIn: 'root' })
export class ConsultationApiService {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/api/v1/consultations`;

  /** Whether to offer the feature at all, and whether a model reads the conversation. */
  config(): Observable<ConsultationConfigDto> {
    return this.http.get<ConsultationConfigDto>(`${this.base}/config`);
  }

  /**
   * Starts recording. `patientInformed` is the doctor's attestation that the
   * patient was told the conversation is transcribed and kept; the server
   * refuses to start without it.
   */
  start(patientId: string, locale: string, patientInformed: boolean, mode?: ConsultationMode): Observable<ConsultationDto> {
    return this.http.post<ConsultationDto>(this.base, { patientId, locale, patientInformed, ...(mode ? { mode } : {}) });
  }

  /** The patient's unfinished consultation, or null (the server answers 204). */
  open(patientId: string): Observable<ConsultationDto | null> {
    return this.http.get<ConsultationDto | null>(`${this.base}/open`, { params: { patientId } });
  }

  get(id: string): Observable<ConsultationDto> {
    return this.http.get<ConsultationDto>(`${this.base}/${id}`);
  }

  /** A patient's consultations, newest first, without transcripts. */
  list(patientId: string): Observable<ConsultationDto[]> {
    return this.http.get<ConsultationDto[]>(this.base, { params: { patientId } });
  }

  /**
   * Reads the conversation so far and says what it established. Also saves the
   * transcript, so a crash loses at most the last few seconds.
   */
  /**
   * A full reading by default. A tail reading sends the same conversation but is
   * answered from its end, against `known` — the labels already read, never who
   * the patient is.
   */
  extract(id: string, transcript: string, lines: ConsultationLinePayload[] = [],
          options: { mode?: 'full' | 'tail'; known?: string[] } = {}): Observable<ExtractionResponseDto> {
    const body: Record<string, unknown> = { transcript, lines };
    if (options.mode === 'tail') {
      body['mode'] = 'tail';
      body['known'] = (options.known ?? []).slice(0, 50).map(label => label.slice(0, 160));
    }
    return this.http.post<ExtractionResponseDto>(`${this.base}/${id}/extract`, body);
  }

  /** The doctor called the consultation: the chart commands start to work. */
  /** Keeps the conversation without reading it: a deferred consultation, while it records. */
  keepLines(id: string, transcript: string, lines: ConsultationLinePayload[]): Observable<void> {
    return this.http.post<void>(`${this.base}/${id}/lines`, { transcript, lines });
  }

  /** Sends the recording of the conversation; sending it again replaces it. */
  uploadAudio(id: string, audio: Blob, startedAt: number, durationMs: number): Observable<ConsultationDto> {
    const form = new FormData();
    const extension = audio.type.includes('ogg') ? 'ogg' : audio.type.includes('mp4') ? 'm4a' : 'webm';
    form.append('file', audio, `consultation.${extension}`);
    form.append('startedAt', new Date(startedAt).toISOString());
    form.append('durationMs', String(Math.round(durationMs)));
    return this.http.post<ConsultationDto>(`${this.base}/${id}/audio`, form);
  }

  /**
   * Has the kept recording read again as one piece, with who said what. Always answers: `error` says
   * why there is nothing, and the live lines are then used. Asked twice, it answers the same.
   */
  retranscribe(id: string): Observable<RetranscriptionDto> {
    return this.http.post<RetranscriptionDto>(`${this.base}/${id}/retranscribe`, null);
  }

  /** The recording, as bytes: it needs the signed-in user's token, so it cannot be a plain <audio src>. */
  audio(id: string): Observable<Blob> {
    return this.http.get(`${this.base}/${id}/audio`, { responseType: 'blob' });
  }

  deleteAudio(id: string): Observable<ConsultationDto> {
    return this.http.delete<ConsultationDto>(`${this.base}/${id}/audio`);
  }

  beginExamination(id: string): Observable<ConsultationDto> {
    return this.http.post<ConsultationDto>(`${this.base}/${id}/examination`, {});
  }

  /** Recording stops; the doctor reviews. */
  end(id: string, transcript: string, lines: ConsultationLinePayload[] = []): Observable<ConsultationDto> {
    return this.http.post<ConsultationDto>(`${this.base}/${id}/end`, { transcript, lines });
  }

  /** The doctor forgot something: recording starts again, everything caught so far kept. */
  continue(id: string): Observable<ConsultationDto> {
    return this.http.post<ConsultationDto>(`${this.base}/${id}/continue`, {});
  }

  /** The consultation log: what was said and when, the commands, what the doctor validated. */
  log(id: string): Observable<ConsultationLogDto> {
    return this.http.get<ConsultationLogDto>(`${this.base}/${id}/log`);
  }

  /** Saves what the doctor validated. `saved: false` means a chart finding failed and nothing was written. */
  commit(id: string, body: CommitConsultationDto): Observable<CommitConsultationResultDto> {
    return this.http.post<CommitConsultationResultDto>(`${this.base}/${id}/commit`, body);
  }

  /**
   * Lays out the report or the assistant's sheet as a PDF. The report is also
   * kept in the patient's documents.
   */
  document(body: ConsultationDocumentRequest): Observable<Blob> {
    return this.http.post(`${this.base}/documents`, body, { responseType: 'blob' });
  }

  /** Throws it away, transcript included. */
  /** Keeps the doctor's decisions so a reload does not undo them. */
  saveReviewState(id: string, state: unknown): Observable<void> {
    return this.http.put<void>(`${this.base}/${id}/review-state`, state);
  }

  abandon(id: string): Observable<ConsultationDto> {
    return this.http.post<ConsultationDto>(`${this.base}/${id}/abandon`, {});
  }
}
