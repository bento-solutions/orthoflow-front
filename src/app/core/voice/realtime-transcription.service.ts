import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AudioCaptureService } from './audio-capture.service';
import { UPLOAD_SAMPLE_RATE, resample } from './audio-segmenter';
import { InputLanguageService } from './input-language.service';
import { RealtimeTokenDto, VoiceApiService } from './voice-api.service';

/** Audio goes out in pieces of this length: shorter is all overhead, longer is felt. */
const CHUNK_MS = 100;
/** Sent from before the first syllable, and for this long after the last so the recogniser sees the sentence end. */
const BEFORE_MS = 400;
const AFTER_MS = 900;
/** Audio waiting for a connection to open. More than this and what it says is already on screen from the clip. */
const WAITING_MAX_CHUNKS = 50;
/** Nobody has spoken for this long: the connection is given back. */
const IDLE_CLOSE_MS = 45_000;
const OPEN_TIMEOUT_MS = 6_000;
/** Attempts in a row that came to nothing, after which live text stays off until the next consultation. */
const MAX_FAILURES = 2;

/**
 * The words on screen while they are being said (docs/VOICE.md, "Live text").
 *
 * **For the eye only.** Measured on 146 clips, the live model gets fewer tooth numbers right than the
 * one that hears the finished clip (82 against 93 of 108 with noise), so nothing is decided on it: no
 * command, no line of the conversation, no wake word. The clip says what was said; this says that it
 * is being heard.
 *
 * The browser talks to the recogniser directly, with a single-use pass from the server: the clinic's
 * key never leaves the server. Only speech is sent, never the silence between, the app's own voice, or
 * anything while listening is paused.
 */
@Injectable({ providedIn: 'root' })
export class RealtimeTranscriptionService {
  private readonly api = inject(VoiceApiService);
  private readonly capture = inject(AudioCaptureService);
  private readonly inputLanguage = inject(InputLanguageService);

  private readonly textSignal = signal('');
  /** What is being said now, as far as it has been heard; empty when nothing is. */
  readonly text = this.textSignal.asReadonly();

  private enabled = false;
  private failures = 0;
  private socket: WebSocket | null = null;
  private ready = false;
  private opening = false;
  /** Bumped whenever a connection is let go, so an answer meant for it is ignored. */
  private epoch = 0;
  private language = '';

  private pending: Float32Array[] = [];
  private pendingSamples = 0;
  private before: string[] = [];
  private waiting: string[] = [];
  private speaking = false;
  /** Since the last word. Endless before the first, so silence alone never opens a connection. */
  private quietMs = Infinity;
  private committed = '';
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  enable(): void {
    if (this.enabled) return;
    this.enabled = true;
    this.failures = 0;
    this.capture.setFrameListener((frame, sampleRate, speaking) => this.onFrame(frame, sampleRate, speaking));
  }

  disable(): void {
    if (!this.enabled) return;
    this.enabled = false;
    this.capture.setFrameListener(null);
    this.close();
  }

  // ── Audio out ───────────────────────────────────────────────────────

  private onFrame(frame: Float32Array | null, sampleRate: number, speaking: boolean): void {
    if (!this.enabled || this.failures >= MAX_FAILURES) return;
    if (!frame) {
      // Paused, or the microphone closed: not even a connection stays open.
      this.close();
      return;
    }
    if (speaking && !this.speaking) {
      this.committed = '';
      this.textSignal.set('');
    }
    if (speaking) this.quietMs = 0;
    else this.quietMs += (frame.length / sampleRate) * 1000;
    this.speaking = speaking;

    this.pending.push(frame);
    this.pendingSamples += frame.length;
    if (this.pendingSamples < (sampleRate * CHUNK_MS) / 1000) return;
    const chunk = toPcm16Base64(resample(this.takePending(), sampleRate, UPLOAD_SAMPLE_RATE));

    if (!speaking && this.quietMs > AFTER_MS) {
      this.before.push(chunk);
      while (this.before.length > BEFORE_MS / CHUNK_MS) this.before.shift();
      return;
    }
    for (const part of this.before.splice(0)) this.send(part);
    this.send(chunk);
  }

  private takePending(): Float32Array {
    const joined = new Float32Array(this.pendingSamples);
    let offset = 0;
    for (const part of this.pending) {
      joined.set(part, offset);
      offset += part.length;
    }
    this.pending = [];
    this.pendingSamples = 0;
    return joined;
  }

