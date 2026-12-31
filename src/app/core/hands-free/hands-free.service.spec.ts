import '@angular/compiler';
import { HttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssistantPanelService } from '../assistant/assistant-panel.service';
import { AssistantService, ChatEntry } from '../assistant/assistant.service';
import { DictationService } from '../assistant/dictation.service';
import { ConsultationService } from '../consultation/consultation.service';
import { AuthService } from '../services/auth.service';
import { LanguageService } from '../services/language.service';
import { EarconService } from '../voice/earcon.service';
import { SpeechFeedbackService } from '../voice/speech-feedback.service';
import { VoiceOrchestratorService } from '../voice/voice-orchestrator.service';
import { HandsFreePreferencesService, sanitizeHandsFree } from './hands-free-preferences.service';
import { FLOOR_MS, HANDS_FREE_MICROPHONE, HandsFreeService, NAME_LAG_MS, TAIL_MS, TAP_MS, TAP_QUIET_MS, spoken } from './hands-free.service';
import { NameSpotter } from './name-spotter';

describe('HandsFreeService', () => {
  const recording = signal(false);
  const choosingKeys = signal<'talk' | null>(null);
  const offered = signal(true);
  const here = signal({ enabled: true, listening: true, hear: 'device' as 'device' | 'server' });
  const own = signal(sanitizeHandsFree(null));
  let clip: (b: Blob) => void;
  let nameSaid: () => void;
  let frame: ((f: Float32Array | null, rate: number, speaking: boolean) => void) | null;
  let fromConsultation: (text: string, live: boolean) => boolean;
  let heard: (string | Error)[];
  let http: { post: ReturnType<typeof vi.fn> };
  let mic: { [k: string]: any };
  let spotter: { support: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> };
  let chat: { [k: string]: any };
  let log: ReturnType<typeof signal<ChatEntry[]>>;
  let answers: Partial<ChatEntry>[];
  let said: string[];
  let voices: string[];
  let tones: string[];
  let service: HandsFreeService;

  const settle = async (ms = 0) => { TestBed.tick(); await vi.advanceTimersByTimeAsync(ms); TestBed.tick(); await vi.advanceTimersByTimeAsync(0); };
  /** Someone speaks; `named` as this computer's own recogniser hears it. */
  const speak = async (text: string, named = /calypso/i.test(text)) => {
    if (named && here().hear === 'device') nameSaid();
    heard = [text];
    clip(new Blob(['x']));
    await settle(NAME_LAG_MS + 10);
  };
  const push = (e: Partial<ChatEntry>) => log.update(l => [...l, { id: l.length + 1, role: 'assistant', text: '', ...e } as ChatEntry]);

  beforeEach(async () => {
    vi.useFakeTimers();
    recording.set(false);
    choosingKeys.set(null);
    offered.set(true);
    here.set({ enabled: true, listening: true, hear: 'device' });
    own.set(sanitizeHandsFree(null));
    heard = [];
    answers = [];
    said = [];
    voices = [];
    tones = [];
    log = signal<ChatEntry[]>([]);
    http = { post: vi.fn(() => { const t = heard.shift(); return t instanceof Error ? throwError(() => t) : of({ text: t ?? '' }); }) };
    const status = signal('idle');
    mic = {
      status, level: signal(0), speaking: signal(false), isActive: () => status() === 'capturing', resume: vi.fn(), setPaused: vi.fn(), setFrameListener: vi.fn((l: typeof frame) => { frame = l; }),
      setUtteranceHandler: (h: typeof clip) => { clip = h; },
      start: vi.fn(async () => { status.set('capturing'); return true; }), stop: vi.fn(() => status.set('idle')),
    };
    spotter = { support: vi.fn(async () => 'ready'), start: vi.fn((_l, _n, onName) => { nameSaid = onName; }), stop: vi.fn() };
    const busy = signal(false);
    const reply = async () => { busy.set(true); await Promise.resolve(); push(answers.shift() ?? { text: 'Fait.' }); busy.set(false); };
    const settleWaiting = (decision: 'confirmed' | 'cancelled') => log.update(l => l.map(e => (e.decision === 'pending' ? { ...e, decision } : e)));
    chat = {
      log, busy, awaitingConfirm: () => log().some(e => e.decision === 'pending'),
      ask: vi.fn(() => { settleWaiting('cancelled'); return reply(); }),
      confirm: vi.fn(() => { settleWaiting('confirmed'); return reply(); }),
      decline: vi.fn(async () => settleWaiting('cancelled')), stop: vi.fn(async () => undefined),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: HANDS_FREE_MICROPHONE, useValue: mic },
        { provide: NameSpotter, useValue: spotter },
        { provide: HttpClient, useValue: http },
        { provide: AssistantService, useValue: chat },
        { provide: AssistantPanelService, useValue: { offered } },
        { provide: AuthService, useValue: { onSignOut: vi.fn() } },
        { provide: HandsFreePreferencesService, useValue: { enabled: () => here().enabled, here, preferences: own, choosingKeys, setHere: (p: object) => here.update(h => ({ ...h, ...p })) } },
        { provide: ConsultationService, useValue: { isRecording: recording } },
        { provide: DictationService, useValue: { state: signal('idle') } },
        { provide: VoiceOrchestratorService, useValue: { isListening: signal(false), setAssistantListener: (l: typeof fromConsultation) => { fromConsultation = l; } } },
        { provide: SpeechFeedbackService, useValue: { isSupported: () => true, voiceStatus: () => 'ok', speak: (t: string, l: string, interrupt: boolean) => { said.push(`${t}|${interrupt}`); voices.push(l); }, cancel: vi.fn(), isAudible: () => false, unlock: vi.fn() } },
        { provide: EarconService, useValue: { play: (t: string) => tones.push(t), unlock: vi.fn() } },
        { provide: LanguageService, useValue: { currentLang: signal('fr') } },
        { provide: TranslateService, useValue: { instant: (k: string) => k } },
      ],
    });
    service = TestBed.inject(HandsFreeService);
    await settle(10);
  });

  afterEach(() => vi.useRealTimers());

  it('waits for its name, and sends nothing of what is said in the room before', async () => {
    expect(service.state()).toBe('waiting');
    await speak('Bonjour madame, asseyez-vous');
    expect(http.post).not.toHaveBeenCalled();
    expect(service.state()).toBe('waiting');
  });

  it('carries out what is asked in one breath, reads the answer in this computer’s voice, and waits again', async () => {
    answers = [{ text: 'Le devis part à Salma Bennani.' }];
    await speak('Calypso, envoie le devis à Salma');
    expect(chat.ask).toHaveBeenCalledWith('envoie le devis à Salma', { handsFree: true });
    expect(said).toEqual(['Le devis part à Salma Bennani.|false']);
    expect(service.state()).toBe('waiting');
  });

  it('understands any language on a French screen, and answers with the voice of the answer', async () => {
    answers = [{ text: 'حليت ليك الدوسي ديال Salma Bennani.' }, { text: 'The quote is on the screen.' }];
    await speak('كاليبسو، حل ليا الدوسي ديال سلمى', true);
    expect((http.post.mock.calls[0][1] as FormData).get('language')).toBe('auto');
    expect(chat.ask).toHaveBeenCalledWith('حل ليا الدوسي ديال سلمى', { handsFree: true });
    await speak('Calypso, show me her quote');
    expect(voices).toEqual(['ar-MA', 'en-US']);
  });

  it('takes a yes in Darija', async () => {
    answers = [{ text: 'نقبل الدوفي؟', decision: 'pending', proposal: { id: 'p', steps: [] } }];
    await speak('Calypso, قبل الدوفي ديال سلمى');
    await speak('واخا، ديرها');
    expect(chat.confirm).toHaveBeenCalledTimes(1);
  });

  it('opens at its name alone, takes the next sentence, and closes when nobody speaks', async () => {
    await speak('Calypso');
    expect(service.state()).toBe('listening');
    expect(tones).toEqual(['question']);
    await speak('Qui vient demain');
    expect(chat.ask).toHaveBeenCalledWith('Qui vient demain', { handsFree: true });
    await speak('Calypso');
    await settle(FLOOR_MS + 500);
    expect(service.state()).toBe('waiting');
    expect(chat.ask).toHaveBeenCalledTimes(1);
  });

  it('asks again rather than guess when the transcription lost the name', async () => {
    await speak('la salle est prête', true);
    expect(chat.ask).not.toHaveBeenCalled();
    expect(service.state()).toBe('listening');
  });

  it('takes a spoken yes for the Confirm button, and a no for Cancel', async () => {
    answers = [{ text: 'J’enregistre 300 dirhams pour Salma. Je confirme ?', decision: 'pending', proposal: { id: 'p', steps: [] } }];
    await speak('Calypso, Salma a payé 300 dirhams');
    expect(service.state()).toBe('listening');
    await speak('Oui, vas-y');
    expect(chat.confirm).toHaveBeenCalledTimes(1);

    answers = [{ text: 'Je confirme ?', decision: 'pending', proposal: { id: 'q', steps: [] } }];
    await speak('Calypso, encore 100');
    await speak('Non');
    expect(chat.decline).toHaveBeenCalledTimes(1);
    expect(chat.confirm).toHaveBeenCalledTimes(1);
  });

  it('ignores the room while a change waits, but takes a corrected answer', async () => {
    answers = [{ text: 'À 14 heures. Je confirme ?', decision: 'pending', proposal: { id: 'p', steps: [] } }];
    await speak('Calypso, rendez-vous pour Salma');
    await speak('Vous pouvez remettre votre manteau');
    expect(chat.ask).toHaveBeenCalledTimes(1);
    expect(chat.confirm).not.toHaveBeenCalled();
    await speak('Non, plutôt à 15 heures');
    expect(chat.ask).toHaveBeenLastCalledWith('Non, plutôt à 15 heures', { handsFree: true });
  });

  it('confirms later when called again, once the floor has closed', async () => {
    answers = [{ text: 'Je confirme ?', decision: 'pending', proposal: { id: 'p', steps: [] } }];
    await speak('Calypso, Salma a payé');
    await settle(FLOOR_MS + 500);
    await speak('Oui');
    expect(chat.confirm).not.toHaveBeenCalled();
    await speak('Calypso, oui');
    expect(chat.confirm).toHaveBeenCalledTimes(1);
  });

  it('gives the microphone up to a consultation, where it is called through the consultation’s own', async () => {
    recording.set(true);
    await settle(10);
    expect(service.state()).toBe('standby');
    expect(mic['stop']).toHaveBeenCalled();
    expect(fromConsultation('dent 16 carie', true)).toBe(false);
    expect(fromConsultation('assistant, envoie le devis', false)).toBe(true);
    expect(chat.ask).not.toHaveBeenCalled();
    answers = [{ text: 'Je confirme ?', decision: 'pending', proposal: { id: 'p', steps: [] } }];
    expect(fromConsultation('assistant, envoie le devis', true)).toBe(true);
    await settle(200);
    expect(chat.ask).toHaveBeenCalledWith('envoie le devis', { handsFree: true });
    expect(service.state()).toBe('standby');
    expect(fromConsultation('oui', true)).toBe(true);
    await settle(200);
    expect(chat.confirm).toHaveBeenCalled();
    expect(fromConsultation('oui', true)).toBe(false);
    recording.set(false);
    await settle(10);
    expect(service.state()).toBe('waiting');
  });

  it('works by keys alone where the browser cannot listen on its own', async () => {
    spotter.support.mockResolvedValue('unavailable');
    here.update(h => ({ ...h }));
    await settle(10);
    expect([service.state(), service.problem()]).toEqual(['keys', 'NO_LOCAL']);
    expect(mic['isActive']()).toBe(false);
    const key = { code: 'Space', key: ' ', ctrlKey: true, shiftKey: true, altKey: false, metaKey: false, repeat: false } as KeyboardEvent;
    expect(service.onKey(key)).toBe(true);
    await settle(10);
    expect(service.state()).toBe('listening');
    await speak('Qui vient demain', false);
    expect(chat.ask).toHaveBeenCalledTimes(1);
    expect([service.state(), mic['isActive']()]).toEqual(['keys', false]);
    expect(service.onKey({ ...key, code: 'Enter', key: 'Enter' } as KeyboardEvent)).toBe(false);

    // In a consultation it can be called all the same.
    here.update(h => ({ ...h }));
    await settle(10);
    recording.set(true);
    await settle(10);
    expect([service.state(), service.problem()]).toEqual(['standby', null]);
  });

  it('is opened by one key alone, a letter outside a field or Ctrl when it is released', async () => {
    here.update(h => ({ ...h, listening: false }));
    await settle(10);
    const letter = { code: 'KeyG', key: 'g', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, repeat: false, timeStamp: 0 };
    own.update(o => ({ ...o, hotkeys: { ...o.hotkeys, talk: { combo: 'KeyG', label: 'G' } } }));
    expect(service.onKey({ ...letter, target: document.createElement('textarea') } as unknown as KeyboardEvent)).toBe(false);
    expect(service.onKey(letter as KeyboardEvent)).toBe(true);
    await settle(10);
    expect(service.state()).toBe('listening');
    service.act('cancel');
    expect(service.state()).toBe('keys');

    own.update(o => ({ ...o, hotkeys: { ...o.hotkeys, talk: { combo: 'ControlRight', label: 'ControlRight' } } }));
    const ctrl = { ...letter, code: 'ControlRight', key: 'Control', ctrlKey: true } as KeyboardEvent;
    expect(service.onKey(ctrl)).toBe(false);
    expect(service.state()).toBe('keys');
    expect(service.onKeyUp({ ...ctrl, timeStamp: 80 } as KeyboardEvent)).toBe(true);
    await settle(10);
    expect(service.state()).toBe('listening');
    service.act('cancel');

    service.onKey(ctrl);
    service.forgetKey();
    expect(service.onKeyUp({ ...ctrl, timeStamp: 80 } as KeyboardEvent)).toBe(false);
  });

  it('leaves the keys alone while a hotkey is being chosen', () => {
    choosingKeys.set('talk');
    const key = { code: 'KeyL', key: 'L', ctrlKey: true, shiftKey: true } as KeyboardEvent;
    expect(service.onKey(key)).toBe(false);
    choosingKeys.set(null);
    expect(service.onKey(key)).toBe(true);
    expect(here().listening).toBe(false);
  });

  it('listens through the server only when chosen, and then only acts on its name', async () => {
    here.update(h => ({ ...h, hear: 'server' }));
    await settle(10);
    await speak('Bonjour madame');
    expect(http.post).toHaveBeenCalledTimes(1);
    expect(chat.ask).not.toHaveBeenCalled();
    await speak('Calypso, qui vient demain ?');
    expect(chat.ask).toHaveBeenCalledTimes(1);
  });

  it('stops the request under way when told to by name', async () => {
    let finish = () => undefined as void;
    chat['ask'].mockImplementation(() => { chat['busy'].set(true); return new Promise<void>(resolve => (finish = () => { push({ error: 'STOPPED' }); chat['busy'].set(false); resolve(); })); });
    await speak('Calypso, fais le point du mois');
    expect(service.state()).toBe('thinking');
    await speak('Il fait beau');
    expect(chat['stop']).not.toHaveBeenCalled();
    await speak('Calypso, stop');
    expect(chat['stop']).toHaveBeenCalledTimes(1);
    finish();
    await settle(10);
    expect(service.state()).toBe('waiting');
    expect(said).toEqual([]);
  });

  it('says so when a sentence could not be transcribed', async () => {
    nameSaid();
    heard.push(new Error('down'));
    clip(new Blob(['x']));
    await settle(10);
    expect([service.state(), service.problem()]).toEqual(['waiting', 'NOT_HEARD']);
  });

  it('closes the microphone when turned off or no longer allowed', async () => {
    offered.set(false);
    await settle(10);
    expect([service.state(), mic['isActive']()]).toEqual(['off', false]);
    expect(service.onKey({ code: 'Space', key: ' ', ctrlKey: true, shiftKey: true } as KeyboardEvent)).toBe(false);
  });

  describe('with the talk button of a phone', () => {
    /** The microphone hears `ms` of someone talking, or of a quiet room. */
    const hear = async (ms: number, speaking = true) => {
      mic['speaking'].set(speaking);
      for (let t = 0; t < ms; t += 100) {
        frame?.(new Float32Array(1600).fill(speaking ? 0.2 : 0), 16_000, speaking);
        await settle(100);
      }
      mic['speaking'].set(false);
    };

    beforeEach(async () => {
      here.set({ enabled: false, listening: true, hear: 'device' });
      service.button.set(true);
      await settle(10);
    });

    it('keeps the microphone closed until it is pressed, whatever the computer’s choices', () => {
      expect([service.state(), mic['isActive']()]).toEqual(['keys', false]);
      service.button.set(false);
      TestBed.tick();
      expect(service.active()).toBe(false);
    });

    it('sends all that was said while held as one request, pauses included, and closes the microphone', async () => {
      void service.press();
      await settle(10);
      expect([service.state(), service.turnKind()]).toEqual(['listening', 'held']);
      await hear(600);
      await hear(2000, false);
      await hear(600);
      expect(http.post).not.toHaveBeenCalled();
      heard = ['Calypso, rendez-vous pour Salma demain à 10 heures'];
      answers = [{ text: 'Je confirme ?', decision: 'pending', proposal: { id: 'p', steps: [] } }];
      service.release();
      expect(service.state()).toBe('thinking');
      await settle(TAIL_MS + 10);
      expect(http.post).toHaveBeenCalledTimes(1);
      const sent = (http.post.mock.calls[0][1] as FormData).get('audio') as Blob;
      expect(sent.size).toBeGreaterThan(3.2 * 16_000 * 2 - 100);
      expect(chat.ask).toHaveBeenCalledWith('rendez-vous pour Salma demain à 10 heures', { handsFree: true });
      // A question does not open it again: the next press answers.
      expect([service.state(), mic['isActive']()]).toEqual(['keys', false]);

      void service.press();
      await settle(10);
      await hear(500);
      heard = ['oui'];
      service.release();
      await settle(TAIL_MS + 10);
      expect(chat.confirm).toHaveBeenCalledTimes(1);
    });

    it('after a tap listens until a pause, or a second tap', async () => {
      const tap = async () => { void service.press(); await settle(50); service.release(); await settle(10); };
      await tap();
      expect(service.turnKind()).toBe('tapped');
      await hear(500);
      heard = ['Qui vient demain'];
      await settle(TAP_QUIET_MS + TAIL_MS + 200);
      expect(chat.ask).toHaveBeenCalledTimes(1);

      await tap();
      await hear(500);
      heard = ['Et lundi'];
      await tap();
      await settle(TAIL_MS + 10);
      expect(chat.ask).toHaveBeenLastCalledWith('Et lundi', { handsFree: true });

      await tap();
      await settle(FLOOR_MS + 300);
      expect([service.state(), service.problem(), http.post.mock.calls.length]).toEqual(['keys', null, 2]);
    });

    it('sends nothing when the finger slides away, when nobody spoke, or when it is cancelled on the way', async () => {
      void service.press();
      await settle(10);
      await hear(600);
      service.drop();
      expect([service.state(), service.turnKind(), mic['isActive']()]).toEqual(['keys', null, false]);

      void service.press();
      await settle(TAP_MS + 10);
      service.release();
      await settle(TAIL_MS + 10);
      expect([service.state(), service.problem()]).toEqual(['keys', 'NOT_HEARD']);
      expect(http.post).not.toHaveBeenCalled();

      void service.press();
      await settle(10);
      await hear(600);
      service.release();
      expect(service.act('cancel')).toBe(true);
      await settle(TAIL_MS + 10);
      expect(http.post).not.toHaveBeenCalled();
      expect(service.state()).toBe('keys');
    });

    it('goes on after the browser asked for the microphone, and says when it was refused', async () => {
      let answer = (_: boolean) => undefined as void;
      mic['start'].mockImplementationOnce(() => new Promise<boolean>(resolve => { answer = ok => { mic['status'].set(ok ? 'capturing' : 'error'); resolve(ok); }; }));
      void service.press();
      await settle(2000);
      service.interrupted();
      expect(service.turnKind()).toBe('tapped');
      answer(true);
      await settle(10);
      await hear(500);
      heard = ['Qui vient demain'];
      await settle(TAP_QUIET_MS + TAIL_MS + 200);
      expect(chat.ask).toHaveBeenCalledTimes(1);

      mic['start'].mockImplementationOnce(async () => false);
      void service.press();
      await settle(10);
      expect([service.state(), service.turnKind(), service.problem()]).toEqual(['keys', null, 'MIC']);
    });

    it('gives way to a consultation, even while a request is on its way', async () => {
      void service.press();
      await settle(10);
      await hear(600);
      service.release();
      recording.set(true);
      await settle(TAIL_MS + 10);
      expect([service.state(), http.post.mock.calls.length]).toEqual(['standby', 0]);
      void service.press();
      await settle(10);
      expect(service.turnKind()).toBe(null);
    });

    it('leaves the microphone waiting for the name when that was turned on', async () => {
      here.set({ enabled: true, listening: true, hear: 'device' });
      await settle(10);
      expect(service.state()).toBe('waiting');
      void service.press();
      await settle(10);
      await hear(600);
      heard = ['Qui vient demain'];
      service.release();
      await settle(TAIL_MS + 10);
      expect(chat.ask).toHaveBeenCalledTimes(1);
      expect([service.state(), mic['isActive']()]).toEqual(['waiting', true]);
    });
  });

  it('reads the start of a long answer, to the end of a sentence', () => {
    expect(spoken('Deux :\n- Salma\n- Karim')).toBe('Deux : Salma. Karim');
    const long = spoken('Une phrase assez longue pour compter dans le total. '.repeat(20));
    expect(long.length).toBeLessThanOrEqual(421);
    expect(long.endsWith('.')).toBe(true);
  });
});
