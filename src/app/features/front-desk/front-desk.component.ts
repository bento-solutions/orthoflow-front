import { ToastService } from '../../core/services/toast.service';
import { PageHeaderComponent } from '../../shared/ui/page-header.component';
import { Component, DestroyRef, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { firstValueFrom, merge } from 'rxjs';
import { ApiErrors } from '../../core/services/api-error.service';
import { AgendaConfigService } from '../../core/services/agenda-config.service';
import { LiveEventsService } from '../../core/services/live-events.service';
import { pollEvery } from '../../core/services/live-refresh';
import { PermissionService } from '../../core/services/permission.service';
import { PractitionerService } from '../../core/services/practitioner.service';
import { formState } from '../../core/utils/form-state';
import { loadable } from '../../core/utils/loadable';
import { IconComponent } from '../../shared/ui/icon.component';
import { ModalComponent } from '../../shared/ui/modal.component';
import { PatientPickerComponent, PickedPatient } from '../../shared/ui/patient-picker.component';
import { Appointment, ChairBoard, FrontDesk, FrontDeskApi, WaitingCard, WaitingEntry } from './front-desk-api.service';
import { ScheduleApiService } from '../../core/services/schedule-api.service';
import { FinanceApi } from '../../core/services/finance-api.service';
import { PageLabelService } from '../../core/services/page-label.service';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { DayTimelineComponent, TimelineRow, TimelineVisit } from '../../shared/ui/day-timeline.component';
import { AvatarComponent } from '../../shared/ui/avatar.component';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AbsencesComponent } from './absences.component';
import { WaitingListComponent } from './waiting-list.component';
import { WaitingRoomDesignerComponent } from './waiting-room/waiting-room-designer.component';
import { AppDatePipe } from '../../shared/pipes/app-date.pipe';
import { FolderTab, FolderTabsComponent } from '../../shared/ui/folder-tabs.component';
import { CardHeaderComponent } from '../../shared/ui/card-header.component';
import { VisitChipComponent } from '../../shared/ui/visit-chip.component';
import { VisitState, visitState } from '../../shared/ui/visit-state';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';
import { clinicDate, clinicIso, clinicNow } from '../../core/utils/clinic-clock';
import { LoaderComponent } from '../../shared/ui/loader.component';

type Tab = 'today' | 'week' | 'room' | 'list' | 'absences';

/** The hours the desk plans in, when no visit says otherwise. */
const DAY_START = 9 * 60;
const DAY_END = 18 * 60;

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const minutesOf = (iso: string) => {
  const d = clinicDate(iso);
  return d.getHours() * 60 + d.getMinutes();
};
const minutesNow = () => {
  const now = clinicNow();
  return now.getHours() * 60 + now.getMinutes();
};
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

