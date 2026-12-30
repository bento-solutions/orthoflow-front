import { IconComponent } from '../../../../shared/ui/icon.component';
import { PageHeaderComponent } from '../../../../shared/ui/page-header.component';
import { AppDatePipe } from '../../../../shared/pipes/app-date.pipe';
import { MoneyPipe } from '../../../../shared/pipes/money.pipe';
import { Component, DestroyRef, signal, computed, effect, inject, untracked, OnInit, OnDestroy } from '@angular/core';
import { FolderTab, FolderTabsComponent } from '../../../../shared/ui/folder-tabs.component';
import { CardHeaderComponent } from '../../../../shared/ui/card-header.component';
import { AssistantPillComponent } from '../../../../shared/ui/assistant-pill.component';
import { PageLabelService } from '../../../../core/services/page-label.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subject, debounceTime, distinctUntilChanged, finalize, takeUntil } from 'rxjs';
import { StockService, StockItemRequestPayload } from '../../../../core/services/stock.service';
import {
  StockItem, StockCategory, Supplier, StockMovement, MovementType,
  STOCK_CATEGORIES, MOVEMENT_TYPES, SOURCE_TYPE_LABELS, UNIT_OPTIONS, UNIT_SYMBOL_LABELS, movementNote, stockDelta
} from '../../../../core/models/stock.model';
import { RouterLinkActive } from '@angular/router';
import { ConfirmDialogService } from '../../../../core/services/confirm-dialog.service';
import { ToastService } from '../../../../core/services/toast.service';
import { DialogDirective } from '../../../../shared/ui/dialog.directive';
import { LoaderComponent } from '../../../../shared/ui/loader.component';

