import { describe, expect, it } from 'vitest';
import { replayConsultation } from './testing/consultation-replay.testing';
import { extractEveryFinding } from './clinical-lexicon';
import { repairClinicalTerms } from './voice-fuzzy';
import { repairSttConfusions } from './stt-confusions';

/**
 * The cases of the consultation vocabulary audit (AUDIT-CONSULTATION-VOCABULARY-2026-12-13): words a
 * recogniser writes, said the way a dentist says them, and everyday words that sound like terms.
 * Each was measured through the real grammar; none may come back.
 */

const at = (seconds: number) => {
  const total = 10 * 3600 + seconds;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
};
const lines = (...texts: string[]) => texts.map((text, index) => ({ time: at(index * 5), text }));
const codes = (utterance: string) => extractEveryFinding(utterance).filter(f => !f.negated).map(f => f.surface ? `${f.code}@${f.surface}` : f.code);

describe('the replay of a conversation stages no finding from chatter', () => {
  it.each([
    "oui je prends du saint trom pour le cœur de la met formine et du fosa max une fois par semaine pour l'ostéoporose et j'ai un implant contraceptif dans le bras",
    "on m'a opérée du canal carpien l'année dernière et j'ai une plaque dans la cheville depuis une fracture au ski",
    "ah et il faut que je vous dise je fais le pont du premier novembre et après je pars dans seize jours en suède chez ma sœur là-bas tout se paye en couronnes c'est hors de prix",
    "et franchement j'ai une dent contre mon ancien dentiste il ne m'expliquait jamais rien",
  ])('%s', async sentence => {
    const result = await replayConsultation(lines(sentence));
    expect(result.finalFindings).toEqual([]);
  });
});

describe('the replay does not take a risk or a planned act for a finding', () => {
  it('« ça finira en abcès » puts no abscess on 46', async () => {
    const result = await replayConsultation(lines('la quarante-six si on laisse traîner ça finira en abcès il ne faut pas attendre'));
    expect(result.finalFindings).toEqual([]);
  });

  it('« on refait le composite » is a filling to do, not a composite the tooth has', async () => {
    const result = await replayConsultation(lines('la quarante-six on refait le composite quatre cent cinquante'));
    expect(result.finalFindings.filter(f => f.includes('existing_'))).toEqual([]);
  });
});

describe('the lexicon names the state that was said', () => {
  it.each([
    ["fêlure de l'émail à surveiller", ['craze_lines', 'monitor']],
    ['le plombage est fissuré', ['fractured_restoration']],
    ['couronne céramo-métallique descellée', ['crown_defective']],
    ['couronne céramo métallique descellée', ['crown_defective']],
    ['carie distale profonde', ['deep_caries@distal']],
    ['reprise de carie', ['recurrent_caries']],
    ['carie dessous', ['recurrent_caries']],
    // Still what they were.
    ['dent fêlée', ['cracked_tooth']],
    ['couronne descellée', ['crown_defective']],
    ['carie pas profonde', ['caries']],
  ])('« %s »', (said, expected) => {
    expect(codes(said)).toEqual(expected);
  });

  it('a risk named before a state is not that state, and withdraws nothing', () => {
    for (const said of ['ça finira en abcès', 'sinon il y a un risque de fracture', 'pour éviter une carie']) {
      const read = extractEveryFinding(said);
      expect(read.filter(f => !f.negated), said).toEqual([]);
      expect(read.every(f => f.hypothetical), said).toBe(true);
    }
    // Not a bare "si": it opens as many findings as hypotheses.
    expect(codes('si je regarde bien carie distale')).toEqual(['caries@distal']);
  });

  it('a planned act gives the state still to do, never the one the tooth has', () => {
    expect(codes('on refait le composite')).toEqual(['filling_required']);
    expect(codes('je vous pose une couronne')).toEqual(['crown_required']);
    expect(codes('il a un composite')).toEqual(['existing_composite']);
  });
});

describe('a term the recogniser split or swapped', () => {
  it('is joined back when the two halves make a term', () => {
    expect(repairClinicalTerms('la trente-six pull pite irréversible').text).toContain('pulpite');
    expect(repairClinicalTerms('atteinte de fur cation classe deux').text).toContain('furcation');
    // A function word is never half a term: "de carry" is not "decay".
    expect(repairClinicalTerms('reprise de carry dessous').text).not.toContain('decay');
  });

  it('« accès » after a tooth number is an abscess, « l\'accès à » is access', () => {
    expect(repairSttConfusions('la quinze accès parodontal').text).toBe('la quinze abcès parodontal');
    expect(repairSttConfusions("l'accès à la vingt-six est difficile").text).toBe("l'accès à la vingt-six est difficile");
    expect(repairSttConfusions('la quinze accès à la racine').text).toBe('la quinze accès à la racine');
  });

  it('« reprise de carry » is decay again, however far from its tooth number', () => {
    const repaired = repairSttConfusions('la quarante-six le plombage est fissuré reprise de carry dessous').text;
    expect(repaired).toBe('la quarante-six le plombage est fissuré reprise de carie dessous');
    expect(codes(repaired)).toEqual(['fractured_restoration', 'recurrent_caries']);
  });
});
