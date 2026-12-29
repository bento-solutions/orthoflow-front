import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { api } from '../api/url';
import { LanguageService } from '../services/language.service';
import { toUploadWav } from '../voice/audio-segmenter';
import type { Schema } from './wire';

const MAX_MS = 120_000;
/** Shorter than this is a slip of the finger, not a sentence. */
const MIN_MS = 400;

/** A sentence dictated into the assistant's box: one press starts it, the next ends it. The clip is not kept. */
@Injectable({ providedIn: 'root' })
export class DictationService {
  private readonly http = inject(HttpClient);
  private readonly language = inject(LanguageService);

  readonly state = signal<'idle' | 'listening' | 'transcribing'>('idle');
  /** Why nothing was heard, as the end of an `ASSISTANT.ERROR.` key. */
  readonly problem = signal<'MIC' | 'TRANSCRIBE' | null>(null);

  private recorder: MediaRecorder | null = null;
  private wanted = false;

  static supported(): boolean {
    return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  }

  /** Listens until {@link stop}; resolves with what was said, or an empty string. */
  async listen(): Promise<string> {
    if (this.state() !== 'idle') return '';
    this.problem.set(null);
    this.state.set('listening');
    this.wanted = true;
    let clip: Blob;
    const started = Date.now();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!this.wanted) {
        stream.getTracks().forEach(t => t.stop());
        this.state.set('idle');
        return '';
      }
      clip = await this.record(stream);
    } catch {
      this.problem.set('MIC');
      this.state.set('idle');
      return '';
    }
    if (!this.wanted || Date.now() - started < MIN_MS || !clip.size) {
      this.state.set('idle');
      return '';
    }
    this.state.set('transcribing');
    try {
      const form = new FormData();
      form.append('audio', new Blob([await wav(clip)], { type: 'audio/wav' }), 'dictation.wav');
      form.append('language', this.language.currentLang());
      const heard = await firstValueFrom(this.http.post<Schema<'AssistantTranscript'>>(api('/assistant/transcribe'), form));
      return (heard.text ?? '').trim();
    } catch {
      this.problem.set('TRANSCRIBE');
      return '';
    } finally {
      this.state.set('idle');
    }
  }

  stop(): void {
    if (this.recorder?.state === 'recording') this.recorder.stop();
    else this.wanted = false;
  }

  /** Stops without transcribing: the panel closed. */
  cancel(): void {
    this.wanted = false;
    if (this.recorder?.state === 'recording') this.recorder.stop();
  }

  private record(stream: MediaStream): Promise<Blob> {
    return new Promise((resolve, reject) => {
      const recorder = new MediaRecorder(stream);
      this.recorder = recorder;
      const parts: Blob[] = [];
      const limit = setTimeout(() => recorder.state === 'recording' && recorder.stop(), MAX_MS);
      const end = () => {
        clearTimeout(limit);
        stream.getTracks().forEach(t => t.stop());
        this.recorder = null;
      };
      recorder.ondataavailable = e => parts.push(e.data);
      recorder.onstop = () => {
        end();
        resolve(new Blob(parts, { type: recorder.mimeType }));
      };
      recorder.onerror = () => {
        end();
        reject(new Error('recorder'));
      };
      recorder.start();
    });
  }
}

/** Browsers record in different containers; the server gets the same 16 kHz WAV from all of them. */
async function wav(clip: Blob): Promise<ArrayBuffer> {
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await clip.arrayBuffer());
    const mono = new Float32Array(audio.length);
    for (let c = 0; c < audio.numberOfChannels; c++) {
      const channel = audio.getChannelData(c);
      for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / audio.numberOfChannels;
    }
    return toUploadWav(mono, audio.sampleRate);
  } finally {
    void context.close();
  }
}
