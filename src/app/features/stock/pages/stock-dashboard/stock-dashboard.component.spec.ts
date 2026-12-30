import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { NEVER, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StockItem, StockMovement } from '../../../../core/models/stock.model';
import { ConfirmDialogService } from '../../../../core/services/confirm-dialog.service';
import { PracticeProfileService } from '../../../../core/services/practice-profile.service';
import { StockService } from '../../../../core/services/stock.service';
import { screenMocks } from '../../../../testing/screen-mocks';
import { StockDashboardComponent } from './stock-dashboard.component';

const item = (over: Partial<StockItem> = {}): StockItem => ({
  id: 'i1', sku: 'GAN-001', name: 'Gants', category: 'HYGIENE', unit: 'Box', unitLabel: 'Box', unitOfMeasure: 'BOX', unitSymbol: 'box', usesPerUnit: 1, usesOnCurrentUnit: 0,
  currentStock: 12, minimumStock: 5, purchasePrice: 60, unitSize: 1, packCount: 0, packRemainder: 0, pricePerUse: 60, ...over,
});
const movement = (over: Partial<StockMovement>): StockMovement => ({
  id: 'm', stockItem: item(), movementType: 'OUT', quantity: 1, quantityBefore: 12, quantityAfter: 11, sourceType: 'TREATMENT_INVOICE', sourceReference: 'TI-7', createdAt: new Date().toISOString(), ...over,
});

/** Shown with the real French file: the defects these guard against were words a person reads. */
describe('StockDashboardComponent, in French', () => {
  const movements = [
    movement({ id: 'm1', quantity: 2, createdAt: new Date(Date.now() - 60_000).toISOString() }),
    movement({ id: 'm2', movementType: 'ADJUSTMENT', quantity: -3, sourceType: 'MANUAL_ADJUSTMENT', sourceReference: 'MANUAL', notes: 'Boîte abîmée' }),
    movement({ id: 'm3', movementType: 'ADJUSTMENT', quantity: 10, sourceType: 'INVENTORY_COUNT', sourceReference: 'INV-1' }),
    movement({ id: 'm4', movementType: 'IN', quantity: 20, sourceType: 'MANUAL_ADJUSTMENT', sourceReference: 'OPENING_STOCK', notes: 'Opening stock recorded at item creation' }),
  ];

  const createStockItem = vi.fn(() => of(item()));
  const updateStockItem = vi.fn(() => of(item()));

  const mount = async (stock: object = {}) => {
    const mocks = screenMocks();
    TestBed.configureTestingModule({
      imports: [StockDashboardComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: StockService, useValue: { getStockItems: () => of([item()]), getAllMovements: () => of(movements), getSuppliers: () => of([]), getCountSessions: () => of([]), createStockItem, updateStockItem, ...stock } },
        { provide: ConfirmDialogService, useValue: { confirm: vi.fn() } },
        { provide: PracticeProfileService, useValue: { currency: signal('MAD') } },
        ...mocks.providers,
      ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('fr', JSON.parse(readFileSync(join(process.cwd(), 'public', 'i18n', 'fr.json'), 'utf-8')));
    translate.use('fr');
    const fixture = TestBed.createComponent(StockDashboardComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  };

  beforeEach(() => {
    document.body.innerHTML = '';
    createStockItem.mockClear();
    updateStockItem.mockClear();
  });

  it('shows the loader on each tab while its list is on its way, never "nothing here"', async () => {
    const waiting = () => NEVER;
    const fixture = await mount({ getStockItems: waiting, getAllMovements: waiting, getSuppliers: waiting, getCountSessions: waiting });
    for (const tab of ['catalog', 'movements', 'suppliers', 'reconciliation'] as const) {
      fixture.componentInstance.activeTab.set(tab);
      fixture.detectChanges();
      expect(document.querySelector('app-folder-tabs app-loader'), tab).not.toBeNull();
      expect(document.body.textContent, tab).not.toMatch(/Aucun/);
    }
  });

  it('names every movement and its origin, and gives each quantity one sign', async () => {
    const fixture = await mount();
    fixture.componentInstance.activeTab.set('movements');
    fixture.detectChanges();
    const cells = [...document.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent!.replace(/\s+/g, ' ').trim()));
    expect(cells.map(row => row[2])).toEqual(['Sortie — consommation', 'Ajustement', 'Ajustement', 'Entrée — réception']);
    expect(cells.map(row => row[3])).toEqual(['−2', '−3', '+10', '+20']);
    expect(cells.map(row => row[6])).toEqual(['ActeTI-7', 'Correction manuelle', 'Inventaire physiqueINV-1', 'Correction manuelleStock initial']);
    expect(cells.map(row => row[7])).toEqual(['-', 'Boîte abîmée', '-', "Stock initial saisi à la création de l'article"]);
    expect(document.body.textContent).not.toMatch(/TREATMENT_INVOICE|MANUAL|ADJUSTMENT|INVENTORY_COUNT|OPENING_STOCK/);
  });

  it('logs only what left the shelf, with its unit in French', async () => {
    await mount();
    const log = [...document.querySelectorAll('.log-line')].map(li => li.textContent!.replace(/\s+/g, ' ').trim());
    expect(log).toHaveLength(2);
    expect(log[0]).toMatch(/Correction manuelle ?−3 boîte\(s\)$/);
    expect(log[1]).toMatch(/Acte TI-7 ?−2 boîte\(s\)$/);
    expect(document.body.textContent).not.toMatch(/\bbox\b/);
  });

  it('offers the units in French and keeps the French wording with the item', async () => {
    const fixture = await mount();
    fixture.componentInstance.openAddModal();
    fixture.detectChanges();
    await fixture.whenStable();
    const select = document.querySelector('#stock-dashboard-itemForm-unitOfMeasure') as HTMLSelectElement;
    expect([...select.options].map(o => o.textContent)).toEqual(expect.arrayContaining(['Unité(s)', 'Paire', 'Boîte', 'Millilitre (ml)']));
    select.value = 'PAIR';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(fixture.componentInstance.itemForm).toMatchObject({ unitOfMeasure: 'PAIR', unit: 'Paire' });
  });

  it('saves the unit and the uses per unit with a new item', async () => {
    const fixture = await mount();
    const screen = fixture.componentInstance;
    screen.openAddModal();
    Object.assign(screen.itemForm, { name: 'Disque à polir', sku: 'POL-1', purchasePrice: 40, unitOfMeasure: 'BOX', usesPerUnit: 5 });
    screen.saveItem();
    expect(createStockItem).toHaveBeenCalledWith(expect.objectContaining({ unitOfMeasure: 'BOX', usesPerUnit: 5 }));
  });

  it('saves them when an item is edited', async () => {
    const fixture = await mount();
    const screen = fixture.componentInstance;
    screen.openEditModal(item());
    Object.assign(screen.itemForm, { unitOfMeasure: 'CARTRIDGE', usesPerUnit: 3 });
    screen.saveItem();
    expect(updateStockItem).toHaveBeenCalledWith('i1', expect.objectContaining({ unitOfMeasure: 'CARTRIDGE', usesPerUnit: 3 }));
  });
});
