import { IconComponent } from '../../../../shared/ui/icon.component';
import { PageHeaderComponent } from '../../../../shared/ui/page-header.component';
import { Component, signal, computed, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { StockService } from '../../../../core/services/stock.service';
import { Treatment, TreatmentConsumable, StockItem } from '../../../../core/models/stock.model';
import { ConfirmDialogService } from '../../../../core/services/confirm-dialog.service';
import { ToastService } from '../../../../core/services/toast.service';
import { NgapAct, NgapService, cotation, plainText } from '../../../../core/services/ngap.service';
import { DialogDirective } from '../../../../shared/ui/dialog.directive';
import { MoneyPipe } from '../../../../shared/pipes/money.pipe';

@Component({
  selector: 'app-treatments-list',
  standalone: true,
  imports: [IconComponent, PageHeaderComponent, MoneyPipe, DialogDirective, CommonModule, FormsModule, TranslateModule],
  template: `
    <div class="space-y-6">
      <!-- The page frame: its title, and the main action top right like every list page (P2-5). -->
      <app-page-header>
        <button page-actions type="button" class="btn btn-primary" (click)="openAddModal()">
          <app-icon name="plus" [size]="16" /> {{ "TREATMENTS.ADD_NEW_TREATMENT" | translate }}
        </button>
      </app-page-header>

      <!-- Treatments Grid / Catalog -->
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        @for (t of treatments(); track t.id) {
          <div class="card p-6 flex flex-col justify-between space-y-4">
            
            <div class="space-y-2">
              <div class="flex items-center justify-between">
                <div class="flex items-center gap-2">
                  <span class="px-2.5 py-0.5 bg-petrol-900/5 text-ink-900 font-mono text-xs font-bold rounded-lg border border-petrol-900/10 uppercase">{{ t.code }}</span>
                  @if (t.type === 'GENERAL') {
                    <span class="px-2 py-0.5 bg-petrol-100 text-petrol-700 text-xs font-semibold rounded-md border border-petrol-200">
                      {{ "TREATMENTS.TYPE_GENERAL" | translate }}
                    </span>
                  } @else {
                    <span class="px-2 py-0.5 bg-ink-100 text-ink-600 text-xs font-semibold rounded-md border border-ink-200">
                      {{ "TREATMENTS.TYPE_SPECIFIC" | translate }}
                    </span>
                  }
                </div>
                <div class="flex items-center gap-1.5">
                  <button [attr.aria-label]="'COMMON.EDIT' | translate" type="button" (click)="openEditModal(t)" class="btn btn-ghost btn-icon">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>
                  </button>
                  <button [attr.aria-label]="'COMMON.DELETE' | translate" type="button" (click)="deleteTreatment(t)" class="btn btn-ghost btn-icon text-critical-700">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                  </button>
                </div>
              </div>

              <h2 class="font-bold text-lg text-ink-900 tracking-tight leading-tight">{{ t.name }}</h2>
              
              @if (t.actCode) {
                <p class="text-xs text-ink-500 font-semibold">{{ "TREATMENTS.ACT_CODE" | translate }}: <span class="font-mono text-ink-700">{{ t.actCode }}</span>@if (cotationOf(t); as c) { · {{ "TREATMENTS.NGAP_COTATION" | translate }} <span class="font-mono text-ink-700">{{ c }}</span> } @else if (t.actCoefficient != null) { · {{ "TREATMENTS.ACT_COEFFICIENT" | translate }} <span class="text-ink-700">{{ t.actCoefficient }}</span> }</p>
              }
              <div class="flex items-baseline gap-1.5 pt-1">
                <span class="text-xs text-ink-500 font-semibold uppercase tracking-wide">{{ "TREATMENTS.BASE_PRICE" | translate }}:</span>
                <span class="text-lg font-extrabold text-ink-900">{{ t.basePrice | money }}</span>
              </div>
              @if (t.surfacePrices?.length) {
                <p class="text-xs text-ink-500 font-semibold">
                  @for (sp of t.surfacePrices; track sp.surfaceCount; let last = $last) {
                    {{ "TREATMENTS.FACES_N" | translate: { n: sp.surfaceCount } }} <span class="text-ink-700">{{ sp.price | money }}</span>@if (!last) { · }
                  }
                </p>
              }
            </div>

            <!-- Consumables list summary -->
            <div class="border-t border-petrol-900/5 pt-4 space-y-2 flex-1">
              <span class="text-xs font-bold text-ink-500 uppercase tracking-wider block">{{ "TREATMENTS.CONSUMABLES" | translate }} ({{ t.consumables?.length || 0 }})</span>

              <!-- The first three, then how many more: no scroll area inside a card (P2-10). -->
              <div class="space-y-1.5">
                @for (c of (expanded().has(t.id!) ? t.consumables : t.consumables?.slice(0, 3)); track $index) {
                  <div class="flex items-center justify-between text-xs font-semibold text-ink-700 bg-ink-50 border border-ink-100 rounded-lg p-2">
                    <span class="truncate max-w-[150px]">{{ c.stockItem?.name }}</span>
                    <div class="flex items-center gap-2 shrink-0">
                      <!-- The unit is the whole point: "x8" never said whether that was
                           pieces, grams or millilitres. -->
                      <span class="font-bold text-ink-500">{{ c.quantityUsed }} {{ c.stockItem?.unitSymbol || '' }}</span>
                      <span class="text-ink-900 font-extrabold">{{ (c.quantityUsed * c.stockItem.pricePerUse) | money }}</span>
                    </div>
                  </div>
                } @empty {
                  <span class="text-xs text-ink-500 block py-1">{{ "TREATMENTS.NO_CONSUMABLES_CONFIGURED" | translate }}</span>
                }
                @if ((t.consumables?.length ?? 0) > 3) {
                  <button type="button" class="btn btn-ghost btn-sm" (click)="toggleExpanded(t.id!)" [attr.aria-expanded]="expanded().has(t.id!)">
                    {{ (expanded().has(t.id!) ? 'TREATMENTS.SHOW_FEWER' : 'TREATMENTS.SHOW_MORE') | translate: { n: t.consumables!.length - 3 } }}
                  </button>
                }
              </div>
            </div>

            <!-- Cumulative cost summary -->
            <div class="border-t border-petrol-900/5 pt-3 flex justify-between items-center text-xs">
              <span class="text-ink-500 font-bold uppercase tracking-wider">{{ "TREATMENTS.MATERIALS_COST" | translate }}</span>
              <span class="font-bold text-ink-900">{{ getConsumablesTotal(t) | money }}</span>
            </div>

          </div>
        } @empty {
          <div class="card col-span-full p-12 text-center text-ink-500">
            {{ "TREATMENTS.NO_TREATMENTS_CONFIGURED" | translate }}
          </div>
        }
      </div>

      <!-- Add/Edit Modal -->
      @if (showModal()) {
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-petrol-900/60 backdrop-blur-sm">
          <div appDialog="treatment-dialog-title" (dialogClosed)="closeModal()" class="card max-w-xl w-full overflow-hidden shadow-2xl animate-fade-in flex flex-col max-h-[85vh]">
            <div class="px-6 py-4 border-b border-petrol-900/5 flex items-center justify-between bg-petrol-900/[0.01] shrink-0">
              <h2 id="treatment-dialog-title" class="text-lg font-bold text-ink-900">{{ editMode() ? ("TREATMENTS.EDIT_TREATMENT_PROCEDURE" | translate) : ("TREATMENTS.ADD_TREATMENT_PROCEDURE" | translate) }}</h2>
              <button [attr.aria-label]="'COMMON.CLOSE' | translate" type="button" (click)="closeModal()" class="btn btn-ghost btn-icon">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            </div>
            
            <div class="flex-1 overflow-y-auto p-6 space-y-4">
              <div class="grid grid-cols-2 gap-4">
                <div>
                  <label for="treatments-list-form-code" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ "TREATMENTS.PROCEDURE_CODE" | translate }} <span aria-hidden="true">*</span></label>
                  <input id="treatments-list-form-code" type="text" [(ngModel)]="form.code" [placeholder]="'TREATMENTS.PROCEDURE_CODE_PLACEHOLDER' | translate" required class="input w-full font-mono" />
                </div>
                <div>
                  <label for="treatments-list-form-basePrice" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ "TREATMENTS.BASE_PRICE_DH" | translate }} <span aria-hidden="true">*</span></label>
                  <input id="treatments-list-form-basePrice" type="number" [(ngModel)]="form.basePrice" required min="0" class="input w-full" />
                </div>
              </div>

              <div>
                <label class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ "TREATMENTS.TYPE" | translate }}</label>
                <div class="grid grid-cols-2 gap-3">
                  <label class="flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer text-xs font-semibold transition"
                         [ngClass]="form.type === 'GENERAL' ? 'border-petrol-600 bg-petrol-50/70 text-petrol-800' : 'border-ink-200 bg-surface text-ink-700 hover:bg-ink-50'">
                    <input type="radio" name="formTreatmentType" [(ngModel)]="form.type" value="GENERAL" class="mt-0.5 text-petrol-600" />
                    <div>
                      <div class="font-bold text-ink-900">{{ "TREATMENTS.TYPE_GENERAL" | translate }}</div>
                      <div class="text-2xs text-ink-500 font-normal leading-tight mt-0.5">{{ "TREATMENTS.TYPE_GENERAL_HINT" | translate }}</div>
                    </div>
                  </label>
                  <label class="flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer text-xs font-semibold transition"
                         [ngClass]="form.type !== 'GENERAL' ? 'border-petrol-600 bg-petrol-50/70 text-petrol-800' : 'border-ink-200 bg-surface text-ink-700 hover:bg-ink-50'">
                    <input type="radio" name="formTreatmentType" [(ngModel)]="form.type" value="SPECIFIC" class="mt-0.5 text-petrol-600" />
                    <div>
                      <div class="font-bold text-ink-900">{{ "TREATMENTS.TYPE_SPECIFIC" | translate }}</div>
                      <div class="text-2xs text-ink-500 font-normal leading-tight mt-0.5">{{ "TREATMENTS.TYPE_SPECIFIC_HINT" | translate }}</div>
                    </div>
                  </label>
                </div>
              </div>

              <fieldset class="rounded-xl border border-petrol-900/10 p-3">
                <legend class="px-1 text-xs font-bold text-ink-500 uppercase tracking-wide">{{ "TREATMENTS.FACE_TARIFF" | translate }}</legend>
                <p class="text-xs text-ink-500 mb-2">{{ "TREATMENTS.FACE_TARIFF_HINT" | translate }}</p>
                <div class="grid grid-cols-5 gap-2">
                  @for (n of faceCounts; track n) {
                    <label class="block text-xs font-semibold text-ink-600">
                      {{ "TREATMENTS.FACES_N" | translate: { n: n } }}
                      <input type="number" min="0" step="any" [(ngModel)]="faceTariff[n]" [attr.aria-label]="('TREATMENTS.FACES_N' | translate: { n: n })" class="input mt-1 w-full" />
                    </label>
                  }
                </div>
              </fieldset>

              <div>
                <label for="treatments-list-form-name" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ "TREATMENTS.PROCEDURE_NAME" | translate }} <span aria-hidden="true">*</span></label>
                <input id="treatments-list-form-name" type="text" [(ngModel)]="form.name" required class="input w-full" />
              </div>

              <div>
                <div class="grid grid-cols-2 gap-4">
                  <div class="relative">
                    <label class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1" for="act-code">{{ "TREATMENTS.ACT_CODE" | translate }}</label>
                    @if (selectedAct(); as act) {
                      <div class="card flex items-center gap-2 px-3 py-2">
                        <span class="font-mono text-sm text-ink-900">{{ act.code }}</span>
                        <button type="button" (click)="clearAct()" class="ms-auto text-xs font-semibold text-ink-500 hover:text-critical-700" [attr.aria-label]="'TREATMENTS.NGAP_REMOVE' | translate">{{ "TREATMENTS.NGAP_REMOVE" | translate }}</button>
                      </div>
                    } @else {
                      <input id="act-code" type="search" autocomplete="off" [ngModel]="ngapQuery()" (ngModelChange)="ngapQuery.set($event)"
                        [placeholder]="'TREATMENTS.NGAP_SEARCH' | translate"
                        class="input w-full" />
                      @if (ngapQuery().trim()) {
                        <!-- Plain buttons: Tab goes down the matches, Enter takes one. -->
                        <ul id="ngap-matches" class="absolute z-20 mt-1 w-[min(32rem,calc(100vw-3rem))] max-h-64 overflow-y-auto bg-surface border border-petrol-900/10 rounded-xl shadow-lg">
                          @for (a of ngapMatches(); track a.code) {
                            <li>
                              <button type="button" (click)="pickAct(a)" class="w-full text-start px-3 py-2 hover:bg-petrol-50 transition">
                                <span class="font-mono text-xs text-ink-900">{{ a.code }}</span>
                                @if (cotationFor(a); as c) { <span class="font-mono text-xs text-petrol-700 ms-2">{{ c }}</span> }
                                <span class="block text-xs text-ink-600 leading-snug">{{ a.label }}</span>
                              </button>
                            </li>
                          } @empty {
                            <li class="px-3 py-2 text-xs text-ink-500">{{ "TREATMENTS.NGAP_NO_MATCH" | translate }}</li>
                          }
                        </ul>
                      }
                    }
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1" for="act-coefficient">{{ "TREATMENTS.ACT_COEFFICIENT" | translate }}</label>
                    <input id="act-coefficient" type="number" min="0" step="any" [(ngModel)]="form.actCoefficient" class="input w-full" />
                  </div>
                </div>
                @if (selectedAct(); as act) {
                  <div class="mt-2 p-3 rounded-xl bg-petrol-50 border border-petrol-900/10 space-y-1">
                    <p class="text-xs text-ink-800 leading-snug">{{ act.label }}</p>
                    <p class="text-xs text-ink-500">
                      @if (cotationFor(act, form.actCoefficient); as c) { {{ "TREATMENTS.NGAP_COTATION" | translate }} <span class="font-mono text-ink-800">{{ c }}</span> }
                      @if (act.anesthesiaCoefficient != null) { · {{ "TREATMENTS.NGAP_ANESTHESIA" | translate }} {{ act.anesthesiaCoefficient }} }
                      @if (act.priorAgreement) { · <span class="font-semibold text-caution-700">{{ "TREATMENTS.NGAP_PRIOR_AGREEMENT" | translate }}</span> }
                    </p>
                    @if (act.notes) { <p class="text-xs text-ink-500 leading-snug">{{ act.notes }}</p> }
                  </div>
                }
                <p class="mt-1.5 text-xs text-ink-500">{{ "TREATMENTS.ACT_HINT" | translate }}</p>
              </div>

              <!-- Consumables Configurator -->
              <div class="space-y-3">
                <div class="flex items-center justify-between border-b border-petrol-900/5 pb-2">
                  <span class="text-xs font-bold text-ink-500 uppercase tracking-wide">{{ "TREATMENTS.STANDARD_MATERIAL_TEMPLATE" | translate }}</span>
                  <button type="button" (click)="addConsumableLine()" class="btn btn-primary btn-sm">
                    + {{ "TREATMENTS.ADD_MATERIAL" | translate }}
                  </button>
                </div>

                <div class="space-y-3">
                  @for (c of formConsumables; track $index; let idx = $index) {
                    <div class="grid grid-cols-12 gap-3 items-end bg-ink-50/50 p-3 rounded-xl border border-ink-100 font-semibold text-xs text-ink-900">
                      <div class="col-span-6">
                        <label [attr.for]="'treatments-list-c-stockItem-' + $index" class="block text-xs font-bold text-ink-600 uppercase mb-1">{{ "TREATMENTS.STOCK_ITEM" | translate }}</label>
                        <select [id]="'treatments-list-c-stockItem-' + $index" [(ngModel)]="c.stockItem" (change)="onItemChange(idx)" class="select w-full">
                          <option [value]="null">{{ "TREATMENTS.SELECT_ITEM" | translate }}</option>
                          @for (item of catalogItems(); track item.id) {
                            <option [ngValue]="item">{{ item.name }} ({{ "STOCK.SKU" | translate }}: {{ item.sku }})</option>
                          }
                        </select>
                      </div>
                      <div class="col-span-2">
                        <label [attr.for]="'treatments-list-c-quantityUsed-' + $index" class="block text-xs font-bold text-ink-600 uppercase mb-1">
                          {{ "TREATMENTS.QTY_USED" | translate }}
                          @if (c.stockItem?.unitSymbol) { <span class="text-petrol-700">({{ c.stockItem?.unitSymbol }})</span> }
                        </label>
                        <input [id]="'treatments-list-c-quantityUsed-' + $index" type="number" [(ngModel)]="c.quantityUsed" min="0.0001" step="any" class="input w-full text-center font-mono" />
                      </div>
                      <div class="col-span-3 text-end">
                        <span class="block text-xs font-bold text-ink-600 uppercase mb-1">{{ "TREATMENTS.MATERIALS_COST" | translate }}</span>
                        <span class="font-bold text-ink-900 block py-1.5 text-xs">{{ (c.quantityUsed * (c.stockItem?.pricePerUse || 0)) | money }}</span>
                      </div>
                      <div class="col-span-1 text-center">
                        <button [attr.aria-label]="'COMMON.DELETE' | translate" type="button" (click)="removeConsumableLine(idx)" class="btn btn-ghost btn-icon text-critical-700 mb-1">
                          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                        </button>
                      </div>
                    </div>
                  }
                </div>

                <div class="flex justify-end pt-3 border-t border-petrol-900/5">
                  <div class="text-end">
                    <span class="text-xs font-bold text-ink-500 uppercase tracking-wider block">{{ "TREATMENTS.CUMULATIVE_MATERIAL_COST" | translate }}</span>
                    <span class="text-lg font-bold text-ink-900">{{ formCumulativeCost() | money }}</span>
                  </div>
                </div>
              </div>
            </div>

            <div class="px-6 py-4 border-t border-petrol-900/5 flex items-center justify-end gap-3 bg-petrol-900/[0.01] shrink-0">
              <button type="button" (click)="closeModal()" class="btn btn-secondary">{{ "COMMON.CANCEL" | translate }}</button>
              <button type="button" (click)="saveTreatment()" [disabled]="!form.code || !form.name || !form.basePrice" class="btn btn-primary">{{ "TREATMENTS.SAVE_TREATMENT" | translate }}</button>
            </div>
          </div>
        </div>
      }

    </div>
  `,
  styles: [`
    .animate-fade-in {
      animation: fadeIn 0.25s ease-out forwards;
    }
    @keyframes fadeIn {
      from { opacity: 0; transform: scale(0.95); }
      to { opacity: 1; transform: scale(1); }
    }
  `]
})
export class TreatmentsListComponent implements OnInit {
  private readonly translate = inject(TranslateService);
  private stockService = inject(StockService);
  private confirmDialog = inject(ConfirmDialogService);
  private toast = inject(ToastService);
  private ngap = inject(NgapService);

  readonly treatments = signal<Treatment[]>([]);
  /** Cards whose whole consumables list is shown. */
  readonly expanded = signal<ReadonlySet<string>>(new Set());
  toggleExpanded(id: string): void {
    const next = new Set(this.expanded());
    if (next.has(id)) next.delete(id); else next.add(id);
    this.expanded.set(next);
  }
  readonly catalogItems = signal<StockItem[]>([]);

  // NGAP picker: the whole nomenclature is small, so it is searched here.
  readonly ngapActs = signal<NgapAct[]>([]);
  readonly ngapQuery = signal('');
  readonly ngapMatches = computed(() => {
    const q = plainText(this.ngapQuery().trim());
    if (!q) return [];
    return this.ngapActs().filter(a => a.code.toLowerCase().startsWith(q) || plainText(a.label).includes(q)).slice(0, 12);
  });
  /** Bumped when the form's act changes, so selectedAct() is recomputed (form itself is not a signal). */
  private readonly actRevision = signal(0);
  readonly selectedAct = computed(() => {
    this.actRevision();
    const code = this.form.actCode?.trim().toUpperCase();
    return code ? this.ngapActs().find(a => a.code === code) ?? null : null;
  });

  // Modal controls
  readonly showModal = signal(false);
  readonly editMode = signal(false);
  form: Partial<Treatment> = {};
  formConsumables: TreatmentConsumable[] = [];

  // Compute total material cost for active form lines
  readonly formCumulativeCost = computed(() => {
    return this.formConsumables.reduce((acc, curr) => {
      const p = curr.stockItem?.pricePerUse || 0;
      return acc + (curr.quantityUsed * p);
    }, 0);
  });

  ngOnInit() {
    this.loadAllData();
  }

  loadAllData() {
    this.ngap.acts().subscribe({ next: acts => this.ngapActs.set(acts), error: () => this.ngapActs.set([]) });
    this.stockService.getTreatments().subscribe(data => this.treatments.set(data));
    this.stockService.getStockItems().subscribe(data => this.catalogItems.set(data));
  }

  getConsumablesTotal(t: Treatment): number {
    if (!t.consumables) return 0;
    return t.consumables.reduce((acc, curr) => acc + (curr.quantityUsed * curr.stockItem.pricePerUse), 0);
  }

  /** The tariff by number of faces: one box per count, empty means the base price applies. */
  readonly faceCounts = [1, 2, 3, 4, 5];
  faceTariff: Record<number, number | null | undefined> = {};

  openAddModal() {
    this.editMode.set(false);
    this.faceTariff = {};
    this.form = {
      code: '',
      name: '',
      basePrice: 0,
      type: 'SPECIFIC'
    };
    this.ngapQuery.set('');
    this.actRevision.update(n => n + 1);
    this.formConsumables = [];
    this.addConsumableLine();
    this.showModal.set(true);
  }

  /** Picks an NGAP act: its code, and the nomenclature's coefficient (which the clinic may then adjust). */
  pickAct(act: NgapAct) {
    this.form.actCode = act.code;
    this.form.actCoefficient = act.coefficient ?? undefined;
    this.ngapQuery.set('');
    this.actRevision.update(n => n + 1);
  }

  clearAct() {
    this.form.actCode = undefined;
    this.form.actCoefficient = undefined;
    this.actRevision.update(n => n + 1);
  }

  cotationFor(act: NgapAct, coefficient?: number | null): string | null {
    return cotation(act, coefficient);
  }

  /** The catalogue card's "D 12", when the treatment is coded against the NGAP. */
  cotationOf(t: Treatment): string | null {
    const act = t.actCode ? this.ngapActs().find(a => a.code === t.actCode) : undefined;
    return act ? cotation(act, t.actCoefficient) : null;
  }

  openEditModal(t: Treatment) {
    this.editMode.set(true);
    this.form = { ...t, type: t.type || 'SPECIFIC' };
    this.faceTariff = Object.fromEntries((t.surfacePrices ?? []).map(sp => [sp.surfaceCount, sp.price]));
    this.ngapQuery.set('');
    this.actRevision.update(n => n + 1);
    // Clone lines so edits don't affect original data instantly
    this.formConsumables = t.consumables ? t.consumables.map(c => ({ ...c })) : [];
    this.showModal.set(true);
  }

  closeModal() {
    this.showModal.set(false);
  }

  addConsumableLine() {
    this.formConsumables.push({
      stockItem: null as any,
      quantityUsed: 1
    });
  }

  removeConsumableLine(idx: number) {
    this.formConsumables.splice(idx, 1);
  }

  onItemChange(idx: number) {
    // Optional callbacks if needed
  }

  saveTreatment() {
    if (!this.form.code || !this.form.name || !this.form.basePrice) {
      return;
    }

    // A blank box means "not set", which the server stores as no code and no coefficient.
    this.form.type = this.form.type || 'SPECIFIC';
    this.form.actCode = this.form.actCode?.trim() || undefined;
    if (this.form.actCoefficient == null || (this.form.actCoefficient as unknown) === '') this.form.actCoefficient = undefined;

    this.form.surfacePrices = this.faceCounts
      .filter(n => this.faceTariff[n] != null && (this.faceTariff[n] as unknown) !== '')
      .map(n => ({ surfaceCount: n, price: Number(this.faceTariff[n]) }));

    // Attach mapped lines
    this.form.consumables = this.formConsumables
      .filter(c => c.stockItem && c.stockItem.id)
      .map(c => ({
        stockItem: { id: c.stockItem.id, pricePerUse: c.stockItem.pricePerUse } as StockItem,
        quantityUsed: c.quantityUsed
      }));

    if (this.editMode()) {
      this.stockService.updateTreatment(this.form.id!, this.form).subscribe(() => {
        this.loadAllData();
        this.closeModal();
      });
    } else {
      this.stockService.createTreatment(this.form).subscribe(() => {
        this.loadAllData();
        this.closeModal();
      });
    }
  }

  async deleteTreatment(t: Treatment) {
    const confirmed = await this.confirmDialog.confirm(
      this.translate.instant('TREATMENTS.UI.DELETE_CONFIRM', { name: t.name }),
      { danger: true, confirmLabel: this.translate.instant('COMMON.DELETE') }
    );
    if (!confirmed) return;

    this.stockService.deleteTreatment(t.id!).subscribe({
      next: () => {
        this.toast.success(this.translate.instant('TREATMENTS.UI.DELETED'));
        this.loadAllData();
      },
      error: (err) => {
        this.toast.error(err.error?.detail || err.error?.message || 'Could not delete the treatment procedure.');
      }
    });
  }
}