  private send(chunk: string): void {
    this.touchIdle();
    // "Calypso, dictée en anglais": the connection was opened for the other language.
    if ((this.ready || this.opening) && this.language !== this.inputLanguage.language()) this.close();
    if (this.ready && this.socket) {
      this.transmit(this.socket, chunk);
      return;
    }
    this.waiting.push(chunk);
    while (this.waiting.length > WAITING_MAX_CHUNKS) this.waiting.shift();
    if (!this.opening) void this.open();
  }

  private transmit(socket: WebSocket, chunk: string): void {
    try {
      socket.send(JSON.stringify({ message_type: 'input_audio_chunk', audio_base_64: chunk, sample_rate: UPLOAD_SAMPLE_RATE, commit: false }));
    } catch {
      // Closing: its close event says so.
    }
  }

  // ── The connection ──────────────────────────────────────────────────

  private async open(): Promise<void> {
    const epoch = ++this.epoch;
    this.opening = true;
    this.language = this.inputLanguage.language();
    let pass: RealtimeTokenDto;
    try {
      pass = await firstValueFrom(this.api.realtimeToken(this.language));
    } catch {
      if (epoch === this.epoch) this.failed();
      return;
    }
    if (epoch !== this.epoch) return;
    if (!pass.available || !pass.token || !pass.url) {
      this.failed();
      return;
    }
    let socket: WebSocket;
    try {
      socket = new WebSocket(addressOf(pass));
    } catch {
      this.failed();
      return;
    }
    this.socket = socket;
    const timer = setTimeout(() => { if (epoch === this.epoch && !this.ready) this.failed(); }, OPEN_TIMEOUT_MS);
    socket.onmessage = event => {
      if (epoch !== this.epoch) return;
      this.onMessage(event.data, () => {
        clearTimeout(timer);
        this.ready = true;
        this.opening = false;
        for (const chunk of this.waiting.splice(0)) this.transmit(socket, chunk);
      });
    };
    socket.onclose = () => {
      clearTimeout(timer);
      if (epoch !== this.epoch) return;
      // Closed by the other side after working: opened again at the next sentence. Before: a failure.
      if (this.ready) this.letGo();
      else this.failed();
    };
  }

  private onMessage(data: unknown, started: () => void): void {
    let message: { message_type?: string; text?: string };
    try {
      message = JSON.parse(String(data));
    } catch {
      return;
    }
    switch (message.message_type) {
      case 'session_started':
        started();
        return;
      case 'partial_transcript':
        if (message.text?.trim()) {
          this.failures = 0;
          this.textSignal.set(`${this.committed} ${message.text.trim()}`.trim());
        }
        return;
      case 'committed_transcript':
        // The same words come once more with their timings; counted once.
        if (message.text?.trim()) {
          this.committed = `${this.committed} ${message.text.trim()}`.trim();
          this.textSignal.set(this.committed);
        }
        return;
      default:
        // Out of credit, refused, too many connections: an `…error` of one kind or another.
        if (message.message_type?.includes('error') || message.message_type === 'quota_exceeded') this.failed();
    }
  }

  private failed(): void {
    this.failures++;
    this.letGo();
  }

  /** The connection goes; what is being said meanwhile may open another. */
  private letGo(): void {
    this.epoch++;
    const socket = this.socket;
    this.socket = null;
    this.ready = false;
    this.opening = false;
    this.waiting = [];
    try {
      socket?.close();
    } catch {
      // Already closed.
    }
  }

  private close(): void {
    this.letGo();
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    this.before = [];
    this.pending = [];
    this.pendingSamples = 0;
    this.speaking = false;
    this.quietMs = Infinity;
    this.committed = '';
    this.textSignal.set('');
  }

  private touchIdle(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.close(), IDLE_CLOSE_MS);
  }
}

function addressOf(pass: RealtimeTokenDto): string {
  const url = new URL(pass.url!);
  const set: Record<string, string> = {
    audio_format: 'pcm_16000', commit_strategy: 'vad', vad_silence_threshold_secs: '0.7', token: pass.token!,
    ...(pass.model ? { model_id: pass.model } : {}),
    ...(pass.language ? { language_code: pass.language } : {}),
  };
  for (const [name, value] of Object.entries(set)) url.searchParams.set(name, value);
  for (const term of pass.keyterms ?? []) url.searchParams.append('keyterms', term);
  return url.toString();
}

/** Signed 16-bit little-endian samples, as the recogniser takes them inside JSON. */
export function toPcm16Base64(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
