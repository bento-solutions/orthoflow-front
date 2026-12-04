import { InvoiceService } from '../billing/services/invoice.service';
import { MoneyPipe, NumPipe } from '../../shared/pipes/money.pipe';
import { Component, DestroyRef, OnInit, TemplateRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { merge } from 'rxjs';
import { map, scan } from 'rxjs/operators';
import { PatientService } from '../../core/services/patient.service';
import { PatientDirectoryApi, DirectoryKpis, RecallKind, RecallRow } from '../patients/patient-directory-api.service';
import { AppDatePipe } from '../../shared/pipes/app-date.pipe';
import { ScheduleService } from '../../core/services/schedule.service';
import { Appointment } from '../../core/models/patient.model';
import { IconComponent, IconName } from '../../shared/ui/icon.component';
import { CanDirective } from '../../shared/directives/can.directive';
import { FolderTab, FolderTabsComponent } from '../../shared/ui/folder-tabs.component';
import { CardHeaderComponent } from '../../shared/ui/card-header.component';
import { NextUpCardComponent } from '../../shared/ui/next-up-card.component';
import { DayTimelineComponent, TimelineInline, TimelineRow, TimelineVisit } from '../../shared/ui/day-timeline.component';
import { AssistantPillComponent } from '../../shared/ui/assistant-pill.component';
import { BarcodeStripComponent } from '../../shared/ui/barcode-strip.component';
import { MoneyBarComponent } from '../../shared/ui/money-bar.component';
import { AvatarComponent } from '../../shared/ui/avatar.component';
import { LollipopChartComponent, LollipopPoint } from '../../shared/charts/lollipop-chart.component';
import { RadarAxis, RadarChartComponent } from '../../shared/charts/radar-chart.component';
import { VISIT_STATE_KEY, visitState } from '../../shared/ui/visit-state';
import { PermissionService } from '../../core/services/permission.service';
import { AgendaConfigService } from '../../core/services/agenda-config.service';
import { FrontDesk, FrontDeskApi, WaitingEntry } from '../front-desk/front-desk-api.service';
import { freeGaps } from '../front-desk/front-desk.component';
import { FinanceApi, FinanceDashboard, ProductionSeries, SeriesBucket } from '../../core/services/finance-api.service';
import { AnalyticsApi, ChairUtilization, ClinicalKpis, GoalTracking } from '../../core/services/analytics-api.service';
import { PracticeProfileService } from '../../core/services/practice-profile.service';
import { PageLabelService } from '../../core/services/page-label.service';
import { AuthService } from '../../core/services/auth.service';
import { formatMoney, formatNumber } from '../../core/utils/format';
import { pollEvery, refreshOnLive } from '../../core/services/live-refresh';
import { CacheOptions, QueryCache } from '../../core/services/query-cache.service';
import { Permission } from '../../core/models/permission';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/* ApexCharts is configured in JavaScript and cannot resolve CSS custom
   properties, so these three token values are mirrored here. They are the
   only hardcoded colours left in the screen; if the palette in
   `tokens.css` moves, these move with it. */


type DashRange = 'today' | 'week' | 'month';
type DashTab = 'schedule' | 'waitlist' | 'recalls' | 'noshows';
const DASH_TABS: readonly string[] = ['schedule', 'waitlist', 'recalls', 'noshows'];
type VisitFilter = 'all' | 'expected' | 'clinic' | 'finished';

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Minutes from midnight, in the clinic's own (local) time. */
const minutesOf = (iso: string | undefined) => {
  const d = iso ? new Date(iso) : new Date();
  return d.getHours() * 60 + d.getMinutes();
};
const timeOf = (iso: string | undefined) => {
  const m = minutesOf(iso);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/**
 * Practice overview.
 *
 * Organised around the three questions a practice owner opens this screen
 * to answer — what is happening today, what needs me, and how is the
 * practice trending — rather than four identically-weighted counters
 * (audit VIII.7).
 *
 * Every figure on this screen is derived from data the API actually
 * returned. Nothing is seeded, estimated or placeheld: on a clinical
 * screen an invented number is indistinguishable from a real one, and the
 * previous build shipped hardcoded series alongside live ones.
 */
@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    NumPipe, MoneyPipe, AppDatePipe,
    CommonModule, RouterLink, TranslateModule,
    IconComponent, CanDirective, FolderTabsComponent, CardHeaderComponent, NextUpCardComponent, DayTimelineComponent,
    AssistantPillComponent, BarcodeStripComponent, MoneyBarComponent, AvatarComponent, LollipopChartComponent, RadarChartComponent,
  ],
  template: `
    <!-- The period switch sits at the end of the page's title row. -->
    <ng-template #rangeCtl>
      <div class="seg seg-period" role="group" [attr.aria-label]="'DASH.RANGE' | translate">
        @for (r of ranges; track r.value) {
          <button type="button" class="seg-item seg-lg" [class.is-active]="range() === r.value" [attr.aria-pressed]="range() === r.value" (click)="range.set(r.value)">{{ r.key | translate }}</button>
        }
      </div>
    </ng-template>

    <!-- Sits on the first open slot of the day while someone is on the waiting list. -->
    <ng-template #offerPill>
      <app-assistant-pill link="/front-desk" [label]="offerLabel()" />
    </ng-template>

    <div class="anim-rise">
      <!-- ── The day at a glance, between the title and the calendar ────── -->
      <section class="mb-6 mt-1 grid gap-2 sm:grid-cols-2 xl:grid-cols-[auto_auto_minmax(0,1fr)_auto]" [attr.aria-label]="'DASH.BRIEF.TITLE' | translate">
        @if (!ready()) {
          @for (w of [13, 11, 24, 17]; track $index) { <div class="skeleton h-[3.25rem] rounded-full" [style.min-width.rem]="w" aria-hidden="true"></div> }
        } @else {
          <a routerLink="/schedule" class="brief">
            <span class="icon-circle"><app-icon name="clock" [size]="15" /></span>
            <span class="min-w-0 leading-tight">
              <span class="caption block">{{ (brief().mine ? 'DASH.BRIEF.TODAY_ME' : 'DASH.BRIEF.TODAY_CLINIC') | translate }}</span>
              <span class="block truncate text-md font-semibold tabular-nums">
                @if (brief().today; as d) { {{ d.start }} <span class="font-normal text-ink-500">→</span> {{ d.end }} } @else { {{ 'DASH.BRIEF.NO_VISITS' | translate }} }
              </span>
            </span>
          </a>
          <a routerLink="/schedule" class="brief">
            <span class="icon-circle"><app-icon name="sun" [size]="15" /></span>
            <span class="min-w-0 leading-tight">
              <span class="caption block">{{ 'DASH.BRIEF.TOMORROW' | translate }}</span>
              <span class="block truncate text-md font-semibold tabular-nums">
                @if (brief().tomorrow; as t) { {{ 'DASH.BRIEF.STARTS_AT' | translate: { time: t } }} } @else { {{ 'DASH.BRIEF.NO_VISITS' | translate }} }
              </span>
            </span>
          </a>
          @if (may('BILLING_READ')) {
            <div class="brief">
              <span class="icon-circle text-critical-700"><app-icon name="alert-triangle" [size]="15" /></span>
              <span class="min-w-0 flex-1 leading-tight">
                <span class="caption block">{{ 'DASH.BRIEF.OVERDUE' | translate }}</span>
                <span class="flex min-w-0 items-center gap-x-4 overflow-hidden">
                  @for (inv of overdueTop(); track inv.id) {
                    <a [routerLink]="['/billing/invoices', inv.id]" class="min-w-0 truncate text-md no-underline">
                      <span class="font-semibold tabular-nums text-critical-700">{{ inv.amount | money }}</span>
                      <span class="text-ink-900"> {{ inv.patient }}</span>
                    </a>
                  } @empty {
                    <span class="text-md font-semibold">{{ 'DASH.BRIEF.NO_OVERDUE' | translate }}</span>
                  }
                </span>
              </span>
            </div>
          }
          @if (may('FINANCE_VIEW')) {
            <a routerLink="/finance" class="brief">
              <span class="icon-circle"><app-icon name="trending-up" [size]="15" /></span>
              <span class="min-w-0 leading-tight">
                <span class="caption block">{{ 'DASH.BRIEF.REVENUE' | translate }}</span>
                <span class="flex items-baseline gap-2 text-md tabular-nums">
                  <span class="font-semibold">{{ revenueVs()?.current | money }}</span>
                  <span class="text-ink-500">{{ 'DASH.BRIEF.VS' | translate }} {{ revenueVs()?.previous | money }}</span>
                  @if (revenueDelta(); as d) {
                    <span class="rounded-full px-1.5 text-xs font-semibold" [class.bg-periwinkle]="d.up" [class.text-petrol-900]="d.up" [class.bg-ember/15]="!d.up" [class.text-critical-700]="!d.up">{{ d.text }}</span>
                  }
                </span>
              </span>
            </a>
          }
        }
      </section>

      <!-- ── Today ──────────────────────────────────────────────────────── -->
      <app-folder-tabs [tabs]="tabs()" [active]="tab()" (activeChange)="setTab($event)" [addLabel]="'DASH.ADD_TAB' | translate" data-tour="dash-today">
        <ng-container tabs-end>
          @if (!ready()) {
            <span class="skeleton h-[2.125rem] w-[12.5rem] rounded-full" aria-hidden="true"></span>
            <span class="skeleton h-[2.125rem] w-[7.75rem] rounded-full" aria-hidden="true"></span>
          } @else {
          @if (practitioners().length) {
            <span class="chip-soft ps-1">
              <span class="flex">
                @for (p of practitioners().slice(0, 3); track p.id) {
                  <app-avatar [name]="p.label" [tone]="$index === 0 ? 'ink' : $index === 1 ? 'periwinkle' : 'white'" [size]="26" class="rounded-full ring-2 ring-card" [class.-ms-2]="!$first" />
                }
              </span>
              {{ 'DASH.ON_SHIFT' | translate: { count: practitioners().length } }}
            </span>
          }
          @if (board(); as b) {
            <span class="chip-soft">
              <span class="h-[5px] w-[5px] rounded-full bg-ember"></span>
              {{ 'DASH.CHAIRS_BUSY' | translate: { busy: b.kpis?.chairsOccupied ?? 0, total: b.kpis?.chairsTotal ?? 0 } }}
            </span>
          }
          }
        </ng-container>

        @switch (tab()) {
          @case ('schedule') {
            <div class="px-4 pb-4 pt-3.5">
              <app-card-header icon="calendar" [title]="'DASH.PATIENTS_TODAY' | translate" [loading]="!ready()"
                               [subtitle]="'DASH.SCHEDULE_SUB' | translate: { appointments: todayVisits().length, practitioners: practitioners().length, day: todayLabel() }"
                               expandTo="/schedule" [expandLabel]="'DASHBOARD.OPEN_SCHEDULE' | translate">
                <div class="seg" role="group" [attr.aria-label]="'DASH.FILTER' | translate">
                  @for (f of filters(); track f.value) {
                    <button type="button" class="seg-item" [class.is-active]="filter() === f.value" [attr.aria-pressed]="filter() === f.value" (click)="filter.set(f.value)">
                      {{ f.key | translate }} <span class="seg-count">{{ f.count }}</span>
                    </button>
                  }
                </div>
              </app-card-header>
              <div class="mt-3 flex flex-col gap-4 lg:flex-row">
                @if (!ready()) {
                  <div class="skeleton min-h-[14.5rem] shrink-0 rounded-tab lg:w-[14.3125rem]" aria-hidden="true"></div>
                } @else if (nextUp(); as n) {
                  <app-next-up-card class="min-h-[14.5rem] shrink-0 lg:w-[14.3125rem]" [eyebrow]="n.eyebrow" [name]="n.name" [lines]="n.lines"
                                    [actionLabel]="n.action" (action)="openFrontDesk()" />
                } @else {
                  <div class="grid min-h-[14.5rem] shrink-0 place-items-center rounded-tab bg-ink-900/[0.04] px-4 text-center text-sm text-ink-500 lg:w-[14.3125rem]">
                    {{ 'DASH.NO_ONE_NEXT' | translate }}
                  </div>
                }
                <div class="min-w-0 flex-1 overflow-x-auto">
                  @if (!ready()) {
                    <div class="flex h-full min-h-[14.5rem] flex-col gap-3 pt-1" aria-hidden="true">
                      <div class="skeleton skeleton-text w-full"></div>
                      @for (i of [1, 2, 3]; track i) { <div class="skeleton h-[2.75rem] rounded-full" [style.width.%]="92 - i * 14"></div> }
                    </div>
                  } @else if (todayVisits().length) {
                    <app-day-timeline [rows]="timelineRows()" [visits]="timelineVisits()" [dayStart]="dayBounds().start" [dayEnd]="dayBounds().end"
                                      [now]="nowMinutes()" [inline]="timelineInline()" [large]="true" (pick)="openPatient($event.id)" />
                  } @else {
                    <div class="empty empty-compact h-full">
                      <div class="empty-icon"><app-icon name="calendar" [size]="20" /></div>
                      <p class="empty-title">{{ 'DASHBOARD.NO_APPOINTMENTS_TODAY' | translate }}</p>
                      <p class="empty-text">{{ 'DASHBOARD.NO_APPOINTMENTS_TODAY_HINT' | translate }}</p>
                    </div>
                  }
                </div>
              </div>
              <!-- What each colour of the calendar means. -->
              <ul class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 lg:ps-[15.3125rem]" [attr.aria-label]="'DASH.LEGEND' | translate">
                @for (k of legend; track k.state) {
                  <li class="flex items-center gap-1.5 text-xs text-ink-500"><span class="legend-swatch" [class]="'legend-swatch legend-' + k.state"></span>{{ k.key | translate }}</li>
                }
              </ul>
            </div>
          }
          @case ('waitlist') {
            <div class="min-h-[20.9375rem] px-4 pb-4 pt-3.5">
              <app-card-header icon="users" [title]="'DASH.WAITLIST' | translate" [subtitle]="'DASH.WAITLIST_SUB' | translate: { count: waitlist().length }" expandTo="/front-desk" />
              <ul class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                @for (w of waitlist(); track w.id) {
                  <li class="flex items-center gap-2.5 rounded-full bg-surface py-1.5 pe-3 ps-1.5 shadow-xs">
                    <app-avatar [name]="w.patientName ?? ''" />
                    <span class="min-w-0 flex-1 leading-tight">
                      <span class="block truncate text-sm font-semibold">{{ w.patientName }}</span>
                      <span class="block truncate text-xs text-ink-500">{{ w.typeName }}@if (w.practitionerName) { · {{ w.practitionerName }} }</span>
                    </span>
                    @if (w.durationMinutes) { <span class="pill pill-idle shrink-0">{{ w.durationMinutes }} {{ 'DASHBOARD.MIN' | translate }}</span> }
                  </li>
                } @empty {
                  <li class="text-sm text-ink-500">{{ 'DASH.EMPTY_LIST' | translate }}</li>
                }
              </ul>
            </div>
          }
          @case ('recalls') {
            <div class="min-h-[20.9375rem] px-4 pb-4 pt-3.5">
              <app-card-header icon="bell" [title]="'REC.TITLE' | translate" [subtitle]="'DASH.RECALLS_SUB' | translate: { count: recalls().length }"
                               expandTo="/recalls" [expandLabel]="'DASH.OPEN_RECALLS' | translate">
                <div class="seg" role="group" [attr.aria-label]="'REC.TITLE' | translate">
                  @for (k of recallKinds; track k) {
                    <button type="button" class="seg-item" [class.is-active]="recallKind() === k" [attr.aria-pressed]="recallKind() === k" (click)="recallKind.set(k)">{{ 'DASH.RECALL_KINDS.' + k | translate }}</button>
                  }
                </div>
              </app-card-header>
              <ul class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                @for (r of recalls().slice(0, 12); track r.patientId) {
                  <li>
                    <a [routerLink]="['/patients', r.patientId]" class="flex items-center gap-2.5 rounded-full bg-surface py-1.5 pe-3 ps-1.5 no-underline shadow-xs">
                      <app-avatar [name]="recallName(r)" />
                      <span class="min-w-0 flex-1 leading-tight">
                        <span class="block truncate text-sm font-semibold text-ink-900">{{ recallName(r) }}</span>
                        <span class="block truncate text-xs text-ink-500">
                          @if (r.lastVisit) { {{ 'DASH.LAST_VISIT' | translate }} {{ r.lastVisit | appDate }} } @else { {{ 'REC.NEVER' | translate }} }@if (r.primaryPractitionerName) { · {{ r.primaryPractitionerName }} }
                        </span>
                      </span>
                    </a>
                  </li>
                } @empty {
                  <li class="text-sm text-ink-500">{{ 'DASH.EMPTY_LIST' | translate }}</li>
                }
              </ul>
              @if (recalls().length > 12) {
                <p class="caption mt-3">{{ 'DASH.MORE_IN_RECALLS' | translate: { count: recalls().length - 12 } }}</p>
              }
            </div>
          }
          @case ('noshows') {
            <div class="min-h-[20.9375rem] px-4 pb-4 pt-3.5">
              <app-card-header icon="calendar-x" [title]="'DASH.NO_SHOWS' | translate" [subtitle]="'DASH.NO_SHOWS_SUB' | translate: { count: noShows().length }" expandTo="/schedule" />
              <ul class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                @for (a of noShows(); track a.id) {
                  <li>
                    <a [routerLink]="['/patients', a.patientId]" class="hatch flex items-center gap-2.5 rounded-full py-1.5 pe-3 ps-1.5 no-underline">
                      <app-avatar [name]="nameFor(a)" tone="white" />
                      <span class="min-w-0 flex-1 leading-tight">
                        <span class="block truncate text-sm font-semibold text-ink-900">{{ nameFor(a) }}</span>
                        <span class="block truncate text-xs text-ink-500">{{ agenda.labelOf(a) }} · {{ clockOf(a) }}</span>
                      </span>
                    </a>
                  </li>
                } @empty {
                  <li class="text-sm text-ink-500">{{ 'DASH.EMPTY_LIST' | translate }}</li>
                }
              </ul>
            </div>
          }
        }
      </app-folder-tabs>

      <!-- ── Production, chairs, clinical KPIs, money ───────────────────── -->
      <div class="mt-3 grid gap-3 lg:grid-cols-[1fr_1fr_0.535fr]">
        @if (may('FINANCE_VIEW')) {
        <section class="card flex flex-col px-4 pb-3 pt-3.5 lg:min-h-[14.25rem]">
          <app-card-header icon="trending-up" [title]="'DASH.PRODUCTION' | translate" [subtitle]="productionSub()" [loading]="!ready()" expandTo="/finance" />
          @if (!ready()) {
            <div class="mt-2 flex min-h-0 flex-1 gap-5" aria-hidden="true">
              <div class="flex shrink-0 flex-col pt-3">
                <div class="skeleton h-[1.125rem] w-24 rounded-full"></div>
                <div class="skeleton mt-2.5 h-[2.75rem] w-28 rounded-full"></div>
                <div class="skeleton skeleton-text mt-3 w-[8.5rem]"></div>
                <div class="skeleton skeleton-text mt-1.5 w-20"></div>
              </div>
              <div class="flex h-[10rem] min-w-0 flex-1 items-end gap-[6%] pb-5 lg:h-auto">
                @for (h of [38, 62, 48, 80, 55, 70, 44]; track $index) { <div class="skeleton flex-1 rounded-full" [style.height.%]="h"></div> }
              </div>
            </div>
          } @else {
          <div class="mt-2 flex min-h-0 flex-1 gap-5">
            <div class="flex shrink-0 flex-col pt-3">
              <div class="h-[1.125rem]">
                @if (productionTrend(); as d) {
                  <span class="inline-flex h-[1.125rem] items-center rounded-full bg-periwinkle px-2 text-2xs font-medium text-petrol-900 tabular-nums">{{ d }}</span>
                }
              </div>
              <p class="hero-figure mt-2.5">{{ productionHero() }}</p>
              <p class="caption mt-3 max-w-[9.5rem] leading-snug">
                @for (line of productionCaption(); track $index) { <span class="block">{{ line }}</span> }
              </p>
            </div>
            <div class="h-[10rem] min-w-0 flex-1 lg:h-auto">
              @if (trendPoints().length) {
                <app-lollipop-chart class="h-full" [points]="trendPoints()" [current]="trendCurrent()" [label]="trendLabel() | translate" />
              }
            </div>
          </div>
          }
        </section>
        }

        @if (!ready() && may('AGENDA_VIEW', 'WAITING_ROOM_MANAGE')) {
          <section class="card flex flex-col px-4 pb-4 pt-3.5 lg:min-h-[14.25rem]" aria-hidden="true">
            <app-card-header icon="armchair" [title]="'DASH.CHAIRS_TITLE' | translate" [loading]="true" expandTo="/front-desk" />
            <div class="mt-2 flex min-h-0 flex-1 gap-4">
              <div class="shrink-0 pt-4">
                <div class="h-[1.125rem]"></div>
                <div class="skeleton mt-2.5 h-[2.75rem] w-24 rounded-full"></div>
                <div class="skeleton skeleton-text mt-3 w-28"></div>
              </div>
              <div class="ms-auto grid w-[58%] grid-cols-3 gap-3 pt-2">
                @for (i of [1, 2, 3]; track i) {
                  <div class="flex min-w-0 flex-col border-s-[1.5px] border-ink-300 ps-2">
                    <div class="skeleton skeleton-text w-3/4"></div>
                    <div class="skeleton mt-1.5 h-5 w-1/2 rounded-full"></div>
                    <div class="skeleton skeleton-text mt-1.5 w-2/3"></div>
                    <div class="skeleton mt-auto h-[2.875rem] w-full"></div>
                  </div>
                }
              </div>
            </div>
          </section>
        } @else if (board(); as b) {
          <section class="card flex flex-col px-4 pb-4 pt-3.5 lg:min-h-[14.25rem]">
            <app-card-header icon="armchair" [title]="'DASH.CHAIRS_TITLE' | translate" [subtitle]="chairLoad() ? ('DASH.CHAIRS_SUB_RANGE' | translate: { range: rangeLabel() }) : ('DASH.CHAIRS_SUB' | translate: { count: b.kpis?.chairsTotal ?? 0 })" expandTo="/front-desk" />
            <div class="mt-2 flex min-h-0 flex-1 gap-4">
              <div class="shrink-0 pt-4">
                <div class="h-[1.125rem]"></div>
                <p class="hero-figure mt-2.5">{{ chairHero() }}%</p>
                <p class="caption mt-3 max-w-[8rem] leading-snug">
                  @if (chairLoad(); as u) {
                    {{ 'DASH.CHAIRS_BOOKED' | translate: { booked: hours(u.bookedMinutes / (u.chairs.length || 1)), open: hours(u.openMinutesPerChair) } }}
                  } @else {
                    {{ 'DASH.CHAIRS_NOW' | translate: { busy: b.kpis?.chairsOccupied ?? 0, total: b.kpis?.chairsTotal ?? 0 } }}
                  }
                </p>
              </div>
              <div class="ms-auto grid w-[58%] gap-3 pt-2" [style.grid-template-columns]="'repeat(' + chairColumns().length + ', minmax(0, 1fr))'">
                @for (c of chairColumns(); track c.chairId) {
                  <div class="flex min-w-0 flex-col border-s-[1.5px] ps-2" [class.border-ink-900]="c.occupied" [class.border-ink-300]="!c.occupied">
                    <p class="caption truncate">{{ c.name }}</p>
                    <p class="mt-0.5 truncate text-[1.1875rem] font-medium leading-tight tracking-[-0.02em]">
                      @if (c.load !== null) { {{ c.load }}<span class="text-xs font-normal">%</span> }
                      @else if (c.occupied) { {{ c.minutes ?? 0 }}<span class="text-xs font-normal"> {{ 'DASHBOARD.MIN' | translate }}</span> } @else { — }
                    </p>
                    <p class="mt-0.5 flex items-center gap-1 text-3xs text-ink-500">
                      @if (c.occupied) { <span class="h-1 w-1 shrink-0 rounded-full bg-ember"></span> }
                      <span class="truncate">{{ c.occupied ? c.patientName : ('FD.FREE' | translate) }}</span>
                    </p>
                    <app-barcode-strip [value]="c.load !== null ? c.load / 100 : (c.occupied ? 1 : 0)" class="mt-auto h-[2.875rem]" />
                  </div>
                }
              </div>
            </div>
          </section>
        }

        <section class="card flex flex-col px-4 pb-4 pt-3.5 lg:row-span-2" data-tour="dash-kpis">
          <app-card-header icon="activity" [title]="'DASH.KPI_TITLE' | translate" [subtitle]="clinical() ? ('DASH.KPI_SUB_RANGE' | translate: { range: rangeLabel() }) : ('DASH.KPI_SUB' | translate)" [loading]="!ready()" expandTo="/patients" />
          <div class="mx-auto mt-4 aspect-[250/210] w-full max-w-[18rem]">
            @if (ready()) {
              <app-radar-chart [axes]="radarAxes()" />
            } @else {
              <div class="grid h-full place-items-center" aria-hidden="true"><div class="skeleton aspect-square h-[86%] rounded-full"></div></div>
            }
          </div>
          <div class="mt-3 grid grid-cols-2 gap-x-3 gap-y-3">
            @for (kpi of kpis(); track kpi.key) {
              <a [routerLink]="kpi.link" class="no-underline">
                @if (ready()) {
                  <p class="text-xl leading-tight tracking-[-0.02em]" [class.text-critical-700]="kpi.tone === 'attention'" [class.text-ink-900]="kpi.tone !== 'attention'">{{ kpi.value | num }}</p>
                } @else {
                  <p class="text-xl leading-tight" aria-hidden="true"><span class="skeleton inline-block h-[1.1em] w-10 rounded-full align-middle"></span></p>
                }
                <p class="caption mt-0.5">{{ kpi.key | translate }}</p>
              </a>
            }
          </div>
          <p class="caption mt-auto pt-4">
            @if (!ready()) {
              <span class="skeleton skeleton-text block w-4/5" aria-hidden="true"></span>
            } @else if (clinical(); as k) { {{ 'DASH.KPI_NOTE_RANGE' | translate: { visits: k.visitsBooked, quotes: k.quotesDecided } }} }
            @else { {{ 'DASH.KPI_NOTE' | translate }} }
          </p>
          <app-assistant-pill *appCan="'AGENDA_VIEW'" link="/recalls" class="mt-4 w-fit" [label]="'DASH.OPEN_RECALLS' | translate" />
        </section>

        @if (may('FINANCE_VIEW')) {
        <section class="card flex flex-col px-4 pb-4 pt-3.5 lg:col-span-2 lg:min-h-[12.375rem]">
          <app-card-header icon="wallet" [title]="'DASH.FIN_TITLE' | translate" [subtitle]="financeSub()" [loading]="!ready()" expandTo="/finance">
            <app-assistant-pill *appCan="'BILLING_READ'" link="/finance" [label]="'DASH.REVIEW_DEBTS' | translate" />
          </app-card-header>
          @if (ready() && finance(); as f) {
            <div class="mt-auto flex flex-wrap items-end justify-between gap-x-6 gap-y-2 pt-3">
              <p class="flex items-baseline gap-3">
                <span class="text-[2.5rem] leading-none tracking-[-0.035em]">{{ f.collections | money }}</span>
                <span class="caption">{{ 'DASH.COLLECTED' | translate }}</span>
              </p>
              <div class="flex gap-7 pb-0.5">
                <div><p class="text-[1rem] font-medium leading-tight">{{ f.production | money }}</p><p class="caption mt-0.5">{{ 'DASH.PRODUCTION' | translate }}</p></div>
                <div><p class="text-[1rem] font-medium leading-tight">{{ f.patientDebt | money }}</p><p class="caption mt-0.5">{{ 'DASH.OWED' | translate }}</p></div>
                <div><p class="text-[1rem] font-medium leading-tight">{{ collectionRate() }}%</p><p class="caption mt-0.5">{{ 'DASH.COLLECTION_RATE' | translate }}</p></div>
              </div>
            </div>
            <app-money-bar class="mt-3" [collected]="f.collections ?? 0" [pending]="f.patientDebt ?? 0"
                           [collectedLabel]="('DASH.COLLECTED_LABEL' | translate) + ' · ' + (f.collections | money)" [pendingLabel]="(f.patientDebt | money)" />
          } @else {
            <div class="mt-auto flex flex-wrap items-end justify-between gap-x-6 gap-y-2 pt-3" aria-hidden="true">
              <div class="skeleton h-10 w-48 rounded-full"></div>
              <div class="flex gap-7 pb-0.5">
                @for (i of [1, 2, 3]; track i) {
                  <div><div class="skeleton h-[1.25rem] w-20 rounded-full"></div><div class="skeleton skeleton-text mt-1 w-14"></div></div>
                }
              </div>
            </div>
            <div class="skeleton mt-3 h-9 rounded-full" aria-hidden="true"></div>
          }
        </section>
        }
      </div>

      <!-- ── What needs a person, the patient base, shortcuts ───────────── -->
      <div class="mt-3 grid gap-3 lg:grid-cols-3">
        @if (may('ANALYTICS_VIEW')) {
        <section class="card px-4 pb-4 pt-3.5">
          <app-card-header icon="stethoscope" [title]="'DASH.TOP_TREATMENTS' | translate" [subtitle]="'DASH.TOP_TREATMENTS_SUB' | translate" expandTo="/analytics/procedures" />
          <ul class="mt-3 space-y-1.5">
            @for (m of ready() ? topTreatments() : []; track m.key) {
              <li class="flex items-center gap-3 rounded-full py-1.5 pe-4 ps-1.5" [class.bg-surface]="!m.current" [class.shadow-xs]="!m.current" [class.bg-petrol-900]="m.current" [class.text-white]="m.current">
                <span class="grid h-[1.875rem] w-[3.25rem] shrink-0 place-items-center rounded-full text-2xs font-semibold" [class.bg-card]="!m.current" [class.bg-periwinkle]="m.current" [class.text-petrol-900]="m.current">{{ m.label }}</span>
                @if (m.name) {
                  <span class="min-w-0 flex-1 truncate text-sm font-semibold">{{ m.name }}</span>
                  <span class="hidden shrink-0 text-xs opacity-60 2xl:inline">{{ 'DASH.SESSIONS' | translate: { count: m.sessions } }}</span>
                  <span class="shrink-0 text-end text-sm font-medium tabular-nums">{{ m.revenue | money }}</span>
                } @else {
                  <span class="min-w-0 flex-1 truncate text-sm opacity-60">{{ 'DASH.NO_TREATMENT_MONTH' | translate }}</span>
                }
              </li>
            } @empty {
              @for (i of [1, 2, 3, 4, 5, 6]; track i) { <li class="skeleton h-[2.625rem] rounded-full" aria-hidden="true"></li> }
            }
          </ul>
        </section>
        }

        <section class="card px-4 pb-4 pt-3.5" data-tour="dash-attention">
          <app-card-header icon="alert-triangle" [title]="'DASHBOARD.ATTENTION_TITLE' | translate" />
          @if (!ready()) {
            <ul class="mt-3 space-y-2" aria-hidden="true">
              @for (i of [1, 2, 3]; track i) { <li class="skeleton h-[2.75rem] rounded-full"></li> }
            </ul>
          } @else if (attentionItems().length > 0) {
            <ul class="mt-3 space-y-2">
              @for (item of attentionItems(); track item.key) {
                <li>
                  <a [routerLink]="item.link" class="flex items-center gap-3 rounded-full bg-surface py-1.5 pe-4 ps-1.5 no-underline shadow-xs"
                     [class.ring-attention]="item.tone === 'attention'" [class.hatch-ember]="item.tone === 'critical'">
                    <span class="icon-circle" [class.text-critical-700]="true"><app-icon [name]="item.icon" [size]="15" /></span>
                    <span class="min-w-0 leading-tight">
                      <span class="block truncate text-sm font-semibold text-ink-900">{{ item.key | translate: item.params }}</span>
                      <span class="block truncate text-xs text-ink-500">{{ item.hintKey | translate }}</span>
                    </span>
                  </a>
                </li>
              }
            </ul>
          } @else {
            <div class="empty empty-compact">
              <div class="empty-icon"><app-icon name="check-circle" [size]="20" /></div>
              <p class="empty-title">{{ 'DASHBOARD.ALL_CLEAR' | translate }}</p>
              <p class="empty-text">{{ 'DASHBOARD.ALL_CLEAR_HINT' | translate }}</p>
            </div>
          }
        </section>

        <section class="card px-4 pb-4 pt-3.5">
          <app-card-header icon="zap" [title]="'DASHBOARD.QUICK_ACTIONS' | translate" />
          <div class="mt-3 space-y-2">
            @for (action of quickActions; track action.key) {
              <a [routerLink]="action.link" class="group flex items-center gap-3 rounded-full bg-surface py-1.5 pe-1.5 ps-1.5 no-underline shadow-xs">
                <span class="icon-circle bg-card shadow-none"><app-icon [name]="action.icon" [size]="15" /></span>
                <span class="flex-1 truncate text-sm font-medium text-ink-900">{{ action.key | translate }}</span>
                <span class="grid h-[1.625rem] w-[1.625rem] place-items-center rounded-full bg-petrol-900 text-white"><app-icon name="arrow-right" [size]="12" class="rtl:rotate-180" /></span>
              </a>
            }
          </div>
        </section>
      </div>

      <!-- ── The patient base month by month, beside this month's revenue ── -->
      <section class="card mt-3 flex flex-col px-4 pb-3 pt-3.5 lg:min-h-[16rem]">
        <app-card-header icon="chart" [title]="'DASHBOARD.PATIENT_ANALYTICS' | translate" [subtitle]="'DASH.ADMISSIONS_SUB' | translate" [loading]="!ready()">
          <div class="seg shrink-0 flex-nowrap" role="group" [attr.aria-label]="'DASHBOARD.GRANULARITY' | translate">
            @for (g of granularities; track g.value) {
              <button type="button" class="seg-item" [class.is-active]="granularity() === g.value" [attr.aria-pressed]="granularity() === g.value" (click)="granularity.set(g.value)">{{ g.key | translate }}</button>
            }
          </div>
        </app-card-header>
        @if (!ready()) {
          <div class="skeleton mt-3 min-h-[11rem] flex-1 rounded-tab" aria-hidden="true"></div>
        } @else {
          <div class="mt-2 flex min-h-0 flex-1 flex-col gap-5 lg:flex-row">
            @if (may('FINANCE_VIEW')) {
              <div class="flex shrink-0 flex-col pt-3 lg:w-[15rem]">
                <div class="h-[1.125rem]">
                  @if (revenueDelta(); as d) {
                    <span class="inline-flex h-[1.125rem] items-center rounded-full px-2 text-2xs font-medium tabular-nums" [class.bg-periwinkle]="d.up" [class.text-petrol-900]="d.up" [class.bg-ember/15]="!d.up" [class.text-critical-700]="!d.up">{{ d.text }} {{ 'DASH.VS_LAST_MONTH' | translate }}</span>
                  }
                </div>
                <p class="hero-figure mt-2.5">{{ revenueHero() }}</p>
                <p class="caption mt-3 leading-snug">
                  <span class="block">{{ 'DASH.REVENUE_MTD' | translate }}</span>
                  <span class="block">{{ 'DASH.REVENUE_PREV' | translate: { amount: (revenueVs()?.previous | money) } }}</span>
                </p>
              </div>
            }
            <div class="h-[11rem] min-w-0 flex-1 lg:h-auto">
              @if (hasAdmissionData()) {
                <app-lollipop-chart class="h-full" [points]="admissionPoints()" [current]="admissionCurrent()" [linked]="true" [label]="'DASHBOARD.SERIES_ADMISSIONS' | translate" />
              } @else {
                <div class="empty empty-compact h-full justify-center">
                  <div class="empty-icon"><app-icon name="chart" [size]="20" /></div>
                  <p class="empty-title">{{ 'DASHBOARD.NO_TREND_DATA' | translate }}</p>
                  <p class="empty-text">{{ 'DASHBOARD.NO_TREND_DATA_HINT' | translate }}</p>
                </div>
              }
            </div>
          </div>
        }
      </section>
    </div>
  `,
  styles: [`
    .ring-attention { box-shadow: inset 0 0 0 1.5px rgb(var(--ember)); }
    /* One fact of the day: a translucent pill on the frame, like the clinic and date chips of the title row. */
    .brief { display: flex; align-items: center; gap: .625rem; min-width: 0; min-height: 3.25rem; padding: .375rem 1.125rem .375rem .375rem; border-radius: var(--radius-full); background: rgb(var(--ink-50) / .55); color: var(--text); text-decoration: none; }
    a.brief { transition: background-color var(--dur-1) var(--ease-out); }
    a.brief:hover { background: rgb(var(--ink-50) / .8); }
    /* The legend's swatches repeat the visit chips' fills (visit-chip.component). */
    .legend-swatch { width: .875rem; height: .625rem; border-radius: 3px; flex: none; }
    .legend-chair { background: var(--surface-inverse); }
    .legend-lobby { background: color-mix(in srgb, rgb(var(--ember)) 30%, rgb(255 255 255)); box-shadow: inset 0 0 0 1.5px rgb(var(--ember)); }
    .legend-booked { background: rgb(var(--periwinkle)); }
    .legend-unconfirmed { background: rgb(var(--butter)); }
    .legend-finished { background: rgb(var(--ink-900) / .12); }
    .legend-noshow { background-color: rgb(var(--ember) / .08); background-image: repeating-linear-gradient(135deg, rgb(var(--ember) / .45) 0 2px, transparent 2px 4px); }
  `],
})
export class DashboardComponent implements OnInit {
  private readonly invoiceService = inject(InvoiceService);
  readonly patientService = inject(PatientService);
  private readonly directory = inject(PatientDirectoryApi);
  private readonly scheduleService = inject(ScheduleService);

