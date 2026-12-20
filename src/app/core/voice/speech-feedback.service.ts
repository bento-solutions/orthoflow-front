import { Injectable, Injector, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { encodeWav } from './audio-segmenter';
import { foldAccents } from './voice-fuzzy';
import { VoiceApiService } from './voice-api.service';
import { VoiceContextService } from './voice-context.service';
import { VoicePreferencesService } from './voice-preferences.service';

/**
 * Spoken confirmation back to the doctor.
 *
 * The point of the whole feature is that the doctor does not look at the
 * screen, so a purely visual confirmation is only half an answer. What is
 * spoken is always the *resolved* values — "Tooth 16, recurrent caries" — and
 * never an echo of the transcript, because reading back what was heard proves
 * nothing about what was understood (audit XII.4 §2).
 *
 * Speech is best-effort. It is never the only confirmation: the HUD shows the
 * same information, and audio can be muted without losing anything.
 *
 * ── Choosing the voice ──────────────────────────────────────────────────
 *
 * Setting only `utterance.lang` leaves the choice to the browser, and on a
 * machine whose default voice is English that means "Dent seize, carie
 * récurrente" read with English phonetics — a confirmation the dentist
 * cannot rely on. So a voice is picked explicitly: one for the exact locale
 * if there is one, then any voice for the language, preferring the natural
 * and network voices (Google, Microsoft "Natural", Apple enhanced/premium)
 * over the robotic defaults.
 *
 * ── The server's voices ─────────────────────────────────────────────────
 *
 * A doctor can choose one of the server's voices instead (account page). It is
 * tried first and never waited for: if it has not started within
 * {@link SERVER_VOICE_WAIT_MS}, the computer's own voice reads the sentence, and
 * the late audio is kept for the next time it is said. A sentence naming the
 * patient is always read by the computer's own voice: it does not leave the clinic.
 */

/** How long a confirmation may wait for the server's voice before this computer reads it. */
export const SERVER_VOICE_WAIT_MS = 600;
/** Sentences in a row the server could not read, after which it is not asked again until the page is reloaded. */
const SERVER_VOICE_MAX_FAILURES = 3;
/** The server's own limit on one sentence. */
const SERVER_VOICE_MAX_CHARS = 300;
/** Sentences kept in this tab: "Dent 16 : carie." is said many times a day. */
const SERVER_VOICE_KEPT = 60;

/**
 * Silence kept after speech ends before the microphone acts again — the room
 * and the speaker ring on for a moment after the last syllable.
 */
const ECHO_TAIL_MS = 450;

/**
 * Upper bound on how long an utterance is assumed audible when the engine
 * never reports its end, which some Android browsers do not.
 */
const MS_PER_CHARACTER = 70;
const MAX_AUDIBLE_MS = 12_000;

/** Voice-name fragments of the higher-quality voices, best first. */
const PREFERRED_VOICE_HINTS = ['natural', 'neural', 'premium', 'enhanced', 'google', 'siri', 'online'];

export interface VoiceLike {
  name: string;
  lang: string;
  localService: boolean;
  default: boolean;
}

/**
 * The best voice for `locale` among `voices`, or null to leave it to the
 * browser. Exact locale beats same language; within those, a known
 * high-quality voice beats the default.
 */
export function pickVoice<T extends VoiceLike>(voices: readonly T[], locale: string): T | null {
  const wanted = locale.toLowerCase().replace('_', '-');
  const language = wanted.split('-')[0];
  const normalise = (lang: string) => lang.toLowerCase().replace('_', '-');

  const exact = voices.filter(v => normalise(v.lang) === wanted);
  const sameLanguage = voices.filter(v => normalise(v.lang).split('-')[0] === language);
  const pool = exact.length ? exact : sameLanguage;
  if (pool.length === 0) return null;

  const score = (voice: T): number => {
    const name = voice.name.toLowerCase();
    const hint = PREFERRED_VOICE_HINTS.findIndex(h => name.includes(h));
    return (hint === -1 ? 0 : PREFERRED_VOICE_HINTS.length - hint) * 10 + (voice.default ? 1 : 0);
  };
  return [...pool].sort((a, b) => score(b) - score(a))[0];
}

@Injectable({ providedIn: 'root' })
export class SpeechFeedbackService {
  /** Null only where the service is made by hand (a spec of the voice picking itself). */
  private prefs: VoicePreferencesService | null = (() => {
    try {
      return inject(VoicePreferencesService);
    } catch {
      return null;
    }
  })();
  /** Asked only when a server voice is chosen; null where the service is made by hand. */
  private injector: Injector | null = (() => {
    try {
      return inject(Injector);
    } catch {
      return null;
    }
  })();
  private player: HTMLAudioElement | null = null;
  private playing: string | null = null;
  private kept = new Map<string, Blob>();
  private serverFailures = 0;
  /** Which sentence is the latest: audio that arrives for an earlier one is kept, not played. */
  private request = 0;
  private speakingSignal = signal(false);
  private audibleUntil = 0;
  private voices: SpeechSynthesisVoice[] = [];
  /**
   * Chrome garbage-collects an utterance that nothing references, and its
   * `onend` then never fires — which would leave the microphone muted for the
   * full estimate. Holding the current one prevents that.
   */
  private current: SpeechSynthesisUtterance | null = null;
  private generationCounter = 0;

  /**
   * Changes every time something new is spoken. The microphone uses it to tell
   * one read-back from the next when it measures how loudly the app's own voice
   * comes back to it.
   */
  get generation(): number {
    return this.generationCounter;
  }

  /**
   * Whether the doctor's feedback level speaks confirmations. What is said is
   * decided by {@link VoiceFeedbackService}; an alarm or an answer to "lis les
   * allergies" is spoken whatever this says.
   */
  enabled = computed(() => this.prefs?.speaks() ?? true);
  speaking = this.speakingSignal.asReadonly();

  /** The voices this browser can read `language` with, for the settings' picker. */
  voicesFor(language: string): SpeechSynthesisVoice[] {
    if (!this.isSupported()) return [];
    try {
      if (this.voices.length === 0) this.voices = window.speechSynthesis.getVoices();
    } catch {
      return [];
    }
    const wanted = language.toLowerCase().slice(0, 2);
    return this.voices.filter(v => v.lang.toLowerCase().replace('_', '-').startsWith(wanted));
  }

  /**
   * When set, what would be spoken is handed to it instead of the loudspeaker —
   * the development hook's "mute", so a scripted consultation can be checked
   * for what it would have said without the machine saying it.
   */
  private recorder: ((text: string, locale: string) => void) | null = null;

  setRecorder(recorder: ((text: string, locale: string) => void) | null): void {
    this.recorder = recorder;
    if (recorder) this.cancel();
  }

  constructor() {
    if (!this.isSupported()) return;
    const load = () => {
      try {
        this.voices = window.speechSynthesis.getVoices();
      } catch {
        this.voices = [];
      }
    };
    load();
    // Voices load asynchronously on Chrome; the list is empty until this fires.
    try {
      window.speechSynthesis.addEventListener?.('voiceschanged', load);
    } catch {
      // Older engines: the list read at speak time is used instead.
    }
  }

  /**
   * Whether the machine has a voice for this language: 'unknown' before the
   * browser has listed its voices (or without speech synthesis at all),
   * 'missing' when it has voices and none of them speaks the language.
   *
   * A PC without the French pack reads "Dent seize, carie" in an English
   * voice, and the dentist cannot tell whether the confirmation is to be
   * trusted. The caller warns instead of guessing.
   */
  voiceStatus(locale: string): 'ok' | 'missing' | 'unknown' {
    if (!this.isSupported()) return 'unknown';
    if (this.voices.length === 0) {
      try {
        this.voices = window.speechSynthesis.getVoices();
      } catch {
        return 'unknown';
      }
    }
    if (this.voices.length === 0) return 'unknown';
    const language = locale.toLowerCase().replace('_', '-').split('-')[0];
    const speaks = this.voices.some(v => v.lang.toLowerCase().replace('_', '-').split('-')[0] === language);
    return speaks ? 'ok' : 'missing';
  }

  /**
   * True while the app's own voice may be reaching the microphone. The
   * capture service stops segmenting for that long, so a spoken confirmation
   * is never transcribed back as a command — it is phrased exactly like one.
   */
  isAudible(): boolean {
    return Date.now() < this.audibleUntil;
  }

  /** The old on/off switch: on is the full read-back, off is the screen only. */
  setEnabled(enabled: boolean): void {
    this.prefs?.set({ feedback: enabled ? 'full' : 'silent' });
    if (!enabled) this.cancel();
  }

  toggle(): void {
    this.setEnabled(!this.enabled());
  }

  /** Keeps the microphone shut for `ms` — a tone is the app's own sound too. */
  holdMicrophone(ms: number): void {
    this.audibleUntil = Math.max(this.audibleUntil, Date.now() + ms);
  }

  /**
   * Called synchronously inside the tap that starts a consultation: iOS lets
   * speech start only inside a gesture, and without this the first read-back,
   * minutes later, was silently dropped.
   */
  unlock(): void {
    this.unlockPlayer();
    if (!this.isSupported()) return;
    try {
      const silent = new SpeechSynthesisUtterance(' ');
      silent.volume = 0;
      window.speechSynthesis.speak(silent);
    } catch {
      // Nothing to unlock.
    }
  }

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  /**
   * @param interrupt true for a new confirmation, which should replace
   *   whatever is still being read out — during a fast dictation the doctor
   *   cares about the latest tooth, not a queue of earlier ones.
   */
  speak(text: string, locale = 'en-US', interrupt = true): void {
    if (!text.trim()) return;
    if (this.recorder) {
      this.recorder(text, locale);
      return;
    }
    const request = ++this.request;
    this.stopPlayer();
    const voice = interrupt ? this.serverVoiceFor(text) : null;
    if (!voice) {
      this.speakHere(text, locale, interrupt);
      return;
    }
    // The last sentence stops now, whichever voice reads the new one.
    this.stopHere();
    void this.speakFromServer(text, locale, voice, request);
  }

  /** This computer's own voice. */
  private speakHere(text: string, locale: string, interrupt = true): void {
    if (!this.isSupported()) return;
    try {
      if (interrupt) window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = locale;
      if (this.voices.length === 0) this.voices = window.speechSynthesis.getVoices();
      const { voiceUri, speechRate } = this.prefs?.preferences() ?? { voiceUri: null, speechRate: 1.05 };
      const chosen = voiceUri ? this.voices.find(v => v.voiceURI === voiceUri && v.lang.toLowerCase().startsWith(locale.slice(0, 2).toLowerCase())) : null;
      const voice = chosen ?? pickVoice(this.voices, locale);
      if (voice) utterance.voice = voice;
      utterance.rate = speechRate;
      const finished = () => {
        // An utterance that has been replaced — by the next read-back, or by a
        // cancel — reports its end late. Letting that report set the window
        // would shorten the one the replacement owns, and unmute the
        // microphone while the app is still talking.
        if (this.current !== utterance) return;
        this.current = null;
        this.speakingSignal.set(false);
        this.audibleUntil = Date.now() + ECHO_TAIL_MS;
      };
      utterance.onstart = () => this.speakingSignal.set(true);
      utterance.onend = finished;
      utterance.onerror = finished;
      this.current = utterance;
      this.generationCounter++;
      // Muted from the moment speech is requested, not from onstart: the
      // engine can take a few hundred milliseconds to begin.
      this.audibleUntil = Date.now()
        + Math.min(MAX_AUDIBLE_MS, text.length * MS_PER_CHARACTER) + ECHO_TAIL_MS;
      // A paused engine (Chrome after a tab switch) queues silently forever.
      if (window.speechSynthesis.paused) window.speechSynthesis.resume();
      window.speechSynthesis.speak(utterance);
    } catch {
      // Audio confirmation is an enhancement; the session panel already
      // carries the same information, so a failure here is not worth surfacing.
      this.current = null;
      this.speakingSignal.set(false);
      this.audibleUntil = 0;
    }
  }

  cancel(): void {
    this.request++;
    this.stopPlayer();
    this.stopHere();
  }

  private stopHere(): void {
    if (!this.isSupported()) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Nothing to cancel.
    }
    this.current = null;
    this.speakingSignal.set(false);
    this.audibleUntil = 0;
  }

  // ── The server's voice ──────────────────────────────────────────────

  /** The voice to ask the server for, or null when this computer reads the sentence. */
  private serverVoiceFor(text: string): string | null {
    const voice = this.prefs?.preferences().serverVoice;
    if (!voice || !this.injector || text.length > SERVER_VOICE_MAX_CHARS) return null;
    if (this.serverFailures >= SERVER_VOICE_MAX_FAILURES || typeof Audio === 'undefined') return null;
    return this.namesPatient(text) ? null : voice;
  }

  private namesPatient(text: string): boolean {
    let name: string | null;
    try {
      name = this.injector!.get(VoiceContextService).snapshot().patientName;
    } catch {
      // Not knowing who the patient is, is not knowing that they are not named.
      return true;
    }
    const words = (value: string) => foldAccents(value.toLowerCase()).split(/[^\p{L}]+/u).filter(word => word.length > 1);
    const said = new Set(words(text));
    return words(name ?? '').some(word => said.has(word));
  }

  private async speakFromServer(text: string, locale: string, voice: string, request: number): Promise<void> {
    const key = `${voice}|${locale.slice(0, 2)}|${text}`;
    const known = this.kept.get(key);
    const audio = known ? Promise.resolve<Blob | null>(known) : this.fetchVoice(text, locale, voice, key);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), SERVER_VOICE_WAIT_MS); });
    const ready = await Promise.race([audio, late]);
    clearTimeout(timer);
    // Something newer was said, or it was cancelled, while this was on its way.
    if (request !== this.request) return;
    if (ready && await this.play(ready, text, request)) return;
    if (request === this.request) this.speakHere(text, locale);
  }

  private async fetchVoice(text: string, locale: string, voice: string, key: string): Promise<Blob | null> {
    try {
      const audio = await firstValueFrom(this.injector!.get(VoiceApiService).speak(text, locale.slice(0, 2), voice));
      if (!audio) {
        this.serverFailures++;
        return null;
      }
      this.serverFailures = 0;
      this.kept.set(key, audio);
      if (this.kept.size > SERVER_VOICE_KEPT) this.kept.delete(this.kept.keys().next().value!);
      return audio;
    } catch {
      this.serverFailures++;
      return null;
    }
  }

  /** False when the browser would not play it: this computer's voice then reads the sentence. */
  private async play(audio: Blob, text: string, request: number): Promise<boolean> {
    const player = this.player ??= new Audio();
    this.stopPlayer();
    const url = URL.createObjectURL(audio);
    this.playing = url;
    const rate = this.prefs?.preferences().speechRate ?? 1;
    player.src = url;
    player.playbackRate = rate;
    const over = () => {
      // The end of a sentence already replaced says nothing about the one playing.
      if (this.playing !== url) return;
      this.stopPlayer();
      this.audibleUntil = Date.now() + ECHO_TAIL_MS;
    };
    player.onended = over;
    player.onerror = over;
    this.generationCounter++;
    // Muted before the first sound, as for the computer's own voice; a cut-short end puts it right.
    this.audibleUntil = Date.now() + Math.min(MAX_AUDIBLE_MS, text.length * MS_PER_CHARACTER) + ECHO_TAIL_MS;
    try {
      await player.play();
    } catch {
      if (this.playing === url) {
        this.stopPlayer();
        this.audibleUntil = 0;
      }
      return request !== this.request;
    }
    if (this.playing !== url) return true;
    this.speakingSignal.set(true);
    if (Number.isFinite(player.duration)) {
      this.audibleUntil = Date.now() + (player.duration * 1000) / rate + ECHO_TAIL_MS;
    }
    return true;
  }

  private stopPlayer(): void {
    const url = this.playing;
    if (!url) return;
    this.playing = null;
    try {
      this.player?.pause();
    } catch {
      // Nothing playing.
    }
    URL.revokeObjectURL(url);
    this.speakingSignal.set(false);
    this.audibleUntil = 0;
  }

  /** As for speech synthesis: a page may only make sound later if it did inside a tap. */
  private unlockPlayer(): void {
    if (!this.prefs?.preferences().serverVoice || typeof Audio === 'undefined' || this.playing) return;
    try {
      const url = URL.createObjectURL(new Blob([encodeWav(new Float32Array(160), 16_000)], { type: 'audio/wav' }));
      const player = this.player ??= new Audio();
      player.onended = null;
      player.onerror = null;
      player.src = url;
      void player.play().catch(() => undefined).finally(() => URL.revokeObjectURL(url));
    } catch {
      // Nothing to unlock: the computer's own voice reads.
    }
  }
}
