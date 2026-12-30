import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialogService } from '../../../../core/services/confirm-dialog.service';
import { NgapAct, NgapService } from '../../../../core/services/ngap.service';
import { StockService } from '../../../../core/services/stock.service';
import { ToastService } from '../../../../core/services/toast.service';
import { TreatmentsListComponent, isWholeMouth } from './treatments-list.component';

/**
 * A treatment's insurer code is an act of the NGAP: the form finds it by code or label, takes the
 * nomenclature's coefficient, shows the cotation the care form will print ("D 90"), and saves
 * "blank" as "not set".
 */
describe('TreatmentsListComponent — NGAP act', () => {
  const act = (code: string, coefficient: number | null, label: string, priorAgreement = false): NgapAct => ({
    code, keyLetter: 'D', coefficient, anesthesiaCoefficient: null, label, chapter: 'ch', section: null, notes: null, priorAgreement, assimilatedTo: null,
  });
  const acts = [
    act('D629', 90, 'Traitement des dysmorphoses, par période de six mois', true),
    act('D708', 12, 'Détartrage complet sus- et sous-gingival, par séance (deux séances au maximum)'),
  ];
  const bracket = { id: 't-1', code: 'ORTHO-01', name: 'Bague', basePrice: 1500, active: true, consumables: [], actCode: 'D629', actCoefficient: 90 };
  const plain = { id: 't-2', code: 'CONS', name: 'Consultation', basePrice: 200, active: true, consumables: [] };
  let update: ReturnType<typeof vi.fn>;

  const settle = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const open = async () => {
    const fixture = TestBed.createComponent(TreatmentsListComponent);
    await settle(fixture);
    return fixture;
  };

  beforeEach(() => {
    update = vi.fn(() => of({}));
    TestBed.configureTestingModule({
      imports: [TreatmentsListComponent, TranslateModule.forRoot()],
      providers: [
        { provide: StockService, useValue: { getTreatments: () => of([bracket, plain]), getStockItems: () => of([]), getTreatmentCategories: () => of([]), updateTreatment: update, createTreatment: vi.fn(() => of({})) } },
        { provide: NgapService, useValue: { acts: () => of(acts) } },
        { provide: ConfirmDialogService, useValue: {} },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    });
  });

  it('shows the loader, not an empty catalogue, until the server answers', async () => {
    const reply = new Subject<never[]>();
    vi.spyOn(TestBed.inject(StockService), 'getTreatments').mockReturnValue(reply as never);
    const fixture = await open();
    const table = (fixture.nativeElement as HTMLElement).querySelector('tbody')!;
    expect(table.querySelector('app-loader')).not.toBeNull();
    expect(table.textContent).not.toContain('TREATMENTS.NO_TREATMENTS_CONFIGURED');

    reply.next([]);
    reply.complete();
    await settle(fixture);
    expect(table.querySelector('app-loader')).toBeNull();
    expect(table.textContent).toContain('TREATMENTS.NO_TREATMENTS_CONFIGURED');
  });

  it('shows the act and its cotation on the catalogue row, and nothing for a treatment without one', async () => {
    const fixture = await open();
    // The catalogue is a table since the steel design: one row per treatment, the act in its own column.
    const rows = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')).map(r => r.textContent ?? '');
    expect(rows.find(c => c.includes('Bague'))).toContain('D629');
    expect(rows.find(c => c.includes('Bague'))).toContain('D 90');
    expect(rows.find(c => c.includes('Consultation'))).not.toContain('D629');
    expect(rows.find(c => c.includes('Consultation'))).toContain('—');
  });

  it('shows the chosen act, its coefficient and that it needs prior agreement', async () => {
    const fixture = await open();
    fixture.componentInstance.openEditModal(bracket as never);
    await settle(fixture);

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('#act-code')).toBeNull();
    expect(root.textContent).toContain('Traitement des dysmorphoses');
    expect(root.textContent).toContain('TREATMENTS.NGAP_PRIOR_AGREEMENT');
    expect((root.querySelector('#act-coefficient') as HTMLInputElement).value).toBe('90');
  });

  it('finds an act by its label without accents and takes its coefficient', async () => {
    const fixture = await open();
    const component = fixture.componentInstance;
    component.openEditModal(plain as never);
    component.ngapQuery.set('detartrage');
    await settle(fixture);

    expect(component.ngapMatches().map(a => a.code)).toEqual(['D708']);
    component.pickAct(component.ngapMatches()[0]);
    await settle(fixture);

    expect(component.form.actCode).toBe('D708');
    expect(component.form.actCoefficient).toBe(12);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('D 12');
  });

  it('saves a cleared act as not set', async () => {
    const fixture = await open();
    const component = fixture.componentInstance;
    component.openEditModal(bracket as never);
    component.clearAct();
    component.saveTreatment();
    expect(update.mock.calls[0][1]).toMatchObject({ actCode: undefined, actCoefficient: undefined });
  });

  it('saves the tariff by number of faces, leaving empty boxes out, and reloads it on edit', async () => {
    const fixture = await open();
    const component = fixture.componentInstance;
    component.openEditModal({ ...plain, surfacePrices: [{ surfaceCount: 2, price: 400 }] } as never);
    expect(component.faceTariff[2]).toBe(400);

    component.faceTariff[1] = 250;
    component.saveTreatment();
    expect(update.mock.calls[0][1].surfacePrices).toEqual([
      { surfaceCount: 1, price: 250 },
      { surfaceCount: 2, price: 400 },
    ]);

    // Emptying every box clears the tariff on the server (an empty list, not "unchanged").
    component.openEditModal({ ...plain, surfacePrices: [{ surfaceCount: 1, price: 250 }] } as never);
    component.faceTariff[1] = null;
    component.saveTreatment();
    expect(update.mock.calls[1][1].surfacePrices).toEqual([]);
  });
});