  /**
   * The patient figures, counted by the server over every patient. They were counted here over the
   * patient list the app keeps, which is the first page of 200: past that, every tile was wrong (audit P1).
   */
  private readonly patientKpis = signal<DirectoryKpis | null>(null);
  private readonly translate = inject(TranslateService);

  readonly granularity = signal<'monthly' | 'quarterly'>('monthly');
  readonly granularities = [
    { value: 'monthly', key: 'DASHBOARD.MONTHLY' },
    { value: 'quarterly', key: 'DASHBOARD.QUARTERLY' },
  ] as const;

  readonly quickActions: { key: string; link: string; icon: IconName }[] = [
    { key: 'DASHBOARD.ACTION_NEW_PATIENT', link: '/patients/register', icon: 'user-plus' },
    { key: 'DASHBOARD.ACTION_SCHEDULE', link: '/schedule', icon: 'calendar' },
    { key: 'DASHBOARD.ACTION_NEW_INVOICE', link: '/billing/invoices/create', icon: 'receipt' },
    { key: 'DASHBOARD.ACTION_STOCK', link: '/stock', icon: 'box' },
  ];

  constructor() {
    // A live event means patient figures really changed: those are asked for again at once.
    refreshOnLive(['appointment', 'patient', 'registration'], () => this.refreshDashboard(true));
    // The poll keeps the live figures current; cached ones wait for their own expiry.
    pollEvery(() => this.refreshDashboard(false));
    this.setUpSteel();
  }

