import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { proposalLines } from './proposal-lines';

const fr = JSON.parse(readFileSync(join(process.cwd(), 'public', 'i18n', 'fr.json'), 'utf-8')) as Record<string, unknown>;
const t = (key: string, params: Record<string, unknown> = {}): string | null => {
  const found = key.split('.').reduce<unknown>((n, k) => (n as Record<string, unknown> | undefined)?.[k], fr);
  return typeof found === 'string' ? found.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(params[k])) : null;
};
const ID = '11111111-2222-4333-8444-555555555555';
const lines = (args: Record<string, unknown>, names = {}) =>
  Object.fromEntries(proposalLines(args, names, 'fr', t).map(l => [l.label, l.value.replace(/[\u00a0\u202f]/g, ' ')]));

describe('what the person reads before confirming', () => {
  it('names people, dates, amounts and choices as the clinic does', () => {
    const shown = lines({ patientId: ID, dateTime: '2026-12-30T09:30:00+01:00', amount: 1250.5, method: 'CASH', autoAllocate: true, notes: '' }, { [ID]: 'Salma Bennani' });
    expect(shown['Patient']).toBe('Salma Bennani');
    expect(shown['Date et heure']).toContain('30 déc. 2026');
    expect(shown['Montant']).toBe('1 250,50 MAD');
    expect(shown['Mode de paiement']).toBe('Espèces');
    expect(shown['Solder les plus anciennes']).toBe('Oui');
    expect(shown['Notes']).toBeUndefined();
  });

  it('says where an id comes from when it has no name yet, rather than hiding it', () => {
    expect(lines({ patientId: '$1.id' })['Patient']).toBe("créé à l'étape 1");
    expect(lines({ patientId: ID })['Patient']).toBe('réf. 11111111');
  });

  it('writes each quote line on its own', () => {
    expect(lines({ lines: [{ label: 'Détartrage', quantity: 1, unitPrice: 300, discountPct: 10, sortOrder: 0 }, { label: 'Couronne', quantity: 2, unitPrice: 2500, discountPct: 0 }] })['Lignes'])
      .toBe('1 × Détartrage · 300,00 MAD · Remise 10 %\n2 × Couronne · 2 500,00 MAD');
  });

  it('shows a field it has no word for', () => {
    expect(lines({ somethingNew: 'x' })).toEqual({ 'something new': 'x' });
  });
});
