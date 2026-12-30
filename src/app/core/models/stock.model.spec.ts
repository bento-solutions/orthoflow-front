import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MOVEMENT_TYPES, SOURCE_TYPE_LABELS, STOCK_CATEGORIES, UNIT_OPTIONS, UNIT_SYMBOL_LABELS, MOVEMENT_NOTE_KEYS, movementNote, stockDelta, unitSymbolKey } from './stock.model';

describe('stockDelta', () => {
  it('counts what comes in as positive and what leaves as negative', () => {
    expect(stockDelta({ movementType: 'IN', quantity: 5 })).toBe(5);
    expect(stockDelta({ movementType: 'RETURN', quantity: 5 })).toBe(5);
    expect(stockDelta({ movementType: 'OUT', quantity: 5 })).toBe(-5);
    expect(stockDelta({ movementType: 'WRITE_OFF', quantity: 5 })).toBe(-5);
  });

  it('keeps the sign the server gives a correction', () => {
    expect(stockDelta({ movementType: 'ADJUSTMENT', quantity: -3 })).toBe(-3);
    expect(stockDelta({ movementType: 'ADJUSTMENT', quantity: 10 })).toBe(10);
  });
});

describe('unitSymbolKey', () => {
  it('never lets a unit code through: a word to translate, or a symbol', () => {
    expect(unitSymbolKey('PIECE')).toBe('STOCK.UNIT_SYMBOLS.PIECE');
    expect(unitSymbolKey('MILLILITRE')).toBe('ml');
    expect(UNIT_OPTIONS.map(o => unitSymbolKey(o.value)).filter(symbol => /^[A-Z]{2,}$/.test(symbol))).toEqual([]);
    expect(unitSymbolKey(undefined)).toBe('');
  });
});

describe('movementNote', () => {
  it('recognises every sentence the server writes, with what it refers to', () => {
    expect([
      'Opening stock recorded at item creation', 'Physical count adjustment', 'Received from Delivery Note BL-7', 'Patient direct purchase: SO-1',
      'Restored due to Sales Order cancellation: SO-1', 'Deducted for treatment session (Pose (haut))', 'Stock restored due to Treatment Invoice cancellation: TI-2',
      'Deducted for Patient Treatment (Bagues)', 'Restored due to Patient Treatment status change from COMPLETED',
      'Additional quantity deducted after correcting a completed treatment (Bagues)', 'Quantity restored after correcting a completed treatment (Bagues)',
    ].map(note => movementNote(note)).map(found => [found?.key.split('.').pop(), found?.params.ref])).toEqual([
      ['OPENING', ''], ['COUNT', ''], ['DELIVERY', 'BL-7'], ['SALE', 'SO-1'], ['SALE_CANCELLED', 'SO-1'], ['SESSION', 'Pose (haut)'], ['SESSION_CANCELLED', 'TI-2'],
      ['TREATMENT', 'Bagues'], ['TREATMENT_REOPENED', ''], ['CORRECTED_MORE', 'Bagues'], ['CORRECTED_LESS', 'Bagues'],
    ]);
  });

  it('leaves a note someone typed alone', () => {
    expect(movementNote('Boîte abîmée')).toBeNull();
    expect(movementNote(undefined)).toBeNull();
  });
});

describe('stock labels', () => {
  it('are translation keys that exist, never the wording itself', () => {
    const fr = JSON.parse(readFileSync(join(process.cwd(), 'public', 'i18n', 'fr.json'), 'utf-8'));
    const keys = [...STOCK_CATEGORIES, ...MOVEMENT_TYPES, ...UNIT_OPTIONS].map(o => o.label).concat(Object.values(SOURCE_TYPE_LABELS), Object.values(UNIT_SYMBOL_LABELS), MOVEMENT_NOTE_KEYS);
    const missing = keys.filter(key => typeof key.split('.').reduce((node, part) => node?.[part], fr) !== 'string');
    expect(missing).toEqual([]);
  });
});