@Component({
  selector: 'app-stock-dashboard',
  standalone: true,
  imports: [LoaderComponent, IconComponent, PageHeaderComponent, FolderTabsComponent, CardHeaderComponent, AssistantPillComponent, AppDatePipe, MoneyPipe, DialogDirective, CommonModule, FormsModule, TranslateModule],
  template: `
    <div>
      <app-page-header />

      <!-- The reference's Inventory module: stock per material, low stock flagged, the consumption log beside it. -->
      <div class="mt-3 grid items-start gap-3" [class.with-side]="activeTab() === 'catalog'">
      <app-folder-tabs class="min-w-0" [tabs]="stockTabs()" [active]="tabValue()" (activeChange)="pickTab($event)">
        <ng-container tabs-end>
          @if (kpiLowStock() + kpiOutOfStock() > 0) {
            <app-assistant-pill (run)="pickTab('low')" [label]="'STOCK.INV.REORDER' | translate: { count: kpiLowStock() + kpiOutOfStock() }" />
          }
          <button type="button" class="btn btn-primary btn-sm" (click)="openAddModal()">
            <app-icon name="plus" [size]="15" /> {{ "STOCK.ADD_NEW_ITEM" | translate }}
          </button>
        </ng-container>

      <!-- Content Views -->
      @if (activeTab() === 'catalog') {
        <div class="min-h-[35rem] pb-4">
          <div class="px-4 pt-3.5">
            <app-card-header icon="box" [title]="'STOCK.INV.STOCK' | translate"
                             [subtitle]="'STOCK.INV.STOCK_SUB' | translate: { count: kpiTotalItems(), low: kpiLowStock() + kpiOutOfStock() }" [loading]="itemsLoading()" />
          </div>
          <section class="flex flex-wrap gap-x-8 gap-y-2 px-5 pt-3">
            <div><p class="panel-figure">{{ itemsLoading() ? '–' : kpiTotalItems() }}</p><p class="caption mt-0.5">{{ "STOCK.TOTAL_ITEMS" | translate }}</p></div>
            <div><p class="panel-figure" [class.text-critical-700]="kpiOutOfStock() > 0">{{ itemsLoading() ? '–' : kpiOutOfStock() }}</p><p class="caption mt-0.5">{{ "STOCK.OUT_OF_STOCK" | translate }}</p></div>
            <div><p class="panel-figure" [class.text-critical-700]="kpiLowStock() > 0">{{ itemsLoading() ? '–' : kpiLowStock() }}</p><p class="caption mt-0.5">{{ "STOCK.LOW_STOCK" | translate }}</p></div>
            <div><p class="panel-figure">{{ itemsLoading() ? '–' : (kpiValuation() | money) }}</p><p class="caption mt-0.5">{{ "STOCK.VALUATION" | translate }}</p></div>
          </section>

          <!-- Filters & Search Bar -->
          <div class="flex flex-col gap-2 px-4 pb-2 pt-4 md:flex-row md:items-center md:justify-between">
            <label class="search max-w-md w-full">
              <app-icon name="search" [size]="16" />
              <input
                id="catalog-search" [attr.aria-label]="'STOCK.UI.SEARCH_CATALOG' | translate"
                type="text"
                [ngModel]="catalogSearchValue"
                (ngModelChange)="onCatalogSearchChange($event)"
                [placeholder]="'STOCK.UI.SEARCH_CATALOG' | translate"
                class="input"
              />
            </label>

            <div class="flex items-center gap-2 self-end">
              <label class="sr-only" for="catalog-category">{{ 'STOCK.CATEGORY' | translate }}</label>
              <select
                id="catalog-category"
                [ngModel]="catalogCategory()"
                (ngModelChange)="onCatalogCategoryChange($event)"
                class="select w-auto"
              >
                @for (cat of stockCategories; track cat.value) {
                  <option [value]="cat.value">{{ cat.label | translate }}</option>
                }
              </select>
              <label class="sr-only" for="catalog-sort">{{ 'PAT.SORT' | translate }}</label>
              <select id="catalog-sort" class="select w-auto" [ngModel]="catalogSortBy()" (ngModelChange)="sortCatalog($event)">
                <option value="name">{{ 'STOCK.UI.ITEM_NAME' | translate }}</option>
                <option value="sku">{{ 'STOCK.UI.SKU_CODE' | translate }}</option>
                <option value="category">{{ 'STOCK.UI.CATEGORY' | translate }}</option>
                <option value="currentStock">{{ 'STOCK.UI.AVAILABLE' | translate }}</option>
                <option value="purchasePrice">{{ 'STOCK.UI.UNIT_COST' | translate }}</option>
                <option value="pricePerUse">{{ 'STOCK.UI.USAGE_COST' | translate }}</option>
              </select>
            </div>
          </div>

          <!-- Catalog Table -->
          <div class="table-wrap table-plain">
            <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col" [attr.aria-sort]="ariaSort('catalog','name')">
                    <button type="button" class="sort-button group" (click)="sortCatalog('name')">{{ 'STOCK.INV.MATERIAL' | translate }}</button>
                  </th>
                  <th scope="col" [attr.aria-sort]="ariaSort('catalog','currentStock')">
                    <button type="button" class="sort-button group" (click)="sortCatalog('currentStock')">{{ 'STOCK.INV.ON_HAND' | translate }}</button>
                  </th>
                  <th scope="col">{{ 'STOCK.INV.REORDER_POINT' | translate }}</th>
                  <th scope="col">{{ 'STOCK.INV.DAYS_COVER' | translate }}</th>
                  <th scope="col">{{ 'STOCK.UI.SUPPLIER' | translate }}</th>
                  <th scope="col">{{ 'COMMON.STATUS' | translate }}</th>
                  <th scope="col" class="cell-actions"><span class="sr-only">{{ 'COMMON.ACTIONS' | translate }}</span></th>
                </tr>
              </thead>
              <tbody>
                @for (item of shownItems(); track item.id) {
                  <tr>
                    <td>
                      <span class="block leading-tight">
                        <span class="block truncate text-sm font-semibold">{{ item.name }}</span>
                        <span class="caption block truncate">
                          <span class="ltr-data">{{ item.sku }}</span> · {{ ('STOCK.CATEGORIES.' + item.category) | translate }} · {{ item.purchasePrice | money }} /{{ item.unitSize }} · {{ item.pricePerUse | money }}
                        </span>
                      </span>
                    </td>
                    <td>
                      <span class="font-semibold" [class.text-critical-700]="item.currentStock <= item.minimumStock">
                        @if (item.packCount > 0) {
                          <!-- Nobody counts a shelf in millilitres: lead with the bottles. -->
                          <span class="block">{{ item.packCount }} × {{ item.unitLabel }}</span>
                          <span class="caption block font-normal">
                            {{ item.currentStock }} {{ unitOf(item) }}@if (item.packRemainder > 0) { · {{ 'STOCK.PACK_OPEN' | translate: { qty: item.packRemainder, unit: unitOf(item) } }} }
                          </span>
                        } @else {
                          {{ item.currentStock }} <span class="font-normal opacity-70">{{ unitOf(item) }}</span>
                        }
                        @if (item.usesPerUnit > 1) {
                          <span class="pill pill-active ms-1" [title]="'STOCK.UI.USES_IN_SERVICE' | translate">{{ item.usesOnCurrentUnit }}/{{ item.usesPerUnit }}</span>
                        }
                      </span>
                    </td>
                    <td>{{ item.minimumStock }}</td>
                    <td>
                      @if (daysOfCover(item); as d) { <span [class.text-critical-700]="item.currentStock <= item.minimumStock">{{ 'STOCK.INV.DAYS' | translate: { days: d } }}</span> } @else { <span class="text-ink-500">—</span> }
                    </td>
                    <td>{{ item.supplier?.name || '—' }}</td>
                    <td>
                      @if (item.currentStock === 0) {
                        <span class="pill pill-critical">{{ 'STOCK.UI.EMPTY' | translate }}</span>
                      } @else if (item.currentStock <= item.minimumStock) {
                        <span class="pill pill-attention">{{ 'STOCK.INV.LOW' | translate }}</span>
                      } @else {
                        <span class="pill pill-idle">{{ 'STOCK.INV.IN_STOCK' | translate }}</span>
                      }
                    </td>
                    <td class="cell-actions">
                      <div class="flex items-center justify-end gap-1.5">
                        <button type="button" (click)="openAdjustmentModal(item)" class="btn btn-secondary btn-xs">
                          {{ 'STOCK.UI.ADJUST' | translate }}
                        </button>
                        <button type="button" (click)="openEditModal(item)" [attr.aria-label]="('COMMON.EDIT' | translate) + ' — ' + item.name" [title]="'COMMON.EDIT' | translate" class="icon-circle icon-circle-sm"><app-icon name="edit" [size]="13" /></button>
                        <button type="button" (click)="deleteItem(item)" [attr.aria-label]="('COMMON.DELETE' | translate) + ' — ' + item.name" [title]="'COMMON.DELETE' | translate" class="icon-circle icon-circle-sm text-critical-700"><app-icon name="trash" [size]="13" /></button>
                      </div>
                    </td>
                  </tr>
                } @empty {
                  @if (itemsLoading()) { <tr><td colspan="7"><app-loader block /></td></tr> } @else {
                  <tr>
                    <td colspan="7" class="p-8 text-center text-ink-500">{{ 'STOCK.UI.NO_ITEMS' | translate }}</td>
                  </tr>
                  }
                }
              </tbody>
            </table>
            </div>
          </div>
        </div>

      } @else if (activeTab() === 'movements') {

        <!-- Movements {{ "STOCK.MOVEMENTS" | translate }} -->
        <div class="card overflow-hidden">

          <!-- Movements filter bar -->
          <div class="p-4 border-b border-petrol-900/5 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-petrol-900/[0.01]">
            <div class="flex items-center gap-2">
              <h2 class="text-base font-bold text-ink-900">{{ "STOCK.MOVEMENTS" | translate }}</h2>
              <span class="text-xs text-ink-500 font-medium hidden md:inline">{{ 'STOCK.UI.MOVES_SUBTITLE' | translate }}</span>
            </div>
            <div class="flex flex-col sm:flex-row items-center gap-3">
              <div class="relative w-full sm:w-64">
                <span class="absolute inset-y-0 start-0 ps-3 flex items-center text-ink-500">
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                </span>
                <input
                  id="movements-search" [attr.aria-label]="'STOCK.UI.SEARCH_MOVES' | translate"
                  type="text"
                  [ngModel]="movSearchValue"
                  (ngModelChange)="onMovSearchChange($event)"
                  [placeholder]="'STOCK.UI.SEARCH_MOVES' | translate"
                  class="input w-full"
                />
              </div>
              <select
                id="movements-type" [attr.aria-label]="'COMMON.TYPE' | translate"
                [ngModel]="movType()"
                (ngModelChange)="onMovTypeChange($event)"
                class="select w-full sm:w-auto"
              >
                @for (t of movementTypes; track t.value) {
                  <option [value]="t.value">{{ t.label | translate }}</option>
                }
              </select>
            </div>
          </div>

          <div class="overflow-x-auto">
            <table class="w-full text-start border-collapse text-sm">
              <thead>
                <tr class="bg-petrol-900/[0.02] text-ink-500 font-semibold border-b border-petrol-900/5">
                  <th scope="col" class="p-4" [attr.aria-sort]="ariaSort('mov','createdAt')">
                    <button type="button" class="sort-button group" (click)="sortMovements('createdAt')">{{ 'STOCK.UI.TIMESTAMP' | translate }} <span aria-hidden="true" class="opacity-50 group-hover:opacity-100">{{ getSortIcon('mov','createdAt') }}</span></button>
                  </th>
                  <th scope="col" class="p-4" [attr.aria-sort]="ariaSort('mov','stockItem')">
                    <button type="button" class="sort-button group" (click)="sortMovements('stockItem')">{{ 'STOCK.UI.ITEM_AND_CODE' | translate }} <span aria-hidden="true" class="opacity-50 group-hover:opacity-100">{{ getSortIcon('mov','stockItem') }}</span></button>
                  </th>
                  <th scope="col" class="p-4" [attr.aria-sort]="ariaSort('mov','movementType')">
                    <button type="button" class="sort-button group" (click)="sortMovements('movementType')">{{ 'COMMON.TYPE' | translate }} <span aria-hidden="true" class="opacity-50 group-hover:opacity-100">{{ getSortIcon('mov','movementType') }}</span></button>
                  </th>
                  <th scope="col" class="p-4 text-center" [attr.aria-sort]="ariaSort('mov','quantity')">
                    <button type="button" class="sort-button group justify-center" (click)="sortMovements('quantity')">{{ 'STOCK.UI.QTY_DELTA' | translate }} <span aria-hidden="true" class="opacity-50 group-hover:opacity-100">{{ getSortIcon('mov','quantity') }}</span></button>
                  </th>
                  <th scope="col" class="p-4 text-center" [attr.aria-sort]="ariaSort('mov','quantityBefore')">
                    <button type="button" class="sort-button group justify-center" (click)="sortMovements('quantityBefore')">{{ 'STOCK.UI.BEFORE' | translate }} <span aria-hidden="true" class="opacity-50 group-hover:opacity-100">{{ getSortIcon('mov','quantityBefore') }}</span></button>
                  </th>
                  <th scope="col" class="p-4 text-center" [attr.aria-sort]="ariaSort('mov','quantityAfter')">
                    <button type="button" class="sort-button group justify-center" (click)="sortMovements('quantityAfter')">{{ 'STOCK.UI.AFTER' | translate }} <span aria-hidden="true" class="opacity-50 group-hover:opacity-100">{{ getSortIcon('mov','quantityAfter') }}</span></button>
                  </th>
                  <th scope="col" class="p-4" [attr.aria-sort]="ariaSort('mov','sourceReference')">
                    <button type="button" class="sort-button group" (click)="sortMovements('sourceReference')">{{ 'STOCK.UI.SOURCE_REF' | translate }} <span aria-hidden="true" class="opacity-50 group-hover:opacity-100">{{ getSortIcon('mov','sourceReference') }}</span></button>
                  </th>
                  <th scope="col" class="p-4">{{ 'COMMON.NOTES' | translate }}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-petrol-900/5">
                @for (mov of movements(); track mov.id) {
                  <tr class="hover:bg-petrol-900/[0.01] transition">
                    <td class="p-4 text-xs font-mono text-ink-600">{{ mov.createdAt | appDate:'datetime' }}</td>
                    <td class="p-4">
                      <div class="font-bold text-ink-900">{{ mov.stockItem?.name }}</div>
                      <div class="text-xs text-ink-500">{{ 'STOCK.UI.SKU' | translate }} {{ mov.stockItem?.sku }}</div>
                    </td>
                    <td class="p-4">
                      <span class="px-2.5 py-1 text-xs font-semibold rounded-full border" [ngClass]="getMovementTypeClasses(mov.movementType)">
                        {{ 'STOCK.MOVEMENT_TYPES.' + mov.movementType | translate }}
                      </span>
                    </td>
                    <td class="p-4 text-center font-bold" [class.text-positive-700]="delta(mov) > 0" [class.text-critical-700]="delta(mov) < 0">
                      {{ signed(delta(mov)) }}
                    </td>
                    <td class="p-4 text-center text-ink-600 font-medium">{{ mov.quantityBefore }}</td>
                    <td class="p-4 text-center text-ink-700 font-bold">{{ mov.quantityAfter }}</td>
                    <td class="p-4">
                      <div class="flex items-center gap-1.5">
                        <span class="px-2 py-0.5 bg-ink-50 border border-ink-100 rounded text-xs font-bold text-ink-500">{{ sourceLabel(mov) | translate }}</span>
                        <span class="font-semibold text-xs text-ink-700">{{ sourceReference(mov) }}</span>
                      </div>
                    </td>
                    <td class="p-4 text-ink-500 max-w-xs truncate" [title]="noteOf(mov)">{{ noteOf(mov) || '-' }}</td>
                  </tr>
                } @empty {
                  @if (movementsLoading()) { <tr><td colspan="8"><app-loader block /></td></tr> } @else {
                  <tr>
                    <td colspan="8" class="p-8 text-center text-ink-500">{{ 'STOCK.UI.NO_MOVES' | translate }}</td>
                  </tr>
                  }
                }
              </tbody>
            </table>
          </div>
        </div>

      } @else if (activeTab() === 'suppliers') {
        
        <!-- {{ "STOCK.SUPPLIER" | translate }} Tab -->
        <div class="card overflow-hidden">
          
          <div class="p-4 border-b border-petrol-900/5 flex items-center justify-between bg-petrol-900/[0.01]">
            <div>
              <h2 class="text-base font-bold text-ink-900">{{ "STOCK.SUPPLIER" | translate }}</h2>
              <p class="text-xs text-ink-500">{{ 'STOCK.UI.SUPPLIERS_SUBTITLE' | translate }}</p>
            </div>
            <button type="button" (click)="openAddSupplierModal()" class="btn btn-primary btn-sm">
              {{ 'STOCK.UI.ADD_SUPPLIER' | translate }}
            </button>
          </div>

          <div class="overflow-x-auto">
            <table class="w-full text-start border-collapse text-sm">
              <thead>
                <tr class="bg-petrol-900/[0.02] text-ink-500 font-semibold border-b border-petrol-900/5">
                  <th scope="col" class="p-4">{{ 'STOCK.UI.COMPANY' | translate }}</th>
                  <th scope="col" class="p-4">{{ 'STOCK.UI.CONTACT_PERSON' | translate }}</th>
                  <th scope="col" class="p-4">{{ 'STOCK.UI.EMAIL' | translate }}</th>
                  <th scope="col" class="p-4">{{ 'STOCK.UI.PHONE' | translate }}</th>
                  <th scope="col" class="p-4">{{ 'STOCK.UI.ADDRESS' | translate }}</th>
                  <th scope="col" class="p-4 text-end">{{ 'COMMON.ACTIONS' | translate }}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-petrol-900/5">
                @for (sup of suppliers(); track sup.id) {
                  <tr class="hover:bg-petrol-900/[0.01] transition">
                    <td class="p-4 font-bold text-ink-900">{{ sup.name }}</td>
                    <td class="p-4 text-ink-700 font-medium">{{ sup.contactName || '-' }}</td>
                    <td class="p-4 text-ink-500 font-medium"><span class="ltr-data">{{ sup.email || '-' }}</span></td>
                    <td class="p-4 text-ink-500 font-medium"><span class="ltr-data">{{ sup.phone || '-' }}</span></td>
                    <td class="p-4 text-ink-500 max-w-xs truncate" [title]="sup.address">{{ sup.address || '-' }}</td>
                    <td class="p-4 text-end">
                      <div class="flex items-center justify-end gap-2">
                        <button type="button" (click)="openEditSupplierModal(sup)" [attr.aria-label]="('COMMON.EDIT' | translate) + ' — ' + sup.name" [title]="'COMMON.EDIT' | translate" class="btn btn-ghost btn-icon">
                          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>
                        </button>
                        <button type="button" (click)="deleteSupplier(sup)" [attr.aria-label]="('COMMON.DELETE' | translate) + ' — ' + sup.name" [title]="'COMMON.DELETE' | translate" class="btn btn-ghost btn-icon text-critical-700">
                          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                } @empty {
                  @if (suppliersLoading()) { <tr><td colspan="6"><app-loader block /></td></tr> } @else {
                  <tr>
                    <td colspan="6" class="p-8 text-center text-ink-500">{{ 'STOCK.UI.NO_SUPPLIERS' | translate }}</td>
                  </tr>
                  }
                }
              </tbody>
            </table>
          </div>
        </div>

      } @else if (activeTab() === 'reconciliation') {

        <!-- Physical Count & Reconciliation Tab (BR08) -->
        <div class="space-y-6">
          
          @if (countsLoading()) {
            <app-loader block class="min-h-[35rem]" />
          } @else if (activeCountSession()) {
            
            <!-- Active Count Session Form -->
            <div class="card overflow-hidden animate-fade-in">
              <div class="p-6 border-b border-petrol-900/5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-petrol-900/[0.01]">
                <div>
                  <div class="flex items-center gap-2 mb-1">
                    <span class="px-2.5 py-0.5 bg-petrol-50 text-petrol-700 border border-petrol-100 font-mono text-xs font-bold rounded-lg uppercase">
                      {{ ('STATUS.' + activeCountSession().status) | translate }}
                    </span>
                    <h2 class="text-lg font-bold text-ink-900 leading-none">{{ 'STOCK.UI.COUNT_ACTIVE' | translate }}</h2>
                  </div>
                  <p class="text-xs text-ink-500 font-semibold">{{ 'STOCK.UI.FROZEN_ON' | translate }} <span class="font-bold text-ink-500">{{ activeCountSession().createdAt | appDate:'datetime' }}</span></p>
                </div>
                
                <div class="flex items-center gap-2">
                  <button type="button" (click)="cancelReconciliation()" class="btn btn-danger-ghost btn-sm">
                    {{ 'STOCK.UI.CANCEL_COUNT' | translate }}
                  </button>
                  <button type="button" (click)="saveDraftCounts()" class="btn btn-secondary btn-sm">
                    {{ 'STOCK.UI.SAVE_DRAFT' | translate }}
                  </button>
                  <button type="button" (click)="postReconciliation()" class="btn btn-primary btn-sm">
                    {{ 'STOCK.UI.POST_COUNT' | translate }}
                  </button>
                </div>
              </div>

              <!-- Lines Table -->
              <div class="overflow-x-auto">
                <table class="w-full text-start border-collapse text-sm">
                  <thead>
                    <tr class="bg-petrol-900/[0.02] text-ink-500 font-semibold border-b border-petrol-900/5">
                      <th scope="col" class="p-4">{{ 'STOCK.UI.SKU' | translate }}</th>
                      <th scope="col" class="p-4">{{ 'STOCK.UI.ITEM_NAME' | translate }}</th>
                      <th scope="col" class="p-4 text-center">{{ 'STOCK.UI.THEORETICAL' | translate }}</th>
                      <th scope="col" class="p-4 text-center" style="width: 150px;">{{ 'STOCK.UI.PHYSICAL' | translate }}</th>
                      <th scope="col" class="p-4 text-center">{{ 'STOCK.UI.QTY_VARIANCE' | translate }}</th>
                      <th scope="col" class="p-4 text-end">{{ 'STOCK.UI.UNIT_PRICE' | translate }}</th>
                      <th scope="col" class="p-4 text-end">{{ 'STOCK.UI.COST_VARIANCE' | translate }}</th>
                      <th scope="col" class="p-4">{{ 'STOCK.UI.REMARKS' | translate }}</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-petrol-900/5 font-medium">
                    @for (line of activeCountSession().lines; track line.id) {
                      <tr class="hover:bg-petrol-900/[0.01] transition">
                        <td class="p-4 font-mono text-xs text-ink-600">{{ line.stockItem.sku }}</td>
                        <td class="p-4 text-ink-900 font-bold">{{ line.stockItem.name }}</td>
                        <td class="p-4 text-center font-mono text-ink-500">{{ line.theoreticalQuantity }}</td>
                        <td class="p-4 text-center">
                          <input [attr.aria-label]="'STOCK.UI.PHYSICAL' | translate" type="number" [(ngModel)]="physicalCountsMap[line.stockItem.id].physicalQuantity" min="0" step="any" class="input w-full text-center font-mono" />
                        </td>
                        <td class="p-4 text-center font-mono">
                          @let qVar = calculateLineVariance(line.theoreticalQuantity, line.stockItem.id);
                          <span class="px-2 py-0.5 rounded text-xs font-bold" [ngClass]="qVar > 0 ? 'bg-positive-50 text-positive-700 border border-positive-100' : qVar < 0 ? 'bg-critical-50 text-critical-700 border border-critical-100' : 'bg-ink-50 text-ink-400 border border-ink-100'">
                            {{ qVar > 0 ? '+' : '' }}{{ qVar }}
                          </span>
                        </td>
                        <td class="p-4 text-end text-ink-500">{{ line.stockItem.purchasePrice | money }}</td>
                        <td class="p-4 text-end font-bold font-mono">
                          @let cVar = calculateLineCostVariance(line.theoreticalQuantity, line.stockItem.purchasePrice, line.stockItem.id);
                          <span [ngClass]="cVar > 0 ? 'text-positive-700' : cVar < 0 ? 'text-critical-700' : 'text-ink-500'">
                            {{ cVar > 0 ? '+' : '' }}{{ cVar | money }}
                          </span>
                        </td>
                        <td class="p-4">
                          <input [attr.aria-label]="'STOCK.UI.REMARKS' | translate" type="text" [(ngModel)]="physicalCountsMap[line.stockItem.id].notes" [placeholder]="'STOCK.UI.VARIANCE_REASON' | translate" class="input w-full" />
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>

              <!-- Cumulative Impact Bar -->
              <div class="p-4 bg-ink-50 border-t border-petrol-900/5 flex items-center justify-between font-bold text-xs text-ink-900 uppercase tracking-wider">
                <span>{{ 'STOCK.UI.VARIANCE_SUMMARY' | translate }}</span>
                <div class="flex items-center gap-6 font-mono normal-case">
                  <div>
                    <span class="text-ink-500 uppercase text-xs tracking-wide block">{{ 'STOCK.UI.TOTAL_QTY_VARIANCE' | translate }}</span>
                    <span class="text-sm font-extrabold" [ngClass]="getRunningVarianceSum().qty > 0 ? 'text-positive-700' : getRunningVarianceSum().qty < 0 ? 'text-critical-700' : 'text-ink-900'">
                      {{ getRunningVarianceSum().qty > 0 ? '+' : '' }}{{ getRunningVarianceSum().qty }}
                    </span>
                  </div>
                  <div>
                    <span class="text-ink-500 uppercase text-xs tracking-wide block">{{ 'STOCK.UI.COST_IMPACT' | translate }}</span>
                    <span class="text-sm font-extrabold" [ngClass]="getRunningVarianceSum().cost > 0 ? 'text-positive-700' : getRunningVarianceSum().cost < 0 ? 'text-critical-700' : 'text-ink-900'">
                      {{ getRunningVarianceSum().cost > 0 ? '+' : '' }}{{ getRunningVarianceSum().cost | money }}
                    </span>
                  </div>
                </div>
              </div>
            </div>

          @} @else {
            
            <!-- Create Count Session (BR08 counting session setup) -->
            <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
              
              <!-- Setup session card -->
              <div class="card p-6 space-y-4">
                <div>
                  <h2 class="text-lg font-bold text-ink-900">{{ 'STOCK.UI.NEW_COUNT' | translate }}</h2>
                  <p class="text-xs text-ink-500">{{ 'STOCK.UI.NEW_COUNT_HINT' | translate }}</p>
                </div>

                <div class="space-y-2">
                  <label for="stock-dashboard-reconciliationNotes" class="block text-xs font-bold text-ink-500 uppercase">{{ 'STOCK.UI.COUNT_NOTES' | translate }}</label>
                  <textarea id="stock-dashboard-reconciliationNotes" [(ngModel)]="reconciliationNotes" [placeholder]="'STOCK.UI.COUNT_NOTES_HINT' | translate" rows="3" class="textarea w-full"></textarea>
                </div>

                <button type="button" (click)="startCountSession()" class="btn btn-primary btn-sm w-full justify-center">
                  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z"></path><path d="m9 12 2 2 4-4"></path></svg>
                  {{ 'STOCK.UI.START_COUNT' | translate }}
                </button>
              </div>

              <!-- Past Sessions List -->
              <div class="card lg:col-span-2 overflow-hidden flex flex-col">
                <div class="p-4 border-b border-petrol-900/5 bg-petrol-900/[0.01]">
                  <h2 class="text-base font-bold text-ink-900">{{ 'STOCK.UI.COUNT_HISTORY' | translate }}</h2>
                  <p class="text-xs text-ink-500">{{ 'STOCK.UI.COUNT_HISTORY_HINT' | translate }}</p>
                </div>

                <div class="overflow-x-auto flex-1">
                  <table class="w-full text-start border-collapse text-sm">
                    <thead>
                      <tr class="bg-petrol-900/[0.02] text-ink-500 font-semibold border-b border-petrol-900/5">
                        <th scope="col" class="p-4">{{ 'STOCK.UI.COUNT_ID' | translate }}</th>
                        <th scope="col" class="p-4">{{ 'COMMON.STATUS' | translate }}</th>
                        <th scope="col" class="p-4">{{ 'STOCK.UI.FROZEN_DATE' | translate }}</th>
                        <th scope="col" class="p-4 text-center">{{ 'STOCK.UI.QTY_VARIANCE' | translate }}</th>
                        <th scope="col" class="p-4 text-end">{{ 'STOCK.UI.COST_VARIANCE' | translate }}</th>
                        <th scope="col" class="p-4">{{ 'STOCK.UI.VALIDATED_BY' | translate }}</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-petrol-900/5 font-semibold">
                      @for (sess of countSessions(); track sess.id) {
                        <tr class="hover:bg-petrol-900/[0.01] transition text-xs font-semibold">
                          <td class="p-4 font-mono text-ink-900">{{ sess.sessionNumber || sess.id.substring(0,8) }}</td>
                          <td class="p-4">
                            <span class="px-2 py-0.5 rounded text-xs font-bold border" [ngClass]="sess.status === 'VALIDATED' ? 'bg-positive-50 text-positive-700 border-positive-100' : 'bg-critical-50 text-critical-700 border-critical-100'">
                              {{ ('STATUS.' + sess.status) | translate }}
                            </span>
                          </td>
                          <td class="p-4 text-ink-500">{{ sess.createdAt | appDate:'datetime' }}</td>
                          <td class="p-4 text-center font-mono" [ngClass]="sess.totalQuantityVariance > 0 ? 'text-positive-700' : sess.totalQuantityVariance < 0 ? 'text-critical-700' : 'text-ink-500'">
                            {{ sess.totalQuantityVariance > 0 ? '+' : '' }}{{ sess.totalQuantityVariance || 0 }}
                          </td>
                          <td class="p-4 text-end font-bold font-mono" [ngClass]="sess.totalCostVariance > 0 ? 'text-positive-700' : sess.totalCostVariance < 0 ? 'text-critical-700' : 'text-ink-500'">
                            {{ sess.totalCostVariance > 0 ? '+' : '' }}{{ (sess.totalCostVariance || 0) | money }}
                          </td>
                          <td class="p-4 text-ink-500">{{ sess.validatedBy || '-' }}</td>
                        </tr>
                      } @empty {
                        <tr>
                          <td colspan="6" class="p-8 text-center text-ink-500">{{ 'STOCK.UI.NO_COUNTS' | translate }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </div>

            </div>

          }

        </div>

      }

      </app-folder-tabs>

      <!-- What left the shelves lately, and for what. -->
      @if (activeTab() === 'catalog') {
        <section class="card px-4 pb-4 pt-3.5 xl:mt-[2.625rem]">
          <app-card-header icon="clipboard" [title]="'STOCK.INV.LOG' | translate" [subtitle]="'STOCK.INV.LOG_SUB' | translate: { count: consumptionLog().length }" [loading]="movementsLoading()">
            <button type="button" class="icon-circle" (click)="activeTab.set('movements')" [attr.aria-label]="'STOCK.MOVEMENTS' | translate" [title]="'STOCK.MOVEMENTS' | translate"><app-icon name="arrow-up-right" [size]="15" class="rtl:-scale-x-100" /></button>
          </app-card-header>
          <ul class="mt-3">
            @for (mov of consumptionLog(); track mov.id) {
              <li class="log-line">
                <span class="caption w-[4.25rem] shrink-0">{{ mov.createdAt | appDate:'datetime' }}</span>
                <span class="min-w-0 flex-1 leading-tight">
                  <span class="block truncate text-sm font-semibold">{{ mov.stockItem?.name }}</span>
                  <span class="caption block truncate">{{ sourceLabel(mov) | translate }} {{ sourceReference(mov) }}</span>
                </span>
                <span class="shrink-0 text-sm font-medium">{{ signed(delta(mov)) }} <span class="text-ink-500">{{ unitOf(mov.stockItem) }}</span></span>
              </li>
            } @empty {
              @if (movementsLoading()) { <li><app-loader block /></li> } @else { <li class="caption px-1 py-2">{{ 'STOCK.UI.NO_MOVES' | translate }}</li> }
            }
          </ul>
        </section>
      }
      </div>

      <!-- Add/Edit Stock Item Modal -->
      @if (showItemModal()) {
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-petrol-900/60 backdrop-blur-sm">
          <div appDialog="stock-item-title" (dialogClosed)="closeItemModal()" class="card max-w-lg w-full overflow-hidden shadow-2xl animate-fade-in">
            <div class="px-6 py-4 border-b border-petrol-900/5 flex items-center justify-between bg-petrol-900/[0.01]">
              <h2 id="stock-item-title" class="text-lg font-bold text-ink-900">{{ (editMode() ? 'STOCK.UI.EDIT_ITEM' : 'STOCK.UI.ADD_ITEM') | translate }}</h2>
              <button [attr.aria-label]="'COMMON.CLOSE' | translate" type="button" (click)="closeItemModal()" class="btn btn-ghost btn-icon">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            </div>
            
            <form (submit)="saveItem()" class="p-6 space-y-4">
              <div class="grid grid-cols-2 gap-4">
                <div>
                  <label for="stock-dashboard-itemForm-name" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.ITEM_NAME' | translate }} <span aria-hidden="true">*</span></label>
                  <input id="stock-dashboard-itemForm-name" type="text" [(ngModel)]="itemForm.name" name="name" required class="input w-full" />
                </div>
                <div>
                  <label for="stock-dashboard-itemForm-sku" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.SKU_FIELD' | translate }} <span aria-hidden="true">*</span></label>
                  <input id="stock-dashboard-itemForm-sku" type="text" [(ngModel)]="itemForm.sku" name="sku" required class="input w-full font-mono" />
                </div>
              </div>

              <div class="grid grid-cols-2 gap-4">
                <div>
                  <label for="stock-dashboard-itemForm-category" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.CATEGORY' | translate }} <span aria-hidden="true">*</span></label>
                  <select id="stock-dashboard-itemForm-category" [(ngModel)]="itemForm.category" name="category" required class="select w-full">
                    @for (cat of stockCategoriesNoAll; track cat.value) {
                      <option [value]="cat.value">{{ cat.label | translate }}</option>
                    }
                  </select>
                </div>
                <div>
                  <label for="stock-dashboard-selectedSupplierId" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.SUPPLIER' | translate }} <span aria-hidden="true">*</span></label>
                  <select id="stock-dashboard-selectedSupplierId" [(ngModel)]="selectedSupplierId" name="supplierId" class="select w-full">
                    <option [value]="null">{{ 'STOCK.UI.NO_SUPPLIER' | translate }}</option>
                    @for (sup of suppliers(); track sup.id) {
                      <option [value]="sup.id">{{ sup.name }}</option>
                    }
                  </select>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-4">
                <div>
                  <label for="stock-dashboard-itemForm-currentStock" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">
                    {{ (editMode() ? 'STOCK.UI.CURRENT_STOCK' : 'STOCK.UI.OPENING_STOCK') | translate }}
                  </label>
                  <input id="stock-dashboard-itemForm-currentStock" type="number" [(ngModel)]="itemForm.currentStock" name="currentStock" [required]="!editMode()" [disabled]="editMode()" min="0" class="input w-full" />
                  @if (editMode()) {
                    <p class="mt-1 text-xs text-ink-500">{{ 'STOCK.UI.USE_ADJUST' | translate }}</p>
                  }
                </div>
                <div>
                  <label for="stock-dashboard-itemForm-minimumStock" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.MIN_ALERT' | translate }} <span aria-hidden="true">*</span></label>
                  <input id="stock-dashboard-itemForm-minimumStock" type="number" [(ngModel)]="itemForm.minimumStock" name="minimumStock" required min="0" class="input w-full" />
                </div>
              </div>

              <div class="grid grid-cols-2 gap-4">
                <div>
                  <label for="stock-dashboard-itemForm-purchasePrice" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.BULK_PRICE' | translate }} <span aria-hidden="true">*</span></label>
                  <input id="stock-dashboard-itemForm-purchasePrice" type="number" step="0.01" [(ngModel)]="itemForm.purchasePrice" name="purchasePrice" required min="0" class="input w-full" />
                </div>
                <div>
                  <label for="stock-dashboard-itemForm-unitSize" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.PACK_SIZE' | translate }} <span aria-hidden="true">*</span></label>
                  <input id="stock-dashboard-itemForm-unitSize" type="number" [(ngModel)]="itemForm.unitSize" name="unitSize" required min="1" class="input w-full" />
                </div>
              </div>

              <div class="grid grid-cols-2 gap-4">
                <div>
                  <label for="stock-dashboard-itemForm-unitOfMeasure" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.UOM' | translate }} <span aria-hidden="true">*</span></label>
                  <select id="stock-dashboard-itemForm-unitOfMeasure" [ngModel]="itemForm.unitOfMeasure" (ngModelChange)="chooseUnit($event)" name="unitOfMeasure" required class="select w-full">
                    @for (u of unitOptions; track u.value) {
                      <option [value]="u.value">{{ u.label | translate }}</option>
                    }
                  </select>
                </div>
                <div>
                  <label for="stock-dashboard-itemForm-usesPerUnit" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.USES_PER_UNIT' | translate }}</label>
                  <input id="stock-dashboard-itemForm-usesPerUnit" type="number" [(ngModel)]="itemForm.usesPerUnit" name="usesPerUnit" min="1" max="1000" class="input w-full" />
                  <p class="mt-1 text-xs text-ink-500">
                    {{ 'STOCK.UI.USES_PER_UNIT_HINT' | translate }}
                  </p>
                </div>
                <div class="flex items-center pt-5">
                  <label class="flex items-center gap-2 text-xs font-bold text-ink-500 uppercase tracking-wide cursor-pointer select-none">
                    <input type="checkbox" [(ngModel)]="itemForm.decimalSupported" name="decimalSupported" class="w-4 h-4 rounded border-ink-300 text-ink-900 focus:ring-petrol-500" />
                    {{ 'STOCK.UI.DECIMALS' | translate }}
                  </label>
                </div>
              </div>

              <!-- Storage location and batch number were collected here and
                   then dropped: StockItem has no such columns in the entity,
                   the DTO or the database, and saveItem() never put them in
                   the payload. Restore these inputs when the backend grows
                   the fields (a migration, two entity columns and two
                   StockItemResponse/Request fields), not before. -->

              <div class="flex items-center justify-end gap-3 pt-4 border-t border-petrol-900/5">
                <button type="button" (click)="closeItemModal()" class="btn btn-secondary">{{ 'COMMON.CANCEL' | translate }}</button>
                <button type="submit" class="btn btn-primary">{{ 'STOCK.UI.SAVE_ITEM' | translate }}</button>
              </div>
            </form>
          </div>
        </div>
      }

      <!-- Manual Stock Adjustment Modal -->
      @if (showAdjustmentModal()) {
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-petrol-900/60 backdrop-blur-sm">
          <div appDialog="stock-adjust-title" (dialogClosed)="closeAdjustmentModal()" class="card max-w-md w-full overflow-hidden shadow-2xl animate-fade-in">
            <div class="px-6 py-4 border-b border-petrol-900/5 flex items-center justify-between bg-petrol-900/[0.01]">
              <h2 id="stock-adjust-title" class="text-lg font-bold text-ink-900">{{ 'STOCK.UI.ADJUSTMENT' | translate }}</h2>
              <button [attr.aria-label]="'COMMON.CLOSE' | translate" type="button" (click)="closeAdjustmentModal()" class="btn btn-ghost btn-icon">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            </div>
            
            <form (submit)="saveAdjustment()" class="p-6 space-y-4">
              <div>
                <span class="text-xs text-ink-500 font-bold block mb-1 uppercase tracking-wider">{{ 'STOCK.UI.STOCK_ITEM' | translate }}</span>
                <span class="font-bold text-ink-900 block text-base">{{ selectedItem()?.name }}</span>
                <span class="text-xs text-ink-500 block font-medium">
                  {{ 'STOCK.UI.CURRENT_STOCK' | translate }} : {{ selectedItem()?.currentStock }} {{ unitOf(selectedItem()) }}
                  @if ((selectedItem()?.packCount ?? 0) > 0) {
                    <span class="text-ink-900 font-bold">({{ selectedItem()?.packCount }} × {{ selectedItem()?.unitLabel }})</span>
                  }
                </span>
              </div>
              
              <div>
                <label for="stock-dashboard-adjustmentQty" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.ADJUST_DELTA' | translate }} <span aria-hidden="true">*</span></label>
                <input id="stock-dashboard-adjustmentQty" type="number" [(ngModel)]="adjustmentQty" name="adjustmentQty" required class="input w-full" [placeholder]="'STOCK.UI.ADJUST_DELTA_HINT' | translate" />
              </div>

              <div>
                <label for="stock-dashboard-adjustmentReason" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.ADJUST_REASON' | translate }} <span aria-hidden="true">*</span></label>
                <textarea id="stock-dashboard-adjustmentReason" [(ngModel)]="adjustmentReason" required rows="3" name="reason" class="textarea w-full" [placeholder]="'STOCK.UI.ADJUST_REASON_HINT' | translate"></textarea>
              </div>

              <div class="flex items-center justify-end gap-3 pt-4 border-t border-petrol-900/5">
                <button type="button" (click)="closeAdjustmentModal()" class="btn btn-secondary">{{ 'COMMON.CANCEL' | translate }}</button>
                <button type="submit" class="btn btn-primary">{{ 'STOCK.UI.CONFIRM_ADJUST' | translate }}</button>
              </div>
            </form>
          </div>
        </div>
      }

      <!-- Add/Edit Supplier Modal -->
      @if (showSupplierModal()) {
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-petrol-900/60 backdrop-blur-sm">
          <div appDialog="stock-supplier-title" (dialogClosed)="closeSupplierModal()" class="card max-w-md w-full overflow-hidden shadow-2xl animate-fade-in">
            <div class="px-6 py-4 border-b border-petrol-900/5 flex items-center justify-between bg-petrol-900/[0.01]">
              <h2 id="stock-supplier-title" class="text-lg font-bold text-ink-900">{{ (editSupplierMode() ? 'STOCK.UI.EDIT_SUPPLIER' : 'STOCK.UI.REGISTER_SUPPLIER') | translate }}</h2>
              <button [attr.aria-label]="'COMMON.CLOSE' | translate" type="button" (click)="closeSupplierModal()" class="btn btn-ghost btn-icon">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            </div>
            
            <form (submit)="saveSupplier()" class="p-6 space-y-4">
              <div>
                <label for="stock-dashboard-supplierForm-name" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.COMPANY' | translate }} <span aria-hidden="true">*</span></label>
                <input id="stock-dashboard-supplierForm-name" type="text" [(ngModel)]="supplierForm.name" name="name" required class="input w-full" />
              </div>

              <div>
                <label for="stock-dashboard-supplierForm-contactName" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.CONTACT_NAME' | translate }}</label>
                <input id="stock-dashboard-supplierForm-contactName" type="text" [(ngModel)]="supplierForm.contactName" name="contactName" class="input w-full" />
              </div>

              <div class="grid grid-cols-2 gap-4">
                <div>
                  <label for="stock-dashboard-supplierForm-email" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.EMAIL' | translate }}</label>
                  <input id="stock-dashboard-supplierForm-email" type="email" [(ngModel)]="supplierForm.email" name="email" class="input w-full" />
                </div>
                <div>
                  <label for="stock-dashboard-supplierForm-phone" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.PHONE' | translate }}</label>
                  <input id="stock-dashboard-supplierForm-phone" type="text" [(ngModel)]="supplierForm.phone" name="phone" class="input w-full" />
                </div>
              </div>

              <div>
                <label for="stock-dashboard-supplierForm-address" class="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1">{{ 'STOCK.UI.ADDRESS' | translate }}</label>
                <textarea id="stock-dashboard-supplierForm-address" [(ngModel)]="supplierForm.address" name="address" rows="2" class="textarea w-full"></textarea>
              </div>

              <div class="flex items-center justify-end gap-3 pt-4 border-t border-petrol-900/5">
                <button type="button" (click)="closeSupplierModal()" class="btn btn-secondary">{{ 'COMMON.CANCEL' | translate }}</button>
                <button type="submit" class="btn btn-primary">{{ 'STOCK.UI.SAVE_SUPPLIER' | translate }}</button>
              </div>
            </form>
          </div>
        </div>
      }

    </div>
  `,
  styles: [`
    .table-plain { background: transparent; box-shadow: none; border-radius: 0; }
    .panel-figure { font-size: var(--text-xl); line-height: 1.2; letter-spacing: -0.02em; white-space: nowrap; }
    .icon-circle-sm { width: 1.5rem; height: 1.5rem; }
    .log-line { display: flex; align-items: center; gap: 0.75rem; padding-block: 0.625rem; box-shadow: 0 1px 0 rgb(var(--ink-900) / 0.06); }
    @media (min-width: 1280px) { .with-side { grid-template-columns: minmax(0, 1fr) 22.9375rem; } }

    .animate-fade-in {
      animation: fadeIn 0.25s ease-out forwards;
    }
    @keyframes fadeIn {
      from { opacity: 0; transform: scale(0.95); }
      to { opacity: 1; transform: scale(1); }
    }
  `]
})
export class StockDashboardComponent implements OnInit, OnDestroy {
  private readonly translate = inject(TranslateService);
  private stockService = inject(StockService);
  private confirmDialog = inject(ConfirmDialogService);
  private toast = inject(ToastService);

