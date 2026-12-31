import { HttpClient } from '@angular/common/http';
import { Injectable, InjectionToken, computed, effect, inject, signal, untracked } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { api } from '../api/url';
import { AssistantPanelService } from '../assistant/assistant-panel.service';
import { AssistantService, ChatEntry } from '../assistant/assistant.service';
import { DictationService } from '../assistant/dictation.service';
import type { Schema } from '../assistant/wire';
import { ConsultationService } from '../consultation/consultation.service';
import { AuthService } from '../services/auth.service';
import { LanguageService } from '../services/language.service';
import { AudioCaptureService } from '../voice/audio-capture.service';
import { EarconService } from '../voice/earcon.service';
import { languageOf } from '../voice/language-filter';
import { SpeechFeedbackService } from '../voice/speech-feedback.service';
import { VoiceOrchestratorService } from '../voice/voice-orchestrator.service';
import { HandsFreePreferencesService } from './hands-free-preferences.service';
import { HOTKEY_ACTIONS, HotkeyAction, LoneModifierPress, comboOf, writesHere } from './hotkeys';
import { NameSpotter, nameLocale } from './name-spotter';
import { TurnRecording } from './turn-recording';
import { answerOf, calledWith, forAssistant, opensAsAnswer } from './wake-name';

/**
 * - `off`: this person has not turned it on, or may not use the assistant;
 * - `keys`: the microphone is closed, the hotkeys open it;
 * - `standby`: a consultation or a dictation has the microphone;
 * - `elsewhere`: another tab of this browser is the one listening;
 * - `waiting`: listening for the name;
 * - `listening`: what is said next is for the assistant.
 */
export type HandsFreeState = 'off' | 'keys' | 'standby' | 'elsewhere' | 'waiting' | 'listening' | 'thinking' | 'speaking';
/** The end of a `HANDS_FREE.PROBLEM.` key. */
export type HandsFreeProblem = 'MIC' | 'NO_LOCAL' | 'NOT_HEARD' | 'TAP' | 'CONSULTATION';

/** Its own microphone, not the consultation's: that one has a single listener and starts and stops with it. */
export const HANDS_FREE_MICROPHONE = new InjectionToken('hands-free microphone', { providedIn: 'root', factory: () => new AudioCaptureService() });

/** How long the assistant waits for someone to start speaking. */
export const FLOOR_MS = 8000;
/** The browser's recogniser may say it heard the name this long after the sentence closed. */
export const NAME_LAG_MS = 1200;
/** A press shorter than this is a tap: the microphone stays open without the finger. */
export const TAP_MS = 350;
/** After a tap, this much quiet once something was said sends it. */
export const TAP_QUIET_MS = 900;
/** The last syllable is still on its way when the finger lifts. */
export const TAIL_MS = 180;
const TURN_MAX_MS = 60_000;
/** Read aloud up to here; the rest is on the screen. */
const MAX_SPOKEN = 420;
const LOCK = 'vocaldent-hands-free';

/** One request said with the talk button: from the press to the release, or to the pause after a tap. */
interface Turn {
  recording: TurnRecording;
  pressedAt: number;
  /** 0 until the microphone is open: the browser may be asking for permission. */
  openedAt: number;
  quietSince: number;
  tapped: boolean;
  sending: boolean;
  timer: ReturnType<typeof setInterval> | null;
}