  ngOnInit(): void {
    void this.firstLoad();
  }

  // ── First load ───────────────────────────────────────────────────────

  /**
   * False until the first load has settled. Until then every card shows placeholders of its own
   * size, and the whole page is revealed at once: the cards no longer arrive one by one and push
   * each other around.
   */
  readonly ready = signal(false);
  /** The longest the placeholders wait for a slow answer before showing what has arrived. */
  private static readonly FIRST_LOAD_CAP_MS = 6000;

  /** Waits for the permissions (right after sign-in they are not known yet), then asks for everything at once. */
  private async firstLoad(): Promise<void> {
    await this.permissions.ready();
    const all = Promise.allSettled([
      this.loadPatientKpis(false),
      this.scheduleService.refreshAppointments(),
      this.loadBoard(),
      this.loadRecalls(false),
      this.loadFinance(),
      this.loadTopTreatments(),
      this.loadRevenueVs(),
    ]);
    if (this.permissions.can('BILLING_READ')) this.invoiceService.refreshInvoices();
    await Promise.race([all, new Promise((resolve) => setTimeout(resolve, DashboardComponent.FIRST_LOAD_CAP_MS))]);
    this.ready.set(true);
  }

  /**
   * Whether a card needing these permissions is shown. Before `/me` has answered, the placeholders
   * assume it is, so the page keeps its shape; a person without the right loses the card when the
   * page is revealed.
   */
  may(...needed: Permission[]): boolean {
    return (!this.ready() && !this.permissions.loaded()) || this.permissions.can(...needed);
  }