  readonly activeTab = signal<'catalog' | 'movements' | 'suppliers' | 'reconciliation'>('catalog');

  // Data Signals
  /** True until the first answer of each list, so none says it is empty before it is known. */
  readonly itemsLoading = signal(true);
  readonly movementsLoading = signal(true);
  readonly suppliersLoading = signal(true);
  readonly countsLoading = signal(true);
  readonly items = signal<StockItem[]>([]);
  readonly movements = signal<StockMovement[]>([]);
  readonly suppliers = signal<Supplier[]>([]);
  readonly countSessions = signal<any[]>([]);
  readonly activeCountSession = signal<any | null>(null);
  physicalCountsMap: { [itemId: string]: { physicalQuantity: number; notes: string } } = {};
  reconciliationNotes = '';

  // ── Catalog tab sort/filter state ─────────────────────────────────────────
  readonly catalogSortBy = signal<string>('name');
  readonly catalogSortDir = signal<'ASC' | 'DESC'>('ASC');
  readonly catalogCategory = signal<StockCategory | 'ALL'>('ALL');
  /** Raw input value, not debounced — bound via (ngModelChange) */
  catalogSearchValue = '';
  private readonly catalogSearch$ = new Subject<string>();

  // ── Movements tab sort/filter state ───────────────────────────────────────
  readonly movSortBy = signal<string>('createdAt');
  readonly movSortDir = signal<'ASC' | 'DESC'>('DESC');
  readonly movType = signal<MovementType | 'ALL'>('ALL');
  movSearchValue = '';
  private readonly movSearch$ = new Subject<string>();

