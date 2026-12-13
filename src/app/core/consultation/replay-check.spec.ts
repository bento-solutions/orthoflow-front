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
});
