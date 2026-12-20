import { describe, expect, it } from 'vitest';
import { findUnplacedTeeth } from './tooth-lexicon';
import { NO_SUCH_TOOTH_QUESTION, WHICH_TOOTH_QUESTION, resolveWithGrammar } from './voice-grammar';
import { isSelfEvidentDictation } from './voice-wake';
import { VoiceContextSnapshot } from './voice-intent.model';

const said = (text: string) => findUnplacedTeeth(text).map(tooth => tooth.said);
const context = (selectedFdi: string | null = null): VoiceContextSnapshot => ({
  patientId: 'p-1', patientName: 'Karim', dentition: 'adult', module: 'patient-dossier', route: '/', selectedFdi,
  sessionId: 's-1', locale: 'fr-MA', recentIntents: [], recentUtterances: [], lastWrite: null,
});

describe('numbers said as a tooth that name none', () => {
  it.each([
    ['Dent 8, carie.', ['8']],
    ['Dent 6, carie occlusale', ['6']],
    ['La 6, carie', ['6']],
    ['sur la huit, une carie distale', ['huit']],
    ['La 410, couronne', ['410']],
    ['dent 91 carie', null],
    ['la 19 amalgame', ['19']],
    ['Dans le quadrant 8, carie distale', ['8']],
    ['dent 16 et 8, carie', ['8']],
    ['la 16 et la 8, carie', ['8']],
    ['dent numéro 7, carie', ['7']],
  ])('%s', (text, expected) => {
    // "dent 91" is already a tooth mention, an impossible one, which the grammar asks about.
    expect(said(text)).toEqual(expected ?? []);
  });

  it.each([
    'dent 16, carie', 'dent 1 6, carie', 'dent un six carie', 'la seize, carie', 'la 26 et la 27, carie',
    'poche de 6 sur la 17', 'la 17, 6 mm en distal', 'la 2,5 mm', 'mobilité 2 sur la 31', 'classe 2, carie sur la 16',
    'dans 6 mois, une couronne', 'la 6 mois après', 'la 400 dirhams', 'la 2ème carie', 'la 2 ème carie', 'la 3D',
    'dent 16 et 2 composites', 'dent 16, 2 caries', 'quadrant 4, dent 46, carie', 'la carie est profonde',
    'une couronne à 410 dirhams', 'la 2 fois par jour',
  ])('leaves alone: %s', text => {
    expect(said(text)).toEqual([]);
  });

  it('never puts the finding on the tooth that happens to be selected', () => {
    for (const text of ['la 8 carie distale', 'dent 8, carie', 'dent 410, carie', 'dans le quadrant 8, carie distale']) {
      const read = resolveWithGrammar(text, context('16'));
      expect(read.kind, text).toBe('clarification');
    }
  });

  it('asks which tooth when only the quadrant is missing, and says so when no tooth has the number', () => {
    const question = (text: string) => {
      const read = resolveWithGrammar(text, context());
      return read.kind === 'clarification' ? read.clarification.question : null;
    };
    expect(question('dent 8, carie')).toBe(WHICH_TOOTH_QUESTION);
    expect(question('dent 410, carie')).toBe(NO_SUCH_TOOTH_QUESTION);
  });

  it('reads the rest of the words first: « la 6 en bas à gauche » is 36', () => {
    const read = resolveWithGrammar('la 6 en bas à gauche, carie', context('16'));
    expect(read.kind === 'intent' && read.intent.entities['fdi']).toBe('36');
  });

  it('keeps a bare finding on the selected tooth', () => {
    const read = resolveWithGrammar('carie distale', context('16'));
    expect(read.kind === 'intent' && read.intent.entities['fdi']).toBe('16');
  });

  it('takes it as dictation, and not a patient complaining of it', () => {
    expect(isSelfEvidentDictation('Dent 8, carie distale')).toBe(true);
    expect(isSelfEvidentDictation('La 8 est cariée')).toBe(true);
    expect(isSelfEvidentDictation('la 6 et la 7 sont sensibles')).toBe(false);
    expect(isSelfEvidentDictation('la 6 me fait mal')).toBe(false);
    expect(isSelfEvidentDictation('passe-moi le composite de la 8')).toBe(false);
  });
});
