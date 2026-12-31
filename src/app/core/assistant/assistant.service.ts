import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { api } from '../api/url';
import { ConsultationService } from '../consultation/consultation.service';
import { AuthService } from '../services/auth.service';
import { CommandRegistryService } from '../services/command-registry.service';
import { LanguageService } from '../services/language.service';
import { PatientService } from '../services/patient.service';
import { QueryCache } from '../services/query-cache.service';
import { ScheduleService } from '../services/schedule.service';
import { parseSse } from '../services/sse';
import { AssistantPanelService } from './assistant-panel.service';
import { DocumentViewerService } from './document-viewer.service';
import { ScreenAction, act, readScreen } from './screen-bridge';
import { ScreenGuard } from './screen-guard';
import type { Schema } from './wire';

/** One change the server will make once the person confirms, exactly as it will make it. */
export interface ProposalStep {
  tool: string;
  arguments: Record<string, unknown>;
  /** Who or what the ids in the arguments are. */
  names: Record<string, string>;
}

export interface StepResult {
  tool: string;
  ok: boolean;
  /** Not run, because an earlier one failed or the person stopped it. */
  skipped?: boolean;
  message?: string;
}

/** One message of the conversation. The server keeps its own copy, for the model. */
export interface ChatEntry {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  files?: { name: string; kind: string }[];
  /** The tools used for this answer, in order, each once. */
  used?: string[];
  proposal?: { id: string; steps: ProposalStep[] };
  decision?: 'pending' | 'confirmed' | 'cancelled';
  /** Changes a hands-free request made at once, as the clinic allows. */
  ran?: { steps: ProposalStep[] };
  results?: StepResult[];
  /** The end of an `ASSISTANT.ERROR.` key. */
  error?: string;
  /** The page still shows what was there before this change: the person was typing in it. */
  stale?: boolean;
}

export interface Attachment {
  id: number;
  name: string;
  kind: string;
  state: 'uploading' | 'ready' | 'failed';
  fileId?: string;
  error?: string;
}

/** The server checks both too. */
export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

const UUID = '[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}';
const PATIENT_PAGE = new RegExp(`^/patients/(${UUID})(?=$|[/?#])`);
const RECORD = new RegExp(`^(patient|invoice):(${UUID})$`);
const ONE_UUID = new RegExp(`^${UUID}$`);
/** The parts of a patient's file, as its address names them (backend ScreenTools). */
const TABS = ['summary', 'chart', 'visits', 'imaging', 'billing', 'documents'];
/** The file, and any consultation left unfinished, load before one starts. */
const CONSULTATION_WAIT_MS = 12_000;
/** Commands that do something other than open a page. */
const NOT_PAGES = new Set(['action.assistant', 'action.help', 'action.theme']);

const settle = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
type Json = Record<string, unknown>;
interface ScreenStep { done: string[]; refused: string[]; screen: string }
const did = (what: string): ScreenStep => ({ done: [what], refused: [], screen: readScreen() });
const refused = (why: string): ScreenStep => ({ done: [], refused: [why], screen: readScreen() });
const isJson = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * The conversation with the assistant. A change always takes two steps: the server shows the exact
 * calls it queued, the person confirms them once, and the server runs those and nothing else. The
 * server enforces it; this service only shows it, and works the screen when the model asks.
 */
