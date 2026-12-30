/**
 * Inventory, procurement, treatment and reporting types.
 *
 * Every wire type here is re-exported from `core/api/contract`, which derives
 * them from the OpenAPI document the backend publishes. This file previously
 * hand-declared all of them — 449 lines mirroring the backend `stock` module —
 * and had drifted from the server in ways that were invisible to the compiler
 * and visible to users:
 *
 * - `MovementType` declared `PURCHASE_RECEIPT`, `VENDOR_INVOICE_ADJUSTMENT`,
 *   `TREATMENT_CONSUMPTION` and `INVENTORY_COUNT_ADJUSTMENT`. The server has
 *   none of them (`IN`, `OUT`, `ADJUSTMENT`, `RETURN`, `WRITE_OFF`), and
 *   `MOVEMENT_TYPES` below offered all four in the stock-movements filter, so
 *   four of the ten filter options could never match a row.
 * - `SourceType` declared `VENDOR_INVOICE`, which does not exist, and omitted
 *   `PATIENT_TREATMENT`, which does.
 * - `POStatus` declared `CONFIRMED`, `INVOICED` and `CLOSED`, none of which the
 *   server can return.
 * - `DNStatus` declared `CANCELLED`, which does not exist, and omitted
 *   `PARTIAL` and `DISPUTED`, which do — so a disputed delivery note fell
 *   through every status branch in the UI.
 *
 * The unions are now derived from the generated schema, so the filter lists at
 * the bottom of this file are built from the real values and cannot drift from
 * them again.
 */

export type {
  // Inventory
  StockItem,
  StockItemRequest,
  Supplier,
  SupplierRequest,
  StockCategory,
  StockMovement,
  MovementType,
  SourceType,
  CountSession,
  CountSessionLine,
  CountSessionStatus,
  // Procurement
  PurchaseOrder,
  PurchaseOrderLine,
  PurchaseOrderRequest,
  POStatus,
  DeliveryNote,
  DeliveryNoteLine,
  DeliveryNoteRequest,
  DNStatus,
  VendorInvoice,
  VendorInvoiceLine,
  VendorInvoiceStatus,
  // Treatment
  Treatment,
  TreatmentCategory,
  TreatmentRequest,
  TreatmentSurfacePrice,
  TreatmentPrice,
  TreatmentConsumable,
  TreatmentInvoice,
  TreatmentInvoiceConsumable,
  TreatmentInvoiceStatus,
  InvoiceDiscount,
  InvoiceDiscountRequest,
  DiscountType,
  DiscountTarget,
  SalesOrder,
  SalesOrderLine,
  SalesOrderRequest,
  SOStatus,
  // Reporting
  TreatmentProfitability,
  InventoryKPI,
  TopConsumedItem,
} from '../api/contract';

import type { StockCategory, MovementType, SourceType, StockItem as StockItemWire, StockMovement } from '../api/contract';

/**
 * Units of measure.
 *
 * Derived from the schema, not guessed. `StockItemResponse.unit` is still free text —
 * it is the wording a clinic reads ("box of 100 pairs") — but `unitOfMeasure` is a real
 * server-side enum now, so this is the contract rather than an assumption about it.
 */
export type UnitOfMeasure = NonNullable<StockItemWire['unitOfMeasure']>;

// ── Query parameters ───────────────────────────────────────────────────
//
// Not part of the OpenAPI component schemas (springdoc emits query params on
// the operation, not as a named type), so these stay hand-written.

/**
 * Query params for GET /stock/items.
 * All fields are optional — omitted fields fall back to server defaults.
 */
export interface StockItemQuery {
  /** Free-text search on item name or SKU. */
  search?: string;
  /** StockCategory value to filter by, or 'ALL' for no filter. */
  category?: StockCategory | 'ALL';
  /** Column to sort by. Backend-allowed values: name, sku, category,
   *  currentStock, minimumStock, purchasePrice, pricePerUse, createdAt. */
  sortBy?: string;
  /** Sort direction. */
  sortDir?: 'ASC' | 'DESC';
}

/**
 * Query params for GET /stock/movements.
 * All fields are optional — omitted fields fall back to server defaults.
 */
