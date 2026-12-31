import '@angular/compiler';
import { HttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsultationService } from '../consultation/consultation.service';
import { AuthService } from '../services/auth.service';
import { CommandRegistryService } from '../services/command-registry.service';
import { LanguageService } from '../services/language.service';
import { PatientService } from '../services/patient.service';
import { QueryCache } from '../services/query-cache.service';
import { ScheduleService } from '../services/schedule.service';
import { AssistantPanelService } from './assistant-panel.service';
import { AssistantService, pageContext } from './assistant.service';
import { DocumentViewerService } from './document-viewer.service';
import { ScreenGuard } from './screen-guard';

const PATIENT = '11111111-2222-4333-8444-555555555555';

describe('AssistantService', () => {
  let http: { post: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
  let router: { url: string; navigateByUrl: ReturnType<typeof vi.fn> };
  let signOut: () => void;
  const consulting = signal(false);
  const recording = signal(false);
  const intro = signal(false);
  const current = signal<{ id: string } | null>(null);
  const documents = { show: vi.fn(), close: vi.fn() };
  const touched = signal(false);
  const opened = vi.fn();
  let chat: AssistantService;
  const fetched = vi.fn();
  const order: string[] = [];
  const refresh = (what: string) => vi.fn(async () => { await Promise.resolve(); order.push(what); });

  /** The server's answer, cut at odd places as a network cuts it. */
  const answers = (...events: [string, unknown][]) => {
    const bytes = new TextEncoder().encode(events.map(([e, d]) => `event:${e}\ndata:${JSON.stringify(d)}\n\n`).join(':working\n\n'));
    fetched.mockResolvedValueOnce(new Response(new ReadableStream({
      start(c) {
        for (let i = 0; i < bytes.length; i += 37) c.enqueue(bytes.slice(i, i + 37));
        c.close();
      },
    })));
  };
  const sent = (n = 0) => JSON.parse(fetched.mock.calls[n][1].body as string);
  const last = () => chat.log()[chat.log().length - 1];

  beforeEach(() => {
    http = { post: vi.fn(() => of({})), delete: vi.fn(() => of(null)) };
    order.length = 0;
    router = { url: `/patients/${PATIENT}?tab=billing`, navigateByUrl: vi.fn(async () => { order.push('page'); return true; }) };
    consulting.set(false);
    recording.set(false);
    intro.set(false);
    current.set(null);
    documents.show.mockReset().mockResolvedValue(null);
    documents.close.mockReset();
    touched.set(false);
    opened.mockClear();
    fetched.mockReset();
    vi.stubGlobal('fetch', fetched);
    document.body.innerHTML = '<main><h1>Dossier</h1></main>';
    TestBed.configureTestingModule({
      providers: [
        { provide: HttpClient, useValue: http },
        { provide: Router, useValue: router },
        { provide: AuthService, useValue: { token: () => 'jwt', onSignOut: (f: () => void) => { signOut = f; } } },
        { provide: LanguageService, useValue: { currentLang: () => 'fr' } },
        { provide: TranslateService, useValue: { instant: (k: string) => k } },
        { provide: CommandRegistryService, useValue: { availableFor: () => [
          { id: 'nav.schedule', label: 'CMD.SCHEDULE', category: 'navigation', execute: opened },
          { id: 'action.theme', label: 'CMD.THEME', category: 'action', execute: opened }] } },
        { provide: ConsultationService, useValue: { isOpen: consulting, isRecording: recording, intro, starting: signal(false) } },
        { provide: DocumentViewerService, useValue: documents },
        { provide: ScreenGuard, useValue: { blocked: 0, arm: vi.fn() } },
        { provide: PatientService, useValue: { refreshPatients: refresh('patients'), currentPatient: current } },
        { provide: ScheduleService, useValue: { refreshAppointments: refresh('appointments') } },
        { provide: QueryCache, useValue: { clear: vi.fn() } },
        { provide: AssistantPanelService, useValue: { check: vi.fn(), pageTouched: touched } },
      ],
    });
    chat = TestBed.inject(AssistantService);
  });
  afterEach(() => vi.unstubAllGlobals());

  const PROPOSAL = { id: 'p1', steps: [{ tool: 'tasks_create', arguments: { title: 'x' }, names: {} }] };

  it('says when a request is spoken, and shows what was done without a confirmation', async () => {
    const steps = [{ tool: 'tasks_create', arguments: { title: 'x' }, names: {} }];
    answers(['start', { conversationId: 'c1' }], ['reply', { text: 'Noté.', ran: { id: 'r', steps }, results: [{ tool: 'tasks_create', ok: true }] }], ['done', { changed: [] }]);
    await chat.ask('note ça', { handsFree: true });
    expect(sent().handsFree).toBe(true);
    expect(last()).toMatchObject({ text: 'Noté.', ran: { steps }, decision: undefined });
    answers(['start', { conversationId: 'c1' }], ['reply', { text: 'Non.', ran: { id: 'r', steps }, results: [{ tool: 'tasks_create', ok: false }] }], ['done', { changed: [] }]);
    await chat.ask('et ça');
    expect(last().ran).toBeUndefined();
    expect(sent(1).handsFree).toBe(false);
  });

  it('sends the request with the patient open, the pages it may open and the screen', async () => {
    answers(['start', { conversationId: 'c1' }], ['progress', { tool: 'patients_get' }], ['reply', { text: 'Bonjour' }], ['done', { changed: [] }]);
    await chat.ask('  résume  ');
    expect(sent()).toMatchObject({ text: 'résume', lang: 'fr', context: { route: `/patients/${PATIENT}`, recordType: 'PATIENT', recordId: PATIENT },
      pages: [{ id: 'nav.schedule', name: 'CMD.SCHEDULE' }] });
    expect(sent().screen).toContain('Dossier');
    expect(last()).toMatchObject({ role: 'assistant', text: 'Bonjour', used: ['patients_get'] });
    expect(chat.busy()).toBe(false);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('confirms the very proposal shown, then draws the page again', async () => {
    answers(['start', { conversationId: 'c1' }], ['reply', { text: 'Je crée', proposal: PROPOSAL }], ['done', { changed: [] }]);
    await chat.ask('crée');
    expect(chat.awaitingConfirm()).toBe(true);
    answers(['progress', { tool: 'tasks_create' }], ['reply', { text: 'Fait', results: [{ tool: 'tasks_create', ok: true }] }], ['done', { changed: ['tasks_create'] }]);
    await chat.confirm();
    expect(sent(1)).toEqual({ conversationId: 'c1', proposalId: 'p1' });
    expect(chat.log()[1].decision).toBe('confirmed');
    expect(last()).toMatchObject({ used: [], results: [{ tool: 'tasks_create', ok: true }] });
    // The shared lists first: the page would otherwise be drawn from the old ones.
    await vi.waitFor(() => expect(order).toEqual(['patients', 'appointments', 'page', 'page']));
  });

  it('does not draw the page again over something being typed, nor during a consultation', async () => {
    for (const reason of [touched, consulting]) {
      reason.set(true);
      answers(['reply', { text: 'Fait' }], ['done', { changed: ['tasks_create'] }]);
      await chat.ask('fais');
      await vi.waitFor(() => expect(last().stale).toBe(true));
      expect(router.navigateByUrl).not.toHaveBeenCalled();
      reason.set(false);
    }
  });

  it('asking something else cancels what was waiting', async () => {
    answers(['start', { conversationId: 'c1' }], ['reply', { text: 'Je crée', proposal: PROPOSAL }], ['done', {}]);
    await chat.ask('crée');
    answers(['reply', { text: 'Ok' }], ['done', {}]);
    await chat.ask('non');
    expect(chat.log()[1].decision).toBe('cancelled');
    await chat.confirm();
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  /** What the browser answers a step the model asked for on the screen. */
  const step = async (tool: string, args: object) => {
    http.post.mockClear();
    answers(['start', { conversationId: 'c1' }], ['screen', { callId: 'k', tool, arguments: JSON.stringify(args) }], ['reply', { text: '' }], ['done', {}]);
    await chat.ask('fais');
    await vi.waitFor(() => expect(http.post).toHaveBeenCalled(), 3000);
    return JSON.parse((http.post.mock.calls[0][1] as { result: string }).result) as { done: string[]; refused: string[] };
  };

  it('opens a part of a patient’s file, or an invoice', async () => {
    await step('open_page', { id: `patient:${PATIENT}`, tab: 'billing' });
    expect(router.navigateByUrl).toHaveBeenLastCalledWith(`/patients/${PATIENT}?tab=billing`);
    await step('open_page', { id: `patient:${PATIENT}`, tab: '../../settings' });
    expect(router.navigateByUrl).toHaveBeenLastCalledWith(`/patients/${PATIENT}`);
    await step('open_page', { id: `invoice:${PATIENT}` });
    expect(router.navigateByUrl).toHaveBeenLastCalledWith(`/billing/invoices/${PATIENT}`);
    expect(documents.close).toHaveBeenCalledTimes(3);
  });

  it('shows a document, during a consultation too, or says why not', async () => {
    consulting.set(true);
    expect((await step('document_show', { kind: 'QUOTE', id: PATIENT })).done).toHaveLength(1);
    expect(documents.show).toHaveBeenCalledWith('QUOTE', PATIENT);
    documents.show.mockResolvedValue('no such document');
    expect((await step('document_show', { kind: 'QUOTE', id: PATIENT })).refused).toEqual(['no such document']);
  });

  it('starts a consultation in the patient’s file, and says when the person’s press is needed', async () => {
    router.navigateByUrl.mockImplementation(async () => { current.set({ id: PATIENT }); intro.set(true); return true; });
    expect((await step('consultation_start', { patientId: PATIENT })).done[0]).toContain('not started');
    expect(router.navigateByUrl).toHaveBeenCalledWith(`/patients/${PATIENT}?consultation=1`);
    router.navigateByUrl.mockImplementation(async () => { consulting.set(true); recording.set(true); return true; });
    expect((await step('consultation_start', { patientId: PATIENT })).done[0]).toContain('recording');
    expect((await step('consultation_start', { patientId: PATIENT })).refused[0]).toContain('already open');
    consulting.set(false);
    expect((await step('consultation_start', { patientId: 'Salma' })).refused).toEqual(['no such patient']);
  });

  it('does not take a step it has never heard of for another one', async () => {
    expect((await step('patients_erase', { id: 'nav.schedule' })).refused[0]).toContain('reload');
    expect(opened).not.toHaveBeenCalled();
  });

  it('opens only a page it was offered or a patient, and none during a consultation', async () => {
    const open = async (id: string) => {
      http.post.mockClear();
      answers(['start', { conversationId: 'c1' }], ['screen', { callId: 'k', tool: 'open_page', arguments: JSON.stringify({ id }) }], ['reply', { text: '' }], ['done', {}]);
      await chat.ask('ouvre');
      await vi.waitFor(() => expect(http.post).toHaveBeenCalled(), 3000);
      return JSON.parse((http.post.mock.calls[0][1] as { result: string }).result) as { done: string[]; refused: string[] };
    };
    expect((await open('nav.schedule')).done).toHaveLength(1);
    expect(opened).toHaveBeenCalledTimes(1);
    expect((await open(`patient:${PATIENT}`)).done).toHaveLength(1);
    expect(router.navigateByUrl).toHaveBeenCalledWith(`/patients/${PATIENT}`);
    expect((await open('action.theme')).refused).toEqual(['no such page']);
    expect((await open('https://example.org')).refused).toEqual(['no such page']);
    consulting.set(true);
    expect((await open('nav.schedule')).refused[0]).toContain('consultation');
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('says why it could not answer, and that a cut connection may have hidden a save', async () => {
    fetched.mockResolvedValueOnce(new Response(JSON.stringify({ code: 'BUDGET_REACHED' }), { status: 402 }));
    await chat.ask('a');
    expect(last().error).toBe('BUDGET_REACHED');
    answers(['start', { conversationId: 'c1' }]);
    await chat.ask('b');
    expect(last().error).toBe('LOST');
    answers(['error', { code: 'MODEL_FAILED' }]);
    await chat.ask('c');
    expect(last().error).toBe('MODEL_FAILED');
    expect(chat.busy()).toBe(false);
  });

  it('forgets everything at sign-out', async () => {
    answers(['start', { conversationId: 'c1' }], ['reply', { text: 'Salma Bennani' }], ['done', {}]);
    await chat.ask('qui ?');
    signOut();
    expect(chat.log()).toEqual([]);
    answers(['reply', { text: '' }], ['done', {}]);
    await chat.ask('encore');
    expect(sent(1).conversationId).toBeUndefined();
  });

  it('names the patient whose file is open, and no other record', () => {
    document.body.innerHTML = '<app-patient-banner><h2> Salma  Bennani </h2></app-patient-banner>';
    expect(pageContext(`/patients/${PATIENT}`)).toMatchObject({ recordId: PATIENT, recordTitle: 'Salma Bennani' });
    expect(pageContext('/patients?search=Bennani')).toEqual({ route: '/patients' });
  });
});