  // ── Constant option lists (driven by backend enum values) ─────────────────
  readonly stockCategories = STOCK_CATEGORIES;
  /** Same as stockCategories but without the 'ALL' entry — for the item form modal. */
  readonly stockCategoriesNoAll = STOCK_CATEGORIES.filter(c => c.value !== 'ALL');
  readonly movementTypes = MOVEMENT_TYPES;

  // ── Destroy notifier ──────────────────────────────────────────────────────
  private readonly destroy$ = new Subject<void>();

  // Modal controls
  readonly showItemModal = signal(false);
  readonly editMode = signal(false);
  /* A draft of StockItemRequest plus the id and initial stock the form
     needs, not a Partial<StockItem>: the response type has no `initialStock`
     and typing it as the response is how `location` and `batchNumber` came to
     sit in this form for so long without anyone noticing the server has no
     such fields. */
  itemForm: Partial<StockItemRequestPayload> & { id?: string; currentStock?: number } = {};

  /**
   * The units the server actually understands. The label is what a person reads; the
   * value is the enum the backend stores and reasons about, which is what makes "1" on
   * a treatment line mean one gram rather than one of something unspecified.
   */
  protected readonly unitOptions = UNIT_OPTIONS;

  /** Picking a unit also fills the display wording, which a clinic can still overwrite. */
  protected chooseUnit(value: string): void {
    this.itemForm.unitOfMeasure = value as StockItemRequestPayload['unitOfMeasure'];
    const picked = this.unitOptions.find(u => u.value === value);
    if (picked) {
      this.itemForm.unit = this.translate.instant(picked.label);
    }
  }