  private refreshDashboard(fromLiveEvent: boolean): void {
    if (!this.ready()) return;
    void this.loadPatientKpis(fromLiveEvent);
    this.scheduleService.refreshAppointments(undefined, { silent: true });
    this.loadBoard();
    this.loadRecalls(fromLiveEvent);
    this.loadFinance();
    void this.loadTopTreatments();
    void this.loadRevenueVs();
  }

  // ── Cache for the figures that are not critical ──────────────────────
  //
  // Today's visits, the front desk board, the waiting list and the money figures are always asked
  // for fresh. Rankings, goals, period rates and the patient base change slowly: those are shown
  // from the cache at once and refreshed behind it. Only figures that name no patient are kept
  // across a reload (sessionStorage); recall lists stay in memory.

  private readonly cache = inject(QueryCache);

  /** Shows what is kept at once, then the server's answer. Settles at once when something was kept. */
  private cached<T>(key: string, load: () => Promise<T>, set: (v: T) => void, options: CacheOptions): Promise<void> {
    const kept = this.cache.peek<T>(key);
    if (kept !== undefined) set(kept);
    const fresh = this.cache.get(key, load, options).then(set);
    if (kept === undefined) return fresh;
    fresh.catch(() => undefined);
    return Promise.resolve();
  }

  private loadPatientKpis(force: boolean): Promise<void> {
    return this.cached('dash.patient-kpis', () => this.directory.kpis(), (k) => this.patientKpis.set(k),
      { ttlMs: 5 * MINUTE, persist: true, force }).catch(() => undefined);
  }