function mondayOf(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

/** The stretches between `from` and `to` that no visit covers and that last at least `min` minutes. */
export function freeGaps(taken: { start: number; end: number }[], from: number, to: number, min: number): { start: number; end: number }[] {
  const gaps: { start: number; end: number }[] = [];
  let cursor = from;
  for (const v of [...taken].sort((a, b) => a.start - b.start)) {
    if (v.start - cursor >= min) gaps.push({ start: cursor, end: Math.min(v.start, to) });
    cursor = Math.max(cursor, v.end);
    if (cursor >= to) break;
  }
  if (to - cursor >= min) gaps.push({ start: cursor, end: to });
  return gaps.filter(g => g.end - g.start >= min);
}

/** How long is too long to wait: after this many minutes the figure turns amber, then red. */
export const WAIT_WARNING_MINUTES = 20;
export const WAIT_CRITICAL_MINUTES = 40;

export function waitTone(minutes: number): 'ok' | 'warn' | 'critical' {
  return minutes >= WAIT_CRITICAL_MINUTES ? 'critical' : minutes >= WAIT_WARNING_MINUTES ? 'warn' : 'ok';
}

/** The front desk's working view of today: who is here, who is next, who is in which chair, and who is still expected. */
@Component({
  selector: 'app-front-desk',
  standalone: true,
  imports: [LoaderComponent, PageHeaderComponent, FolderTabsComponent, CardHeaderComponent, VisitChipComponent, DayTimelineComponent, AvatarComponent, RouterLink, MoneyPipe, AppDatePipe, FormsModule, TranslateModule, IconComponent, ModalComponent, PatientPickerComponent, WaitingListComponent, AbsencesComponent, WaitingRoomDesignerComponent],
  template: `
    <app-page-header />

    <div class="grid items-start gap-3" [class.with-side]="tab() === 'today' || tab() === 'week'">
    <app-folder-tabs class="min-w-0" [tabs]="folderTabs()" [active]="tab()" (activeChange)="setTab($event)">
      <ng-container tabs-end>
        @if (!live.connected()) { <span class="pill pill-attention" role="status">{{ 'FD.OFFLINE' | translate }}</span> }
        @if (canManage()) {
          <button type="button" class="btn btn-secondary btn-sm" (click)="openWalkIn()"><app-icon name="user-plus" [size]="15" /> {{ 'FD.WALK_IN' | translate }}</button>
        }
        <a routerLink="/schedule" [queryParams]="{ new: 1 }" class="btn btn-primary btn-sm no-underline"><app-icon name="plus" [size]="15" /> {{ 'FD.NEW_BOOKING' | translate }}</a>
      </ng-container>

    <!-- The day as the reference front desk draws it: five columns, a chip per visit, one action under it. -->
    @if (tab() === 'today') {
      @if (board.data(); as b) {
        <div class="px-4 pb-3.5 pt-3.5">
          <app-card-header icon="calendar" [title]="'FD.FLOW' | translate"
                           [subtitle]="'FD.FLOW_LINE' | translate: { visits: visitsToday(), open: openToday() }">
            <button type="button" class="icon-circle" (click)="reload()" [attr.aria-label]="'COMMON.REFRESH' | translate" [title]="'COMMON.REFRESH' | translate"><app-icon name="refresh" [size]="15" /></button>
          </app-card-header>
        </div>
        <div class="grid gap-2.5 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-5">
          <section class="flow-col" [attr.aria-label]="'FD.COL_EXPECTED' | translate">
            <h3 class="flow-head">{{ 'FD.COL_EXPECTED' | translate }} <span class="flow-count">{{ expected().length }}</span></h3>
            <ul class="space-y-2.5">
              @for (a of expected(); track a.id) {
                <li>
                  <app-visit-chip [state]="stateOf(a.status)" [name]="a.patientName ?? ''" [detail]="config.labelOf(a)" [clickable]="canOpen(a.patientId)" (pick)="openFile(a.patientId)" />
                  <div class="flow-foot">
                    <span class="caption">{{ a.dateTime | appDate:'time' }} · {{ a.practitionerName || '—' }}</span>
                    @if (canManage()) { <button type="button" class="btn btn-sm" [class.btn-primary]="$first" [class.btn-secondary]="!$first" (click)="checkIn(a)">{{ 'FD.CHECK_IN_ACTION' | translate }} <app-icon name="arrow-right" [size]="10" class="rtl:rotate-180" /></button> }
                  </div>
                  @if (a.replyStatus) { <p class="caption ps-1">{{ 'SCHEDULE.REPLY.' + a.replyStatus | translate }}</p> }
                </li>
              } @empty { <li class="flow-empty">{{ 'FD.NO_ONE_HERE' | translate }}</li> }
            </ul>
          </section>

          <section class="flow-col" [attr.aria-label]="'VISIT.IN_LOBBY' | translate">
            <h3 class="flow-head">{{ 'VISIT.IN_LOBBY' | translate }} <span class="flow-count">{{ b.waiting.length }}</span></h3>
            <ul class="space-y-2.5">
              @for (w of b.waiting; track w.appointmentId) {
                <li>
                  <app-visit-chip state="lobby" [name]="w.patientName ?? ''" [detail]="w.typeName ?? ''" [clickable]="canOpen(w.patientId)" (pick)="openFile(w.patientId)" />
                  <div class="flow-foot">
                    <span class="caption" [class.text-critical-700]="tone(w) !== 'ok'">
                      @if (!w.walkIn) { {{ w.scheduledFor | appDate:'time' }} · } {{ w.waitMinutes }} min
                    </span>
                    @if (canManage()) {
                      <button type="button" class="btn btn-sm" [class.btn-primary]="$first" [class.btn-secondary]="!$first" [disabled]="!freeChairs().length" (click)="seatClick(w)"
                              [attr.aria-expanded]="seatPick() === w.appointmentId">{{ 'FD.SEAT' | translate }} <app-icon name="arrow-right" [size]="10" class="rtl:rotate-180" /></button>
                    }
                  </div>
                  @if (seatPick() === w.appointmentId) {
                    <div class="mt-1.5 flex flex-wrap gap-1 ps-1" role="group" [attr.aria-label]="'FD.CHAIR' | translate">
                      @for (c of freeChairs(); track c.chairId) {
                        <button type="button" class="btn btn-secondary btn-sm" (click)="seatIn(w, c.chairId)">{{ c.name }}</button>
                      }
                    </div>
                  }
                </li>
              } @empty { <li class="flow-empty">{{ 'FD.NO_ONE_HERE' | translate }}</li> }
            </ul>
          </section>

          <section class="flow-col" [attr.aria-label]="'VISIT.IN_CHAIR' | translate">
            <h3 class="flow-head">{{ 'VISIT.IN_CHAIR' | translate }} <span class="flow-count">{{ inChair().length }}</span></h3>
            <ul class="space-y-2.5">
              @for (c of inChair(); track c.chairId) {
                <li>
                  <app-visit-chip state="chair" [name]="c.patientName ?? ''" [detail]="c.practitionerName ?? ''" [clickable]="canOpen(inChairPatient(c))" (pick)="openFile(inChairPatient(c))" />
                  <div class="flow-foot">
                    <span class="caption">{{ c.name }} · {{ c.minutes }} min</span>
                    @if (canManage()) { <button type="button" class="btn btn-sm" [class.btn-primary]="$first" [class.btn-secondary]="!$first" (click)="finish(c)">{{ 'FD.FINISH' | translate }} <app-icon name="arrow-right" [size]="10" class="rtl:rotate-180" /></button> }
                  </div>
                </li>
              } @empty { <li class="flow-empty">{{ 'FD.NO_ONE_HERE' | translate }}</li> }
            </ul>
          </section>

          <section class="flow-col" [attr.aria-label]="'FD.COL_CHECKOUT' | translate">
            <h3 class="flow-head">{{ 'FD.COL_CHECKOUT' | translate }} <span class="flow-count">{{ checkout().length }}</span></h3>
            <ul class="space-y-2.5">
              @for (a of checkout(); track a.id) {
                <li>
                  <app-visit-chip state="checkout" [name]="a.patientName ?? ''" [detail]="config.labelOf(a)" [clickable]="canOpen(a.patientId)" (pick)="openFile(a.patientId)" />
                  <div class="flow-foot">
                    <span class="caption">{{ a.dateTime | appDate:'time' }} · <span class="whitespace-nowrap font-semibold text-ink-900">{{ owed(a) | money }}</span></span>
                    <a class="btn btn-sm no-underline" [class.btn-primary]="$first" [class.btn-secondary]="!$first" [routerLink]="['/patients', a.patientId]" [queryParams]="{ tab: 'billing' }">{{ 'FD.TAKE_PAYMENT' | translate }} <app-icon name="arrow-right" [size]="10" class="rtl:rotate-180" /></a>
                  </div>
                </li>
              } @empty { <li class="flow-empty">{{ 'FD.NO_ONE_HERE' | translate }}</li> }
            </ul>
          </section>

          <section class="flow-col" [attr.aria-label]="'VISIT.FINISHED' | translate">
            <h3 class="flow-head">{{ 'VISIT.FINISHED' | translate }} <span class="flow-count">{{ done().length }}</span></h3>
            <ul class="space-y-2.5">
              @for (a of done(); track a.id) {
                <li>
                  <app-visit-chip [state]="stateOf(a.status)" [name]="a.patientName ?? ''" [detail]="a.status === 'NO_SHOW' ? ('VISIT.NO_SHOW' | translate) : config.labelOf(a)" [clickable]="canOpen(a.patientId)" (pick)="openFile(a.patientId)" />
                  <div class="flow-foot"><span class="caption">{{ a.dateTime | appDate:'time' }} · {{ a.practitionerName || '—' }}</span></div>
                </li>
              } @empty { <li class="flow-empty">{{ 'FD.NO_ONE_HERE' | translate }}</li> }
            </ul>
          </section>
        </div>
      } @else if (board.loading()) {
        <app-loader block class="min-h-48" />
      }
    }

    <!-- What the reference has no place for: the room's plan, seats, the queue's order, sending someone back. -->
    @if (tab() === 'room') {
      @if (board.data(); as b) {
        <div class="px-4 pt-3.5">
          <app-card-header icon="armchair" [title]="'FD.ROOM_TITLE' | translate" [subtitle]="'FD.ROOM_SUB' | translate" />
        </div>
        <section class="flex flex-wrap gap-x-8 gap-y-2 px-5 pt-3" [attr.aria-label]="'FD.KPIS' | translate">
          @for (k of kpis(); track k.key) {
            <div>
              <p class="text-xl leading-tight tracking-[-0.02em] tabular-nums" [class.text-critical-700]="k.tone !== 'ok'" [class.font-semibold]="k.tone === 'critical'" [class.text-ink-900]="k.tone === 'ok'">{{ k.value }}</p>
              <p class="caption mt-0.5">{{ k.key | translate }}@if (k.hint) { · {{ k.hint }} }</p>
            </div>
          }
        </section>
        <div class="grid gap-2.5 p-4 md:grid-cols-2">
          <section class="flow-col" [attr.aria-label]="'FD.WAITING_ROOM' | translate">
            <h3 class="flow-head">{{ 'FD.WAITING_ROOM' | translate }} <span class="flow-count">{{ b.waiting.length }}</span></h3>
            <ul class="space-y-3">
              @for (w of b.waiting; track w.appointmentId; let i = $index; let last = $last) {
                <li class="rounded-chip" [class.is-highlighted]="highlight() === w.appointmentId">
                  <app-visit-chip state="lobby" [name]="w.patientName ?? ''" [detail]="w.typeName ?? ''" />
                  <div class="mt-1 flex items-center justify-between gap-2 ps-1">
                    <span class="caption flex min-w-0 items-center gap-1.5 truncate">
                      <span class="h-2 w-2 shrink-0 rounded-full" [style.background]="w.typeColor || '#64748b'" aria-hidden="true"></span>
                      @if (w.gender) {
                        <span class="gender-dot" [class.is-male]="w.gender === 'M'" [class.is-female]="w.gender === 'F'"
                              [attr.title]="w.gender === 'M' ? 'M' : 'F'" aria-hidden="true"></span>
                      }
                      <span class="truncate">
                        {{ w.practitionerName || '—' }}
                        @if (!w.walkIn) { · {{ w.scheduledFor | appDate:'time' }} }
                        @if (w.arrivedAt) { · {{ 'FD.WR.TIP_ARRIVED' | translate }} {{ w.arrivedAt | appDate:'time' }} }
                      </span>
                    </span>
                    <span class="shrink-0 text-sm font-semibold tabular-nums" [class.text-critical-700]="tone(w) !== 'ok'" [attr.title]="'FD.WAITING_SINCE' | translate">
                      {{ w.waitMinutes }} min
                    </span>
                  </div>
                  <div class="mt-1 flex flex-wrap items-center gap-1.5 ps-1 empty:hidden">
                    @if (w.walkIn) { <span class="pill pill-attention">{{ 'FD.WALK_IN_TAG' | translate }}</span> }
                    @if (w.seatId) { <span class="pill pill-active" [title]="'FD.WR.SEATED' | translate">{{ 'FD.WR.SEATED' | translate }}</span> }
                  </div>
                  @if (canManage()) {
                    <div class="mt-1.5 flex flex-wrap items-center gap-1">
                      <button type="button" class="btn btn-secondary btn-sm" (click)="assignSeat(w)">
                        {{ (w.seatId ? 'FD.WR.MOVE_SEAT' : 'FD.WR.GIVE_SEAT') | translate }}
                      </button>
                      <button type="button" class="btn btn-secondary btn-icon btn-sm-icon" [disabled]="i === 0" (click)="move(i, -1)" [attr.aria-label]="('FD.MOVE_UP' | translate) + ' ' + w.patientName"><app-icon name="chevron-up" [size]="13" /></button>
                      <button type="button" class="btn btn-secondary btn-icon btn-sm-icon" [disabled]="last" (click)="move(i, 1)" [attr.aria-label]="('FD.MOVE_DOWN' | translate) + ' ' + w.patientName"><app-icon name="chevron-down" [size]="13" /></button>
                      <select class="select w-40" [ngModel]="chairChoice()[w.appointmentId] ?? ''" (ngModelChange)="chooseChair(w.appointmentId, $event)" [attr.aria-label]="('FD.CHAIR' | translate) + ' — ' + w.patientName">
                        <option value="">{{ 'FD.CHOOSE_CHAIR' | translate }}</option>
                        @for (c of freeChairs(); track c.chairId) { <option [value]="c.chairId">{{ c.name }}</option> }
                      </select>
                      <button type="button" class="btn btn-primary btn-sm" [disabled]="!chairChoice()[w.appointmentId]" (click)="seat(w)">{{ 'FD.SEAT' | translate }}</button>
                    </div>
                  }
                </li>
              } @empty {
                <li class="flow-empty">{{ 'FD.NOBODY_WAITING' | translate }}</li>
              }
            </ul>
          </section>

          <section class="flow-col" [attr.aria-label]="'FD.CHAIRS' | translate">
            <h3 class="flow-head">{{ 'FD.CHAIRS' | translate }} <span class="flow-count">{{ b.kpis.chairsOccupied }} / {{ b.kpis.chairsTotal }}</span></h3>
            <ul class="space-y-3">
              @for (c of b.chairs; track c.chairId) {
                <li>
                  @if (c.occupied) {
                    <app-visit-chip state="chair" [name]="c.patientName ?? ''" [detail]="c.name ?? ''" />
                    <p class="caption mt-1 truncate ps-1">{{ c.practitionerName || '—' }} · {{ c.minutes }} min</p>
                    @if (canManage()) {
                      <div class="mt-1.5 flex flex-wrap items-center gap-1">
                        <button type="button" class="btn btn-secondary btn-sm" (click)="backToWaiting(c)">{{ 'FD.BACK_TO_WAITING' | translate }}</button>
                        <button type="button" class="btn btn-primary btn-sm" (click)="finish(c)">{{ 'FD.FINISH' | translate }}</button>
                      </div>
                    }
                  } @else {
                    <app-visit-chip state="open" [name]="c.name ?? ''" [detail]="'FD.FREE' | translate" />
                  }
                </li>
              }
            </ul>
          </section>
        </div>
        <div class="border-t border-ink-900/[0.08] p-4">
          <app-waiting-room-designer class="block" [highlighted]="highlight()" (changed)="reload()" (seatPicked)="highlight.set($event)" />
        </div>
      } @else if (board.loading()) {
        <app-loader block class="min-h-48" />
      }
    }

    @if (tab() === 'week') {
      <div class="px-4 pb-5 pt-3.5">
        <app-card-header icon="calendar" [title]="'FD.WEEK_TITLE' | translate" [subtitle]="'FD.WEEK_SUB' | translate">
          <button type="button" class="icon-circle" (click)="shiftWeek(-1)" [attr.aria-label]="'COMMON.PREVIOUS' | translate"><app-icon name="chevron-left" [size]="15" class="rtl:rotate-180" /></button>
          <span class="whitespace-nowrap text-sm font-medium">{{ weekLabel() }}</span>
          <button type="button" class="icon-circle" (click)="shiftWeek(1)" [attr.aria-label]="'COMMON.NEXT' | translate"><app-icon name="chevron-right" [size]="15" class="rtl:rotate-180" /></button>
        </app-card-header>
        <div class="mb-4 mt-3 flex flex-wrap items-center justify-between gap-3">
          <p class="caption">{{ weekLabel() }} · {{ weekPractitionerName() }} · {{ 'FD.WEEK_ROWS' | translate }}</p>
          <div class="seg" role="group" [attr.aria-label]="'COMMON.PRACTITIONER' | translate">
            @for (p of weekPractitioners(); track p.id) {
              <button type="button" class="seg-item" [class.is-active]="weekPractitioner() === p.id" [attr.aria-pressed]="weekPractitioner() === p.id" (click)="weekPractitionerChoice.set(p.id)">{{ p.label }}</button>
            }
          </div>
        </div>
        <div class="overflow-x-auto" [attr.aria-busy]="week.loading()">
          @if (week.loading() && !week.data().length) { <app-loader block class="min-h-48" /> }
          @else { <app-day-timeline [rows]="weekRows()" [visits]="weekVisits()" [dayStart]="weekBounds().start" [dayEnd]="weekBounds().end" [minWidth]="82" (pick)="openVisit($event.id)" /> }
        </div>
      </div>
    }

    @if (tab() === 'list') { <div class="p-4"><app-waiting-list /></div> }
    @if (tab() === 'absences') { <div class="p-4"><app-absences /></div> }
    </app-folder-tabs>

      <!-- Beside the day: who has not confirmed, and who is waiting for a slot. -->
      @if (tab() === 'today' || tab() === 'week') {
        <div class="space-y-3 xl:mt-[2.625rem]">
          <section class="card px-4 pb-4 pt-3.5">
            <app-card-header icon="clipboard-check" [title]="'FD.CONFIRMATIONS' | translate"
                             [subtitle]="(unconfirmed().length ? 'FD.CONFIRMATIONS_SUB' : 'FD.ALL_CONFIRMED') | translate: { count: unconfirmed().length }" />
            <ul class="mt-3 space-y-2">
              @for (a of unconfirmed(); track a.id) {
                <li class="unconfirmed rounded-[1.125rem] bg-surface p-2.5">
                  <div class="flex items-center gap-2.5">
                    <app-avatar [name]="a.patientName ?? ''" />
                    <span class="min-w-0 flex-1 leading-tight">
                      @if (canOpen(a.patientId)) { <a class="name-link block truncate text-sm font-semibold" [routerLink]="['/patients', a.patientId]">{{ a.patientName }}</a> } @else { <span class="block truncate text-sm font-semibold">{{ a.patientName }}</span> }
                      <span class="caption block truncate">{{ a.dateTime | appDate:'time' }} · {{ config.labelOf(a) }} · {{ a.practitionerName || '—' }}</span>
                    </span>
                  </div>
                  @if (a.replyStatus) { <p class="caption mt-1.5 ps-1">{{ 'SCHEDULE.REPLY.' + a.replyStatus | translate }}</p> }
                  <div class="mt-2.5 flex flex-wrap gap-2">
                    @if (canConfirm()) {
                      <button type="button" class="btn btn-sm" [class.btn-primary]="$first" [class.btn-secondary]="!$first" (click)="confirmVisit(a)"><app-icon name="phone" [size]="10" /> {{ 'FD.MARK_CONFIRMED' | translate }}</button>
                    }
                    @if (a.patientPhone) {
                      <a class="btn btn-secondary btn-sm ltr-data" [href]="'tel:' + a.patientPhone">{{ a.patientPhone }}</a>
                    }
                  </div>
                </li>
              } @empty {
                <li class="caption px-1">{{ 'FD.NOTHING_TO_CHASE' | translate }}</li>
              }
            </ul>
          </section>

          <section class="card px-4 pb-4 pt-3.5">
            <app-card-header icon="users" [title]="'FD.TAB_LIST' | translate" [subtitle]="'FD.WAITLIST_SUB' | translate: { count: waitlist().length }">
              <button type="button" class="icon-circle" (click)="setTab('list')" [attr.aria-label]="'FD.TAB_LIST' | translate" [title]="'FD.TAB_LIST' | translate"><app-icon name="arrow-up-right" [size]="15" class="rtl:-scale-x-100" /></button>
            </app-card-header>
            <ul class="mt-3 space-y-2">
              @for (w of waitlist().slice(0, 5); track w.id) {
                <li class="flex items-center gap-2.5 rounded-full bg-surface py-1.5 pe-2 ps-1.5 shadow-xs">
                  <app-avatar [name]="w.patientName ?? ''" />
                  <span class="min-w-0 flex-1 leading-tight">
                    @if (canOpen(w.patientId)) { <a class="name-link block truncate text-sm font-semibold" [routerLink]="['/patients', w.patientId]">{{ w.patientName }}</a> } @else { <span class="block truncate text-sm font-semibold">{{ w.patientName }}</span> }
                    <span class="caption block truncate">{{ w.typeName }} · {{ w.durationMinutes || 30 }} min</span>
                  </span>
                  @if (canManage()) {
                    @if (slotFor(w); as slot) {
                      <button type="button" class="btn btn-secondary btn-sm" (click)="fillSlot(w)">{{ 'FD.FILL' | translate: { time: slot.label } }}</button>
                    } @else {
                      <span class="caption shrink-0">{{ 'FD.NO_SLOT' | translate }}</span>
                    }
                  }
                </li>
              } @empty {
                <li class="caption px-1">{{ 'DASH.EMPTY_LIST' | translate }}</li>
              }
            </ul>
          </section>
        </div>
      }
    </div>


    <app-modal [open]="walkInOpen()" [title]="'FD.WALK_IN' | translate" (closed)="walkInOpen.set(false)">
      <form id="walkin-form" class="space-y-4" (ngSubmit)="saveWalkIn()">
        <div class="field"><span class="label">{{ 'COMMON.PATIENT' | translate }}</span>
          <app-patient-picker [value]="walkInPatient()" (valueChange)="walkInPatient.set($event)" [label]="'COMMON.PATIENT' | translate" />
          <span class="hint">{{ 'FD.WALK_IN_NEW_HINT' | translate }}</span></div>
        @if (!walkInPatient()) {
          <div class="grid gap-4 sm:grid-cols-3">
            <label class="field"><span class="label label-required">{{ 'SET.USERS.FIRST_NAME' | translate }}</span><input class="input" name="firstName" [ngModel]="walkIn.value().firstName" (ngModelChange)="walkIn.set('firstName', $event)" /></label>
            <label class="field"><span class="label label-required">{{ 'SET.USERS.LAST_NAME' | translate }}</span><input class="input" name="lastName" [ngModel]="walkIn.value().lastName" (ngModelChange)="walkIn.set('lastName', $event)" /></label>
            <label class="field"><span class="label">{{ 'SET.PROFILE.PHONE' | translate }}</span><input class="input" name="phone" [ngModel]="walkIn.value().phone" (ngModelChange)="walkIn.set('phone', $event)" /></label>
          </div>
        }
        <div class="grid gap-4 sm:grid-cols-2">
          <label class="field"><span class="label">{{ 'COMMON.TYPE' | translate }}</span>
            <select class="select" name="type" [ngModel]="walkIn.value().typeId" (ngModelChange)="walkIn.set('typeId', $event)">
              <option value="">—</option>@for (t of config.types(); track t.id) { <option [value]="t.id">{{ config.label(t) }}</option> }
            </select></label>
          <label class="field"><span class="label">{{ 'COMMON.PRACTITIONER' | translate }}</span>
            <select class="select" name="practitioner" [ngModel]="walkIn.value().practitionerId" (ngModelChange)="walkIn.set('practitionerId', $event)">
              <option value="">—</option>@for (p of practitioners.active(); track p.id) { <option [value]="p.id">{{ p.displayName }}</option> }
            </select></label>
        </div>
        <label class="field"><span class="label">{{ 'COMMON.NOTES' | translate }}</span><textarea class="textarea" rows="2" name="notes" [ngModel]="walkIn.value().notes" (ngModelChange)="walkIn.set('notes', $event)"></textarea></label>
      </form>
      <div modal-footer>
        <button type="button" class="btn btn-secondary" (click)="walkInOpen.set(false)">{{ 'COMMON.CANCEL' | translate }}</button>
        <button type="submit" form="walkin-form" class="btn btn-primary" [disabled]="saving() || !walkInValid()">{{ 'FD.ADD_TO_WAITING' | translate }}</button>
      </div>
    </app-modal>
  `,
  styles: [
    `
      .flow-col { min-height: 12rem; padding: 0.625rem; border-radius: var(--radius-tab); background: rgb(var(--ink-900) / 0.035); }
      .flow-head { display: flex; align-items: center; gap: 0.375rem; padding: 0.125rem 0.25rem 0.625rem; font-size: var(--text-sm); font-weight: 600; }
      .flow-count { font-size: var(--text-xs); font-weight: 400; color: var(--text-muted); }
      .flow-foot { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 0.25rem 0.5rem; margin-top: 0.25rem; padding-inline-start: 0.25rem; min-height: 2rem; }
      .name-link { color: inherit; text-decoration: none; }
      .name-link:hover, .name-link:focus-visible { text-decoration: underline; text-underline-offset: 2px; }
      .flow-empty { padding-inline: 0.25rem; font-size: var(--text-xs); color: var(--text-muted); }
      @media (min-width: 1024px) { .flow-col { min-height: 29.375rem; } }
      @media (min-width: 1280px) { .with-side { grid-template-columns: minmax(0, 1fr) 22.9375rem; } }
      .unconfirmed { box-shadow: inset 0 0 0 1.5px var(--status-attention); }
      .btn-sm-icon { width: 2rem; height: 2rem; min-height: 2rem; }
      .is-highlighted { outline: 2px solid rgb(var(--periwinkle)); outline-offset: 3px; }
      .gender-dot {
        display: inline-block;
        width: 0.5rem;
        height: 0.5rem;
        border-radius: var(--radius-full);
        margin-inline-end: 0.375rem;
        vertical-align: middle;
        background: rgb(var(--ink-400));
      }
      .gender-dot.is-male {
        background: rgb(37 99 235);
      }
      .gender-dot.is-female {
        background: rgb(219 39 119);
      }
    `,
  ],
})
export class FrontDeskComponent {
  private readonly api = inject(FrontDeskApi);
  private readonly errors = inject(ApiErrors);
  private readonly toast = inject(ToastService);
  private readonly permissions = inject(PermissionService);
  protected readonly live = inject(LiveEventsService);
  protected readonly config = inject(AgendaConfigService);
  protected readonly practitioners = inject(PractitionerService);

  protected readonly tabs: { id: Tab; key: string }[] = [
    { id: 'today', key: 'FD.TAB_DAYFLOW' },
    { id: 'week', key: 'FD.TAB_WEEK' },
    { id: 'room', key: 'FD.TAB_ROOM' },
    { id: 'list', key: 'FD.TAB_LIST' },
    { id: 'absences', key: 'FD.TAB_ABSENCES' },
  ];
  protected readonly tab = signal<Tab>('today');
  /** The patient the plan last pointed at, so the list can echo the selection. */
  protected readonly highlight = signal<string | null>(null);
  @ViewChild(WaitingRoomDesignerComponent) private designer?: WaitingRoomDesignerComponent;
  protected readonly board = loadable<FrontDesk | null>(null);
  protected readonly today = loadable<Appointment[]>([]);
  protected readonly chairChoice = signal<Record<string, string>>({});
  protected readonly walkInOpen = signal(false);
  protected readonly walkInPatient = signal<PickedPatient | null>(null);
  protected readonly walkIn = formState({ firstName: '', lastName: '', phone: '', typeId: '', practitionerId: '', notes: '' });
  protected readonly saving = signal(false);
  protected readonly canManage = computed(() => this.permissions.can('WAITING_ROOM_MANAGE'));

  protected readonly freeChairs = computed(() => (this.board.data()?.chairs ?? []).filter(c => !c.occupied));
  protected readonly kpis = computed(() => {
    const k = this.board.data()?.kpis;
    if (!k) {
      return [];
    }
    // averageWaitMinutes and longestWaitMinutes are genuinely absent when nobody has
    // waited yet — not zero. Rendering the raw value put "null min" on the board.
    const mins = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v)} min`);
    const known = (k.waitingMale ?? 0) + (k.waitingFemale ?? 0);
    return [
      {
        key: 'FD.KPI.WAITING',
        value: String(k.waiting),
        hint: known > 0 ? `${k.waitingMale ?? 0} ♂ · ${k.waitingFemale ?? 0} ♀` : '',
        tone: 'ok' as const,
      },
      { key: 'FD.KPI.IN_TREATMENT', value: String(k.inTreatment), hint: '', tone: 'ok' as const },
      { key: 'FD.KPI.ARRIVED', value: String(k.arrivedToday), hint: '', tone: 'ok' as const },
      { key: 'FD.KPI.AVG_WAIT', value: mins(k.averageWaitMinutes), hint: '', tone: waitTone(k.averageWaitMinutes ?? 0) },
      { key: 'FD.KPI.LONGEST', value: mins(k.longestWaitMinutes), hint: '', tone: waitTone(k.longestWaitMinutes ?? 0) },
      { key: 'FD.KPI.SEATS', value: `${k.seatsOccupied ?? 0} / ${k.seatsTotal ?? 0}`, hint: '', tone: 'ok' as const },
      { key: 'FD.KPI.CHAIRS', value: `${k.chairsOccupied} / ${k.chairsTotal}`, hint: '', tone: 'ok' as const },
    ];
  });
  /** Booked visits that have not started: the people the desk is still waiting for. */
  protected readonly expected = computed(() =>
    this.today.data()
      .filter(a => a.status === 'SCHEDULED' || a.status === 'CONFIRMED' || a.status === 'LATE')
      .sort((a, b) => a.dateTime.localeCompare(b.dateTime)),
  );
  /** Today's visits that are over, one way or another: done, missed or cancelled. */
  protected readonly finished = computed(() =>
    this.today.data()
      .filter(a => a.status === 'COMPLETED' || a.status === 'NO_SHOW' || a.status === 'CANCELLED')
      .sort((a, b) => a.dateTime.localeCompare(b.dateTime)),
  );

  private readonly translate = inject(TranslateService);
  private readonly lang = toSignal(this.translate.onLangChange.pipe(map(e => e.lang)),
    { initialValue: this.translate.currentLang || this.translate.getDefaultLang() || 'fr' });
  /** The screen's three parts as folder tabs; Today carries how many people are in the clinic. */
  protected readonly folderTabs = computed<FolderTab[]>(() => {
    this.lang();
    const k = this.board.data()?.kpis;
    return this.tabs.map(t => ({
      value: t.id,
      label: this.translate.instant(t.key),
      count: t.id === 'today' && k ? this.visitsToday() : null,
    }));
  });

  protected setTab(value: string): void {
    if (value === 'today' || value === 'week' || value === 'room' || value === 'list' || value === 'absences') this.tab.set(value);
  }

  protected stateOf(status: string | undefined): VisitState {
    return visitState(status);
  }

  // ── Week calendar, confirmations, waiting-list panel ───────────────────

  private readonly scheduleApi = inject(ScheduleApiService);
  private readonly router = inject(Router);
  /** The Monday the week calendar starts on. */
  protected readonly weekStart = signal(mondayOf(clinicNow()));
  protected readonly week = loadable<Appointment[]>([]);
  protected readonly waiting = loadable<WaitingEntry[]>([]);
  protected readonly weekPractitionerChoice = signal<string | null>(null);
  protected readonly canConfirm = computed(() => this.permissions.can('AGENDA_MANAGE'));

  /** Who has visits this week, so the switch offers nobody with an empty calendar. */
  protected readonly weekPractitioners = computed(() => {
    const seen = new Map<string, string>();
    for (const a of this.week.data()) if (a.practitionerId && !seen.has(a.practitionerId)) seen.set(a.practitionerId, a.practitionerName || '—');
    return [...seen].map(([id, label]) => ({ id, label }));
  });
  protected readonly weekPractitioner = computed(() => this.weekPractitionerChoice() ?? this.permissions.practitionerId() ?? this.weekPractitioners()[0]?.id ?? null);
  protected readonly weekPractitionerName = computed(() => this.weekPractitioners().find(p => p.id === this.weekPractitioner())?.label ?? '—');

  private readonly weekDays = computed(() => Array.from({ length: 7 }, (_, i) => {
    const d = new Date(this.weekStart());
    d.setDate(d.getDate() + i);
    return d;
  }));

  protected readonly weekLabel = computed(() => {
    const fmt = new Intl.DateTimeFormat(this.lang(), { day: '2-digit', month: 'short' });
    const days = this.weekDays();
    return `${fmt.format(days[0])} – ${fmt.format(days[6])}`;
  });

  private readonly weekMine = computed(() => this.week.data().filter(a => a.practitionerId === this.weekPractitioner()));

  /** One row per day; Sunday only when something is booked on it. */
  protected readonly weekRows = computed<TimelineRow[]>(() => {
    const today = dayKey(clinicNow());
    const busy = new Set(this.weekMine().map(a => dayKey(clinicDate(a.dateTime))));
    return this.weekDays()
      .filter(d => d.getDay() !== 0 || busy.has(dayKey(d)))
      .map(d => ({
        id: dayKey(d),
        label: new Intl.DateTimeFormat(this.lang(), { weekday: 'short' }).format(d),
        sub: dayKey(d) === today ? this.translate.instant('COMMON.TODAY') : new Intl.DateTimeFormat(this.lang(), { day: '2-digit', month: 'short' }).format(d),
      }));
  });

  protected readonly weekBounds = computed(() => {
    const visits = this.weekMine().map(a => ({ start: minutesOf(a.dateTime), end: minutesOf(a.dateTime) + (a.durationMinutes || 30) }));
    return {
      start: Math.min(DAY_START, ...visits.map(v => Math.floor(v.start / 60) * 60)),
      end: Math.max(DAY_END, ...visits.map(v => Math.ceil(v.end / 60) * 60)),
    };
  });

  /** The practitioner's visits by their state, and the gaps still open today and later. */
  protected readonly weekVisits = computed<TimelineVisit[]>(() => {
    const out: TimelineVisit[] = this.weekMine().map(a => {
      const start = minutesOf(a.dateTime);
      return {
        id: a.id, row: dayKey(clinicDate(a.dateTime)), start, end: start + (a.durationMinutes || 30),
        state: visitState(a.status), name: a.patientName ?? '', detail: this.config.labelOf(a), clickable: !!a.patientId,
      };
    });
    const today = dayKey(clinicNow());
    const now = minutesNow();
    const open = `+ ${this.translate.instant('VISIT.OPEN_SLOT')}`;
    for (const row of this.weekRows()) {
      if (row.id < today) continue;
      const taken = out.filter(v => v.row === row.id && v.state !== 'cancelled' && v.state !== 'noshow');
      const from = row.id === today ? Math.max(DAY_START, Math.ceil(now / 15) * 15) : DAY_START;
      for (const gap of freeGaps(taken, from, DAY_END, 30)) {
        out.push({ id: `open-${row.id}-${gap.start}`, row: row.id, start: gap.start, end: gap.end, state: 'open', name: open, detail: `${gap.end - gap.start} min` });
      }
    }
    return out;
  });

  protected shiftWeek(by: -1 | 1): void {
    const d = new Date(this.weekStart());
    d.setDate(d.getDate() + by * 7);
    this.weekStart.set(d);
    void this.loadWeek();
  }

  private loadWeek(options?: { silent?: boolean }): Promise<unknown> {
    const from = this.weekStart();
    const to = new Date(from);
    to.setDate(to.getDate() + 7);
    return this.week.load(() => this.api.appointmentsBetween(from, to), options);
  }

  protected openVisit(appointmentId: string): void {
    const appt = this.week.data().find(a => a.id === appointmentId);
    if (appt?.patientId) void this.router.navigate(['/patients', appt.patientId]);
  }

  /** Today's visits nobody has confirmed yet. */
  protected readonly unconfirmed = computed(() => this.expected().filter(a => a.status === 'SCHEDULED' || a.status === 'LATE'));

  /** The desk rang and the patient is coming: the visit is marked confirmed. */
  protected confirmVisit(a: Appointment): Promise<void> {
    return this.act(() => firstValueFrom(this.scheduleApi.updateAppointment(a.id, { status: 'CONFIRMED' })));
  }

  protected readonly waitlist = computed(() => this.waiting.data().filter(w => !w.status || w.status === 'WAITING'));

  /** The first gap left today that is long enough, with the practitioner the entry asks for or whoever is free first. */
  protected slotFor(w: WaitingEntry): { start: number; practitionerId: string; label: string } | null {
    const need = w.durationMinutes || 30;
    const now = minutesNow();
    const from = Math.max(DAY_START, Math.ceil(now / 15) * 15);
    const candidates = w.practitionerId ? [w.practitionerId] : this.practitioners.active().map(p => p.id);
    let best: { start: number; practitionerId: string; label: string } | null = null;
    for (const practitionerId of candidates) {
      const taken = this.today.data()
        .filter(a => a.practitionerId === practitionerId && a.status !== 'CANCELLED' && a.status !== 'NO_SHOW')
        .map(a => ({ start: minutesOf(a.dateTime), end: minutesOf(a.dateTime) + (a.durationMinutes || 30) }));
      const gap = freeGaps(taken, from, DAY_END, need)[0];
      if (gap && (!best || gap.start < best.start)) best = { start: gap.start, practitionerId, label: clock(gap.start) };
    }
    return best;
  }

  /** Books the waiting patient into that gap; the server still refuses a blocked or taken slot. */
  protected fillSlot(w: WaitingEntry): Promise<void> {
    const slot = this.slotFor(w);
    if (!slot) return Promise.resolve();
    const at = clinicNow();
    at.setHours(Math.floor(slot.start / 60), slot.start % 60, 0, 0);
    return this.act(() => this.api.scheduleFromWaitingList(w.id, { dateTime: clinicIso(at), practitionerId: slot.practitionerId }));
  }

  // ── Day flow as the reference draws it ───────────────────────────────

  private readonly financeApi = inject(FinanceApi);
  private readonly pageLabel = inject(PageLabelService);
  /** What each patient still owes, for the checkout column; empty without the right to read billing. */
  private readonly balances = signal<Map<string, number>>(new Map());
  /** The waiting patient whose chair is being chosen. */
  protected readonly seatPick = signal<string | null>(null);

  protected readonly inChair = computed(() => (this.board.data()?.chairs ?? []).filter(c => c.occupied));
  protected readonly visitsToday = computed(() => this.today.data().filter(a => a.status !== 'CANCELLED').length);
  /** Gaps of half an hour or more still free today, over everyone working. */
  protected readonly openToday = computed(() => {
    const now = minutesNow();
    const from = Math.max(DAY_START, Math.ceil(now / 15) * 15);
    const ids = new Set(this.today.data().map(a => a.practitionerId).filter((id): id is string => !!id));
    let open = 0;
    for (const id of ids) {
      const taken = this.today.data()
        .filter(a => a.practitionerId === id && a.status !== 'CANCELLED' && a.status !== 'NO_SHOW')
        .map(a => ({ start: minutesOf(a.dateTime), end: minutesOf(a.dateTime) + (a.durationMinutes || 30) }));
      open += freeGaps(taken, from, DAY_END, 30).length;
    }
    return open;
  });

  /** Treated today and something is still owed: the desk takes the payment before they leave. */
  protected readonly checkout = computed(() => this.finished().filter(a => a.status === 'COMPLETED' && this.owed(a) > 0));
  protected readonly done = computed(() => this.finished().filter(a => !(a.status === 'COMPLETED' && this.owed(a) > 0)));

  protected owed(a: Appointment): number {
    return (a.patientId && this.balances().get(a.patientId)) || 0;
  }

  private async loadBalances(): Promise<void> {
    if (!this.permissions.can('BILLING_READ')) return;
    try {
      const debts = await this.financeApi.debts({ debtOnly: true });
      this.balances.set(new Map((debts.rows ?? []).map(r => [r.patientId as string, r.balance ?? 0])));
    } catch { /* the column stays empty; the rest of the desk does not depend on it */ }
  }

  /** One free chair seats at once; several ask which. */
  protected seatClick(w: WaitingCard): void {
    const free = this.freeChairs();
    if (free.length === 1) void this.seatIn(w, free[0].chairId);
    else this.seatPick.update(id => (id === w.appointmentId ? null : w.appointmentId));
  }

  protected seatIn(w: WaitingCard, chairId: string): Promise<void> {
    this.seatPick.set(null);
    return this.step(w.appointmentId, 'FD.DONE.SEATED', w.patientName, () => this.api.seat(w.appointmentId, chairId));
  }

  protected readonly walkInValid = computed(() => !!this.walkInPatient() || (this.walkIn.value().firstName.trim() !== '' && this.walkIn.value().lastName.trim() !== ''));

  constructor() {
    // A link may open a tab directly: `/front-desk?tab=list` (the dashboard's waitlist offer).
    const linkedTab = inject(ActivatedRoute, { optional: true })?.snapshot.queryParamMap.get('tab');
    if (linkedTab) this.setTab(linkedTab);
    void this.reload();
    // "Front desk, 11 visits today": the muted half of the page title.
    effect(() => {
      this.lang();
      const visits = this.visitsToday();
      untracked(() => this.pageLabel.set(this.translate.instant('FD.TITLE') + ',', this, this.translate.instant('FD.VISITS_TODAY', { count: visits })));
    });
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => this.pageLabel.clear(this));
    // The server says when anything on this screen changed; a quiet minute also refreshes, because waiting times grow on their own.
    merge(this.live.of('appointment', 'waiting-list', 'agenda-config')).pipe(takeUntilDestroyed(destroyRef)).subscribe(() => void this.reload());
    pollEvery(() => void this.reload({ silent: true }));
  }

  /** Hands the plan a patient to seat; free seats light up and the next click places them. */
  protected assignSeat(w: WaitingCard): void {
    this.highlight.set(w.appointmentId);
    this.designer?.beginAssign(w);
  }

  protected tone(w: WaitingCard): 'ok' | 'warn' | 'critical' {
    return waitTone(w.waitMinutes);
  }

  protected async reload(options?: { silent?: boolean }): Promise<void> {
    const start = clinicNow();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    await Promise.all([
      this.board.load(() => this.api.board(), options),
      this.today.load(() => this.api.appointmentsBetween(start, end), options),
      this.loadWeek(options),
      this.waiting.load(() => this.api.waitingList(), options),
      this.loadBalances(),
    ]);
  }

  /** The chair board names the visit, not the patient's file: today's list has it. */
  protected inChairPatient(c: ChairBoard): string | undefined {
    return this.today.data().find(a => a.id === c.appointmentId)?.patientId;
  }

  protected canOpen(patientId: string | null | undefined): boolean {
    return !!patientId && this.permissions.can('PATIENT_READ');
  }

  protected openFile(patientId: string | null | undefined): void {
    if (patientId) void this.router.navigate(['/patients', patientId]);
  }

  /**
   * A step of a visit, which takes effect at once: what was done is said, with a way back for a few
   * seconds (UX audit H7). The server puts the visit back with the times it had.
   */
  private step(id: string | null | undefined, messageKey: string, patient: string | null | undefined, action: () => Promise<unknown>): Promise<void> {
    return this.act(async () => {
      await action();
      if (!id) return;
      this.toast.undoable(this.translate.instant(messageKey, { patient: patient ?? '' }), this.translate.instant('COMMON.UNDO'),
        () => void this.act(() => this.api.undo(id)));
    });
  }

  private async act(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
      await this.reload();
    } catch (error) {
      this.errors.report(error);
    }
  }

  protected chooseChair(appointmentId: string, chairId: string): void {
    this.chairChoice.update(c => ({ ...c, [appointmentId]: chairId }));
  }

  protected seat(w: WaitingCard): Promise<void> {
    return this.step(w.appointmentId, 'FD.DONE.SEATED', w.patientName, async () => {
      await this.api.seat(w.appointmentId, this.chairChoice()[w.appointmentId]);
      this.chairChoice.update(c => ({ ...c, [w.appointmentId]: '' }));
    });
  }

  protected checkIn(a: Appointment): Promise<void> {
    return this.step(a.id, 'FD.DONE.ARRIVED', a.patientName, () => this.api.checkIn(a.id));
  }

  protected finish(c: ChairBoard): Promise<void> {
    return this.step(c.appointmentId, 'FD.DONE.FINISHED', c.patientName, () => this.api.finish(c.appointmentId));
  }

  protected backToWaiting(c: ChairBoard): Promise<void> {
    return this.act(() => this.api.backToWaiting(c.appointmentId));
  }

  protected move(index: number, by: -1 | 1): Promise<void> {
    const ids = (this.board.data()?.waiting ?? []).map(w => w.appointmentId);
    const target = index + by;
    if (target < 0 || target >= ids.length) {
      return Promise.resolve();
    }
    [ids[index], ids[target]] = [ids[target], ids[index]];
    return this.act(() => this.api.reorder(ids));
  }

  protected openWalkIn(): void {
    this.walkInPatient.set(null);
    this.walkIn.reset({ firstName: '', lastName: '', phone: '', typeId: '', practitionerId: this.permissions.practitionerId() || '', notes: '' });
    this.walkInOpen.set(true);
  }

  protected async saveWalkIn(): Promise<void> {
    const f = this.walkIn.value();
    const patient = this.walkInPatient();
    this.saving.set(true);
    try {
      await this.api.walkIn({
        patientId: patient?.id,
        firstName: patient ? undefined : f.firstName.trim(),
        lastName: patient ? undefined : f.lastName.trim(),
        phone: patient ? undefined : f.phone.trim() || undefined,
        appointmentTypeId: f.typeId || undefined,
        practitionerId: f.practitionerId || undefined,
        notes: f.notes.trim() || undefined,
      });
      this.walkInOpen.set(false);
      await this.reload();
    } catch (error) {
      this.errors.report(error);
    } finally {
      this.saving.set(false);
    }
  }
}