  /** The unit shown beside a quantity, in the person's language. */
  protected unitOf(item: StockItem | null | undefined): string {
    const key = item?.unitOfMeasure && UNIT_SYMBOL_LABELS[item.unitOfMeasure];
    return key ? this.translate.instant(key) : item?.unitSymbol || item?.unit || this.translate.instant('STOCK.UI.UNITS');
  }

  /** A movement's note: the server's own sentences in the person's language, a typed one as it was typed. */
  protected noteOf(movement: StockMovement): string {
    const note = movementNote(movement.notes);
    return note ? this.translate.instant(note.key, note.params) : movement.notes ?? '';
  }

  selectedSupplierId: string | null = null;

  // Manual Adjustment Modal
  readonly showAdjustmentModal = signal(false);
  readonly selectedItem = signal<StockItem | null>(null);
  adjustmentQty = 0;
  adjustmentReason = '';

  // Supplier Modal controls
  readonly showSupplierModal = signal(false);
  readonly editSupplierMode = signal(false);
  supplierForm: Partial<Supplier> = {};

  // Computed KPIs
  readonly kpiTotalItems = computed(() => this.items().length);
  readonly kpiOutOfStock = computed(() => this.items().filter(i => i.currentStock === 0).length);
  readonly kpiLowStock = computed(() => this.items().filter(i => i.currentStock > 0 && i.currentStock <= i.minimumStock).length);
  // currentStock is tracked in individual units; purchasePrice is the cost
  // of a whole pack. Multiplying them directly overstated valuation by
  // roughly the pack size (e.g. 500 gloves × pack price of 0.80 read as
  // 40 000 DH instead of the correct 400 DH). pricePerUse is already the
  // per-unit cost, so it's the right multiplier (audit VIII.11).
  readonly kpiValuation = computed(() =>
    this.items().reduce((acc, curr) => acc + (curr.currentStock * curr.pricePerUse), 0)
  );



