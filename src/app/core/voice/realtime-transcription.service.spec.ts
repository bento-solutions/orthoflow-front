import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioCaptureService } from './audio-capture.service';
import { InputLanguageService } from './input-language.service';
import { RealtimeTranscriptionService, toPcm16Base64 } from './realtime-transcription.service';
import { RealtimeTokenDto, VoiceApiService } from './voice-api.service';

const PASS: RealtimeTokenDto = {
  available: true, error: null, token: 'once', url: 'wss://api.elevenlabs.io/v1/speech-to-text/realtime', model: 'live', language: 'fr', keyterms: ['carie', 'Calypso'],
};

class FakeSocket {
  static all: FakeSocket[] = [];
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  sent: Array<Record<string, unknown>> = [];
  closed = false;
  constructor(public url: string) { FakeSocket.all.push(this); }
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.closed = true; }
  says(message: Record<string, unknown>) { this.onmessage?.({ data: JSON.stringify(message) }); }
}

describe('live text', () => {
  let service: RealtimeTranscriptionService;
  let frame: ((f: Float32Array | null, rate: number, speaking: boolean) => void) | null;
  let answer: () => Observable<RealtimeTokenDto>;
  let asked: string[];
  let language: string;
  const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
  /** `ms` of microphone, in the 10 ms frames it comes in. */
  const hear = async (ms: number, speaking: boolean) => {
    for (let at = 0; at < ms; at += 10) frame?.(new Float32Array(480), 48_000, speaking);
    await settle();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.all = [];
    vi.stubGlobal('WebSocket', FakeSocket);
    frame = null;
    asked = [];
    language = 'fr';
    answer = () => of(PASS);
    TestBed.configureTestingModule({
      providers: [
        { provide: VoiceApiService, useValue: { realtimeToken: (l: string) => { asked.push(l); return answer(); } } },
        { provide: AudioCaptureService, useValue: { setFrameListener: (l: typeof frame) => { frame = l; } } },
        { provide: InputLanguageService, useValue: { language: () => language } },
      ],
    });
    service = TestBed.inject(RealtimeTranscriptionService);
    service.enable();
  });

  afterEach(() => {
    service.disable();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('opens nothing for silence', async () => {
    await hear(5_000, false);
    expect(asked).toEqual([]);
  });

  it('sends what was said while the connection opened, with a little before it, and shows the words', async () => {
    await hear(1_000, false);
    await hear(300, true);
    const [socket] = FakeSocket.all;
    expect(socket.sent).toEqual([]);
    socket.says({ message_type: 'session_started' });
    expect(socket.sent).toHaveLength(4 + 3);
    // 100 ms at 16 kHz, 16 bits.
    expect(atob(String(socket.sent[0]['audio_base_64'])).length).toBe(3_200);

    socket.says({ message_type: 'partial_transcript', text: 'dent seize' });
    expect(service.text()).toBe('dent seize');
    socket.says({ message_type: 'committed_transcript', text: 'Dent 16, carie.' });
    expect(service.text()).toBe('Dent 16, carie.');
    // The next sentence starts from nothing.
    await hear(2_000, false);
    await hear(100, true);
    expect(service.text()).toBe('');
  });

  it('asks for the connection with the pass, the language and the vocabulary, and never a key', async () => {
    await hear(100, true);
    const url = new URL(FakeSocket.all[0].url);
    expect(url.searchParams.get('token')).toBe('once');
    expect(url.searchParams.get('language_code')).toBe('fr');
    expect(url.searchParams.getAll('keyterms')).toEqual(['carie', 'Calypso']);
  });

  it('stops sending after the sentence', async () => {
    await hear(100, true);
    FakeSocket.all[0].says({ message_type: 'session_started' });
    await hear(5_000, false);
    expect(FakeSocket.all[0].sent.length).toBe(1 + 9);
  });

  it('closes when listening is paused, and when nobody has spoken for a while', async () => {
    await hear(100, true);
    FakeSocket.all[0].says({ message_type: 'session_started' });
    frame?.(null, 0, false);
    expect(FakeSocket.all[0].closed).toBe(true);

    await hear(100, true);
    FakeSocket.all[1].says({ message_type: 'session_started' });
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all[1].closed).toBe(true);
  });

  it('opens another for the next sentence when a working connection is closed', async () => {
    await hear(100, true);
    FakeSocket.all[0].says({ message_type: 'session_started' });
    FakeSocket.all[0].onclose?.();
    await hear(100, true);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('follows the dictation language', async () => {
    await hear(100, true);
    FakeSocket.all[0].says({ message_type: 'session_started' });
    language = 'en';
    await hear(100, true);
    expect(asked).toEqual(['fr', 'en']);
  });

  it.each([
    ['the server refuses', () => of({ ...PASS, available: false, token: null })],
    ['the server does not answer', () => throwError(() => ({ status: 429 }))],
  ])('gives up quietly after two failures: %s', async (_name, refusal) => {
    answer = refusal;
    for (let i = 0; i < 10; i++) await hear(100, true);
    expect(asked).toHaveLength(2);
    expect(service.text()).toBe('');
  });

  it('gives up when the recogniser is out of credit', async () => {
    for (let i = 0; i < 4; i++) {
      await hear(100, true);
      FakeSocket.all.at(-1)!.says({ message_type: 'session_started' });
      FakeSocket.all.at(-1)!.says({ message_type: 'quota_exceeded' });
    }
    expect(asked).toHaveLength(2);
  });

  it('encodes samples as signed 16-bit', () => {
    const bytes = Uint8Array.from(atob(toPcm16Base64(new Float32Array([0, 1, -1]))), c => c.charCodeAt(0));
    expect([...new Int16Array(bytes.buffer)]).toEqual([0, 32767, -32768]);
  });
});
