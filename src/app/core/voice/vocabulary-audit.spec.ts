import { describe, expect, it } from 'vitest';
import { replayConsultation } from './testing/consultation-replay.testing';
import { extractEveryFinding, mostSpecificCodes } from './clinical-lexicon';
import { repairClinicalTerms } from './voice-fuzzy';
import { repairSttConfusions } from './stt-confusions';
import { findToothMentions } from './tooth-lexicon';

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

  it('« dans trente-six carrie » is tooth 36 with a caries (the noisy bench transcript)', () => {
    // Neither repair took: "carrie" was not a known spelling, so no finding followed "dans 36".
    const repaired = repairSttConfusions('calypso dans trente-six carrie mésio occlusal profonde').text;
    expect(repaired).toBe('calypso dent trente-six carie mésio occlusal profonde');
    expect(findToothMentions(repaired).filter(m => m.valid).map(m => m.fdi)).toEqual(['36']);
    // A quantity stays one.
    expect(repairSttConfusions('on se revoit dans quinze jours').text).toBe('on se revoit dans quinze jours');
  });
});

describe('what the live audit of 13 Dec found the replay missing', () => {
  it('« carie mésio occlusal profonde », the compound as a recogniser writes it, is deep', () => {
    expect(codes('dent trente-six carie mésio occlusal profonde')).toEqual(['deep_caries@mesial-occlusal']);
    expect(codes('la 16 carie très profonde')).toEqual(['deep_caries']);
  });

  it('« est couronnée » is a crown the tooth has; « doit être couronnée » is not', () => {
    expect(codes('la quarante-cinq est couronnée')).toEqual(['existing_crown']);
    expect(codes('la quarante-cinq doit être couronnée')).toEqual(['crown_required']);
    expect(codes('ce sera une couronne céramique')).toEqual(['crown_required']);
    expect(codes('la quarante-six a une couronne qui doit être surveillée')).toContain('existing_crown');
  });

  it('« la quarante-cinq est couronnée et la quarante-six absente » is a crown on 45, 46 missing', async () => {
    const result = await replayConsultation(lines('la quarante-cinq est couronnée et la quarante-six absente'));
    expect(result.finalFindings.sort()).toEqual(['45:existing_crown', '46:missing']);
  });
});

describe('the most specific of the states the reading names', () => {
  it('drops a general state a more precise one of its family already says', () => {
    expect(mostSpecificCodes(['deep_caries', 'caries'])).toEqual(['deep_caries']);
    expect(mostSpecificCodes(['pulpitis', 'irreversible_pulpitis_symptomatic'])).toEqual(['irreversible_pulpitis_symptomatic']);
    expect(mostSpecificCodes(['fractured_restoration', 'recurrent_caries'])).toEqual(['fractured_restoration', 'recurrent_caries']);
    expect(mostSpecificCodes(['caries', 'caries'])).toEqual(['caries']);
    expect(mostSpecificCodes(['existing_post', 'post_and_crown'])).toEqual(['post_and_crown']);
  });
});