  // ── Steel dashboard: today, production, chairs, money ────────────────

  protected readonly agenda = inject(AgendaConfigService);
  private readonly permissions = inject(PermissionService);
  private readonly frontDeskApi = inject(FrontDeskApi);
  private readonly financeApi = inject(FinanceApi);
  private readonly analyticsApi = inject(AnalyticsApi);
  private readonly profile = inject(PracticeProfileService);
  private readonly pageLabel = inject(PageLabelService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly rangeCtl = viewChild<TemplateRef<unknown>>('rangeCtl');

  readonly range = signal<DashRange>('today');
  readonly ranges = [
    { value: 'today', key: 'DASH.RANGE_TODAY' },
    { value: 'week', key: 'DASH.RANGE_WEEK' },
    { value: 'month', key: 'DASH.RANGE_MONTH' },
  ] as const;
  readonly tab = signal<DashTab>('schedule');
  /** The calendar's colours, in the order a visit goes through them. */
  readonly legend: readonly { state: string; key: string }[] = [
    { state: 'unconfirmed', key: 'VISIT.UNCONFIRMED' },
    { state: 'booked', key: 'VISIT.BOOKED' },
    { state: 'lobby', key: 'VISIT.IN_LOBBY' },
    { state: 'chair', key: 'VISIT.IN_CHAIR' },
    { state: 'finished', key: 'VISIT.FINISHED' },
    { state: 'noshow', key: 'VISIT.NO_SHOW' },
  ];
  /** Patients due a recall, shown in the dashboard's own Recalls tab. */
  readonly recallKinds: readonly RecallKind[] = ['NO_VISIT_6M', 'NOTHING_SCHEDULED_1M', 'LOST_TO_FOLLOW_UP'];
  readonly recallKind = signal<RecallKind>('NO_VISIT_6M');
  readonly recalls = signal<RecallRow[]>([]);
  readonly filter = signal<VisitFilter>('all');

  /** The front desk's live board: who waits, which chairs are taken. Null without the right to see it. */
  readonly board = signal<FrontDesk | null>(null);
  readonly waitlist = signal<WaitingEntry[]>([]);
  /** The money figures of the chosen period. */
  readonly finance = signal<FinanceDashboard | null>(null);
  /** Production per hour (today), per day (this week) or per month (this year), for the lollipop chart. */
  private readonly series = signal<ProductionSeries | null>(null);
  /** Production of the same stretch of the period before, for the trend badge. */
  private readonly previousProduction = signal<number | null>(null);
  /** Booked against open minutes per chair over the chosen period. Null without ANALYTICS_VIEW. */
  readonly chairLoad = signal<ChairUtilization | null>(null);
  /** Quote acceptance and visit rates over the chosen period. Null without ANALYTICS_VIEW. */
  readonly clinical = signal<ClinicalKpis | null>(null);
  private readonly goals = signal<GoalTracking | null>(null);
  private readonly clock = signal(new Date());

  private setUpSteel(): void {
    const destroy = inject(DestroyRef);
    const timer = setInterval(() => this.clock.set(new Date()), 60_000);
    destroy.onDestroy(() => {
      clearInterval(timer);
      this.pageLabel.clear(this);
    });
    // The page title greets the person; its muted half is their first name.
    effect(() => {
      const hour = this.clock().getHours();
      const key = hour < 12 ? 'DASH.GREETING_MORNING' : hour < 18 ? 'DASH.GREETING_AFTERNOON' : 'DASH.GREETING_EVENING';
      this.lang();
      const name = this.auth.currentUser()?.firstName ?? '';
      // Translated here, tracked, so the greeting is redone when the language's file arrives.
      const label = this.t(key);
      untracked(() => {
        this.pageLabel.set(label, this, name);
        this.pageLabel.setControls(this.rangeCtl() ?? null);
      });
    });
    effect(() => {
      const ctl = this.rangeCtl();
      untracked(() => this.pageLabel.setControls(ctl ?? null));
    });
    // The first load is firstLoad's; these follow the person's own choices after it.
    effect(() => {
      this.recallKind();
      untracked(() => { if (this.ready()) void this.loadRecalls(false); });
    });
    effect(() => {
      this.range();
      untracked(() => { if (this.ready()) void this.loadFinance(); });
    });
  }

  private loadBoard(): Promise<unknown> {
    if (!this.permissions.can('AGENDA_VIEW', 'WAITING_ROOM_MANAGE')) return Promise.resolve();
    return Promise.allSettled([
      this.frontDeskApi.board().then((b) => this.board.set(b)),
      this.frontDeskApi.waitingList().then((list) => this.waitlist.set(list.filter((w) => !w.status || w.status === 'WAITING'))),
    ]);
  }

  /** Recall lists name patients, so they are kept in memory only, never in browser storage. */
  private loadRecalls(force: boolean): Promise<void> {
    if (!this.permissions.can('AGENDA_VIEW')) return Promise.resolve();
    const kind = this.recallKind();
    return this.cached(`dash.recalls.${kind}`, () => this.directory.recalls(kind, { sort: 'last' }),
      (rows) => { if (this.recallKind() === kind) this.recalls.set(rows); }, { ttlMs: 2 * MINUTE, force })
      .catch(() => undefined);
  }

  /** The whole chosen period: today, Monday to Sunday, or the first to the last of the month. */
  private period(now = new Date()): { from: Date; to: Date } {
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const to = new Date(from);
    if (this.range() === 'week') {
      from.setDate(from.getDate() - ((from.getDay() + 6) % 7));
      to.setTime(from.getTime());
      to.setDate(from.getDate() + 6);
    }
    if (this.range() === 'month') {
      from.setDate(1);
      to.setMonth(to.getMonth() + 1, 0);
    }
    return { from, to };
  }

  private loadFinance(): Promise<unknown> {
    const range = this.range();
    const now = new Date();
    const { from, to } = this.period(now);
    // Each answer is kept only while its range is still the chosen one.
    const keep = <T>(set: (v: T | null) => void) => (v: T | null) => { if (this.range() === range) set(v); };
    const span = `${isoDay(from)}.${isoDay(to)}`;
    const work: Promise<unknown>[] = [];
    if (this.permissions.can('ANALYTICS_VIEW')) {
      work.push(
        this.cached(`dash.chair-load.${span}`, () => this.analyticsApi.chairUtilization(isoDay(from), isoDay(to)),
          keep((v) => this.chairLoad.set(v)), { ttlMs: 5 * MINUTE, persist: true }).catch(() => this.chairLoad.set(null)),
        this.cached(`dash.clinical.${span}`, () => this.analyticsApi.clinicalKpis(isoDay(from), isoDay(to)),
          keep((v) => this.clinical.set(v)), { ttlMs: 5 * MINUTE, persist: true }).catch(() => this.clinical.set(null)),
      );
    }
    if (!this.permissions.can('FINANCE_VIEW')) return Promise.allSettled(work);
    // Money is counted to date and always asked for fresh; the chart shows the whole period, what is still to come as hollow marks.
    const bucket: SeriesBucket = range === 'today' ? 'HOUR' : range === 'week' ? 'DAY' : 'MONTH';
    const seriesFrom = range === 'month' ? `${now.getFullYear()}-01-01` : isoDay(from);
    const seriesTo = range === 'month' ? `${now.getFullYear()}-12-31` : isoDay(to);
    work.push(
      this.financeApi.dashboard(isoDay(from), isoDay(now)).then(keep((f) => this.finance.set(f))).catch(() => undefined),
      this.financeApi.productionSeries(seriesFrom, seriesTo, bucket).then(keep((v) => this.series.set(v))).catch(() => this.series.set(null)),
      this.loadPreviousProduction(range, now, keep),
      this.cached(`dash.goals.${now.getFullYear()}`, () => this.analyticsApi.goalTracking(now.getFullYear()),
        (g) => this.goals.set(g), { ttlMs: 30 * MINUTE, persist: true }).catch(() => undefined),
    );
    return Promise.allSettled(work);
  }

  // ── Today's schedule ─────────────────────────────────────────────────

  /** Today's visits that still hold their slot. */
  readonly todayVisits = computed(() => this.todaysAppointments().filter((a) => a.status !== 'CANCELLED'));

  private matches(status: string | undefined, f: VisitFilter): boolean {
    if (f === 'all') return true;
    if (f === 'expected') return status === 'SCHEDULED' || status === 'CONFIRMED' || status === 'LATE';
    if (f === 'clinic') return status === 'ARRIVED' || status === 'IN_CHAIR';
    return status === 'COMPLETED' || status === 'NO_SHOW';
  }

  readonly filters = computed(() => {
    const visits = this.todayVisits();
    const count = (f: VisitFilter) => visits.filter((a) => this.matches(a.status, f)).length;
    return [
      { value: 'all' as const, key: 'DASH.FILTER_ALL', count: count('all') },
      { value: 'expected' as const, key: 'DASH.FILTER_EXPECTED', count: count('expected') },
      { value: 'clinic' as const, key: 'DASH.FILTER_IN_CLINIC', count: count('clinic') },
      { value: 'finished' as const, key: 'DASH.FILTER_FINISHED', count: count('finished') },
    ];
  });

  /** Who works today, from the day's own visits. */
  readonly practitioners = computed(() => {
    const seen = new Map<string, string>();
    for (const a of this.todayVisits()) {
      const id = a.practitionerId ?? 'none';
      if (!seen.has(id)) seen.set(id, a.practitionerName || '—');
    }
    return [...seen].map(([id, label]) => ({ id, label }));
  });

  readonly timelineRows = computed<TimelineRow[]>(() => this.practitioners().map((p) => {
    const words = p.label.replace(/^(dr|pr)\.?\s+/i, '').split(/\s+/).filter(Boolean);
    // A family name keeps its particle: "El Fassi", "Ben Ali", "Ait Taleb".
    const take = words.length > 2 && /^(el|al|ben|ait|bel|de|du|la|le)$/i.test(words[words.length - 2]) ? 2 : 1;
    return { id: p.id, label: words.slice(-take).join(' ') || p.label, sub: words.slice(0, -take).join(' ') };
  }));

  readonly timelineVisits = computed<TimelineVisit[]>(() => [...this.bookedVisits(), ...this.openSlots()]);

  /** What is still free today: half an hour or more, per practitioner, from now to six. */
  private readonly openSlots = computed<TimelineVisit[]>(() => {
    this.lang();
    const from = Math.max(9 * 60, Math.ceil(this.nowMinutes() / 15) * 15);
    const name = `+ ${this.t('VISIT.OPEN_SLOT')}`;
    const dimmed = this.filter() !== 'all';
    const booked = this.bookedVisits();
    return this.practitioners().flatMap((p) => {
      const taken = booked.filter((v) => v.row === p.id && v.state !== 'cancelled' && v.state !== 'noshow');
      return freeGaps(taken, from, 18 * 60, 30).map((gap) => ({
        id: `open-${p.id}-${gap.start}`, row: p.id, start: gap.start, end: gap.end, state: 'open' as const,
        name, detail: `${gap.end - gap.start} ${this.t('DASHBOARD.MIN')}`, dimmed, clickable: true,
      }));
    });
  });

  private readonly offerPill = viewChild<TemplateRef<unknown>>('offerPill');
  private readonly firstOpen = computed(() => [...this.openSlots()].sort((a, b) => a.start - b.start)[0] ?? null);

  readonly offerLabel = computed(() => {
    this.lang();
    const slot = this.firstOpen();
    return slot ? this.t('DASH.OFFER_SLOT', { time: `${String(Math.floor(slot.start / 60)).padStart(2, '0')}:${String(slot.start % 60).padStart(2, '0')}`, count: this.waitlist().length }) : '';
  });

  /** The offer pill, on the first open slot, while the waiting list has someone to offer it to. */
  readonly timelineInline = computed<TimelineInline[]>(() => {
    const slot = this.firstOpen();
    const template = this.offerPill();
    const canDesk = this.permissions.can('AGENDA_VIEW', 'WAITING_ROOM_MANAGE');
    return slot && template && canDesk && this.waitlist().length && this.filter() === 'all' ? [{ row: slot.row, at: slot.start, template }] : [];
  });

  private readonly bookedVisits = computed<TimelineVisit[]>(() => {
    const f = this.filter();
    return this.todaysAppointments().map((a) => {
      const start = minutesOf(a.dateTime);
      return {
        id: String(a.id),
        row: a.practitionerId ?? 'none',
        start,
        end: start + (a.durationMinutes || 30),
        state: visitState(a.status),
        name: this.nameFor(a),
        detail: [this.agenda.labelOf(a), a.chairName].filter(Boolean).join(' · '),
        dimmed: f !== 'all' && !this.matches(a.status, f),
        clickable: !!a.patientId,
      };
    });
  });

  /** The hours the timeline shows: nine to six, widened to hold an earlier or later visit. */
  readonly dayBounds = computed(() => {
    const visits = this.timelineVisits();
    const first = Math.min(9 * 60, ...visits.map((v) => Math.floor(v.start / 60) * 60));
    const last = Math.max(18 * 60, ...visits.map((v) => Math.ceil(v.end / 60) * 60));
    return { start: first, end: last };
  });

  readonly nowMinutes = computed(() => this.clock().getHours() * 60 + this.clock().getMinutes());

  /** Whoever the front desk deals with next: someone already waiting, otherwise the next arrival. */
  readonly nextUp = computed(() => {
    this.lang();
    const canDesk = this.permissions.can('AGENDA_VIEW', 'WAITING_ROOM_MANAGE');
    const waiting = this.board()?.waiting?.[0];
    if (waiting) {
      return {
        eyebrow: `${this.t('DASH.NEXT_UP')} · ${timeOf(waiting.scheduledFor ?? waiting.arrivedAt)}`,
        name: waiting.patientName ?? '—',
        lines: [
          [waiting.typeName, this.t('VISIT.IN_LOBBY')].filter(Boolean).join(' · '),
          [this.t('DASH.WAITING_MIN', { min: waiting.waitMinutes ?? 0 }), waiting.practitionerName].filter(Boolean).join(' · '),
        ],
        action: canDesk ? this.t('FD.SEAT') : null,
      };
    }
    const now = this.nowMinutes();
    const next = this.todayVisits().find((a) => this.matches(a.status, 'expected') && minutesOf(a.dateTime) + (a.durationMinutes || 30) > now);
    if (!next) return null;
    const wait = minutesOf(next.dateTime) - now;
    return {
      eyebrow: `${this.t('DASH.NEXT_UP')} · ${timeOf(next.dateTime)}`,
      name: this.nameFor(next),
      lines: [
        [this.agenda.labelOf(next), this.t(VISIT_STATE_KEY[visitState(next.status)])].filter(Boolean).join(' · '),
        [wait >= 0 ? this.t('DASH.IN_MIN', { min: wait }) : this.t('DASH.LATE_MIN', { min: -wait }), next.practitionerName].filter(Boolean).join(' · '),
      ],
      action: canDesk ? this.t('FD.CHECK_IN') : null,
    };
  });

  readonly noShows = computed(() => this.scheduleService.appointments().filter((a) => a.status === 'NO_SHOW'));

  readonly tabs = computed<FolderTab[]>(() => {
    this.lang();
    // While loading, the counts are empty pills of the same size.
    const n = (count: number) => (this.ready() ? count : '');
    const tabs: FolderTab[] = [{ value: 'schedule', label: this.t('DASHBOARD.TODAY_TITLE'), count: n(this.todayVisits().length) }];
    if (this.may('AGENDA_VIEW', 'WAITING_ROOM_MANAGE')) tabs.push({ value: 'waitlist', label: this.t('DASH.WAITLIST'), count: n(this.waitlist().length) });
    if (this.may('AGENDA_VIEW')) tabs.push({ value: 'recalls', label: this.t('NAV.RECALLS'), count: n(this.recalls().length) });
    tabs.push({ value: 'noshows', label: this.t('DASH.NO_SHOWS'), count: n(this.noShows().length) });
    return tabs;
  });

  setTab(value: string): void {
    if (DASH_TABS.includes(value)) this.tab.set(value as DashTab);
  }

  recallName(row: RecallRow): string {
    return `${row.firstName ?? ''} ${row.lastName ?? ''}`.trim();
  }

  clockOf(appt: Appointment): string {
    const d = new Date(appt.dateTime);
    const day = new Intl.DateTimeFormat(this.locale(), { day: '2-digit', month: 'short' }).format(d);
    return `${day} · ${timeOf(appt.dateTime)}`;
  }

  openFrontDesk(): void {
    void this.router.navigate(['/front-desk']);
  }

  openPatient(appointmentId: string): void {
    if (appointmentId.startsWith('open-')) {
      void this.router.navigate(['/schedule']);
      return;
    }
    const appt = this.todaysAppointments().find((a) => String(a.id) === appointmentId);
    if (appt?.patientId) void this.router.navigate(['/patients', appt.patientId]);
  }

  // ── The day at a glance ──────────────────────────────────────────────

  /**
   * When the day starts and ends, and when tomorrow starts. For a practitioner these are their own
   * visits; for anyone else, the clinic's. Cancelled visits and no-shows do not count.
   */
  readonly brief = computed(() => {
    const me = this.permissions.practitionerId();
    const held = this.scheduleService.appointments().filter((a) => a.status !== 'CANCELLED' && a.status !== 'NO_SHOW');
    const mine = !!me && held.some((a) => a.practitionerId === me);
    const visits = mine ? held.filter((a) => a.practitionerId === me) : held;
    const on = (day: Date) => visits
      .filter((a) => new Date(a.dateTime).toDateString() === day.toDateString())
      .sort((a, b) => +new Date(a.dateTime) - +new Date(b.dateTime));
    const clockAt = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
    const now = this.clock();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const today = on(now);
    const tomorrow = on(next);
    return {
      mine,
      today: today.length
        ? { start: timeOf(today[0].dateTime), end: clockAt(Math.max(...today.map((a) => minutesOf(a.dateTime) + (a.durationMinutes || 30)))) }
        : null,
      tomorrow: tomorrow.length ? timeOf(tomorrow[0].dateTime) : null,
    };
  });

  /** The three largest balances past their due date, from the invoices the billing list holds. */
  readonly overdueTop = computed(() => {
    const today = isoDay(this.clock());
    return this.invoiceService.invoices()
      .filter((inv) => inv.status !== 'CANCELLED' && inv.status !== 'DRAFT' && inv.status !== 'PAID' && (inv.balanceDue ?? 0) > 0
        && !!inv.dueDate && String(inv.dueDate).slice(0, 10) < today)
      .sort((a, b) => (b.balanceDue ?? 0) - (a.balanceDue ?? 0))
      .slice(0, 3)
      .map((inv) => ({ id: inv.id, amount: inv.balanceDue ?? 0, patient: inv.patientName || this.patientService.nameFor(inv.patientId ?? '') || '—' }));
  });

  /** This month's billed revenue to today, and last month's to the same day of the month. */
  readonly revenueVs = signal<{ current: number; previous: number } | null>(null);

  private loadRevenueVs(): Promise<void> {
    if (!this.permissions.can('FINANCE_VIEW')) return Promise.resolve();
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const prevFirst = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevLast = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    const prevTo = new Date(now.getFullYear(), now.getMonth() - 1, Math.min(now.getDate(), prevLast));
    return this.cached(`dash.revenue-vs.${isoDay(now)}`, async () => {
      const [current, previous] = await Promise.all([
        this.financeApi.dashboard(isoDay(first), isoDay(now)),
        this.financeApi.dashboard(isoDay(prevFirst), isoDay(prevTo)),
      ]);
      return { current: current.production ?? 0, previous: previous.production ?? 0 };
    }, (v) => this.revenueVs.set(v), { ttlMs: 5 * MINUTE, persist: true }).catch(() => undefined);
  }

  readonly revenueDelta = computed(() => {
    const v = this.revenueVs();
    if (!v || !v.previous) return null;
    const pct = Math.round(((v.current - v.previous) / v.previous) * 100);
    return { text: `${pct > 0 ? '+' : pct < 0 ? '−' : '±'}${Math.abs(pct)}%`, up: pct >= 0 };
  });

  readonly revenueHero = computed(() => this.compact(this.revenueVs()?.current));

  // ── Top treatment per month ──────────────────────────────────────────

  /** The treatment done most often in each of the last six months, from finalized procedures. */
  readonly topTreatments = signal<{ key: string; label: string; current: boolean; name: string | null; sessions: number; revenue: number }[]>([]);

  /**
   * Each month's leader is cached on its own: a past month barely moves (six hours), the current
   * one is asked for again after ten minutes. Treatment names and totals only, no patient.
   */
  private async loadTopTreatments(): Promise<void> {
    if (!this.permissions.can('ANALYTICS_VIEW')) return;
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - i, 1));
    type Top = { name: string | null; sessions: number; revenue: number };
    const none: Top = { name: null, sessions: 0, revenue: 0 };
    const row = (first: Date, i: number, top: Top) => ({
      key: isoDay(first), label: new Intl.DateTimeFormat(this.locale(), { month: 'short' }).format(first), current: i === 0, ...top,
    });
    const topOf = async (first: Date): Promise<Top> => {
      const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
      const activity = await this.analyticsApi.procedures({ from: isoDay(first), to: isoDay(last), status: ['FINALIZED'] });
      // One treatment can come back once per practitioner: add its rows up before ranking.
      const byTreatment = new Map<string, { name: string; sessions: number; revenue: number }>();
      for (const r of activity.rows ?? []) {
        const id = r.treatmentId ?? r.treatmentName ?? '';
        const t = byTreatment.get(id) ?? { name: r.treatmentName ?? '—', sessions: 0, revenue: 0 };
        t.sessions += r.sessions ?? 0;
        t.revenue += r.revenue ?? 0;
        byTreatment.set(id, t);
      }
      const top = [...byTreatment.values()].sort((a, b) => b.sessions - a.sessions || b.revenue - a.revenue)[0];
      return top ? { name: top.name, sessions: top.sessions, revenue: top.revenue } : none;
    };
    const key = (first: Date) => `dash.top-treatment.${isoDay(first)}`;
    const kept = months.map((first) => this.cache.peek<Top>(key(first)));
    if (kept.every((k) => k !== undefined)) this.topTreatments.set(months.map((first, i) => row(first, i, kept[i]!)));
    const fresh = Promise.all(months.map((first, i) =>
      this.cache.get(key(first), () => topOf(first), { ttlMs: i === 0 ? 10 * MINUTE : 6 * HOUR, persist: true })
        .catch(() => none)))
      .then((tops) => this.topTreatments.set(months.map((first, i) => row(first, i, tops[i]))));
    if (kept.every((k) => k !== undefined)) return;
    await fresh;
  }

  // ── Chairs ───────────────────────────────────────────────────────────

  readonly occupancy = computed(() => {
    const k = this.board()?.kpis;
    return k?.chairsTotal ? Math.round(((k.chairsOccupied ?? 0) / k.chairsTotal) * 100) : 0;
  });

  /** Utilization over the period when it can be read, otherwise the share of chairs taken right now. */
  readonly chairHero = computed(() => this.chairLoad()?.utilizationPercent ?? this.occupancy());

  /** Each chair's live state, with its utilization over the period when there is one. */
  readonly chairColumns = computed(() => {
    const loads = new Map((this.chairLoad()?.chairs ?? []).map((c) => [c.chairId, c.utilizationPercent ?? 0]));
    return (this.board()?.chairs ?? []).slice(0, 6).map((c) => ({ ...c, load: this.chairLoad() ? (loads.get(c.chairId) ?? 0) : null }));
  });

  /** Minutes as hours, one decimal at most. */
  hours(minutes: number): string {
    return new Intl.NumberFormat(this.locale(), { maximumFractionDigits: 1 }).format((minutes ?? 0) / 60);
  }

  // ── Production and money ─────────────────────────────────────────────

  private money(amount: number | null | undefined): string {
    return formatMoney(amount ?? 0, this.profile.currency(), this.locale());
  }

  /** Money without cents, for the production card's figures (planned amounts are never exact to the cent). */
  private wholeMoney(amount: number | null | undefined): string {
    const lang = this.locale();
    const text = `${formatNumber(Math.round(amount ?? 0), lang, 0)}\u00a0${this.profile.currency()}`;
    return lang === 'ar' ? `\u2066${text}\u2069` : text;
  }

  private compact(amount: number | null | undefined): string {
    return new Intl.NumberFormat(this.locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(amount ?? 0);
  }

  readonly rangeLabel = computed(() => {
    this.lang();
    return this.t(this.ranges.find((r) => r.value === this.range())!.key);
  });

  /** This month's target, when the practice has saved goals for the year. */
  private readonly monthTarget = computed(() => {
    const month = new Date().getMonth() + 1;
    const target = this.goals()?.months?.find((m) => m.month === month)?.target ?? 0;
    return target > 0 ? target : null;
  });

  /**
   * What the practice planned to produce over the chosen period, from its own saved goals: the month's
   * target, a working day's share of it (the goal's working days per month), or a week's share (12/52).
   */
  readonly productionPlan = computed(() => {
    const month = this.monthTarget();
    if (!month) return null;
    const range = this.range();
    if (range === 'month') return month;
    if (range === 'week') return (month * 12) / 52;
    const days = this.goals()?.inputs?.workingDaysPerMonth ?? 0;
    return days > 0 ? month / days : null;
  });

  /** Production against the period's plan, when there is one. */
  readonly planPct = computed(() => {
    const plan = this.productionPlan();
    return plan ? Math.round(((this.finance()?.production ?? 0) / plan) * 100) : null;
  });

  readonly productionHero = computed(() => {
    const pct = this.planPct();
    return pct !== null ? `${pct}%` : this.compact(this.finance()?.production);
  });

  readonly productionSub = computed(() => {
    this.lang();
    const plan = this.productionPlan();
    const actual = this.wholeMoney(this.finance()?.production);
    return plan ? `${this.rangeLabel()} · ${this.t('DASH.OF_GOAL', { actual, target: this.wholeMoney(plan) })}` : `${this.rangeLabel()} · ${actual}`;
  });

  /** Two short lines under the hero figure: produced of planned, then what the plan covers. */
  readonly productionCaption = computed(() => {
    this.lang();
    const plan = this.productionPlan();
    if (!plan) return [this.t('DASH.PRODUCED', { range: this.rangeLabel().toLowerCase() })];
    const key = this.range() === 'today' ? 'DASH.PLAN_TODAY' : this.range() === 'week' ? 'DASH.PLAN_WEEK' : 'DASH.PLAN_MONTH';
    return [this.t('DASH.OF_GOAL', { actual: this.wholeMoney(this.finance()?.production), target: this.wholeMoney(plan) }), this.t(key)];
  });

  /**
   * The change against the same stretch of the period before: today up to this hour against the same
   * weekday last week up to the same hour, this week to date against last week's same days, this month
   * to date against last month's same days. Hidden while there is nothing to compare with.
   */
  readonly productionTrend = computed(() => {
    this.lang();
    const before = this.previousProduction();
    const now = this.finance()?.production;
    if (!before || now === undefined || now === null) return null;
    const pct = Math.round(((now - before) / before) * 100);
    const sign = pct > 0 ? '+' : pct < 0 ? '−' : '±';
    const range = this.range();
    const versus = range === 'today'
      ? this.t('DASH.VS_LAST_DAY', { day: new Intl.DateTimeFormat(this.locale(), { weekday: 'short' }).format(this.clock()) })
      : this.t(range === 'week' ? 'DASH.VS_LAST_WEEK' : 'DASH.VS_LAST_MONTH');
    return `${sign}${Math.abs(pct)}% ${versus}`;
  });

  /** Fetches the production of the comparison stretch for `productionTrend`. */
  private loadPreviousProduction(range: DashRange, now: Date, keep: <T>(set: (v: T | null) => void) => (v: T | null) => void): Promise<void> {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let from: Date;
    let to: Date;
    let bucket: SeriesBucket = 'DAY';
    if (range === 'today') {
      from = new Date(day);
      from.setDate(day.getDate() - 7);
      to = from;
      bucket = 'HOUR';
    } else if (range === 'week') {
      const elapsed = (day.getDay() + 6) % 7;
      from = new Date(day);
      from.setDate(day.getDate() - elapsed - 7);
      to = new Date(from);
      to.setDate(from.getDate() + elapsed);
    } else {
      from = new Date(day.getFullYear(), day.getMonth() - 1, 1);
      const lastDay = new Date(day.getFullYear(), day.getMonth(), 0).getDate();
      to = new Date(day.getFullYear(), day.getMonth() - 1, Math.min(day.getDate(), lastDay));
    }
    const days = `${isoDay(from)}.${isoDay(to)}.${bucket}`;
    this.previousProduction.set(null);
    return this.cached(`dash.prev-production.${days}`, () => this.financeApi.productionSeries(isoDay(from), isoDay(to), bucket),
      keep<ProductionSeries>((s) => {
        const hour = now.getHours();
        const total = (s?.points ?? [])
          .filter((p) => bucket !== 'HOUR' || Number((p.start ?? '').split('T')[1]?.slice(0, 2) ?? 0) <= hour)
          .reduce((sum, p) => sum + (p.production ?? 0), 0);
        this.previousProduction.set(s ? total : null);
      }), { ttlMs: 30 * MINUTE, persist: true })
      .catch(() => this.previousProduction.set(null));
  }

  /**
   * The series' buckets as lollipops: hours of the clinic's day (widened to any hour that billed),
   * the days of the week, or the months of the year. Each carries its start so the current one can be found.
   */
  private readonly trendBuckets = computed(() => {
    const s = this.series();
    if (!s) return [];
    const points = s.points.map((p) => {
      const [date, time] = (p.start ?? '').split('T');
      const [y, m, d] = date.split('-').map(Number);
      const hour = time ? Number(time.slice(0, 2)) : 0;
      return { at: new Date(y, m - 1, d, hour), production: p.production ?? 0 };
    });
    if (s.bucket !== 'HOUR') return points;
    const { start, end } = this.dayBounds();
    return points.filter((p) => (p.at.getHours() >= Math.floor(start / 60) && p.at.getHours() < Math.ceil(end / 60)) || p.production > 0);
  });

  readonly trendPoints = computed<LollipopPoint[]>(() => {
    const bucket = this.series()?.bucket;
    const locale = this.locale();
    const fmt = bucket === 'HOUR' ? null
      : new Intl.DateTimeFormat(locale, bucket === 'DAY' ? { weekday: 'narrow' } : { month: 'narrow' });
    return this.trendBuckets().map((p) => ({
      label: fmt ? fmt.format(p.at) : String(p.at.getHours()).padStart(2, '0'),
      value: p.production,
      display: this.compact(p.production),
    }));
  });

  /** The bucket holding now; -1 when the series starts later, its length when it ended earlier. */
  readonly trendCurrent = computed(() => {
    const bucket = this.series()?.bucket;
    const now = this.clock();
    const same = (a: Date) => bucket === 'HOUR' ? a.toDateString() === now.toDateString() && a.getHours() === now.getHours()
      : bucket === 'DAY' ? a.toDateString() === now.toDateString()
        : a.getFullYear() === now.getFullYear() && a.getMonth() === now.getMonth();
    const buckets = this.trendBuckets();
    const i = buckets.findIndex((b) => same(b.at));
    if (i >= 0) return i;
    return buckets.length && buckets[0].at > now ? -1 : buckets.length;
  });

  readonly trendLabel = computed(() => {
    const bucket = this.series()?.bucket;
    return bucket === 'HOUR' ? 'DASH.PRODUCTION_BY_HOUR' : bucket === 'DAY' ? 'DASH.PRODUCTION_BY_DAY' : 'DASH.PRODUCTION_BY_MONTH';
  });

  readonly financeSub = computed(() => {
    this.lang();
    return `${this.rangeLabel()} · ${this.t('DASH.PRODUCTION')} ${this.money(this.finance()?.production)}`;
  });

  readonly collectionRate = computed(() => {
    const f = this.finance();
    return f?.production ? Math.round(((f.collections ?? 0) / f.production) * 100) : 0;
  });

  // ── Clinical KPIs ────────────────────────────────────────────────────

  /** Five rates, each counted from the loaded schedule or the patient base. None is estimated. */
  readonly radarAxes = computed<RadarAxis[]>(() => {
    this.lang();
    const rate = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
    const now = Date.now();
    const held = this.scheduleService.appointments().filter((a) => a.status !== 'CANCELLED');
    const past = held.filter((a) => +new Date(a.dateTime) < now);
    const k = this.patientKpis();
    const active = k?.active ?? 0;
    const followed = { label: this.t('DASH.KPI_FOLLOWED'), value: rate(active - (k?.activeWithoutUpcoming ?? 0), active) };
    const c = this.clinical();
    if (c) {
      // Counted by the server over the chosen period; a rate with nothing to count is drawn at zero.
      return [
        { label: this.t('DASH.KPI_ACCEPTED'), value: c.acceptancePercent ?? 0 },
        { label: this.t('DASH.KPI_CONFIRMED'), value: c.confirmationPercent ?? 0 },
        { label: this.t('DASH.KPI_ATTENDED'), value: c.attendancePercent ?? 0 },
        { label: this.t('DASH.KPI_COMPLETED'), value: c.completionPercent ?? 0 },
        followed,
      ];
    }
    return [
      { label: this.t('DASH.KPI_CONFIRMED'), value: rate(held.filter((a) => a.status !== 'SCHEDULED' && a.status !== 'NO_SHOW').length, held.length) },
      { label: this.t('DASH.KPI_ATTENDED'), value: rate(past.filter((a) => a.status !== 'NO_SHOW').length, past.length) },
      { label: this.t('DASH.KPI_COMPLETED'), value: rate(past.filter((a) => a.status === 'COMPLETED').length, past.length) },
      followed,
      { label: this.t('DASH.KPI_ACTIVE'), value: rate(active, k?.total ?? 0) },
    ];
  });

  // ── Derived figures ──────────────────────────────────────────────────

  private readonly activePatients = computed(() => this.patientKpis()?.active ?? 0);
  private readonly completedPatients = computed(() => this.patientKpis()?.completed ?? 0);
  private readonly onHoldPatients = computed(() => this.patientKpis()?.onHold ?? 0);
  private readonly newThisMonth = computed(() => this.patientKpis()?.newThisMonth ?? 0);

  readonly todaysAppointments = computed(() => {
    const today = new Date().toDateString();
    return this.scheduleService
      .appointments()
      .filter((a) => new Date(a.dateTime).toDateString() === today)
      .sort((a, b) => +new Date(a.dateTime) - +new Date(b.dateTime));
  });

  /** One figure per tile, each saying only what its title says (UX audit P2-9). */
  readonly kpis = computed(() => {
    const onHold = this.onHoldPatients();
    return [
      {
        key: 'DASHBOARD.KPI_IN_TREATMENT',
        value: this.activePatients(),
        icon: 'users' as IconName,
        link: '/patients',
        tone: 'neutral' as const,
        suffix: '',
        caption: '',
      },
      {
        key: 'DASHBOARD.TODAYS_VISITS',
        value: this.todaysAppointments().filter((a) => a.status !== 'CANCELLED').length,
        icon: 'calendar' as IconName,
        link: '/schedule',
        tone: 'neutral' as const,
        suffix: '',
        caption: '',
      },
      {
        key: 'DASHBOARD.KPI_NEW_THIS_MONTH',
        value: this.newThisMonth(),
        icon: 'user-plus' as IconName,
        link: '/patients',
        tone: 'neutral' as const,
        suffix: '',
        caption: '',
      },
      {
        // The only tile that can turn amber, and only when there is
        // genuinely something paused that a human should look at.
        key: 'DASHBOARD.KPI_ON_HOLD',
        value: onHold,
        icon: onHold > 0 ? ('alert-triangle' as IconName) : ('check-circle' as IconName),
        link: '/patients',
        tone: onHold > 0 ? ('attention' as const) : ('neutral' as const),
        suffix: '',
        caption: '',
      },
    ];
  });

  /** Only real, actionable conditions — never a placeholder row. */
  readonly attentionItems = computed(() => {
    const items: {
      key: string; hintKey: string; params: Record<string, unknown>;
      icon: IconName; tone: 'attention' | 'critical'; link: string;
    }[] = [];

    const noShows = this.scheduleService.appointments().filter((a) => a.status === 'NO_SHOW').length;
    if (noShows > 0) {
      items.push({
        key: 'DASHBOARD.ATTENTION_NO_SHOWS', hintKey: 'DASHBOARD.ATTENTION_NO_SHOWS_HINT',
        params: { count: noShows }, icon: 'calendar', tone: 'attention', link: '/schedule',
      });
    }

    const onHold = this.onHoldPatients();
    if (onHold > 0) {
      items.push({
        key: 'DASHBOARD.ATTENTION_ON_HOLD', hintKey: 'DASHBOARD.ATTENTION_ON_HOLD_HINT',
        params: { count: onHold }, icon: 'users', tone: 'attention', link: '/patients',
      });
    }

    const unscheduled = this.patientKpis()?.activeWithoutUpcoming ?? 0;
    if (unscheduled > 0) {
      items.push({
        key: 'DASHBOARD.ATTENTION_UNSCHEDULED', hintKey: 'DASHBOARD.ATTENTION_UNSCHEDULED_HINT',
        params: { count: unscheduled }, icon: 'clock', tone: 'critical', link: '/patients',
      });
    }

    return items;
  });

  readonly todayLabel = computed(() =>
    new Intl.DateTimeFormat(this.locale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()),
  );

  /** The appointment names its patient; the loaded patient list is only the first 200. */
  nameFor(appt: Appointment): string {
    return appt.patientName || this.patientService.nameFor(appt.patientId) || '—';
  }

  // ── Chart ────────────────────────────────────────────────────────────

  private readonly admissionsByMonth = computed(() => {
    const months = this.patientKpis()?.admissionsByMonth ?? [];
    return Array.from({ length: 12 }, (_, i) => months[i] ?? 0);
  });

  readonly hasAdmissionData = computed(() => this.admissionsByMonth().some((v) => v > 0));

  /** New patients by month or by quarter, as the lollipops the production card uses; the current bucket is the ink one. */
  readonly admissionPoints = computed<LollipopPoint[]>(() => {
    const monthly = this.admissionsByMonth();
    if (this.granularity() === 'quarterly') {
      return [0, 1, 2, 3].map((q) => ({ label: `Q${q + 1}`, value: monthly.slice(q * 3, q * 3 + 3).reduce((x, y) => x + y, 0) }));
    }
    const locale = this.locale();
    return monthly.map((value, m) => ({ label: new Intl.DateTimeFormat(locale, { month: 'narrow' }).format(new Date(2026, m, 1)), value }));
  });

  readonly admissionCurrent = computed(() => {
    const month = this.clock().getMonth();
    return this.granularity() === 'quarterly' ? Math.floor(month / 3) : month;
  });

  /* `currentLang` is a plain property, so the locale has to be tracked
     through onLangChange for these computeds to re-run on a switch. */
  private readonly lang = toSignal(
    this.translate.onLangChange.pipe(map((e) => e.lang)),
    { initialValue: this.translate.currentLang || this.translate.getDefaultLang() || 'fr' },
  );

  private locale(): string {
    return this.lang();
  }

  /**
   * Bumped whenever translations arrive or the language changes. `lang` alone is not enough:
   * ngx-translate sets the language before its file has loaded and later announces the same
   * language, which a signal sees as no change.
   */
  private readonly i18nTick = toSignal(
    merge(this.translate.onLangChange, this.translate.onTranslationChange).pipe(scan((n) => n + 1, 0)),
    { initialValue: 0 },
  );

  /** Reads `i18nTick`, so every computed that translates runs again once the words are there. */
  private t(key: string, params?: Record<string, unknown>): string {
    this.i18nTick();
    return this.translate.instant(key, params);
  }
}
