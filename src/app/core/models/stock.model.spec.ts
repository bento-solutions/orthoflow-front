import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MOVEMENT_TYPES, SOURCE_TYPE_LABELS, STOCK_CATEGORIES, UNIT_OPTIONS, UNIT_SYMBOL_LABELS, stockDelta } from './stock.model';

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

describe('stock labels', () => {
  it('are translation keys that exist, never the wording itself', () => {
    const fr = JSON.parse(readFileSync(join(process.cwd(), 'public', 'i18n', 'fr.json'), 'utf-8'));
    const keys = [...STOCK_CATEGORIES, ...MOVEMENT_TYPES, ...UNIT_OPTIONS].map(o => o.label).concat(Object.values(SOURCE_TYPE_LABELS), Object.values(UNIT_SYMBOL_LABELS));
    const missing = keys.filter(key => typeof key.split('.').reduce((node, part) => node?.[part], fr) !== 'string');
    expect(missing).toEqual([]);
  });
});