  // ── The reference's Inventory layout ─────────────────────────────────

  private readonly pageLabel = inject(PageLabelService);
  /** Only what is at or under its reorder point. */
  readonly lowOnly = signal(false);
  private readonly langTick = signal(0);

  readonly shownItems = computed(() => this.lowOnly() ? this.items().filter(i => i.currentStock <= i.minimumStock) : this.items());
  readonly tabValue = computed(() => this.activeTab() === 'catalog' ? (this.lowOnly() ? 'low' : 'catalog') : this.activeTab());
  readonly stockTabs = computed<FolderTab[]>(() => {
    this.langTick();
    const t = (key: string) => this.translate.instant(key);
    return [
      { value: 'catalog', label: t('STOCK.INV.ALL'), count: this.itemsLoading() ? null : this.kpiTotalItems() },
      { value: 'low', label: t('STOCK.LOW_STOCK'), count: this.itemsLoading() ? null : this.kpiLowStock() + this.kpiOutOfStock() },
      { value: 'movements', label: t('STOCK.MOVEMENTS') },
      { value: 'suppliers', label: t('STOCK.SUPPLIER') },
      { value: 'reconciliation', label: t('STOCK.RECONCILIATION') },
    ];
  });

  pickTab(value: string): void {
    if (value === 'catalog' || value === 'low') {
      this.lowOnly.set(value === 'low');
      this.activeTab.set('catalog');
    } else if (value === 'movements' || value === 'suppliers' || value === 'reconciliation') {
      this.activeTab.set(value);
    }
  }