export interface StockMovementQuery {
  /** Free-text search on item name, SKU or source reference. */
  search?: string;
  /** MovementType value to filter by, or 'ALL' for no filter. */
  movementType?: MovementType | 'ALL';
  /** Column to sort by. Backend-allowed values: createdAt, movementType,
   *  quantity, quantityBefore, quantityAfter, sourceType, sourceReference. */
  sortBy?: string;
  /** Sort direction. */
  sortDir?: 'ASC' | 'DESC';
}

// ── Select options ─────────────────────────────────────────────────────
//
// Built from the contract unions rather than restated, so a value the server
// stops returning (or starts returning) cannot silently linger in — or go
// missing from — a filter dropdown.

/** Translation keys, so a category reads in the person's language (UI V2 audit M5). */
const CATEGORY_LABELS: Record<StockCategory, string> = {
  ANESTHESIA: 'STOCK.CATEGORIES.ANESTHESIA',
  CONSUMABLES: 'STOCK.CATEGORIES.CONSUMABLES',
  ORTHODONTIC_PARTS: 'STOCK.CATEGORIES.ORTHODONTIC_PARTS',
  HYGIENE: 'STOCK.CATEGORIES.HYGIENE',
  INSTRUMENTS: 'STOCK.CATEGORIES.INSTRUMENTS',
  MEDICATION: 'STOCK.CATEGORIES.MEDICATION',
};

const MOVEMENT_TYPE_LABELS: Record<MovementType, string> = {
  IN: 'STOCK.MOVEMENT_TYPES.IN',
  OUT: 'STOCK.MOVEMENT_TYPES.OUT',
  ADJUSTMENT: 'STOCK.MOVEMENT_TYPES.ADJUSTMENT',
  RETURN: 'STOCK.MOVEMENT_TYPES.RETURN',
  WRITE_OFF: 'STOCK.MOVEMENT_TYPES.WRITE_OFF',
};

/** All backend StockCategory values as an ordered array for use in selects. `label` is a translation key. */
export const STOCK_CATEGORIES: { value: string; label: string }[] = [
  { value: 'ALL', label: 'STOCK.ALL_CATEGORIES' },
  ...(Object.entries(CATEGORY_LABELS) as [StockCategory, string][])
    .map(([value, label]) => ({ value, label })),
];

/** All backend MovementType values for use in selects. `label` is a translation key. */
export const MOVEMENT_TYPES: { value: string; label: string }[] = [
  { value: 'ALL', label: 'STOCK.ALL_TYPES' },
  ...(Object.entries(MOVEMENT_TYPE_LABELS) as [MovementType, string][])
    .map(([value, label]) => ({ value, label })),
];

/** What caused a movement, as a translation key. */
export const SOURCE_TYPE_LABELS: Record<SourceType, string> = {
  DELIVERY_NOTE: 'STOCK.SOURCE_TYPES.DELIVERY_NOTE',
  TREATMENT_INVOICE: 'STOCK.SOURCE_TYPES.TREATMENT_INVOICE',
  SALES_ORDER: 'STOCK.SOURCE_TYPES.SALES_ORDER',
  MANUAL_ADJUSTMENT: 'STOCK.SOURCE_TYPES.MANUAL_ADJUSTMENT',
  PATIENT_TREATMENT: 'STOCK.SOURCE_TYPES.PATIENT_TREATMENT',
  INVENTORY_COUNT: 'STOCK.SOURCE_TYPES.INVENTORY_COUNT',
};

const UNIT_LABELS: Record<UnitOfMeasure, string> = {
  PIECE: 'STOCK.UNIT_NAMES.PIECE',
  PAIR: 'STOCK.UNIT_NAMES.PAIR',
  BOX: 'STOCK.UNIT_NAMES.BOX',
  PACK: 'STOCK.UNIT_NAMES.PACK',
  CARTRIDGE: 'STOCK.UNIT_NAMES.CARTRIDGE',
  GRAM: 'STOCK.UNIT_NAMES.GRAM',
  MILLIGRAM: 'STOCK.UNIT_NAMES.MILLIGRAM',
  MILLILITRE: 'STOCK.UNIT_NAMES.MILLILITRE',
  LITRE: 'STOCK.UNIT_NAMES.LITRE',
  MILLIMETRE: 'STOCK.UNIT_NAMES.MILLIMETRE',
  CENTIMETRE: 'STOCK.UNIT_NAMES.CENTIMETRE',
  METRE: 'STOCK.UNIT_NAMES.METRE',
  USE: 'STOCK.UNIT_NAMES.USE',
};

