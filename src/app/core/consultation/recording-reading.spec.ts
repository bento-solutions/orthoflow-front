import { describe, expect, it } from 'vitest';
import { buildTimeline } from './consultation-log';
import { ConsultationLineDto, ConsultationLogDto } from './consultation.model';
import { LiveLine, RecordedLine, RecordingReading, checkNumbers, conversationText, linesToReplay, lostSentences, readingOf } from './recording-reading';
import { StagedForCheck } from './replay-check';

const T0 = Date.parse('2026-12-20T10:00:00Z');
const at = (seconds: number) => T0 + seconds * 1000;
const rec = (seconds: number, text: string, speaker: RecordedLine['speaker'] = 'DOCTOR'): RecordedLine => ({ id: -(seconds + 1), text, at: at(seconds), speaker });
const reading = (...lines: RecordedLine[]): RecordingReading => ({ from: T0, until: at(60), lines });
const live = (id: number, seconds: number, text: string, extra: Partial<LiveLine> = {}): LiveLine => ({ id, text, at: at(seconds), typed: false, ...extra });
const entry = (fdi: string, code: string, transcript: string): StagedForCheck => ({
  auditId: `a-${fdi}`, intent: 'clinical.addFindings', entities: { fdi, findings: [{ code }] }, transcript, deferred: true,
});

describe('the recording beside the live lines', () => {
  it('turns only the doctor’s sentences into commands, with what the recording does not hold', () => {
    const read = reading(rec(2, 'la 46 avait une couronne', 'OTHER'), rec(8, 'dent 16, carie'));
    const heard = [live(1, 4, 'la 46 avait une couronne'), live(2, 10, 'dent 16, carie'), live(3, 12, 'tapé', { typed: true }), live(4, 90, 'dent 17, carie')];
    expect(linesToReplay(read, heard, 0).map(line => line.text)).toEqual(['dent 16, carie', 'dent 17, carie']);
  });

  it('uses every sentence when nobody could be told apart', () => {
    expect(linesToReplay(reading(rec(2, 'a', null), rec(8, 'b', null)), [], 0).map(line => line.text)).toEqual(['a', 'b']);
  });

  it('replays only what was added to a continued consultation', () => {
    const read = reading(rec(8, 'dent 16, carie'));
    expect(linesToReplay(read, [live(1, 10, 'dent 16, carie'), live(2, 300, 'dent 17, carie')], 1).map(line => line.text)).toEqual(['dent 17, carie']);
  });

  it('without a recording, is exactly the live lines', () => {
    const heard = [live(1, 4, 'bonjour'), live(2, 10, 'dent 16, carie')];
    expect(linesToReplay(null, heard, 0)).toEqual([{ id: 1, text: 'bonjour', at: at(4) }, { id: 2, text: 'dent 16, carie', at: at(10) }]);
    expect(conversationText(null, heard)).toBe('bonjour\ndent 16, carie');
  });

  it('tells the model who spoke, and keeps what was typed', () => {
    const read = reading(rec(2, 'j’ai mal', 'OTHER'), rec(8, 'dent 16, carie'));
    expect(conversationText(read, [live(1, 4, 'j’ai mal'), live(2, 5, 'allergie latex', { typed: true })]))
      .toBe('Autre : j’ai mal\nallergie latex\nMédecin : dent 16, carie');
  });

  it('takes an answer with an error, or nothing in it, as no recording', () => {
    expect(readingOf({ error: 'stt-http-429', from: null, until: null, lines: [] })).toBeNull();
    expect(readingOf({ error: null, from: null, until: null, lines: [] })).toBeNull();
  });
});

