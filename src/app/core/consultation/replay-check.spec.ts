import { describe, expect, it } from 'vitest';
import { StagedForCheck, checkReplay, sameSentence } from './replay-check';

/** A finding the deferred replay staged on `fdi` from `line`. */
const staged = (auditId: string, fdi: string, codes: string[], line: string, more: Partial<StagedForCheck> = {}): StagedForCheck => ({
  auditId, intent: 'clinical.addFindings', deferred: true, transcript: line,
  entities: { fdi, findings: codes.map(code => ({ code })) }, ...more,
});

// What DeepSeek read of the vocabulary test (docs/llm-vocab-2026-12-13, runs with the chart's vocabulary).
const READING = {
  chartMentions: [
    { teeth: '36', codes: ['irreversible_pulpitis_symptomatic', 'deep_caries'], quote: 'la trente-six pull pite irréversible avec une carie distale profonde' },
    { teeth: '14', codes: ['craze_lines', 'monitor'], quote: "la quatorze fêlure de l'émail à surveiller" },
  ],
  plan: [
    { label: 'Composite', quote: 'la quarante-six on refait le composite quatre cent cinquante' },
  ],
};

describe('checkReplay: the reading questions what the replay staged', () => {
  it('marks the two false findings of the audit « à vérifier », with their reason', () => {
    const checks = checkReplay([
      staged('a', '46', ['abscess'], 'la quarante-six si on laisse traîner ça finira en abcès il ne faut pas attendre'),
      staged('b', '46', ['existing_composite'], 'la quarante-six on refait le composite quatre cent cinquante'),
    ], READING);

    expect(checks['a']).toEqual({ reason: 'unread' });
    expect(checks['b']).toEqual({ reason: 'plan', label: 'Composite', quote: 'la quarante-six on refait le composite quatre cent cinquante' });
  });

  it('offers the reading\'s states when the same sentence names other ones', () => {
    const checks = checkReplay([staged('c', '14', ['fracture'], "la quatorze fêlure de l'émail à surveiller")], READING);
    expect(checks['c']).toEqual({ reason: 'different', codes: ['craze_lines', 'monitor'], quote: "la quatorze fêlure de l'émail à surveiller" });
  });

  it('leaves alone a finding the reading shares a state with', () => {
    const checks = checkReplay([staged('d', '36', ['pulpitis', 'deep_caries'], 'la trente-six pull pite irréversible avec une carie distale profonde')], READING);
    expect(checks).toEqual({});
  });

  it('checks only what the replay staged and the doctor has not decided', () => {
    const line = 'la quarante-six si on laisse traîner ça finira en abcès';
    expect(checkReplay([staged('e', '46', ['abscess'], line, { deferred: false })], READING)).toEqual({});
    expect(checkReplay([staged('f', '46', ['abscess'], line)], READING, new Set(['f']))).toEqual({});
    expect(checkReplay([staged('g', '46', ['abscess'], line, { intent: 'clinical.addNote' })], READING)).toEqual({});
  });

  // The live audit of 13 Dec: the deployed reading of the four bench transcripts, through the real replay.
  it('flags a state the replay kept that the sentence took back (« carie distale. Non, en fait, couronne à remplacer »)', () => {
    const line = 'Dent 15, carie distale. Non, en fait, couronne à remplacer.';
    const reading = { chartMentions: [{ teeth: '15', finding: 'couronne à remplacer', codes: ['crown_replacement_required'], quote: line }], plan: [] };
    expect(checkReplay([staged('i', '15', ['caries', 'crown_replacement_required'], line)], reading))
      .toEqual({ i: { reason: 'different', codes: ['crown_replacement_required'], quote: line } });
  });

  it('a state the reading\'s words name, or one of the same family, agrees', () => {
    const overhang = 'la vingt-quatre obturation composite débordante en mésial';
    const coded = { chartMentions: [{ teeth: '24', finding: 'obturation composite débordante en mésial', codes: ['restoration_overhang'], quote: overhang }], plan: [] };
    expect(checkReplay([staged('j', '24', ['existing_filling', 'restoration_overhang'], overhang)], coded)).toEqual({});

    const deep = 'la vingt-sept carry distal profonde';
    const family = { chartMentions: [{ teeth: '27', finding: 'carie distale profonde', codes: ['deep_caries', 'caries'], quote: deep }], plan: [] };
    expect(checkReplay([staged('k', '27', ['caries'], deep)], family)).toEqual({});
  });

  it('a need staged from a sentence the reading made an act to do agrees with it', () => {
    const line = 'la quarante-six on refait le composite quatre cent cinquante';
    expect(checkReplay([staged('l', '46', ['filling_required'], line)], READING)).toEqual({});
  });

  it('pairs a staged state with the reading of its own sentence, not of another one on the same tooth', () => {
    // « la vingt-sept un composite… ou peut-être un inlay » is the plan; the caries was another sentence.
    const plan = "et la vingt-sept un composite quatre cents ou peut-être un inlay on verra selon la profondeur";
    const reading = {
      chartMentions: [{ teeth: '27', finding: 'carie distale profonde', codes: ['deep_caries', 'caries'], quote: 'la vingt-sept carry distal profonde' }],
      plan: [{ label: 'Composite ou inlay', quote: plan }],
    };
    expect(checkReplay([staged('m', '27', ['existing_composite', 'existing_inlay'], plan)], reading))
      .toEqual({ m: { reason: 'plan', label: 'Composite ou inlay', quote: plan } });
  });

  it('a reading without codes cannot disagree on states', () => {
    const reading = { chartMentions: [{ teeth: '14', quote: "la quatorze fêlure de l'émail" }], plan: [] };
    expect(checkReplay([staged('h', '14', ['fracture'], "la quatorze fêlure de l'émail à surveiller")], reading)).toEqual({});
  });
});

describe('sameSentence', () => {
  it('matches a quote inside its line, or most of its words', () => {
    expect(sameSentence('fêlure de l\'émail', 'la quatorze fêlure de l\'émail à surveiller')).toBe(true);
    expect(sameSentence('la 14 fêlure de l\'émail à surveiller', 'la quatorze fêlure de l\'émail à surveiller')).toBe(true);
    expect(sameSentence('la seize carie occlusale', 'la quatorze fêlure de l\'émail à surveiller')).toBe(false);
  });

  it('does not match two sentences on their tooth number and articles, nor count a word twice', () => {
    expect(sameSentence('la vingt-sept carry distal profonde',
      'et la vingt-sept un composite quatre cents ou peut-être un inlay on verra selon la profondeur')).toBe(false);
  });
});
