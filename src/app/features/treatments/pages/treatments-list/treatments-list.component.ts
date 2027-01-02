import { IconComponent } from '../../../../shared/ui/icon.component';
import { PageHeaderComponent } from '../../../../shared/ui/page-header.component';
import { Component, DestroyRef, signal, computed, effect, inject, untracked, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { StockService } from '../../../../core/services/stock.service';
import { Treatment, TreatmentCategory, TreatmentConsumable, StockItem, unitSymbolKey } from '../../../../core/models/stock.model';
import { ConfirmDialogService } from '../../../../core/services/confirm-dialog.service';
import { ToastService } from '../../../../core/services/toast.service';
import { NgapAct, NgapService, cotation, plainText } from '../../../../core/services/ngap.service';
import { DialogDirective } from '../../../../shared/ui/dialog.directive';
import { MoneyPipe } from '../../../../shared/pipes/money.pipe';
import { FolderTab, FolderTabsComponent } from '../../../../shared/ui/folder-tabs.component';
import { DetailPanelComponent } from '../../../../shared/ui/detail-panel.component';
import { CardHeaderComponent } from '../../../../shared/ui/card-header.component';
import { BarcodeStripComponent } from '../../../../shared/ui/barcode-strip.component';
import { PageLabelService } from '../../../../core/services/page-label.service';
import { finalize } from 'rxjs';
import { LoaderComponent } from '../../../../shared/ui/loader.component';

/** The tab of the treatments that have no type yet. */
const NO_TYPE_TAB = '__none__';
/** The dialog's "New type…" choice. */
const NEW_TYPE = '__new__';
/** A type's tab value: its name, compared without case or outer spaces as the server does. */
const typeKey = (name: string | null | undefined): string => (name ?? '').trim().toLowerCase();

/** Treatments done on the whole mouth rather than on chosen teeth: scaling, whitening, polishing. */
export function isWholeMouth(name: string | null | undefined): boolean {
  const n = (name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return /detartr|scaling|blanchi|whitening|polissage|polishing|prophyla/.test(n);
}

@Component({
  selector: 'app-treatments-list',
  standalone: true,
  imports: [LoaderComponent, IconComponent, PageHeaderComponent, FolderTabsComponent, CardHeaderComponent, DetailPanelComponent, BarcodeStripComponent, MoneyPipe, DialogDirective, CommonModule, FormsModule, TranslateModule],
  template: `
    <div>
      <app-page-header />

      <!-- The reference's Treatments module: the catalogue as a table, the selected treatment's consumptions beside it. -->
      <div class="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_27.5rem]">
        <!-- The tabs are the clinic's own treatment types; "+" opens the list of types to add, rename or remove one. -->
        <app-folder-tabs class="min-w-0" [tabs]="categoryTabs()" [active]="category()" (activeChange)="category.set($event)"
                         [addLabel]="'TREATMENTS.CAT.ADD_TYPE' | translate" [addEnabled]="true" (addTab)="openTypes()">
          <ng-container tabs-end>
            <button type="button" class="btn btn-secondary btn-sm" (click)="openTypes()">{{ "TREATMENTS.CAT.TYPES_TITLE" | translate }}</button>
            <button type="button" class="btn btn-primary btn-sm" (click)="openAddModal()">
              <app-icon name="plus" [size]="15" /> {{ "TREATMENTS.ADD_NEW_TREATMENT" | translate }}
            </button>
          </ng-container>
          <div class="min-h-[35rem] pb-4">
            <div class="px-4 pb-1 pt-3.5">
              <app-card-header icon="stethoscope" [title]="'TREATMENTS.CAT.CATALOG' | translate"
                               [subtitle]="'TREATMENTS.CAT.CATALOG_SUB' | translate: { count: rows().length, risk: atRisk(), target: marginTarget }" [loading]="loading()" />
            </div>
            <div class="table-wrap table-plain">
              <div class="table-scroll">
                <table class="data-table table-cards">
                  <thead>
                    <tr>
                      <th scope="col">{{ 'TREATMENTS.CAT.COL_TREATMENT' | translate }}</th>
                      <th scope="col">{{ 'TREATMENTS.CAT.COL_CATEGORY' | translate }}</th>
                      <!-- Beside the open detail panel a laptop has no room for these two, and the panel says both. -->
                      <th scope="col" class="md:max-[1599px]:hidden">{{ 'TREATMENTS.CAT.COL_SCOPE' | translate }}</th>
                      <th scope="col" class="md:max-[1599px]:hidden">{{ 'TREATMENTS.ACT_CODE' | translate }}</th>
                      <th scope="col" class="cell-num">{{ 'TREATMENTS.CAT.COL_PRICE' | translate }}</th>
                      <th scope="col" class="cell-num">{{ 'TREATMENTS.MATERIALS_COST' | translate }}</th>
                      <th scope="col">{{ 'TREATMENTS.CAT.COL_MARGIN' | translate }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of shown(); track r.t.id) {
                      <tr class="row-clickable" [class.is-selected]="selected()?.t?.id === r.t.id" [attr.aria-selected]="selected()?.t?.id === r.t.id"
                          (click)="open(r.t.id!)">
                        <td>
                          <span class="block leading-tight">
                            <!-- The row is a larger target for this button, which is what the keyboard uses. -->
                            <button type="button" class="row-name" (click)="open(r.t.id!); $event.stopPropagation()">{{ r.t.name }}</button>
                            <span class="caption block truncate"><span class="ltr-data">{{ r.t.code }}</span> · {{ 'TREATMENTS.CAT.MATERIALS_N' | translate: { n: r.t.consumables?.length || 0 } }}</span>
                          </span>
                        </td>
                        <td [attr.data-label]="'TREATMENTS.CAT.COL_CATEGORY' | translate">@if (r.t.category) { {{ r.t.category }} } @else { <span class="text-ink-500">—</span> }</td>
                        <td class="md:max-[1599px]:hidden" [attr.data-label]="'TREATMENTS.CAT.COL_SCOPE' | translate"><span class="pill" [class.pill-active]="r.t.type === 'GENERAL'" [class.pill-idle]="r.t.type !== 'GENERAL'"
                                  [title]="(r.t.type === 'GENERAL' ? 'TREATMENTS.TYPE_GENERAL_HINT' : 'TREATMENTS.TYPE_SPECIFIC_HINT') | translate">{{ (r.t.type === 'GENERAL' ? 'TREATMENTS.TYPE_GENERAL' : 'TREATMENTS.TYPE_SPECIFIC') | translate }}</span></td>
                        <td class="md:max-[1599px]:hidden" [attr.data-label]="'TREATMENTS.ACT_CODE' | translate">
                          @if (r.t.actCode) { <span class="ltr-data">{{ r.t.actCode }}</span>@if (cotationOf(r.t); as c) { <span class="caption"> · {{ c }}</span> } } @else { <span class="text-ink-500">—</span> }
                        </td>
                        <td [attr.data-label]="'TREATMENTS.CAT.COL_PRICE' | translate" class="cell-num font-semibold">{{ r.t.basePrice | money }}</td>
                        <td class="cell-num" [attr.data-label]="'TREATMENTS.MATERIALS_COST' | translate">{{ r.cost | money }}</td>
                        <td [attr.data-label]="'TREATMENTS.CAT.COL_MARGIN' | translate"><span class="pill" [class.pill-attention]="r.risk" [class.pill-idle]="!r.risk">{{ r.margin }}%</span></td>
                      </tr>
                    } @empty {
                      @if (loading()) { <tr><td colspan="7"><app-loader block /></td></tr> } @else {
                      <tr><td colspan="7" class="py-10 text-center text-ink-500">{{ (treatments().length ? "TREATMENTS.CAT.EMPTY_TYPE" : "TREATMENTS.NO_TREATMENTS_CONFIGURED") | translate }}</td></tr>
                      }
                    }
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </app-folder-tabs>

        @if (selected(); as s) {
          <app-detail-panel [title]="s.t.name" [open]="detailOpen() && s.t.id === selectedId()" (closed)="detailOpen.set(false)"><ng-template>
            <div class="flex items-start justify-between gap-3 px-1">
              <div class="min-w-0">
                <p class="eyebrow text-ink-500">{{ s.t.category || ('TREATMENTS.CAT.NO_TYPE' | translate) }} · {{ (s.t.type === 'GENERAL' ? 'TREATMENTS.TYPE_GENERAL' : 'TREATMENTS.TYPE_SPECIFIC') | translate }}</p>
                <h2 class="mt-1.5 truncate text-xl font-light leading-tight tracking-[-0.02em]">{{ s.t.name }}</h2>
                <p class="card-sub mt-1">
                  <span class="ltr-data">{{ s.t.code }}</span> · {{ 'TREATMENTS.CAT.MATERIALS_N' | translate: { n: s.t.consumables?.length || 0 } }}
                  @if (s.t.actCode) { · {{ "TREATMENTS.ACT_CODE" | translate }} <span class="ltr-data">{{ s.t.actCode }}</span>@if (cotationOf(s.t); as c) { · {{ "TREATMENTS.NGAP_COTATION" | translate }} {{ c }} } }
                </p>
              </div>
              <div class="flex shrink-0 gap-1.5">
                <button type="button" class="icon-circle" (click)="openEditModal(s.t)" [attr.aria-label]="'COMMON.EDIT' | translate" [title]="'COMMON.EDIT' | translate"><app-icon name="edit" [size]="15" /></button>
                <button type="button" class="icon-circle text-critical-700" (click)="deleteTreatment(s.t)" [attr.aria-label]="'COMMON.DELETE' | translate" [title]="'COMMON.DELETE' | translate"><app-icon name="trash" [size]="15" /></button>
              </div>
            </div>

            <!-- On a phone each figure takes the width it needs: in three equal columns a price ran into the cost. -->
            <div class="flex flex-wrap gap-x-6 gap-y-3 px-1 pb-5 pt-6 sm:grid sm:grid-cols-3 sm:gap-3">
              <div><p class="panel-figure">{{ s.t.basePrice | money }}</p><p class="caption mt-0.5">{{ 'TREATMENTS.CAT.PRICE' | translate }}</p></div>
              <div><p class="panel-figure">{{ draftCost() | money }}</p><p class="caption mt-0.5">{{ 'TREATMENTS.CAT.COST' | translate }}</p></div>
              <div><p class="panel-figure" [class.text-critical-700]="draftRisk()">{{ draftMargin() }}%</p><p class="caption mt-0.5">{{ (draftRisk() ? 'TREATMENTS.CAT.MARGIN_TARGET' : 'TREATMENTS.CAT.MARGIN') | translate: { target: marginTarget } }}</p></div>
            </div>
            @if (s.t.surfacePrices?.length) {
              <p class="caption px-1 pb-4">
                @for (sp of s.t.surfacePrices; track sp.surfaceCount; let last = $last) {
                  {{ "TREATMENTS.FACES_N" | translate: { n: sp.surfaceCount } }} <span class="text-ink-900">{{ sp.price | money }}</span>@if (!last) { · }
                }
              </p>
            }

            <section class="border-t border-ink-900/[0.08] px-1 py-5">
              <div class="flex items-baseline justify-between">
                <h3 class="text-md font-medium">{{ 'TREATMENTS.CAT.SHARE' | translate }}</h3>
                <span class="caption" [class.text-critical-700]="draftRisk()">{{ 'TREATMENTS.CAT.SHARE_PCT' | translate: { pct: draftShare() } }}</span>
              </div>
              <app-barcode-strip class="mt-4 h-9" [value]="draftShare() / 100" [riskFrom]="draftRisk() ? 0 : null" [ticks]="56" />
              <p class="caption mt-3">{{ (draftRisk() ? 'TREATMENTS.CAT.SHARE_RISK' : 'TREATMENTS.CAT.SHARE_OK') | translate: { margin: draftMargin(), target: marginTarget } }}</p>
            </section>

            <section class="border-t border-ink-900/[0.08] px-1 pb-1 pt-5">
              <h3 class="text-md font-medium">{{ 'TREATMENTS.CAT.CONSUMPTIONS' | translate }}</h3>
              <div class="bom-row bom-head caption mt-3 h-7">
                <span>{{ 'TREATMENTS.CAT.MATERIAL' | translate }}</span>
                <span>{{ 'TREATMENTS.CAT.QUANTITY' | translate }}</span>
                <span>{{ 'TREATMENTS.CAT.UNIT' | translate }}</span>
                <span class="text-end">{{ 'TREATMENTS.CAT.UNIT_COST' | translate }}</span>
                <span class="text-end">{{ 'TREATMENTS.CAT.LINE_COST' | translate }}</span>
              </div>
              @for (c of s.t.consumables ?? []; track $index; let i = $index) {
                <div class="bom-row bom-line bom-item text-sm">
                  <span class="line-clamp-2 font-medium leading-tight" [title]="c.stockItem?.name ?? ''">{{ c.stockItem?.name }}</span>
                  <span class="flex items-center gap-1">
                    <button type="button" class="stepper" (click)="setQty(i, qty(i) - 1)" [attr.aria-label]="('COMMON.LESS' | translate) + ' ' + c.stockItem?.name"><app-icon name="minus" [size]="10" /></button>
                    <input type="number" min="0" step="any" class="stepper-input" [ngModel]="qty(i)" (ngModelChange)="setQty(i, $event)"
                           [attr.aria-label]="('TREATMENTS.CAT.QUANTITY' | translate) + ' ' + c.stockItem?.name" />
                    <button type="button" class="stepper" (click)="setQty(i, qty(i) + 1)" [attr.aria-label]="('COMMON.MORE' | translate) + ' ' + c.stockItem?.name"><app-icon name="plus" [size]="10" /></button>
                  </span>
                  <span class="truncate text-ink-500">{{ unitOf(c.stockItem, qty(i)) }}</span>
                  <span class="text-end text-ink-500">{{ c.stockItem?.pricePerUse | money }}</span>
                  <span class="text-end font-medium">{{ qty(i) * (c.stockItem?.pricePerUse || 0) | money }}</span>
                </div>
              } @empty {
                <p class="caption py-3">{{ "TREATMENTS.NO_CONSUMABLES_CONFIGURED" | translate }}</p>
              }
              <div class="bom-row bom-line text-sm font-semibold">
                <span class="col-span-4">{{ 'TREATMENTS.CAT.TOTAL' | translate }}</span>
                <span class="text-end">{{ draftCost() | money }}</span>
              </div>
              @if (dirty()) {
                <div class="mt-3 flex justify-end gap-2">
                  <button type="button" class="btn btn-secondary btn-sm" (click)="resetQty()">{{ 'COMMON.CANCEL' | translate }}</button>
                  <button type="button" class="btn btn-primary btn-sm" [disabled]="savingQty()" (click)="saveQty()">{{ 'TREATMENTS.CAT.SAVE_QTY' | translate }}</button>
                </div>
              }
              <p class="caption mt-3">{{ 'TREATMENTS.CAT.NOTE' | translate }}</p>
            </section>
          </ng-template></app-detail-panel>
        }
      </div>

      <!-- Add/Edit Modal -->
      @if (showModal()) {
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--overlay)]">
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
                <label for="treatments-list-form-category" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ "TREATMENTS.CAT.TYPE_FIELD" | translate }}</label>
                <div class="grid gap-2" [class.grid-cols-2]="formCategory === NEW_TYPE">
                  <select id="treatments-list-form-category" class="select w-full" [(ngModel)]="formCategory">
                    <option value="">{{ "TREATMENTS.CAT.NO_TYPE" | translate }}</option>
                    @for (c of categories(); track c.id) { <option [value]="c.name">{{ c.name }}</option> }
                    <option [value]="NEW_TYPE">{{ "TREATMENTS.CAT.TYPE_NEW" | translate }}</option>
                  </select>
                  @if (formCategory === NEW_TYPE) {
                    <input type="text" class="input w-full" maxlength="50" [(ngModel)]="formNewCategory"
                           [attr.aria-label]="'TREATMENTS.CAT.TYPE_NAME' | translate" [placeholder]="'TREATMENTS.CAT.TYPE_PLACEHOLDER' | translate" />
                  }
                </div>
              </div>

              <div>
                <span class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ "TREATMENTS.TYPE" | translate }}</span>
                <div class="grid grid-cols-2 gap-3">
                  <label class="flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer text-xs font-semibold transition"
                         [ngClass]="form.type === 'GENERAL' ? 'border-petrol-600 bg-petrol-50/70 text-petrol-800' : 'border-ink-200 bg-surface text-ink-700 hover:bg-ink-50'">
                    <input type="radio" name="formTreatmentType" [(ngModel)]="form.type" (ngModelChange)="scopeTouched = true" value="GENERAL" class="mt-0.5 text-petrol-600" />
                    <div>
                      <div class="font-bold text-ink-900">{{ "TREATMENTS.TYPE_GENERAL" | translate }}</div>
                      <div class="text-2xs text-ink-500 font-normal leading-tight mt-0.5">{{ "TREATMENTS.TYPE_GENERAL_HINT" | translate }}</div>
                    </div>
                  </label>
                  <label class="flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer text-xs font-semibold transition"
                         [ngClass]="form.type !== 'GENERAL' ? 'border-petrol-600 bg-petrol-50/70 text-petrol-800' : 'border-ink-200 bg-surface text-ink-700 hover:bg-ink-50'">
                    <input type="radio" name="formTreatmentType" [(ngModel)]="form.type" (ngModelChange)="scopeTouched = true" value="SPECIFIC" class="mt-0.5 text-petrol-600" />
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
                <input id="treatments-list-form-name" type="text" [(ngModel)]="form.name" (ngModelChange)="suggestScope()" required class="input w-full" />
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
                            @if (actsLoading()) { <li><app-loader block /></li> } @else { <li class="px-3 py-2 text-xs text-ink-500">{{ "TREATMENTS.NGAP_NO_MATCH" | translate }}</li> }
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
                          @if (c.stockItem?.unitSymbol) { <span class="text-petrol-700">({{ unitOf(c.stockItem, 1) }})</span> }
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
              <button type="button" (click)="saveTreatment()" [disabled]="!form.code || !form.name || !form.basePrice || (formCategory === NEW_TYPE && !formNewCategory.trim())" class="btn btn-primary">{{ "TREATMENTS.SAVE_TREATMENT" | translate }}</button>
            </div>
          </div>
        </div>
      }

      <!-- The clinic's treatment types: each one is a tab of the catalogue. -->
      @if (showTypes()) {
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--overlay)]">
          <div appDialog="treatment-types-title" (dialogClosed)="closeTypes()" class="card max-w-md w-full overflow-hidden shadow-2xl animate-fade-in flex flex-col max-h-[85vh]">
            <div class="px-6 py-4 border-b border-petrol-900/5 flex items-center justify-between shrink-0">
              <h2 id="treatment-types-title" class="text-lg font-bold text-ink-900">{{ "TREATMENTS.CAT.TYPES_TITLE" | translate }}</h2>
              <button [attr.aria-label]="'COMMON.CLOSE' | translate" type="button" (click)="closeTypes()" class="btn btn-ghost btn-icon">
                <app-icon name="close" [size]="18" />
              </button>
            </div>
            <div class="flex-1 overflow-y-auto p-6">
              <p class="caption">{{ "TREATMENTS.CAT.TYPES_HINT" | translate }}</p>
              <form class="mt-4 flex gap-2" (submit)="addType(); $event.preventDefault()">
                <label for="treatment-type-new" class="sr-only">{{ "TREATMENTS.CAT.TYPE_NAME" | translate }}</label>
                <input id="treatment-type-new" type="text" class="input min-w-0 flex-1" maxlength="50" name="newType" [(ngModel)]="newTypeName"
                       [placeholder]="'TREATMENTS.CAT.TYPE_PLACEHOLDER' | translate" />
                <button type="submit" class="btn btn-primary btn-sm" [disabled]="!newTypeName.trim() || typeBusy()">
                  <app-icon name="plus" [size]="15" /> {{ "TREATMENTS.CAT.TYPE_ADD" | translate }}
                </button>
              </form>
              <ul class="mt-4 space-y-1.5">
                @for (c of categories(); track c.id) {
                  <li class="flex items-center gap-2 rounded-full bg-surface py-1.5 pe-1.5 ps-4 shadow-xs">
                    @if (renamingId() === c.id) {
                      <form class="flex min-w-0 flex-1 items-center gap-1.5" (submit)="saveRename(c); $event.preventDefault()">
                        <input type="text" class="input h-8 min-w-0 flex-1" maxlength="50" name="rename" [(ngModel)]="renameValue"
                               [attr.aria-label]="'TREATMENTS.CAT.TYPE_NAME' | translate" />
                        <button type="submit" class="btn btn-primary btn-sm" [disabled]="!renameValue.trim() || typeBusy()">{{ "COMMON.SAVE" | translate }}</button>
                        <button type="button" class="btn btn-secondary btn-sm" (click)="renamingId.set(null)">{{ "COMMON.CANCEL" | translate }}</button>
                      </form>
                    } @else {
                      <span class="min-w-0 flex-1 leading-tight">
                        <span class="block truncate text-sm font-semibold">{{ c.name }}</span>
                        <span class="caption block">{{ "TREATMENTS.CAT.TYPE_COUNT" | translate: { n: countOf(c.name) } }}</span>
                      </span>
                      <button type="button" class="icon-circle" (click)="startRename(c)" [attr.aria-label]="('COMMON.EDIT' | translate) + ' ' + c.name" [title]="'COMMON.EDIT' | translate"><app-icon name="edit" [size]="14" /></button>
                      <button type="button" class="icon-circle text-critical-700" (click)="deleteType(c)" [attr.aria-label]="('COMMON.DELETE' | translate) + ' ' + c.name" [title]="'COMMON.DELETE' | translate"><app-icon name="trash" [size]="14" /></button>
                    }
                  </li>
                } @empty {
                  @if (typesLoading()) { <li><app-loader block /></li> } @else { <li class="caption py-2">{{ "TREATMENTS.CAT.NO_TYPES" | translate }}</li> }
                }
              </ul>
            </div>
          </div>
        </div>
      }

    </div>
  `,
  styles: [`
    .table-plain { background: transparent; box-shadow: none; border-radius: 0; }
    .data-table tbody tr.is-selected td { background: var(--surface-raised); }
    .data-table tbody tr.is-selected td:first-child { border-start-start-radius: var(--radius-md); border-end-start-radius: var(--radius-md); }
    .data-table tbody tr.is-selected td:last-child { border-start-end-radius: var(--radius-md); border-end-end-radius: var(--radius-md); }
    .row-name { display: block; max-width: 100%; padding: 0; border: 0; background: none; font: inherit; font-size: var(--text-sm); font-weight: 600; color: var(--text); text-align: start; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
    .panel-figure { font-size: var(--text-xl); line-height: 1.2; letter-spacing: -0.02em; white-space: nowrap; }
    .bom-row { display: grid; grid-template-columns: minmax(0, 1fr) 5.5rem 2.75rem 4.25rem 4.75rem; align-items: center; column-gap: 0.5rem; }
    .bom-line { min-height: 2.75rem; box-shadow: 0 -1px 0 rgb(var(--ink-900) / 0.06); }
    /* On a phone a material takes two lines: its name and what it costs, then the quantity, unit and unit price. */
    @media (max-width: 639.98px) {
      .bom-row { grid-template-columns: auto minmax(0, 1fr) auto; row-gap: .375rem; }
      .bom-head { display: none; }
      .bom-item { padding-block: .625rem; }
      .bom-item > :nth-child(1) { grid-area: 1 / 1 / 2 / 3; }
      .bom-item > :nth-child(2) { grid-area: 2 / 1; }
      .bom-item > :nth-child(3) { grid-area: 2 / 2; }
      .bom-item > :nth-child(4) { grid-area: 2 / 3; }
      .bom-item > :nth-child(5) { grid-area: 1 / 3; }
      .bom-line > .col-span-4 { grid-column: span 2; }
    }
    .stepper { display: grid; place-items: center; flex: none; width: 1.375rem; height: 1.375rem; border: 0; border-radius: var(--radius-full); background: var(--surface-raised); box-shadow: var(--shadow-xs); cursor: pointer; }
    .stepper:hover { background: var(--surface-inverse); color: var(--text-inverse); }
    .stepper-input { width: 2.375rem; height: 1.375rem; min-height: 0; padding: 0; border: 0; border-radius: var(--radius-full); background: var(--surface-raised); box-shadow: var(--shadow-xs); text-align: center; font: inherit; font-size: var(--text-xs); font-weight: 500; appearance: textfield; }
    .stepper-input::-webkit-inner-spin-button { appearance: none; }
    @media (pointer: coarse) { .stepper { width: 2.75rem; height: 2.75rem; } .stepper-input { width: 3rem; height: 2.75rem; } }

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

  // ── The reference's catalogue layout: table, selection, live consumptions ──

  private readonly pageLabel = inject(PageLabelService);
  /** A margin under this share of the price is flagged as a risk. */
  readonly marginTarget = 50;
  readonly category = signal('all');
  protected readonly selectedId = signal<string | null>(null);
  /** Quantities being tried in the panel, by line; saved only when the person says so. */
  private readonly draft = signal<Record<number, number>>({});
  readonly savingQty = signal(false);

  readonly rows = computed(() => this.treatments().map(t => {
    const cost = this.getConsumablesTotal(t);
    const margin = t.basePrice ? Math.round(((t.basePrice - cost) / t.basePrice) * 100) : 0;
    return { t, cost, margin, risk: margin < this.marginTarget };
  }));
  readonly atRisk = computed(() => this.rows().filter(r => r.risk).length);
  readonly shown = computed(() => {
    const tab = this.category();
    if (tab === 'all') return this.rows();
    if (tab === NO_TYPE_TAB) return this.rows().filter(r => !r.t.category?.trim());
    return this.rows().filter(r => typeKey(r.t.category) === tab);
  });
  readonly selected = computed(() => this.rows().find(r => r.t.id === this.selectedId()) ?? this.shown()[0] ?? null);

  private readonly langTick = signal(0);
  readonly categoryTabs = computed<FolderTab[]>(() => {
    this.langTick();
    const tabs: FolderTab[] = [{ value: 'all', label: this.translate.instant('TREATMENTS.CAT.ALL'), count: this.loading() ? null : this.rows().length }];
    for (const c of this.categories()) tabs.push({ value: typeKey(c.name), label: c.name, count: this.countOf(c.name) });
    const untyped = this.rows().filter(r => !r.t.category?.trim()).length;
    if (untyped && this.categories().length) tabs.push({ value: NO_TYPE_TAB, label: this.translate.instant('TREATMENTS.CAT.NO_TYPE'), count: untyped });
    return tabs;
  });

  /** How many catalogue entries carry this type. */
  countOf(name: string): number {
    const key = typeKey(name);
    return this.rows().filter(r => typeKey(r.t.category) === key).length;
  }

  // ── The clinic's treatment types ─────────────────────────────────────

  readonly categories = signal<TreatmentCategory[]>([]);
  /** True until the first answer of each list, so none says it is empty before it is known. */
  readonly loading = signal(true);
  readonly typesLoading = signal(true);
  readonly actsLoading = signal(true);
  readonly showTypes = signal(false);
  readonly typeBusy = signal(false);
  readonly renamingId = signal<string | null>(null);
  newTypeName = '';
  renameValue = '';

  openTypes(): void {
    this.newTypeName = '';
    this.renamingId.set(null);
    this.showTypes.set(true);
  }

  closeTypes(): void {
    this.showTypes.set(false);
  }

  private loadCategories(): void {
    this.stockService.getTreatmentCategories().pipe(finalize(() => this.typesLoading.set(false))).subscribe({
      next: list => {
        this.categories.set(list);
        // A tab whose type is gone falls back to every treatment.
        const tab = this.category();
        if (tab !== 'all' && tab !== NO_TYPE_TAB && !list.some(c => typeKey(c.name) === tab)) this.category.set('all');
      },
      error: () => this.categories.set([]),
    });
  }

  private failed(err: { error?: { detail?: string; message?: string } }): void {
    this.typeBusy.set(false);
    this.toast.error(err.error?.detail || this.translate.instant('TREATMENTS.CAT.TYPE_ERROR'));
  }

  addType(): void {
    const name = this.newTypeName.trim();
    if (!name || this.typeBusy()) return;
    this.typeBusy.set(true);
    this.stockService.createTreatmentCategory(name).subscribe({
      next: created => {
        this.typeBusy.set(false);
        this.newTypeName = '';
        this.toast.success(this.translate.instant('TREATMENTS.CAT.TYPE_ADDED', { name: created.name }));
        this.loadCategories();
      },
      error: err => this.failed(err),
    });
  }

  startRename(c: TreatmentCategory): void {
    this.renameValue = c.name;
    this.renamingId.set(c.id);
  }

  saveRename(c: TreatmentCategory): void {
    const name = this.renameValue.trim();
    if (!name || this.typeBusy()) return;
    if (name === c.name) { this.renamingId.set(null); return; }
    this.typeBusy.set(true);
    const wasActive = this.category() === typeKey(c.name);
    this.stockService.renameTreatmentCategory(c.id, name).subscribe({
      next: renamed => {
        this.typeBusy.set(false);
        this.renamingId.set(null);
        if (wasActive) this.category.set(typeKey(renamed.name));
        this.toast.success(this.translate.instant('TREATMENTS.CAT.TYPE_RENAMED', { name: renamed.name }));
        this.loadAllData();
      },
      error: err => this.failed(err),
    });
  }

  async deleteType(c: TreatmentCategory): Promise<void> {
    const confirmed = await this.confirmDialog.confirm(
      this.translate.instant('TREATMENTS.CAT.TYPE_DELETE_CONFIRM', { name: c.name, n: this.countOf(c.name) }),
      { danger: true, confirmLabel: this.translate.instant('COMMON.DELETE') },
    );
    if (!confirmed) return;
    this.typeBusy.set(true);
    this.stockService.deleteTreatmentCategory(c.id).subscribe({
      next: () => {
        this.typeBusy.set(false);
        this.toast.success(this.translate.instant('TREATMENTS.CAT.TYPE_DELETED', { name: c.name }));
        this.loadAllData();
      },
      error: err => this.failed(err),
    });
  }

  private setUpCatalog(): void {
    const destroy = inject(DestroyRef);
    const sub = this.translate.onLangChange.subscribe(() => this.langTick.update(n => n + 1));
    destroy.onDestroy(() => {
      sub.unsubscribe();
      this.pageLabel.clear(this);
    });
    // "Treatments, 9 in catalog": the muted half of the page title.
    effect(() => {
      this.langTick();
      const count = this.treatments().length;
      if (this.loading()) return;
      untracked(() => this.pageLabel.set(this.translate.instant('TREATMENTS.TITLE') + ',', this, this.translate.instant('TREATMENTS.CAT.IN_CATALOG', { count })));
    });
  }

  /** The sheet a phone opens for the treatment tapped. */
  protected readonly detailOpen = signal(false);

  protected open(id: string): void {
    this.select(id);
    this.detailOpen.set(true);
  }

  select(id: string): void {
    this.selectedId.set(id);
    this.draft.set({});
  }

  qty(index: number): number {
    return this.draft()[index] ?? this.selected()?.t.consumables?.[index]?.quantityUsed ?? 0;
  }

  setQty(index: number, value: number | string | null): void {
    const n = Math.max(0, Number(value) || 0);
    this.draft.update(d => ({ ...d, [index]: n }));
  }

  resetQty(): void {
    this.draft.set({});
  }

  readonly dirty = computed(() => {
    const lines = this.selected()?.t.consumables ?? [];
    return Object.entries(this.draft()).some(([i, q]) => lines[Number(i)] && lines[Number(i)].quantityUsed !== q);
  });

  /** "pc", "paires", "ml": the unit beside a quantity, in the person's language. */
  protected unitOf(item: StockItem | null | undefined, count: number): string {
    const key = unitSymbolKey(item?.unitOfMeasure);
    return key ? this.translate.instant(key, { count }) : item?.unitSymbol || '—';
  }

  readonly draftCost = computed(() => (this.selected()?.t.consumables ?? []).reduce((sum, c, i) => sum + this.qty(i) * (c.stockItem?.pricePerUse || 0), 0));
  readonly draftMargin = computed(() => {
    const price = this.selected()?.t.basePrice ?? 0;
    return price ? Math.round(((price - this.draftCost()) / price) * 100) : 0;
  });
  readonly draftRisk = computed(() => this.draftMargin() < this.marginTarget);
  readonly draftShare = computed(() => {
    const price = this.selected()?.t.basePrice ?? 0;
    return price ? Math.min(100, Math.round((this.draftCost() / price) * 100)) : 0;
  });

  /** Saves the quantities tried in the panel, through the same update the dialog uses. */
  saveQty(): void {
    const t = this.selected()?.t;
    if (!t?.id || !this.dirty()) return;
    this.savingQty.set(true);
    const consumables = (t.consumables ?? []).map((c, i) => ({
      stockItem: { id: c.stockItem.id, pricePerUse: c.stockItem.pricePerUse } as StockItem,
      quantityUsed: this.qty(i),
    }));
    this.stockService.updateTreatment(t.id, { ...t, consumables }).subscribe({
      next: () => {
        this.savingQty.set(false);
        this.draft.set({});
        this.toast.success(this.translate.instant('TREATMENTS.CAT.SAVED'));
        this.loadAllData();
      },
      error: (err) => {
        this.savingQty.set(false);
        this.toast.error(err.error?.detail || this.translate.instant('COMMON.SAVE_FAILED'));
      },
    });
  }

  constructor() {
    this.setUpCatalog();
  }

  ngOnInit() {
    this.loadAllData();
  }

  loadAllData() {
    this.ngap.acts().pipe(finalize(() => this.actsLoading.set(false))).subscribe({ next: acts => this.ngapActs.set(acts), error: () => this.ngapActs.set([]) });
    this.stockService.getTreatments().pipe(finalize(() => this.loading.set(false))).subscribe(data => this.treatments.set(data));
    this.stockService.getStockItems().subscribe(data => this.catalogItems.set(data));
    this.loadCategories();
  }

  getConsumablesTotal(t: Treatment): number {
    if (!t.consumables) return 0;
    return t.consumables.reduce((acc, curr) => acc + (curr.quantityUsed * curr.stockItem.pricePerUse), 0);
  }

  /** The tariff by number of faces: one box per count, empty means the base price applies. */
  readonly faceCounts = [1, 2, 3, 4, 5];
  faceTariff: Record<number, number | null | undefined> = {};

  /** The dialog's type: one of the clinic's, '' for none, or NEW_TYPE with a name typed beside it. */
  readonly NEW_TYPE = NEW_TYPE;
  formCategory = '';
  formNewCategory = '';
  /** Set once the person picks General or Specific themselves; until then the name may suggest it. */
  scopeTouched = false;

  /** Scaling, whitening and the like apply to the whole mouth: General, unless the person chose otherwise. */
  suggestScope(): void {
    if (this.scopeTouched || this.editMode()) return;
    this.form.type = isWholeMouth(this.form.name) ? 'GENERAL' : 'SPECIFIC';
  }

  /** The type the dialog starts on: the open tab's when it is a type. */
  private categoryForForm(current?: string | null): string {
    const name = current?.trim() || this.categories().find(c => typeKey(c.name) === this.category())?.name || '';
    const known = this.categories().find(c => typeKey(c.name) === typeKey(name));
    return known ? known.name : name ? NEW_TYPE : '';
  }

  openAddModal() {
    this.editMode.set(false);
    this.faceTariff = {};
    this.form = {
      code: '',
      name: '',
      basePrice: 0,
      type: 'SPECIFIC'
    };
    this.scopeTouched = false;
    this.formCategory = this.categoryForForm();
    this.formNewCategory = '';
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
    this.detailOpen.set(false);
    this.editMode.set(true);
    this.form = { ...t, type: t.type || 'SPECIFIC' };
    this.scopeTouched = true;
    this.formCategory = this.categoryForForm(t.category);
    this.formNewCategory = this.formCategory === NEW_TYPE ? (t.category ?? '') : '';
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
    // The server adds a new type to the clinic's list as the treatment is saved.
    this.form.category = (this.formCategory === NEW_TYPE ? this.formNewCategory : this.formCategory).trim() || undefined;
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
        this.detailOpen.set(false);
        this.toast.success(this.translate.instant('TREATMENTS.UI.DELETED'));
        this.loadAllData();
      },
      error: (err) => {
        this.toast.error(err.error?.detail || this.translate.instant('TREATMENTS.DELETE_FAILED'));
      }
    });
  }
}