const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** The start of a long answer, cut where a sentence ends. */
export function spoken(text: string): string {
  const flat = text.replace(/^[\s]*[-•*]\s+/gm, '').replace(/\s*\n+\s*/g, '. ').replace(/([.!?:;,])\.\s/g, '$1 ').trim();
  if (flat.length <= MAX_SPOKEN) return flat;
  const cut = flat.slice(0, MAX_SPOKEN);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

/**
 * The assistant without hands or eyes: called by its name or a hotkey, answered aloud. It shares the
 * panel's conversation, so either can carry on from the other. The clinic decides what the server does
 * without asking; for the rest, a spoken yes is the Confirm button.
 *
 * It has a microphone of its own, open only outside consultations, and by default nothing leaves the
 * computer until the name is heard.
 */
@Injectable({ providedIn: 'root' })
export class HandsFreeService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly chat = inject(AssistantService);
  private readonly panel = inject(AssistantPanelService);
  private readonly prefs = inject(HandsFreePreferencesService);
  private readonly consultation = inject(ConsultationService);
  private readonly dictation = inject(DictationService);
  private readonly voice = inject(VoiceOrchestratorService);
  private readonly feedback = inject(SpeechFeedbackService);
  private readonly tones = inject(EarconService);
  private readonly language = inject(LanguageService);
  private readonly translate = inject(TranslateService);
  private readonly capture = inject(HANDS_FREE_MICROPHONE);
  private readonly spotter = inject(NameSpotter);

  private readonly stateSignal = signal<HandsFreeState>('off');
  readonly state = this.stateSignal.asReadonly();
  private readonly problemSignal = signal<HandsFreeProblem | null>(null);
  readonly problem = computed<HandsFreeProblem | null>(() => (this.capture.status() === 'suspended' ? 'TAP' : this.problemSignal()));
  /** The request being answered, as it was understood. */
  readonly heard = signal('');
  /** The latest answer given hands-free, until it is put away. */
  readonly reply = signal<ChatEntry | null>(null);
  readonly level = this.capture.level;
  /** The talk button is on the screen (phones): it opens the microphone itself, so nothing has to be turned on first. */
  readonly button = signal(false);
  readonly active = computed(() => (this.prefs.enabled() || this.button()) && this.panel.offered());
  private readonly turnSignal = signal<'held' | 'tapped' | null>(null);
  /** The request being said with the talk button: under the finger, or after a tap. */
  readonly turnKind = this.turnSignal.asReadonly();

  private readonly microphoneTaken = computed(() => this.consultation.isRecording() || this.voice.isListening() || this.dictation.state() !== 'idle');

  /** Changes each time what should be listening does: an older start gives way. */
  private setup = 0;
  private releaseLock: (() => void) | null = null;
  private lockWanted: AbortController | null = null;

  private floorUntil = 0;
  private floorTimer: ReturnType<typeof setInterval> | null = null;
  /** The name opened the floor, and the sentence it was said in has not been read yet. */
  private named = false;
  private nameHeard: (() => void) | null = null;
  private queue: Promise<void> = Promise.resolve();
  private queued = 0;
  private readonly lone = new LoneModifierPress();
  private turn: Turn | null = null;

  constructor() {
    this.capture.setUtteranceHandler(clip => this.onClip(clip));
    effect(() => {
      this.active();
      this.prefs.here();
      this.prefs.preferences().name;
      this.language.currentLang();
      this.microphoneTaken();
      untracked(() => void this.arrange());
    });
    this.voice.setAssistantListener((text, live) => this.fromConsultation(text, live));
    this.auth.onSignOut(() => {
      this.heard.set('');
      this.reply.set(null);
    });
    // The browser keeps a microphone silent until the page has been touched once.
    const wake = () => {
      if (this.capture.status() === 'suspended') void this.capture.resume();
    };
    document.addEventListener('pointerdown', wake, true);
    document.addEventListener('keydown', wake, true);
  }

  // ── What listens, and when ──

  private busyWithSomeone(): boolean {
    return ['listening', 'thinking', 'speaking'].includes(this.stateSignal());
  }

  /** Opens or closes the microphone to match the choices, the consultation and the other tabs. */
  private async arrange(): Promise<void> {
    const setup = ++this.setup;
    this.spotter.stop();
    if (!this.active()) {
      if (this.busyWithSomeone()) this.feedback.cancel();
      this.close('off');
      return;
    }
    if (this.microphoneTaken()) {
      this.releaseMicrophone();
      // What this browser cannot do does not matter here: the consultation's own microphone hears the name.
      this.problemSignal.set(null);
      // A request under way goes on; its answer is still read.
      if (!this.busyWithSomeone() || this.stateSignal() === 'listening') this.enter('standby');
      return;
    }
    const { listening, hear } = this.prefs.here();
    // The talk button alone never makes it wait for the name.
    if (!listening || !this.prefs.enabled()) {
      this.dropLock();
      if (this.stateSignal() !== 'listening') this.capture.stop();
      if (!this.busyWithSomeone()) this.enter('keys');
      this.problemSignal.set(null);
      return;
    }

    if (!this.busyWithSomeone()) this.enter('keys');
    // Two tabs hearing one request would carry it out twice.
    const another = setTimeout(() => setup === this.setup && !this.busyWithSomeone() && this.enter('elsewhere'), 400);
    const mine = await this.takeLock();
    clearTimeout(another);
    if (!mine || setup !== this.setup) return;
    const locale = nameLocale(this.language.currentLang());
    if (hear === 'device' && await this.spotter.support(locale) !== 'ready') {
      if (setup === this.setup) this.keysOnly('NO_LOCAL');
      return;
    }
    if (setup !== this.setup) return;
    const opened = await this.capture.start({ keepAwake: false });
    if (setup !== this.setup) return;
    if (!opened) return this.keysOnly('MIC');
    this.problemSignal.set(null);
    if (hear === 'device') this.spotter.start(locale, this.prefs.preferences().name, () => this.onName(), () => this.keysOnly('NO_LOCAL'));
    if (!this.busyWithSomeone()) this.enter('waiting');
  }

  private keysOnly(problem: HandsFreeProblem): void {
    this.dropLock();
    this.spotter.stop();
    this.capture.stop();
    this.problemSignal.set(problem);
    if (!this.busyWithSomeone()) this.enter('keys');
  }

  private releaseMicrophone(): void {
    this.spotter.stop();
    if (this.turn) {
      this.endTurn();
      this.enter('keys');
    }
    this.endFloor();
    this.capture.stop();
    this.dropLock();
  }

  private close(state: HandsFreeState): void {
    this.releaseMicrophone();
    this.problemSignal.set(null);
    this.enter(state);
  }

  private async takeLock(): Promise<boolean> {
    // Without locks (older browsers) each tab believes it is the only one.
    if (!navigator.locks) this.releaseLock = () => undefined;
    if (this.releaseLock) return true;
    this.lockWanted?.abort();
    const wanted = this.lockWanted = new AbortController();
    return new Promise<boolean>(resolve => {
      navigator.locks.request(LOCK, { signal: wanted.signal }, () => new Promise<void>(release => {
        this.releaseLock = release;
        this.lockWanted = null;
        resolve(true);
      })).catch(() => resolve(false));
    });
  }

  private dropLock(): void {
    this.lockWanted?.abort();
    this.lockWanted = null;
    this.releaseLock?.();
    this.releaseLock = null;
  }

  private enter(state: HandsFreeState): void {
    this.stateSignal.set(state);
  }

  /** Back to waiting for the name, or to whatever listening is possible. */
  private rest(): void {
    this.endFloor();
    if (!this.active()) return this.enter('off');
    if (this.microphoneTaken()) return this.enter('standby');
    if (this.prefs.here().listening && this.releaseLock && this.capture.isActive()) return this.enter('waiting');
    if (this.capture.isActive()) this.capture.stop();
    this.enter('keys');
  }

  // ── The floor: what is said now is for the assistant ──

  private openFloor(tone: boolean): void {
    if (this.microphoneTaken()) return this.rest();
    this.enter('listening');
    this.floorUntil = Date.now() + FLOOR_MS;
    if (tone) this.tones.play('question');
    this.floorTimer ??= setInterval(() => {
      if (this.capture.speaking() || this.queued) this.floorUntil = Math.max(this.floorUntil, Date.now() + 1500);
      else if (Date.now() > this.floorUntil) this.rest();
    }, 250);
  }

  private endFloor(): void {
    if (this.floorTimer) clearInterval(this.floorTimer);
    this.floorTimer = null;
    this.named = false;
  }

  /** The name was heard on this computer: the sentence it is in may now be transcribed. */
  private onName(): void {
    // The app reading its own answer.
    if (this.feedback.isAudible() || !['waiting', 'thinking'].includes(this.stateSignal())) return;
    this.named = true;
    // Perhaps "Calypso, stop": the request under way goes on until that is read.
    if (this.stateSignal() === 'thinking') return;
    this.problemSignal.set(null);
    this.openFloor(false);
    this.nameHeard?.();
  }

  private onClip(clip: Blob): void {
    // The talk button keeps the whole sentence itself.
    if (this.turn) return;
    this.queued++;
    this.queue = this.queue.then(() => this.read(clip)).catch(() => undefined).finally(() => this.queued--);
  }

  private async read(clip: Blob): Promise<void> {
    const onDevice = this.prefs.here().hear === 'device';
    if (this.stateSignal() === 'waiting' && onDevice) {
      // Not sent unless the name is in it, which the recogniser may be a moment late to say.
      await Promise.race([new Promise<void>(resolve => (this.nameHeard = resolve)), pause(NAME_LAG_MS)]);
      this.nameHeard = null;
      if (this.stateSignal() === 'waiting') return;
    }
    const state = this.stateSignal();
    if (state !== 'listening' && !(state === 'waiting' && !onDevice) && !(state === 'thinking' && (this.named || !onDevice))) return;

    const text = await this.transcribe(clip);
    if (text === null) {
      if (this.stateSignal() !== 'listening') return;
      this.problemSignal.set('NOT_HEARD');
      this.tones.play('error');
      return this.rest();
    }
    if (!/\p{L}{2}/u.test(text)) return;
    const called = calledWith(text, this.prefs.preferences().name, this.named);
    switch (this.stateSignal()) {
      case 'thinking':
        this.named = false;
        if (called !== null && ['stop', 'no'].includes(answerOf(called) ?? '')) await this.chat.stop();
        return;
      case 'waiting':
        if (called === null) return;
        this.problemSignal.set(null);
        if (called) void this.understand(called, true);
        else this.openFloor(true);
        return;
      case 'listening': {
        const inside = this.named && called === null;
        if (inside && this.capture.speaking()) return; // the sentence with the name in it is still being said
        this.named = false;
        // Heard by the browser, not found by the transcription: the request is asked for again, never guessed.
        if (inside || called === '') return this.openFloor(true);
        // Not waited for: "Calypso, stop" has to be heard while it runs.
        void this.understand(called ?? text, called !== null);
        return;
      }
    }
  }

  private async transcribe(clip: Blob): Promise<string | null> {
    const form = new FormData();
    form.append('audio', clip, 'request.wav');
    // Whatever language is spoken, whatever language the screen is in.
    form.append('language', 'auto');
    try {
      return ((await firstValueFrom(this.http.post<Schema<'AssistantTranscript'>>(api('/assistant/transcribe'), form))).text ?? '').trim();
    } catch {
      return null;
    }
  }

  // ── Requests and answers ──

  /** @param called said to the assistant by name, not just while it was listening */
  private async understand(said: string, called: boolean): Promise<void> {
    const answer = answerOf(said);
    if (this.chat.awaitingConfirm()) {
      if (answer === 'yes') return this.confirm();
      if (answer) return this.decline();
      // Someone else in the room, while a change waits for its yes.
      if (!called && !opensAsAnswer(said)) return;
    } else if (answer === 'stop' || answer === 'thanks' || (answer === 'no' && !this.asked())) {
      return this.rest();
    }
    await this.ask(said);
  }

  /** Whether the last thing the assistant said is a question. */
  private asked(): boolean {
    return /[?؟]\s*$/.test(this.reply()?.text ?? '');
  }

  private ask(said: string): Promise<void> {
    if (this.chat.busy()) {
      this.tones.play('error');
      this.rest();
      return Promise.resolve();
    }
    this.heard.set(said);
    this.tones.play('proposal');
    return this.run(() => this.chat.ask(said, { handsFree: true }));
  }

  confirm(): Promise<void> {
    return this.run(() => this.chat.confirm());
  }

  async decline(): Promise<void> {
    this.endFloor();
    this.feedback.cancel();
    await this.chat.decline();
    this.dismiss();
    await this.say(this.translate.instant('ASSISTANT.DECLINED'));
    this.rest();
  }

  /** Runs one request and tells its answer. */
  private async run(request: () => Promise<void>): Promise<void> {
    this.endFloor();
    this.feedback.cancel();
    this.reply.set(null);
    this.enter('thinking');
    const before = this.chat.log().at(-1)?.id;
    await request();
    const entry = this.chat.log().at(-1);
    // Signed out or turned off meanwhile.
    if (this.stateSignal() !== 'thinking') return;
    if (!entry || entry.id === before || entry.role !== 'assistant' || entry.error === 'STOPPED') return this.rest();
    this.reply.set(entry);
    await this.say(entry.error ? this.translate.instant(this.errorKey(entry.error)) : entry.text);
    if (this.stateSignal() !== 'speaking') return;
    // With the talk button the microphone closed at the release: the answer waits for the next press.
    if (this.capture.isActive() && (entry.decision === 'pending' || /[?؟]\s*$/.test(entry.text))) this.openFloor(!this.speaksAloud(entry.text));
    else this.rest();
  }

  private errorKey(code: string): string {
    const key = `ASSISTANT.ERROR.${code}`;
    return this.translate.instant(key) === key ? 'ASSISTANT.ERROR.FAILED' : key;
  }

  private speaksAloud(text: string): boolean {
    return this.prefs.preferences().speak && this.feedback.isSupported() && this.feedback.voiceStatus(this.speechLocale(text)) !== 'missing';
  }

  /** The voice for a text: it answers in the language it was asked in, which may not be the screen's. */
  private speechLocale(text: string): string {
    const language = languageOf(text) ?? languageOf(this.heard()) ?? this.language.currentLang();
    return { en: 'en-US', ar: 'ar-MA' }[language as string] ?? 'fr-FR';
  }

  /** Reads it aloud, and returns when it is over or was interrupted. */
  private async say(text: string): Promise<void> {
    this.enter('speaking');
    if (!text.trim() || !this.speaksAloud(text)) return;
    this.feedback.cancel();
    // Not interrupting asks for this computer's own voice: patients' names do not go to the server's.
    this.feedback.speak(spoken(text), this.speechLocale(text), false);
    while (this.stateSignal() === 'speaking' && this.feedback.isAudible()) await pause(100);
  }

  // ── Keys ──

  /** Carries out the hotkey pressed, if it is one; true when the key was ours. */
  onKey(event: KeyboardEvent): boolean {
    if (!this.active() || this.prefs.choosingKeys()) return false;
    this.lone.down(event);
    const combo = comboOf(event);
    if (combo && writesHere(combo, event.target)) return false;
    const { hotkeys } = this.prefs.preferences();
    const action = combo && HOTKEY_ACTIONS.find(a => hotkeys[a].combo === combo);
    return !!action && (event.repeat || this.act(action));
  }

  /** Talking may be one Ctrl, Alt, Shift or Cmd key on its own, which only its release tells. */
  onKeyUp(event: KeyboardEvent): boolean {
    const code = this.lone.up(event);
    if (!code || !this.active() || this.prefs.choosingKeys() || this.prefs.preferences().hotkeys.talk.combo !== code) return false;
    return this.act('talk');
  }

  /** The key held down goes with something else: a Ctrl+click, another window. */
  readonly forgetKey = (): void => this.lone.cancel();

  act(action: HotkeyAction): boolean {
    switch (action) {
      case 'talk':
        void this.talk();
        return true;
      case 'listen':
        this.prefs.setHere({ listening: !this.prefs.here().listening });
        return true;
      case 'confirm':
        if (!this.chat.awaitingConfirm() || this.chat.busy()) return false;
        void this.confirm();
        return true;
      case 'cancel':
        return this.cancel();
    }
  }

  /** Opens the microphone for one request, or closes it when it is open and nobody is speaking. */
  async talk(): Promise<void> {
    if (!this.active() || this.stateSignal() === 'thinking') return;
    if (this.microphoneTaken()) {
      this.problemSignal.set('CONSULTATION');
      return;
    }
    if (this.stateSignal() === 'listening') {
      if (!this.capture.speaking()) this.rest();
      return;
    }
    this.problemSignal.set(null);
    this.feedback.unlock();
    this.feedback.cancel();
    this.enter('listening');
    if (!await this.capture.start({ keepAwake: false })) {
      this.problemSignal.set('MIC');
      this.rest();
      return;
    }
    if (this.stateSignal() === 'listening') this.openFloor(true);
  }

  private cancel(): boolean {
    if (this.turn) this.drop();
    else if (this.chat.busy()) void this.chat.stop();
    else if (this.chat.awaitingConfirm()) void this.decline();
    else if (this.stateSignal() === 'speaking') this.feedback.cancel();
    else if (this.stateSignal() === 'listening') this.rest();
    else return false;
    return true;
  }

  // ── The talk button ──

  /** The finger is down. Opens the microphone from inside the press, as iOS requires. */
  async press(): Promise<void> {
    if (!this.active() || this.turn?.sending || this.stateSignal() === 'thinking') return;
    if (this.turn) {
      // Again after a tap: the release that follows sends it.
      this.turn.pressedAt = 0;
      return;
    }
    if (this.microphoneTaken()) {
      this.problemSignal.set('CONSULTATION');
      return;
    }
    this.endFloor();
    this.problemSignal.set(null);
    this.feedback.unlock();
    this.feedback.cancel();
    this.tones.unlock();
    const turn: Turn = this.turn = { recording: new TurnRecording(), pressedAt: Date.now(), openedAt: 0, quietSince: 0, tapped: false, sending: false, timer: null };
    this.turnSignal.set('held');
    this.enter('listening');
    this.capture.setFrameListener(turn.recording.add);
    const opened = await this.capture.start({ keepAwake: false });
    if (this.turn !== turn) return;
    if (!opened) {
      this.drop();
      this.problemSignal.set('MIC');
      return;
    }
    turn.openedAt = turn.quietSince = Date.now();
    turn.timer = setInterval(() => this.watch(turn), 100);
  }

  /** The finger is up: what was said leaves. After a tap, it goes on listening instead. */
  release(): void {
    const turn = this.turn;
    if (!turn || turn.sending) return;
    if (turn.openedAt && Date.now() - turn.pressedAt >= TAP_MS) {
      // A second tap before anything was said closes it.
      if (turn.tapped && !turn.recording.spoke) this.drop();
      else void this.send(turn);
      return;
    }
    turn.tapped = true;
    this.turnSignal.set('tapped');
  }

  /** The browser took the finger away: from its permission question on, listen as after a tap; from anything else, forget it. */
  interrupted(): void {
    if (this.turn?.openedAt) this.drop();
    else this.release();
  }

  /** Forgets what is being said, or was just said: nothing is asked. */
  drop(): void {
    if (!this.turn) return;
    this.endTurn();
    this.rest();
  }

  /** After a tap nobody lifts a finger: a pause ends the request, as it does when called by name. */
  private watch(turn: Turn): void {
    const now = Date.now();
    if (turn.sending) return;
    if (now - turn.openedAt > TURN_MAX_MS) return void this.send(turn);
    if (this.capture.speaking()) turn.quietSince = now;
    if (!turn.tapped || now - turn.quietSince < (turn.recording.spoke ? TAP_QUIET_MS : FLOOR_MS)) return;
    if (turn.recording.spoke) void this.send(turn);
    else this.drop();
  }

  private async send(turn: Turn): Promise<void> {
    turn.sending = true;
    this.turnSignal.set(null);
    this.enter('thinking');
    await pause(TAIL_MS);
    if (this.turn !== turn) return;
    this.closeForTurn(turn);
    const clip = turn.recording.clip();
    const text = clip && await this.transcribe(clip);
    if (this.turn !== turn) return;
    this.turn = null;
    if (!text || !/\p{L}{2}/u.test(text)) {
      this.problemSignal.set('NOT_HEARD');
      this.tones.play('error');
      return this.rest();
    }
    // Pressing the button is calling it: its name may still be said, and is not part of the request.
    await this.understand(calledWith(text, this.prefs.preferences().name) || text, true);
  }

  private endTurn(): void {
    const turn = this.turn;
    if (!turn) return;
    this.closeForTurn(turn);
    this.turn = null;
    this.turnSignal.set(null);
  }

  /** The microphone closes with the button, unless it was already waiting for the name. */
  private closeForTurn(turn: Turn): void {
    if (turn.timer) clearInterval(turn.timer);
    turn.timer = null;
    this.capture.setFrameListener(null);
    // Pausing first: what was said must not leave a second time as the microphone's own clip.
    this.capture.setPaused(true);
    if (this.releaseLock) this.capture.setPaused(false);
    else this.capture.stop();
  }

  /** Puts the last answer away. */
  dismiss(): void {
    this.heard.set('');
    this.reply.set(null);
    this.problemSignal.set(null);
  }

  // ── During a consultation ──

  /**
   * "Calypso, assistant, …": the consultation's microphone heard it, and its name is said without
   * "assistant" to dictate. A waiting change is also answered by "Calypso, oui".
   *
   * @param live false when a recorded consultation is read again: recognised, not carried out twice
   */
  private fromConsultation(text: string, live: boolean): boolean {
    const request = forAssistant(text);
    const answer = this.active() && live && this.chat.awaitingConfirm() ? answerOf(text) : null;
    if (request === null && answer !== 'yes' && answer !== 'no') return false;
    if (!live) return true;
    if (!this.active()) return false;
    if (!request && !answer) this.tones.play('question');
    else if (this.chat.busy() && answerOf(request ?? '') === 'stop') void this.chat.stop();
    else void this.understand(request || text, true);
    return true;
  }
}