describe('a tooth number heard two ways', () => {
  it('shows the live number when the recording has another', () => {
    const checks = checkNumbers([entry('46', 'caries', 'dent 46, carie')], reading(rec(8, 'dent 46, carie')), [live(1, 11, 'dent 48, carie')], 'adult');
    expect(checks['a-46']).toMatchObject({ reason: 'number', teeth: ['48'], quote: 'dent 48, carie', codes: ['caries'] });
  });

  it('compares the clip’s second reading where recordings are not read', () => {
    const heard = [live(1, 11, 'dent 46, carie', { secondText: 'dent 48, carie' })];
    expect(checkNumbers([entry('46', 'caries', 'dent 46, carie')], null, heard, 'adult')['a-46']?.teeth).toEqual(['48']);
  });

  it('is settled when one other hearing agrees', () => {
    const heard = [live(1, 11, 'dent 48, carie', { secondText: 'dent 46, carie' })];
    expect(checkNumbers([entry('46', 'caries', 'dent 46, carie')], reading(rec(8, 'dent 46, carie')), heard, 'adult')).toEqual({});
  });

  it('does not take the next sentence for another hearing of this one', () => {
    const read = reading(rec(8, 'dent 46, carie'), rec(11, 'dent 48, carie'));
    const heard = [live(1, 14, 'dent 48, carie')];
    expect(checkNumbers([entry('46', 'caries', 'dent 46, carie'), entry('48', 'caries', 'dent 48, carie')], read, heard, 'adult')).toEqual({});
  });

  it('says nothing of another finding, of a hearing without a tooth, or of what the doctor decided', () => {
    const read = reading(rec(8, 'dent 46, carie'));
    const staged = [entry('46', 'caries', 'dent 46, carie')];
    expect(checkNumbers(staged, read, [live(1, 11, 'dent 48, couronne')], 'adult')).toEqual({});
    expect(checkNumbers(staged, read, [live(1, 11, 'carie')], 'adult')).toEqual({});
    expect(checkNumbers(staged, read, [live(1, 11, 'dent 48, carie')], 'adult', new Set(['a-46']))).toEqual({});
  });

  it('does not flag a tooth one hearing simply missed', () => {
    const text = 'dents 16 et 17, carie';
    expect(checkNumbers([entry('17', 'caries', text)], reading(rec(8, text)), [live(1, 11, 'dent 16, carie')], 'adult')).toEqual({});
  });
});

describe('what choosing the recording could have lost', () => {
  it('lists a finding dictated live on a tooth the recording does not name', () => {
    const lost = lostSentences(reading(rec(2, 'bonjour')), [live(1, 11, 'dent 24, carie')], 'adult');
    expect(lost).toEqual([{ text: 'dent 24, carie', lineId: 1, otherVoice: false }]);
  });

  it('lists dictation in a voice not taken for the doctor’s, and nothing else that voice said', () => {
    const read = reading(rec(2, 'dent 24, carie distale', 'OTHER'), rec(5, 'j’ai mal à la 16', 'OTHER'));
    expect(lostSentences(read, [live(1, 4, 'dent 24, carie distale')], 'adult').map(l => [l.text, l.otherVoice])).toEqual([['dent 24, carie distale', true]]);
  });

  it('does not list what is already shown as a different number, nor anything without a recording', () => {
    const read = reading(rec(8, 'dent 46, carie'));
    const heard = [live(1, 11, 'dent 48, carie')];
    const checks = checkNumbers([entry('46', 'caries', 'dent 46, carie')], read, heard, 'adult');
    expect(lostSentences(read, heard, 'adult', checks)).toEqual([]);
    expect(lostSentences(null, heard, 'adult')).toEqual([]);
  });
});

describe('the log of a consultation whose recording was read again', () => {
  const line = (seq: number, seconds: number, text: string, extra: Partial<ConsultationLineDto> = {}): ConsultationLineDto =>
    ({ seq, at: new Date(at(seconds)).toISOString(), phase: 'EXAMINATION', typed: false, text, ...extra });
  const log = (extra: Partial<ConsultationLogDto>): ConsultationLogDto => ({
    consultationId: 'c', patientId: 'p', status: 'COMPLETED', locale: 'fr-MA', patientInformedAt: '', startedAt: new Date(T0).toISOString(),
    examinationStartedAt: null, endedAt: null, completedAt: null, transcriptKept: true, commands: [], reviewed: null, report: null,
    audio: { fileId: 'f', contentType: 'audio/webm', sizeBytes: 1, startedAt: new Date(T0).toISOString(), durationMs: 60_000 },
    lines: [line(1, 11, 'dent 48, carie'), line(2, 300, 'dent 17, carie')], ...extra,
  });
  const texts = (dto: ConsultationLogDto) => buildTimeline(dto, 'fr', 'Dent').flatMap(row => row.kind === 'line' ? [row.line.text] : []);

  it('shows the recording’s text, then what was said after it', () => {
    expect(texts(log({ retranscribed: [line(0, 8, 'dent 46, carie', { speaker: 'DOCTOR' })] }))).toEqual(['dent 46, carie', 'dent 17, carie']);
  });

  it('shows the live lines otherwise', () => {
    expect(texts(log({}))).toEqual(['dent 48, carie', 'dent 17, carie']);
  });
});