/**
 * The short form beside a quantity, as a translation key. Only the counted units: the server's
 * symbol for a measured one (g, ml, mm) reads the same in every language, "pair" and "box" do not.
 */
export const UNIT_SYMBOL_LABELS: Partial<Record<UnitOfMeasure, string>> = {
  PIECE: 'STOCK.UNIT_SYMBOLS.PIECE',
  PAIR: 'STOCK.UNIT_SYMBOLS.PAIR',
  BOX: 'STOCK.UNIT_SYMBOLS.BOX',
  PACK: 'STOCK.UNIT_SYMBOLS.PACK',
  CARTRIDGE: 'STOCK.UNIT_SYMBOLS.CARTRIDGE',
  USE: 'STOCK.UNIT_SYMBOLS.USE',
};

/** The units the server understands, for use in selects. `label` is a translation key. */
export const UNIT_OPTIONS = (Object.entries(UNIT_LABELS) as [UnitOfMeasure, string][])
  .map(([value, label]) => ({ value, label }));

/**
 * A unit code as it is written beside a quantity: a translation key for a counted unit, the
 * symbol itself for a measured one, and the code as it came when it is not known.
 */
export function unitSymbolKey(unit: string | null | undefined): string {
  if (!unit) return '';
  return UNIT_SYMBOL_LABELS[unit as UnitOfMeasure] ?? MEASURED_SYMBOLS[unit] ?? unit;
}

const MEASURED_SYMBOLS: Record<string, string> = {
  GRAM: 'g', MILLIGRAM: 'mg', MILLILITRE: 'ml', LITRE: 'L', MILLIMETRE: 'mm', CENTIMETRE: 'cm', METRE: 'm',
};

/**
 * The sentences the server writes on the movements it records by itself. They are stored in
 * English on every movement ever made, so they are put in the person's language where they are
 * shown, not where they are written. Anything else was typed by someone and is left alone.
 */
const MOVEMENT_NOTES: readonly (readonly [RegExp, string])[] = [
  [/^Opening stock recorded at item creation$/, 'OPENING'],
  [/^Physical count adjustment$/, 'COUNT'],
  [/^Received from Delivery Note (?<ref>.+)$/s, 'DELIVERY'],
  [/^Patient direct purchase: (?<ref>.+)$/s, 'SALE'],
  [/^Restored due to Sales Order cancellation: (?<ref>.+)$/s, 'SALE_CANCELLED'],
  [/^Deducted for treatment session \((?<ref>.+)\)$/s, 'SESSION'],
  [/^Stock restored due to Treatment Invoice cancellation: (?<ref>.+)$/s, 'SESSION_CANCELLED'],
  [/^Deducted for Patient Treatment \((?<ref>.+)\)$/s, 'TREATMENT'],
  [/^Restored due to Patient Treatment status change from COMPLETED$/, 'TREATMENT_REOPENED'],
  [/^Additional quantity deducted after correcting a completed treatment \((?<ref>.+)\)$/s, 'CORRECTED_MORE'],
  [/^Quantity restored after correcting a completed treatment \((?<ref>.+)\)$/s, 'CORRECTED_LESS'],
];

export const MOVEMENT_NOTE_KEYS: readonly string[] = MOVEMENT_NOTES.map(([, key]) => `STOCK.MOVEMENT_NOTES.${key}`);

/** The translation of a note the server wrote, or null for one a person typed. */
export function movementNote(note: string | null | undefined): { key: string; params: { ref: string } } | null {
  for (const [pattern, key] of MOVEMENT_NOTES) {
    const match = pattern.exec(note?.trim() ?? '');
    if (match) return { key: `STOCK.MOVEMENT_NOTES.${key}`, params: { ref: match.groups?.['ref'] ?? '' } };
  }
  return null;
}

/**
 * What a movement did to the shelf: positive when stock came in, negative when it left.
 * The server stores an ADJUSTMENT with its sign and every other type without one.
 */
export function stockDelta(movement: Pick<StockMovement, 'movementType' | 'quantity'>): number {
  const quantity = movement.quantity ?? 0;
  return movement.movementType === 'OUT' || movement.movementType === 'WRITE_OFF' ? -quantity : quantity;
}
