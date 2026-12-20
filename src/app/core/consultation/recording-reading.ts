import { affirmedFindings, extractEveryFinding, relatedFindingCodes } from '../voice/clinical-lexicon';
import { repairSttConfusions } from '../voice/stt-confusions';
import { Dentition, findToothMentions } from '../voice/tooth-lexicon';
import { detectWake, isSelfEvidentDictation } from '../voice/voice-wake';
import { ConsultationLineDto, RetranscriptionDto } from './consultation.model';
import { ReplayCheck, StagedForCheck } from './replay-check';

/**
 * The finished recording, read again as one piece with who said what, and how it stands beside the
 * sentences heard live (docs/CONSULTATION.md).
 *
 * Between its first and last second the recording is the better text: the recogniser had the whole
 * conversation, and the patient's « la 46 avait une couronne » is not the doctor's. Outside it
 * (a consultation continued after its end) and for what was typed, the live lines are all there is.
 * The two are also two independent hearings of every tooth number, which is worth more than either.
 */

export interface RecordedLine {
  /** Negative, so it is never taken for a live line's number. */
  id: number;
  text: string;
  at: number;
  /** Null throughout when the doctor's voice could not be told. */
  speaker: 'DOCTOR' | 'OTHER' | null;
}

export interface RecordingReading {
  from: number;
  until: number;
  lines: RecordedLine[];
}

/** What is used here of a line heard live. */
export interface LiveLine {
  id: number;
  text: string;
  at: number;
  typed: boolean;
  /** The same clip read by a second recogniser, when there was one. */
  secondText?: string | null;
}

/** A live line is timed when its words came back, a moment after they were said. The server allows the same. */
export const LIVE_LINE_DELAY_MS = 5_000;
/** How far back from a live line its sentence may begin in the recording. */
const SENTENCE_MAX_MS = 20_000;

/** What the server read, or null when it read nothing and the live lines are to be used. */
export function toRecordingReading(lines: readonly ConsultationLineDto[] | null | undefined, from: string | null | undefined,
                                   until: string | number | null | undefined): RecordingReading | null {
  const read = (lines ?? []).filter(line => line.at && line.text.trim()).map(line => ({
    id: -(line.seq + 1), text: line.text.trim(), at: Date.parse(line.at!), speaker: line.speaker ?? null,
  })).sort((a, b) => a.at - b.at);
  if (read.length === 0) return null;
  const start = from ? Date.parse(from) : read[0].at;
  const end = typeof until === 'number' ? start + until : until ? Date.parse(until) : read[read.length - 1].at;
  return { from: start, until: Math.max(end, read[read.length - 1].at), lines: read };
}

export function readingOf(answer: RetranscriptionDto): RecordingReading | null {
  return answer.error ? null : toRecordingReading(answer.lines, answer.from, answer.until);
}

/** Whether the recording holds what this live line said. */
export function inRecording(reading: RecordingReading, line: Pick<LiveLine, 'at' | 'typed'>): boolean {
  return !line.typed && line.at >= reading.from && line.at <= reading.until + LIVE_LINE_DELAY_MS;
}

/**
 * The sentences to turn into commands, in the order they were said: the doctor's from the recording,
 * and the live ones it does not hold. Someone else's never act. Without a doctor's voice, all of them,
 * as it was when nobody knew who spoke.
 */
export function linesToReplay(reading: RecordingReading | null, live: readonly LiveLine[], analysedThrough: number): { id: number; text: string; at: number }[] {
  const said = live.filter(line => !line.typed && line.id > analysedThrough && !(reading && inRecording(reading, line)));
  // Analysed once already (the consultation was continued): the recording's sentences are staged.
  const recorded = reading && analysedThrough === 0 ? reading.lines.filter(line => line.speaker !== 'OTHER') : [];
  const merged = [...recorded, ...said].map(({ id, text, at }) => ({ id, text, at }));
  return recorded.length ? merged.sort((a, b) => a.at - b.at) : merged;
}

/** The conversation for the model to read: who spoke is marked in the words the server's prompt explains. */
export function conversationText(reading: RecordingReading | null, live: readonly LiveLine[]): string {
  if (!reading) return live.map(line => line.text).join('\n');
  return [
    ...reading.lines.map(line => ({ at: line.at, text: line.speaker ? `${line.speaker === 'DOCTOR' ? 'Médecin' : 'Autre'} : ${line.text}` : line.text })),
    ...live.filter(line => !inRecording(reading, line)).map(line => ({ at: line.at, text: line.text })),
  ].sort((a, b) => a.at - b.at).map(line => line.text).join('\n');
}

// ── Two hearings of the same sentence ───────────────────────────────────

function teethIn(text: string, dentition: Dentition): string[] {
  return [...new Set(findToothMentions(repairSttConfusions(text, dentition).text).filter(m => m.valid).map(m => m.fdi))];
}

function codesIn(text: string): string[] {
  return affirmedFindings(extractEveryFinding(text)).map(finding => finding.code);
}