@Injectable({ providedIn: 'root' })
export class AssistantService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly language = inject(LanguageService);
  private readonly translate = inject(TranslateService);
  private readonly commands = inject(CommandRegistryService);
  private readonly consultation = inject(ConsultationService);
  private readonly guard = inject(ScreenGuard);
  private readonly panel = inject(AssistantPanelService);
  private readonly patients = inject(PatientService);
  private readonly schedule = inject(ScheduleService);
  private readonly figures = inject(QueryCache);
  private readonly documents = inject(DocumentViewerService);

  readonly log = signal<ChatEntry[]>([]);
  readonly phase = signal<'idle' | 'thinking' | 'applying' | 'stopping'>('idle');
  readonly busy = computed(() => this.phase() !== 'idle');
  /** The tools used so far for the request under way. */
  readonly progress = signal<string[]>([]);
  readonly attachments = signal<Attachment[]>([]);
  readonly uploading = computed(() => this.attachments().some(a => a.state === 'uploading'));
  readonly awaitingConfirm = computed(() => this.log().some(e => e.decision === 'pending'));

  private conversationId: string | null = null;
  private controller: AbortController | null = null;
  private nextId = 1;

  constructor() {
    // The next person at this computer starts from nothing.
    this.auth.onSignOut(() => this.clear());
  }

  // ── Requests ──

  /** Sends a request. A change still waiting is dropped: asking something else replaces it. */
  async ask(text: string, options: { handsFree?: boolean } = {}): Promise<void> {
    const said = text.trim();
    const files = this.attachments().filter(a => a.state === 'ready');
    if ((!said && !files.length) || this.busy() || this.uploading()) return;
    this.settle('cancelled');
    this.attachments.set([]);
    this.push({ role: 'user', text: said, files: files.length ? files.map(({ name, kind }) => ({ name, kind })) : undefined });
    const body: Schema<'AssistantAsk'> = {
      text: said, lang: this.language.currentLang(), conversationId: this.conversationId ?? undefined,
      fileIds: files.map(f => f.fileId!), context: pageContext(this.router.url), pages: this.pages(), screen: readScreen(),
      handsFree: options.handsFree ?? false,
    };
    await this.stream('/assistant/ask', body, 'thinking');
  }

  async confirm(): Promise<void> {
    const waiting = this.log().find(e => e.decision === 'pending');
    if (!waiting?.proposal || !this.conversationId || this.busy()) return;
    this.settle('confirmed');
    const body: Schema<'AssistantConfirm'> = { conversationId: this.conversationId, proposalId: waiting.proposal.id };
    await this.stream('/assistant/confirm', body, 'applying');
  }

  /** Drops the change that waits: nothing was written. */
  async decline(): Promise<void> {
    if (this.busy()) return;
    this.settle('cancelled');
    await this.cancelOnServer();
  }

  /** Stops the request under way. A change being written finishes; the ones after it do not start. */
  async stop(): Promise<void> {
    if (!this.busy() || this.phase() === 'stopping') return;
    this.phase.set('stopping');
    if (this.conversationId) await this.cancelOnServer();
    else this.controller?.abort();
  }

  /** Forgets the conversation: the next request starts afresh. */
  reset(): void {
    if (this.busy()) return;
    const id = this.conversationId;
    this.clear();
    if (id) void firstValueFrom(this.http.delete(api(`/assistant/conversations/${id}`))).catch(() => undefined);
  }

  private clear(): void {
    this.controller?.abort();
    this.controller = null;
    this.conversationId = null;
    this.log.set([]);
    this.progress.set([]);
    this.attachments.set([]);
    this.phase.set('idle');
  }

  private async cancelOnServer(): Promise<void> {
    if (!this.conversationId) return;
    const body: Schema<'AssistantConversationRef'> = { conversationId: this.conversationId };
    await firstValueFrom(this.http.post(api('/assistant/cancel'), body)).catch(() => undefined);
  }

  // ── Files ──

  attach(files: File[]): void {
    let room = MAX_ATTACHMENTS - this.attachments().filter(a => a.state !== 'failed').length;
    for (const file of files) {
      const error = room <= 0 ? 'TOO_MANY' : file.size > MAX_ATTACHMENT_BYTES ? 'TOO_BIG' : undefined;
      if (!error) room--;
      const entry: Attachment = { id: this.nextId++, name: file.name, kind: 'text', state: error ? 'failed' : 'uploading', error };
      this.attachments.update(list => [...list, entry]);
      if (!error) void this.upload(entry.id, file);
    }
  }

  detach(id: number): void {
    this.attachments.update(list => list.filter(a => a.id !== id));
  }

  private async upload(id: number, file: File): Promise<void> {
    const update = (patch: Partial<Attachment>) => this.attachments.update(list => list.map(a => (a.id === id ? { ...a, ...patch } : a)));
    const form = new FormData();
    form.append('file', file, file.name);
    try {
      const stored = await firstValueFrom(this.http.post<Schema<'AssistantUploaded'>>(api('/assistant/files'), form));
      update({ state: 'ready', fileId: stored.fileId, kind: stored.kind });
    } catch (e) {
      const status = e instanceof HttpErrorResponse ? e.status : 0;
      update({ state: 'failed', error: status === 413 ? 'TOO_BIG' : status === 400 ? 'FILE_TYPE' : 'UPLOAD' });
    }
  }

  // ── The stream ──

  private async stream(path: string, body: unknown, phase: 'thinking' | 'applying'): Promise<void> {
    const controller = new AbortController();
    this.controller = controller;
    this.phase.set(phase);
    this.progress.set([]);
    let over = false;
    try {
      const response = await fetch(api(path), {
        method: 'POST', signal: controller.signal, body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', Authorization: `Bearer ${this.auth.token()}` },
      });
      if (!response.ok || !response.body) {
        const problem = await response.json().catch(() => ({})) as { code?: unknown };
        const code = response.status === 401 ? 'SESSION' : typeof problem.code === 'string' ? problem.code : 'FAILED';
        if (['NOT_SET_UP', 'OFF', 'NOT_ALLOWED', 'BUDGET_REACHED'].includes(code)) void this.panel.check();
        this.fail(code);
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const { messages, rest } = parseSse(buffer + decoder.decode(value, { stream: true }));
        buffer = rest;
        for (const m of messages) over = this.event(m.event, m.data, phase) || over;
      }
      if (!over) this.fail('LOST');
    } catch {
      if (controller !== this.controller) return;
      if (!over) this.fail(controller.signal.aborted ? 'STOPPED' : 'LOST');
    } finally {
      if (controller === this.controller) {
        this.controller = null;
        this.phase.set('idle');
        this.progress.set([]);
      }
    }
  }

  /** Handles one event; true when the request is over. */
  private event(name: string, data: string, phase: 'thinking' | 'applying'): boolean {
    let payload: Json;
    try {
      payload = JSON.parse(data) as Json;
    } catch {
      return false;
    }
    switch (name) {
      case 'start':
        this.conversationId = String(payload['conversationId']);
        return false;
      case 'progress': {
        const tool = String(payload['tool']);
        this.progress.update(list => [...list.filter(t => t !== tool), tool]);
        return false;
      }
      case 'screen':
        void this.screenStep(payload);
        return false;
      case 'reply': {
        const proposal = isJson(payload['proposal']) ? payload['proposal'] as unknown as ChatEntry['proposal'] : undefined;
        const results = Array.isArray(payload['results']) ? payload['results'] as StepResult[] : undefined;
        // Only what was really done: a step that failed or was not reached is told by its result.
        const steps = isJson(payload['ran']) ? (payload['ran'] as unknown as { steps: ProposalStep[] }).steps.filter((_, i) => results?.[i]?.ok) : [];
        const ran = steps.length ? { steps } : undefined;
        // The confirmed changes show as results: naming them again as steps would say it twice.
        const used = this.progress().filter(t => !results?.some(r => r.tool === t));
        this.push({ role: 'assistant', text: String(payload['text'] ?? ''), used, results, ran, proposal, decision: proposal ? 'pending' : undefined });
        return false;
      }
      case 'done':
        if (Array.isArray(payload['changed']) && payload['changed'].length) void this.showChanges();
        return true;
      case 'error':
        this.fail(String(payload['code'] ?? 'FAILED'));
        if (phase === 'applying') void this.showChanges();
        return true;
      default:
        return false;
    }
  }

  // ── The screen ──

  /** A step the model asked for on the screen: carried out here, and the new screen goes back to it. */
  private async screenStep(payload: Json): Promise<void> {
    const conversationId = this.conversationId;
    if (!conversationId) return;
    let result: ScreenStep;
    try {
      const args = JSON.parse(String(payload['arguments'] ?? '{}')) as Json;
      if (this.phase() === 'stopping') result = { done: [], refused: ['the person stopped'], screen: '' };
      else {
        switch (payload['tool']) {
          case 'screen_act': result = await act(Array.isArray(args['actions']) ? args['actions'] as ScreenAction[] : [], this.guard); break;
          case 'open_page': result = await this.openPage(String(args['id'] ?? ''), String(args['tab'] ?? '')); break;
          case 'document_show': result = await this.showDocument(String(args['kind'] ?? ''), String(args['id'] ?? '')); break;
          case 'consultation_start': result = await this.startConsultation(String(args['patientId'] ?? '')); break;
          default: result = refused('this page is older than the assistant: the person must reload it');
        }
      }
    } catch {
      result = refused('the step failed');
    }
    const body: Schema<'AssistantScreenResult'> = { conversationId, callId: String(payload['callId']), result: JSON.stringify(result) };
    await firstValueFrom(this.http.post(api('/assistant/screen-result'), body)).catch(() => undefined);
  }

  private async openPage(id: string, tab: string): Promise<ScreenStep> {
    if (this.consultation.isOpen()) return refused('a consultation is open on this page: the person must finish it before leaving');
    const [, kind, record] = id.match(RECORD) ?? [];
    const page = this.pageCommands().find(c => c.id === id);
    if (!record && !page) return refused('no such page');
    this.documents.close();
    if (kind === 'patient') await this.router.navigateByUrl(`/patients/${record}` + (TABS.includes(tab) && tab !== 'summary' ? `?tab=${tab}` : ''));
    else if (kind === 'invoice') await this.router.navigateByUrl(`/billing/invoices/${record}`);
    else page!.execute();
    await settle(900);
    return did(`opened ${id}${kind === 'patient' && TABS.includes(tab) ? ` (${tab})` : ''}`);
  }

  /** Over the page, so it also works during a consultation. */
  private async showDocument(kind: string, id: string): Promise<ScreenStep> {
    const problem = await this.documents.show(kind, id);
    if (problem) return refused(problem);
    await settle(50);
    return did('the document is on the screen');
  }

  /**
   * The patient's file starts it, as its own button does. Someone who never chose to skip the card that
   * says the patient was told gets that card: that press is theirs.
   */
  private async startConsultation(patientId: string): Promise<ScreenStep> {
    if (!ONE_UUID.test(patientId)) return refused('no such patient');
    if (this.consultation.isOpen()) return refused('a consultation is already open: the person must finish it first');
    this.documents.close();
    if (!await this.router.navigateByUrl(`/patients/${patientId}?consultation=1`)) return refused('the file could not be opened');
    const here = () => this.patients.currentPatient()?.id === patientId;
    for (const end = Date.now() + CONSULTATION_WAIT_MS; Date.now() < end; await settle(150)) {
      if (!here()) continue;
      if (this.consultation.isRecording()) return did('the consultation is started and recording');
      if (this.consultation.isOpen()) return did('an unfinished consultation of this patient is open again, waiting to be reviewed');
      if (this.consultation.intro() && !this.consultation.starting()) {
        return did('the file is open and ready, not started: the person ticks "Patient informed" and presses Start, as the patient must have been told it is recorded');
      }
    }
    return refused(here() ? 'the consultation did not start: the microphone or the service is not available' : 'the file could not be opened');
  }

  private pageCommands() {
    return this.commands.availableFor(this.router.url)
      .filter(c => (c.category === 'navigation' || c.category === 'action') && /^(nav|action)\./.test(c.id) && !NOT_PAGES.has(c.id));
  }

  /** The pages this person may open: what the ⌘K palette offers them. */
  private pages(): Schema<'AssistantPageRef'>[] {
    return this.pageCommands().map(c => ({ id: c.id, name: this.translate.instant(c.label) }));
  }

  /**
   * Draws the page again so it shows what was changed. Not over something being typed, nor during a
   * consultation: then the answer offers a button instead.
   */
  private async showChanges(): Promise<void> {
    // Pages share these two lists and do not ask for them again when they open.
    this.figures.clear();
    await Promise.all([this.patients.refreshPatients(), this.schedule.refreshAppointments(undefined, { silent: true })]);
    if (this.consultation.isOpen() || this.panel.pageTouched() || document.querySelector('[aria-modal="true"]')) {
      this.log.update(list => list.map((e, i) => (i === list.length - 1 ? { ...e, stale: true } : e)));
      return;
    }
    await this.redraw();
  }

  async redraw(): Promise<void> {
    if (this.consultation.isOpen()) return;
    const url = this.router.url;
    const y = window.scrollY;
    await this.router.navigateByUrl('/account', { skipLocationChange: true });
    await this.router.navigateByUrl(url);
    this.log.update(list => list.map(e => (e.stale ? { ...e, stale: false } : e)));
    setTimeout(() => window.scrollTo(0, y), 300);
  }

  // ── The log ──

  private push(entry: Omit<ChatEntry, 'id'>): void {
    this.log.update(list => [...list, { ...entry, id: this.nextId++ }].slice(-200));
  }

  private settle(decision: 'confirmed' | 'cancelled'): void {
    this.log.update(list => list.map(e => (e.decision === 'pending' ? { ...e, decision } : e)));
  }

  private fail(code: string): void {
    this.push({ role: 'assistant', text: '', error: code });
  }
}

/** The page open, and the patient whose file it is. */
export function pageContext(url: string, doc: Document = document): Schema<'AssistantContext'> {
  const id = url.match(PATIENT_PAGE)?.[1];
  // Without the query: it may hold what someone searched for.
  const context: Schema<'AssistantContext'> = { route: url.split(/[?#]/)[0].slice(0, 300) };
  if (!id) return context;
  const name = doc.querySelector('app-patient-banner h2')?.textContent?.replace(/\s+/g, ' ').trim();
  return { ...context, recordType: 'PATIENT', recordId: id, ...(name ? { recordTitle: name.slice(0, 160) } : {}) };
}
