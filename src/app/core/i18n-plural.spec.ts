import { describe, expect, it } from 'vitest';
import { resolvePlurals } from './i18n-plural';

describe('resolvePlurals', () => {
  it('writes the singular and the plural from one text', () => {
    expect(resolvePlurals('{{count}} patient(s) actif(s)', { count: 1 }, true)).toBe('{{count}} patient actif');
    expect(resolvePlurals('{{count}} patient(s) actif(s)', { count: 3 }, true)).toBe('{{count}} patients actifs');
    expect(resolvePlurals('{{n}} créneau(x)', { n: '2' }, true)).toBe('{{n}} créneaux');
  });

  it('follows each language for zero and for a fraction', () => {
    expect(resolvePlurals('{{count}} photo(s)', { count: 0 }, true)).toBe('{{count}} photo');
    expect(resolvePlurals('{{count}} photo(s)', { count: 0 }, false)).toBe('{{count}} photos');
    expect(resolvePlurals('boîte(s)', { count: 1.5 }, true)).toBe('boîte');
  });

  it('goes by the number just before the word', () => {
    expect(resolvePlurals('{{busy}} fauteuil(s) occupé(s), {{wait}} patient(s)', { busy: 1, wait: 4 }, true)).toBe('{{busy}} fauteuil occupé, {{wait}} patients');
  });

  it('leaves a text with no number as it is', () => {
    expect(resolvePlurals('Dent(s)', undefined, true)).toBe('Dent(s)');
    expect(resolvePlurals('Dent(s) de {{name}}', { name: 'Sara' }, true)).toBe('Dent(s) de {{name}}');
    expect(resolvePlurals("L'assuré(e)", { count: 3 }, true)).toBe("L'assuré(e)");
  });
});
