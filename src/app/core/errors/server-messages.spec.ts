import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SERVER_INTERNAL, SERVER_MESSAGES } from './server-messages';
import { translateServerMessage } from './translate-server-message';

/** Every sentence the server's code can refuse with, `{}` for a value (collected from its exceptions, 2 Jan 2027). */
const sentences = JSON.parse(readFileSync(join(process.cwd(), 'src/app/core/errors/server-sentences.testing.json'), 'utf-8')) as string[];
const sample = (s: string) => s.replaceAll('{}', '42');

describe('the server’s refusals in the person’s language', () => {
  it('has words for every sentence, or leaves it out on purpose', () => {
    const untranslated = sentences.filter(s => translateServerMessage(sample(s), 'fr') === null && !SERVER_INTERNAL.some(rx => rx.test(sample(s))));
    expect(untranslated).toEqual([]);
  });

  it('never lets English through in French or Arabic', () => {
    const english = /\b(the|must|cannot|already|not found|only)\b/i;
    for (const lang of ['fr', 'ar']) {
      expect(sentences.map(s => translateServerMessage(sample(s), lang)).filter(t => t !== null && english.test(t))).toEqual([]);
    }
    expect(sentences.map(s => translateServerMessage(sample(s), 'ar')).filter(t => t !== null && !/[\u0600-\u06ff]/.test(t))).toEqual([]);
  });

  it('keeps the values of the sentence', () => {
    expect(translateServerMessage('Payment of 500.00 exceeds the outstanding balance of 350.00', 'fr')).toBe('Le paiement de 500.00 dépasse le reste dû de 350.00.');
    expect(translateServerMessage('This slot is blocked: Congé; Férié.', 'fr')).toBe('Ce créneau est bloqué : Congé; Férié.');
    expect(translateServerMessage('BOP of tooth 16 must be between 0 and 15 mm.', 'fr')).toBe('Une mesure de la dent 16 doit être entre 0 et 15 mm.');
    for (const [pattern, fr, ar] of SERVER_MESSAGES) {
      const given = pattern.split('{}').length - 1;
      for (const text of [fr, ar]) expect((text.match(/\{\d*\}/g) ?? []).length, pattern).toBeLessThanOrEqual(given);
    }
  });

  it('names a missing record and the fields to check', () => {
    expect(translateServerMessage('Invoice not found: 3f0c', 'fr')).toBe('Facture introuvable.');
    expect(translateServerMessage('phone: must not be blank; lastName: must not be blank', 'fr')).toBe('Certaines informations manquent ou ne sont pas valides : Téléphone, Nom.');
  });

  it('leaves English people their English, and a French sentence as it is', () => {
    expect(translateServerMessage('That chair is occupied', 'en')).toBe('That chair is occupied');
    expect(translateServerMessage('Le fichier contient 3 lignes vides', 'fr')).toBe('Le fichier contient 3 lignes vides');
  });
});