/** Everything else heard of the sentence a command was read from: the live clip, and its second reading. */
function otherHearings(reading: RecordingReading | null, live: readonly LiveLine[], text: string): { texts: string[]; near: string[] }[] {
  const seconds = (line: LiveLine) => (line.secondText?.trim() ? [line.secondText.trim()] : []);
  const said = live.filter(line => line.text.trim() === text && !(reading && inRecording(reading, line)))
    .map(line => ({ texts: seconds(line), near: [] as string[] }));
  if (!reading) return said;
  const recorded = reading.lines.flatMap((line, index) => {
    if (line.text !== text) return [];
    const last = (reading.lines[index + 1]?.at ?? reading.until) + LIVE_LINE_DELAY_MS;
    return [{
      texts: live.filter(other => !other.typed && other.at >= line.at && other.at <= last).flatMap(other => [other.text.trim(), ...seconds(other)]),
      // What the neighbouring sentences named is theirs, not another hearing of this one.
      near: reading.lines.filter(other => other !== line && other.at >= line.at - SENTENCE_MAX_MS && other.at <= last).map(other => other.text),
    }];
  });
  return [...said, ...recorded];
}

/**
 * The findings whose tooth number another hearing of the same sentence contradicts: 46 in the
 * recording, 48 live. Nothing says which is right, and both are real teeth, so no rule of the
 * grammar can tell: the doctor is shown both numbers. One other hearing that agrees settles it.
 */
export function checkNumbers(entries: readonly StagedForCheck[], reading: RecordingReading | null, live: readonly LiveLine[],
                             dentition: Dentition, decided: ReadonlySet<string> = new Set()): Record<string, ReplayCheck> {
  const out: Record<string, ReplayCheck> = {};
  for (const entry of entries) {
    if (!entry.deferred || entry.intent !== 'clinical.addFindings' || decided.has(entry.auditId)) continue;
    const fdi = String(entry.entities['fdi'] ?? '');
    const findings = entry.entities['findings'];
    const codes = Array.isArray(findings) ? findings.map(finding => String((finding as Record<string, unknown>)['code'])) : [];
    if (!fdi || codes.length === 0) continue;
    const own = teethIn(entry.transcript, dentition);
    let agreed = false;
    let other: { teeth: string[]; quote: string } | null = null;
    for (const { texts, near } of otherHearings(reading, live, entry.transcript.trim())) {
      const elsewhere = new Set(near.flatMap(text => teethIn(text, dentition)));
      for (const text of texts) {
        // Another finding altogether is another sentence, not this one heard differently.
        if (!codesIn(text).some(code => codes.some(staged => relatedFindingCodes(staged, code)))) continue;
        const teeth = teethIn(text, dentition);
        if (teeth.includes(fdi)) agreed = true;
        const different = teeth.filter(tooth => !own.includes(tooth) && !elsewhere.has(tooth));
        if (different.length && !other) other = { teeth: different, quote: text };
      }
    }
    if (other && !agreed) out[entry.auditId] = { reason: 'number', teeth: other.teeth, codes, quote: other.quote };
  }
  return out;
}

/** A sentence one of the two hearings would have lost: listed for the doctor, never acted on. */
export interface LostSentence {
  text: string;
  lineId: number;
  /** Said by a voice that was not taken for the doctor's. */
  otherVoice: boolean;
}

/**
 * What choosing the recording over the live lines could have dropped: a finding dictated live on a
 * tooth the recording's text does not name around then, and a sentence that is plainly dictation
 * but in a voice not taken for the doctor's (a short sentence is the easiest to attribute wrongly).
 */
export function lostSentences(reading: RecordingReading | null, live: readonly LiveLine[], dentition: Dentition,
                              checks: Record<string, ReplayCheck> = {}): LostSentence[] {
  if (!reading) return [];
  const compared = new Set(Object.values(checks).map(check => check.quote));
  const dictated = (text: string) => isSelfEvidentDictation(text, dentition)
    || (detectWake(text, null).reason === 'wake-word' && codesIn(text).length > 0);
  const others = reading.lines.filter(line => line.speaker === 'OTHER' && dictated(line.text) && teethIn(line.text, dentition).length > 0);
  const unheard = live.filter(line => inRecording(reading, line) && dictated(line.text)
    && !compared.has(line.text.trim()) && !(line.secondText && compared.has(line.secondText.trim()))).filter(line => {
    const around = new Set(reading.lines.filter(other => other.at >= line.at - SENTENCE_MAX_MS && other.at <= line.at)
      .flatMap(other => teethIn(other.text, dentition)));
    return teethIn(line.text, dentition).some(tooth => !around.has(tooth));
  });
  return [
    ...others.map(line => ({ text: line.text, lineId: line.id, otherVoice: true })),
    ...unheard.map(line => ({ text: line.text.trim(), lineId: line.id, otherVoice: false })),
  ];
}