/**
 * The catalogue's tabs are the clinic's own treatment types. Whether a treatment covers the whole
 * mouth (General) or chosen teeth (Specific) is a property of the treatment, shown in its own column.
 */
describe('TreatmentsListComponent — treatment types', () => {
  const filling = { id: 't-1', code: 'COMP', name: 'Composite filling', basePrice: 400, active: true, consumables: [], category: 'Restorative', type: 'SPECIFIC' };
  const scaling = { id: 't-2', code: 'DET', name: 'Détartrage', basePrice: 300, active: true, consumables: [], category: 'preventive', type: 'GENERAL' };
  const loose = { id: 't-3', code: 'CONS', name: 'Consultation', basePrice: 200, active: true, consumables: [] };
  const types = [{ id: 'c-1', name: 'Restorative', sortOrder: 1, treatments: 1 }, { id: 'c-2', name: 'Preventive', sortOrder: 2, treatments: 1 }];
  let create: ReturnType<typeof vi.fn>;
  let createType: ReturnType<typeof vi.fn>;

  const open = async () => {
    const fixture = TestBed.createComponent(TreatmentsListComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  };

  beforeEach(() => {
    create = vi.fn(() => of({}));
    createType = vi.fn((name: string) => of({ id: 'c-3', name, sortOrder: 3, treatments: 0 }));
    TestBed.configureTestingModule({
      imports: [TreatmentsListComponent, TranslateModule.forRoot()],
      providers: [
        { provide: StockService, useValue: {
          getTreatments: () => of([filling, scaling, loose]), getStockItems: () => of([]), getTreatmentCategories: () => of(types),
          createTreatment: create, updateTreatment: vi.fn(() => of({})), createTreatmentCategory: createType,
        } },
        { provide: NgapService, useValue: { acts: () => of([]) } },
        { provide: ConfirmDialogService, useValue: {} },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    });
  });

  it('makes a tab of each type, matched without case, and one for the treatments without a type', async () => {
    const fixture = await open();
    const component = fixture.componentInstance;
    expect(component.categoryTabs().map(t => [t.label, t.count])).toEqual([
      ['TREATMENTS.CAT.ALL', 3], ['Restorative', 1], ['Preventive', 1], ['TREATMENTS.CAT.NO_TYPE', 1],
    ]);
    component.category.set('preventive');
    expect(component.shown().map(r => r.t.name)).toEqual(['Détartrage']);
    component.category.set('__none__');
    expect(component.shown().map(r => r.t.name)).toEqual(['Consultation']);
  });

  it('shows General or Specific as a column of its own, not as a tab', async () => {
    const fixture = await open();
    const rows = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')).map(r => r.textContent ?? '');
    expect(rows.find(r => r.includes('Détartrage'))).toContain('TREATMENTS.TYPE_GENERAL');
    expect(rows.find(r => r.includes('Composite'))).toContain('TREATMENTS.TYPE_SPECIFIC');
    expect(fixture.componentInstance.categoryTabs().map(t => t.value)).not.toContain('GENERAL');
  });

  it('opens a new treatment on the open tab, and saves a type typed in the dialog', async () => {
    const fixture = await open();
    const component = fixture.componentInstance;
    component.category.set('restorative');
    component.openAddModal();
    expect(component.formCategory).toBe('Restorative');

    component.formCategory = component.NEW_TYPE;
    component.formNewCategory = '  Endodontics ';
    Object.assign(component.form, { code: 'RC', name: 'Root canal', basePrice: 900 });
    component.saveTreatment();
    expect(create.mock.calls[0][0]).toMatchObject({ category: 'Endodontics', type: 'SPECIFIC' });
  });

  it('makes scaling General by default, until the person picks otherwise', async () => {
    const fixture = await open();
    const component = fixture.componentInstance;
    component.openAddModal();
    component.form.name = 'Détartrage complet';
    component.suggestScope();
    expect(component.form.type).toBe('GENERAL');

    component.scopeTouched = true;
    component.form.type = 'SPECIFIC';
    component.form.name = 'Détartrage';
    component.suggestScope();
    expect(component.form.type).toBe('SPECIFIC');
  });

  it('adds a type from the types dialog', async () => {
    const fixture = await open();
    const component = fixture.componentInstance;
    component.openTypes();
    component.newTypeName = ' Surgery ';
    component.addType();
    expect(createType).toHaveBeenCalledWith('Surgery');
  });

  it('knows the whole-mouth treatments by name, with or without accents', () => {
    expect(isWholeMouth('Détartrage')).toBe(true);
    expect(isWholeMouth('DETARTRAGE sus-gingival')).toBe(true);
    expect(isWholeMouth('Scaling and polishing')).toBe(true);
    expect(isWholeMouth('Blanchiment')).toBe(true);
    expect(isWholeMouth('Composite filling')).toBe(false);
    expect(isWholeMouth(null)).toBe(false);
  });
});
