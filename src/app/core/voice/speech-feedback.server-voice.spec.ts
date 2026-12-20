import { TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SERVER_VOICE_WAIT_MS, SpeechFeedbackService } from './speech-feedback.service';
import { VoiceApiService } from './voice-api.service';
import { VoiceContextService } from './voice-context.service';
import { DEFAULT_VOICE_PREFERENCES, VoicePreferencesService } from './voice-preferences.service';

const mp3 = () => new Blob(['mp3'], { type: 'audio/mpeg' });

describe('a confirmation read by the server’s voice', () => {
  let service: SpeechFeedbackService;
  let here: string[];
  let asked: string[];
  let players: FakeAudio[];
  let answer: () => Observable<Blob | null>;
  let serverVoice: string | null;
  let refusesToPlay: boolean;

  class FakeAudio {
    src = '';
    playbackRate = 1;
    duration = 1;
    plays = 0;
    paused = true;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() { players.push(this); }
    play() { this.plays++; this.paused = false; return refusesToPlay ? Promise.reject(new Error('blocked')) : Promise.resolve(); }
    pause() { this.paused = true; }
  }
  const settle = () => vi.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    vi.useFakeTimers();
    here = []; asked = []; players = [];
    serverVoice = 'v1';
    refusesToPlay = false;
    answer = () => of(mp3());
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${Math.random()}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { paused: false, getVoices: () => [], addEventListener: () => undefined, resume: () => undefined, cancel: () => undefined,
        speak: (u: { text: string }) => here.push(u.text) },
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: VoiceApiService, useValue: { speak: (text: string, language: string, voice: string) => { asked.push(`${voice}/${language}/${text}`); return answer(); } } },
        { provide: VoiceContextService, useValue: { snapshot: () => ({ patientName: 'Hélène El Amrani' }) } },
        { provide: VoicePreferencesService, useValue: { speaks: () => true, set: () => undefined, preferences: () => ({ ...DEFAULT_VOICE_PREFERENCES, serverVoice }) } },
      ],
    });
    service = TestBed.inject(SpeechFeedbackService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete (window as { speechSynthesis?: unknown }).speechSynthesis;
  });

  it('is played, with the microphone deaf until a moment after it ends', async () => {
    service.speak('Dent 16 : carie.', 'fr-FR');
    await settle();
    expect(asked).toEqual(['v1/fr/Dent 16 : carie.']);
    expect(players[0].plays).toBe(1);
    expect(here).toEqual([]);
    expect(service.isAudible()).toBe(true);
    players[0].onended?.();
    vi.advanceTimersByTime(500);
    expect(service.isAudible()).toBe(false);
  });

  it('is replaced by this computer’s voice when it is late, and used the next time', async () => {
    const late = new Subject<Blob>();
    answer = () => late;
    service.speak('Dent 16 : carie.', 'fr-FR');
    await vi.advanceTimersByTimeAsync(SERVER_VOICE_WAIT_MS);
    expect(here).toEqual(['Dent 16 : carie.']);
    late.next(mp3());
    await settle();
    expect(players).toHaveLength(0);

    service.speak('Dent 16 : carie.', 'fr-FR');
    await settle();
    expect(asked).toHaveLength(1);
    expect(players[0].plays).toBe(1);
    expect(here).toHaveLength(1);
  });

  it('never sends a sentence that names the patient', async () => {
    service.speak('Rendez-vous de Helene El Amrani demain.', 'fr-FR');
    service.speak('Madame AMRANI est arrivée.', 'fr-FR');
    await settle();
    expect(asked).toEqual([]);
    expect(here).toHaveLength(2);
  });

  it('leaves everything to this computer’s voice where no server voice was chosen', async () => {
    serverVoice = null;
    service.speak('Dent 16 : carie.', 'fr-FR');
    expect(here).toEqual(['Dent 16 : carie.']);
    expect(asked).toEqual([]);
  });

  it('is not heard after something newer, or after a cancel', async () => {
    const first = new Subject<Blob>();
    answer = () => first;
    service.speak('Dent 16 : carie.', 'fr-FR');
    answer = () => of(mp3());
    service.speak('Dent 17 : carie.', 'fr-FR');
    await settle();
    first.next(mp3());
    await settle();
    expect(players[0].plays).toBe(1);

    answer = () => new Subject<Blob>();
    service.speak('Dent 18 : carie.', 'fr-FR');
    service.cancel();
    await vi.advanceTimersByTimeAsync(SERVER_VOICE_WAIT_MS * 2);
    expect(here).toEqual([]);
    expect(service.isAudible()).toBe(false);
  });

  it('falls back when the browser will not play it', async () => {
    refusesToPlay = true;
    service.speak('Dent 16 : carie.', 'fr-FR');
    await settle();
    expect(here).toEqual(['Dent 16 : carie.']);
  });

  it.each([['cannot', () => of(null)], ['fails', () => throwError(() => ({ status: 500 }))]])(
    'stops asking a server that %s', async (_name, refusal) => {
      answer = refusal;
      for (let i = 0; i < 6; i++) {
        service.speak(`Dent 1${i + 1} : carie.`, 'fr-FR');
        await settle();
      }
      expect(asked).toHaveLength(3);
      expect(here).toHaveLength(6);
    });
});