  /** The latest movements that took stock out, newest first. */
  readonly consumptionLog = computed(() => this.movements()
    .filter(m => stockDelta(m) < 0)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 14));

  /** How long the stock lasts at the pace of the last 30 days of movements loaded; null when nothing left the shelf. */
  daysOfCover(item: StockItem): number | null {
    const since = Date.now() - 30 * 86_400_000;
    const used = this.movements()
      .filter(m => m.stockItem?.id === item.id && stockDelta(m) < 0 && +new Date(m.createdAt as string) >= since)
      .reduce((sum, m) => sum - stockDelta(m), 0);
    return used > 0 ? Math.floor(item.currentStock / (used / 30)) : null;
  }

  private setUpInventory(): void {
    const sub = this.translate.onLangChange.subscribe(() => this.langTick.update(n => n + 1));
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      this.pageLabel.clear(this);
    });
    // "Inventory, 15 materials": the muted half of the page title.
    effect(() => {
      this.langTick();
      const count = this.kpiTotalItems();
      if (this.itemsLoading()) return;
      untracked(() => this.pageLabel.set(this.translate.instant('STOCK.TITLE') + ',', this, this.translate.instant('STOCK.INV.MATERIALS', { count })));
    });
  }

  constructor() {
    this.setUpInventory();
  }

  ngOnInit() {
    // Wire debounced search for catalog
    this.catalogSearch$
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(q => {
        this.catalogSearchValue = q;
        this.reloadCatalog();
      });

    // Wire debounced search for movements
    this.movSearch$
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(q => {
        this.movSearchValue = q;
        this.reloadMovements();
      });

    this.loadAllData();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  loadAllData() {
    this.reloadCatalog();
    this.reloadMovements();
    this.stockService.getSuppliers().pipe(finalize(() => this.suppliersLoading.set(false))).subscribe(data => this.suppliers.set(data));
    this.loadReconciliationData();
  }

  /** Fetches stock items using current catalog sort/filter signals. */
  private reloadCatalog() {
    this.stockService.getStockItems({
      search: this.catalogSearchValue.trim() || undefined,
      category: this.catalogCategory() !== 'ALL' ? this.catalogCategory() : undefined,
      sortBy: this.catalogSortBy(),
      sortDir: this.catalogSortDir(),
    }).pipe(finalize(() => this.itemsLoading.set(false))).subscribe(data => this.items.set(data));
  }

  /** Fetches movements using current movements sort/filter signals. */
  private reloadMovements() {
    this.stockService.getAllMovements({
      search: this.movSearchValue.trim() || undefined,
      movementType: this.movType() !== 'ALL' ? this.movType() : undefined,
      sortBy: this.movSortBy(),
      sortDir: this.movSortDir(),
    }).pipe(finalize(() => this.movementsLoading.set(false))).subscribe(data => this.movements.set(data));
  }

  // ── Sort helpers ───────────────────────────────────────────────────────────

  /**
   * Toggle sort on the Catalog table.
   * Clicking the same column flips direction; clicking a new column resets to ASC.
   */
  sortCatalog(column: string) {
    if (this.catalogSortBy() === column) {
      this.catalogSortDir.set(this.catalogSortDir() === 'ASC' ? 'DESC' : 'ASC');
    } else {
      this.catalogSortBy.set(column);
      this.catalogSortDir.set('ASC');
    }
    this.reloadCatalog();
  }

  /** Toggle sort on the Movements audit ledger. */
  sortMovements(column: string) {
    if (this.movSortBy() === column) {
      this.movSortDir.set(this.movSortDir() === 'ASC' ? 'DESC' : 'ASC');
    } else {
      this.movSortBy.set(column);
      this.movSortDir.set('ASC');
    }
    this.reloadMovements();
  }

  /**
   * Returns the sort icon character for a given table + column.
   * Active column shows solid arrow; inactive shows neutral double-arrow.
   */
  /** The sorted column says so itself: the arrow in it is only for the eye. */
  ariaSort(table: 'catalog' | 'mov', column: string): 'ascending' | 'descending' | 'none' {
    const activeCol = table === 'catalog' ? this.catalogSortBy() : this.movSortBy();
    const activeDir = table === 'catalog' ? this.catalogSortDir() : this.movSortDir();
    if (activeCol !== column) return 'none';
    return activeDir === 'ASC' ? 'ascending' : 'descending';
  }

  getSortIcon(table: 'catalog' | 'mov', column: string): string {
    const activeCol = table === 'catalog' ? this.catalogSortBy() : this.movSortBy();
    const activeDir = table === 'catalog' ? this.catalogSortDir() : this.movSortDir();
    if (activeCol !== column) return '↕';
    return activeDir === 'ASC' ? '↑' : '↓';
  }

  // ── Search & filter change handlers ───────────────────────────────────────

  onCatalogSearchChange(value: string) {
    this.catalogSearchValue = value;
    this.catalogSearch$.next(value);
  }

  onCatalogCategoryChange(value: StockCategory | 'ALL') {
    this.catalogCategory.set(value);
    this.reloadCatalog();
  }

  onMovSearchChange(value: string) {
    this.movSearchValue = value;
    this.movSearch$.next(value);
  }

  onMovTypeChange(value: MovementType | 'ALL') {
    this.movType.set(value);
    this.reloadMovements();
  }

  loadReconciliationData() {
    this.stockService.getCountSessions().pipe(finalize(() => this.countsLoading.set(false))).subscribe(data => {
      const sorted = (data || []).sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
      this.countSessions.set(sorted);

      const active = sorted.find(s => s.status === 'OPEN' || s.status === 'IN_PROGRESS');
      if (active) {
        this.activeCountSession.set(active);
        this.physicalCountsMap = {};
        if (active.lines) {
          active.lines.forEach((l: any) => {
            this.physicalCountsMap[l.stockItem.id] = {
              physicalQuantity: l.physicalQuantity !== undefined && l.physicalQuantity !== null ? l.physicalQuantity : l.theoreticalQuantity,
              notes: l.notes || ''
            };
          });
        }
      } else {
        this.activeCountSession.set(null);
        this.physicalCountsMap = {};
      }
    });
  }

  startCountSession() {
    this.stockService.createCountSession(this.reconciliationNotes).subscribe(() => {
      this.reconciliationNotes = '';
      this.loadReconciliationData();
    });
  }

  saveDraftCounts() {
    const session = this.activeCountSession();
    if (!session) return;

    const payload = Object.keys(this.physicalCountsMap).map(itemId => ({
      stockItemId: itemId,
      physicalQuantity: this.physicalCountsMap[itemId].physicalQuantity,
      notes: this.physicalCountsMap[itemId].notes
    }));

    this.stockService.updateCountSessionLines(session.id, payload).subscribe({
      next: () => {
        this.toast.success(this.translate.instant('STOCK.UI.DRAFT_SAVED'));
        this.loadReconciliationData();
      },
      error: (err) => {
        this.toast.error(err.error?.detail || err.error?.message || 'Could not save the draft counts.');
      }
    });
  }

  async postReconciliation() {
    const session = this.activeCountSession();
    if (!session) return;

    const confirmed = await this.confirmDialog.confirm(
      this.translate.instant('STOCK.UI.POST_CONFIRM'),
      { danger: true, confirmLabel: this.translate.instant('STOCK.UI.POST_ADJUST') }
    );
    if (!confirmed) return;

    const payload = Object.keys(this.physicalCountsMap).map(itemId => ({
      stockItemId: itemId,
      physicalQuantity: this.physicalCountsMap[itemId].physicalQuantity,
      notes: this.physicalCountsMap[itemId].notes
    }));

    this.stockService.updateCountSessionLines(session.id, payload).subscribe({
      next: () => {
        this.stockService.validateCountSession(session.id, 'Admin User').subscribe({
          next: () => {
            this.toast.success(this.translate.instant('STOCK.UI.POSTED'));
            this.loadAllData();
          },
          error: (err) => {
            this.toast.error(err.error?.detail || err.error?.message || 'Could not validate the reconciliation.');
          }
        });
      },
      error: (err) => {
        this.toast.error(err.error?.detail || err.error?.message || 'Could not save the counts before validating.');
      }
    });
  }

  async cancelReconciliation() {
    const session = this.activeCountSession();
    if (!session) return;

    const confirmed = await this.confirmDialog.confirm(
      this.translate.instant('STOCK.UI.COUNT_CANCEL_CONFIRM'),
      { danger: true, confirmLabel: this.translate.instant('STOCK.UI.CANCEL_COUNT') }
    );
    if (!confirmed) return;

    this.stockService.cancelCountSession(session.id).subscribe({
      next: () => {
        this.toast.info(this.translate.instant('STOCK.UI.COUNT_CANCELLED'));
        this.loadReconciliationData();
      },
      error: (err) => {
        this.toast.error(err.error?.detail || err.error?.message || 'Could not cancel the session.');
      }
    });
  }

  calculateLineVariance(theoretical: number, itemId: string): number {
    const entry = this.physicalCountsMap[itemId];
    if (!entry) return 0;
    return entry.physicalQuantity - theoretical;
  }

  calculateLineCostVariance(theoretical: number, purchasePrice: number, itemId: string): number {
    const qtyVar = this.calculateLineVariance(theoretical, itemId);
    return qtyVar * purchasePrice;
  }

  getRunningVarianceSum(): { qty: number; cost: number } {
    let qty = 0;
    let cost = 0;
    const session = this.activeCountSession();
    if (session && session.lines) {
      session.lines.forEach((l: any) => {
        const lineQtyVar = this.calculateLineVariance(l.theoreticalQuantity, l.stockItem.id);
        const lineCostVar = lineQtyVar * l.stockItem.purchasePrice;
        qty += lineQtyVar;
        cost += lineCostVar;
      });
    }
    return { qty, cost };
  }

  // --- Stock Item Operations ---

  openAddModal() {
    const unit: string = this.translate.instant('STOCK.UNIT_NAMES.PIECE');
    this.editMode.set(false);
    this.selectedSupplierId = null;
    this.itemForm = {
      name: '',
      sku: '',
      category: 'CONSUMABLES',
      unit,
      unitOfMeasure: 'PIECE',
      usesPerUnit: 1,
      unitLabel: unit,
      decimalSupported: false,
      currentStock: 0,
      minimumStock: 5,
      purchasePrice: 0,
      unitSize: 1,
    };
    this.showItemModal.set(true);
  }

  openEditModal(item: StockItem) {
    this.editMode.set(true);
    this.selectedSupplierId = item.supplier?.id || null;
    this.itemForm = { ...item };
    this.showItemModal.set(true);
  }

  closeItemModal() {
    this.showItemModal.set(false);
  }

  saveItem() {
    if (!this.itemForm.name || !this.itemForm.sku || !this.itemForm.purchasePrice || !this.itemForm.unitSize) {
      return;
    }

    const payload: StockItemRequestPayload = {
      name: this.itemForm.name!,
      sku: this.itemForm.sku!,
      category: this.itemForm.category!,
      unit: this.itemForm.unit || '',
      unitLabel: this.itemForm.unit || this.itemForm.unitLabel || '',
      unitOfMeasure: this.itemForm.unitOfMeasure,
      usesPerUnit: this.itemForm.usesPerUnit || 1,
      unitSize: this.itemForm.unitSize!,
      purchasePrice: this.itemForm.purchasePrice!,
      minimumStock: this.itemForm.minimumStock ?? 0,
      active: true,
      decimalSupported: this.itemForm.decimalSupported ?? false,
      supplierId: this.selectedSupplierId && this.selectedSupplierId !== 'null' ? this.selectedSupplierId : null,
    };

    if (this.editMode()) {
      // currentStock is deliberately not sent — it can only move through a
      // recorded stock movement (see StockService.recordMovement / the
      // Adjustment action), never by editing the catalog form directly.
      this.stockService.updateStockItem(this.itemForm.id!, payload).subscribe(() => {
        this.reloadCatalog();
        this.closeItemModal();
      });
    } else {
      payload.initialStock = this.itemForm.currentStock ?? 0;
      this.stockService.createStockItem(payload).subscribe(() => {
        this.reloadCatalog();
        this.closeItemModal();
      });
    }
  }

  async deleteItem(item: StockItem) {
    const confirmed = await this.confirmDialog.confirm(
      this.translate.instant('STOCK.UI.ITEM_DELETE_CONFIRM', { name: item.name }),
      { danger: true, confirmLabel: this.translate.instant('COMMON.DELETE') }
    );
    if (!confirmed) return;

    this.stockService.deleteStockItem(item.id).subscribe({
      next: () => {
        this.toast.success(this.translate.instant('STOCK.UI.ITEM_DELETED'));
        this.reloadCatalog();
      },
      error: (err) => {
        this.toast.error(err.error?.detail || err.error?.message || this.translate.instant('STOCK.UI.DELETE_FAILED'));
      }
    });
  }

  // --- Manual Adjustment Operations ---

  openAdjustmentModal(item: StockItem) {
    this.selectedItem.set(item);
    this.adjustmentQty = 0;
    this.adjustmentReason = '';
    this.showAdjustmentModal.set(true);
  }

  closeAdjustmentModal() {
    this.showAdjustmentModal.set(false);
  }

  saveAdjustment() {
    const item = this.selectedItem();
    if (!item || this.adjustmentQty === 0 || !this.adjustmentReason.trim()) {
      return;
    }

    this.stockService.adjustStock(item.id, this.adjustmentQty, this.adjustmentReason).subscribe(() => {
      // Reload both catalog (updated stock level) and movements (new ledger entry)
      // while preserving the active sort/filter state on each table.
      this.reloadCatalog();
      this.reloadMovements();
      this.closeAdjustmentModal();
    });
  }

  // --- Supplier Operations ---

  openAddSupplierModal() {
    this.editSupplierMode.set(false);
    this.supplierForm = {
      name: '',
      contactName: '',
      email: '',
      phone: '',
      address: ''
    };
    this.showSupplierModal.set(true);
  }

  openEditSupplierModal(supplier: Supplier) {
    this.editSupplierMode.set(true);
    this.supplierForm = { ...supplier };
    this.showSupplierModal.set(true);
  }

  closeSupplierModal() {
    this.showSupplierModal.set(false);
  }

  saveSupplier() {
    if (!this.supplierForm.name) {
      return;
    }

    if (this.editSupplierMode()) {
      this.stockService.updateSupplier(this.supplierForm.id!, this.supplierForm).subscribe(() => {
        this.loadAllData();
        this.closeSupplierModal();
      });
    } else {
      this.stockService.createSupplier(this.supplierForm).subscribe(() => {
        this.loadAllData();
        this.closeSupplierModal();
      });
    }
  }

  async deleteSupplier(supplier: Supplier) {
    const confirmed = await this.confirmDialog.confirm(
      this.translate.instant('STOCK.UI.SUPPLIER_DELETE_CONFIRM', { name: supplier.name }),
      { danger: true, confirmLabel: this.translate.instant('COMMON.DELETE') }
    );
    if (!confirmed) return;

    this.stockService.deleteSupplier(supplier.id).subscribe({
      next: () => {
        this.toast.success(this.translate.instant('STOCK.UI.SUPPLIER_DELETED'));
        this.loadAllData();
      },
      error: (err) => {
        this.toast.error(err.error?.detail || err.error?.message || this.translate.instant('STOCK.UI.DELETE_FAILED'));
      }
    });
  }

  // --- Movement Log helpers ---

  protected readonly delta = stockDelta;

  protected signed(n: number): string {
    return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0';
  }

  protected sourceLabel(movement: StockMovement): string {
    return movement.sourceType ? SOURCE_TYPE_LABELS[movement.sourceType] : '';
  }

  /** The document behind a movement. The server's own markers are words, not documents: they are said, or left out. */
  protected sourceReference(movement: StockMovement): string {
    switch (movement.sourceReference) {
      case 'OPENING_STOCK':
        return this.translate.instant('STOCK.UI.OPENING_STOCK');
      case 'MANUAL':
        return '';
      default:
        return movement.sourceReference ?? '';
    }
  }

  getMovementTypeClasses(type: MovementType): string {
    switch (type) {
      case 'IN':
        return 'bg-positive-50 text-positive-700 border-positive-200';
      case 'OUT':
        return 'bg-critical-50 text-critical-700 border-critical-200';
      case 'ADJUSTMENT':
        return 'bg-petrol-50 text-petrol-700 border-petrol-200';
      case 'RETURN':
        return 'bg-caution-50 text-caution-700 border-caution-200';
      case 'WRITE_OFF':
        return 'bg-ink-50 text-ink-500 border-ink-200';
      default:
        return 'bg-ink-50 text-ink-500 border-ink-200';
    }
  }
}
