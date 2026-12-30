import { Injectable } from '@angular/core';
import { mentions } from './wake-name';

/** Whether this browser can recognise speech without sending it anywhere. */
export type LocalSpeech = 'ready' | 'downloadable' | 'downloading' | 'unavailable';

interface ResultsEvent { resultIndex: number; results: { length: number; [i: number]: { isFinal: boolean; [i: number]: { transcript: string } } } }
interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean; processLocally: boolean; phrases?: unknown;
  start(): void; abort(): void;
  onresult: ((e: ResultsEvent) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
}
interface Options { langs: string[]; processLocally: true }
interface RecognitionCtor {
  new(): Recognition;
  prototype: Recognition;
  available?(o: Options): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  install?(o: Options): Promise<boolean>;
}
type Globals = { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor; SpeechRecognitionPhrase?: new (phrase: string, boost: number) => unknown };

const globals = () => globalThis as unknown as Globals;

/** Only a recogniser that can be told to stay on this computer: the usual one sends the room to its maker. */
function localCtor(): RecognitionCtor | null {
  const Ctor = globals().SpeechRecognition ?? globals().webkitSpeechRecognition;
  return Ctor?.available && Ctor.install && Ctor.prototype && 'processLocally' in Ctor.prototype ? Ctor : null;
}

/** Some browsers have the function and never answer. */
const within = <T>(ms: number, p: Promise<T>, otherwise: T): Promise<T> =>
  Promise.race([p.catch(() => otherwise), new Promise<T>(resolve => setTimeout(() => resolve(otherwise), ms))]);

/** The language the name is listened for in: Arabic speakers say it among French words. */
export const nameLocale = (lang: string): string => (lang === 'en' ? 'en-US' : 'fr-FR');

const ASK_MS = 3000;
const INSTALL_MS = 10 * 60_000;
/** Ending this soon after starting, this many times over, is a recogniser that does not work. */
const SHORT_MS = 1000;
const MAX_SHORT = 5;

/** Listens for the name on this computer, with the browser's own recogniser. Nothing it hears is sent or kept. */
@Injectable({ providedIn: 'root' })
export class NameSpotter {
  private recognition: Recognition | null = null;
  private shortRuns = 0;

  async support(locale: string): Promise<LocalSpeech> {
    const Ctor = localCtor();
    if (!Ctor) return 'unavailable';
    const state = await within(ASK_MS, Ctor.available!({ langs: [locale], processLocally: true }), 'unavailable' as const);
    return state === 'available' ? 'ready' : state;
  }

  /** Has the browser fetch its speech model for this language: tens of megabytes, once per computer. */
  async install(locale: string): Promise<boolean> {
    const Ctor = localCtor();
    if (!Ctor) return false;
    await within(INSTALL_MS, Ctor.install!({ langs: [locale], processLocally: true }), false);
    return await this.support(locale) === 'ready';
  }

  /** @param onName each time the name is said · @param onFail when it cannot go on listening */
  start(locale: string, name: string, onName: () => void, onFail: () => void): void {
    this.stop();
    const Ctor = localCtor();
    if (!Ctor) return onFail();
    const recognition = new Ctor();
    this.recognition = recognition;
    this.shortRuns = 0;
    recognition.lang = locale;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.processLocally = true;
    try {
      const Phrase = globals().SpeechRecognitionPhrase;
      if (Phrase && 'phrases' in recognition) recognition.phrases = [new Phrase(name, 5)];
    } catch {
      /* the name is only a little harder to hear */
    }

    // A sentence is reported again each time it grows: the name in it counts once.
    let counted = new Set<number>();
    let startedAt = 0;
    const begin = () => {
      counted = new Set();
      startedAt = Date.now();
      try {
        recognition.start();
      } catch {
        this.fail(recognition, onFail);
      }
    };
    recognition.onresult = e => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (counted.has(i) || !mentions(e.results[i][0]?.transcript ?? '', name)) continue;
        counted.add(i);
        onName();
      }
    };
    recognition.onerror = e => {
      if (['not-allowed', 'service-not-allowed', 'language-not-supported', 'audio-capture'].includes(e.error)) this.fail(recognition, onFail);
    };
    // Browsers end it after a silence.
    recognition.onend = () => {
      if (this.recognition !== recognition) return;
      this.shortRuns = Date.now() - startedAt < SHORT_MS ? this.shortRuns + 1 : 0;
      if (this.shortRuns >= MAX_SHORT) this.fail(recognition, onFail);
      else setTimeout(() => this.recognition === recognition && begin(), 200);
    };
    begin();
  }

  stop(): void {
    const recognition = this.recognition;
    this.recognition = null;
    try {
      recognition?.abort();
    } catch {
      /* it had not started */
    }
  }

  private fail(recognition: Recognition, onFail: () => void): void {
    if (this.recognition !== recognition) return;
    this.stop();
    onFail();
  }
}
