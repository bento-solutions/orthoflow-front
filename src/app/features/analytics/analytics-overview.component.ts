import { Component, DestroyRef, TemplateRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { merge } from 'rxjs';
import { filter, scan } from 'rxjs/operators';
import { AnalyticsApi, ChairUtilization, ClinicalKpis, GoalTracking } from '../../core/services/analytics-api.service';
import { FinanceApi, FinanceDashboard, ProductionSeries, SeriesBucket } from '../../core/services/finance-api.service';
import { PageLabelService } from '../../core/services/page-label.service';
import { PermissionService } from '../../core/services/permission.service';
import { PracticeProfileService } from '../../core/services/practice-profile.service';
import { formatNumber } from '../../core/utils/format';
import { LollipopChartComponent, LollipopPoint } from '../../shared/charts/lollipop-chart.component';
import { RadarAxis, RadarChartComponent } from '../../shared/charts/radar-chart.component';
import { BarcodeStripComponent } from '../../shared/ui/barcode-strip.component';
import { CardHeaderComponent } from '../../shared/ui/card-header.component';
import { DirectoryKpis, PatientDirectoryApi } from '../patients/patient-directory-api.service';
import { clinicNow } from '../../core/utils/clinic-clock';
import { LoaderComponent } from '../../shared/ui/loader.component';
import { RevenueCompareComponent } from './revenue-compare.component';

type Range = 'today' | 'week' | 'month';

/**
 * The benchmarks the cards compare against. They are fixed practice benchmarks, not figures the
 * clinic has saved: the production plan is the only target the clinic sets itself (Goals tab).
 */
export const ANALYTICS_TARGETS = {
  chairUtilization: 75,
  acceptance: 75,
  confirmation: 90,
  attendance: 90,
  completion: 80,
  followed: 85,
} as const;

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The clinic's day runs from nine to seven on the production chart; the plan is spread over the same hours. */
const DAY_START = 9;
const DAY_END = 19;

/** How much of the period is behind us, from 0 to 1. */
export function elapsedShare(range: Range, now: Date): number {
  const today = Math.min(1, Math.max(0, (now.getHours() + now.getMinutes() / 60 - DAY_START) / (DAY_END - DAY_START)));
  if (range === 'today') return today;
  if (range === 'week') return Math.min(1, ((now.getDay() + 6) % 7 + today) / 6);
  return (now.getDate() - 1 + today) / new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
}

/** A rate against its target: how far over or under, in points. */
export function versusTarget(value: number, target: number): { gap: number; under: boolean } {
  return { gap: Math.abs(value - target), under: value < target };
}

/**
 * The top of Analytics: production against the plan, chair utilization and the clinical KPIs over
 * today, this week or this month. Every figure comes from the server for the chosen period; only
 * the targets are benchmarks (see ANALYTICS_TARGETS). A period that is not over is measured against what was
 * due by now, never against its whole target, and a rate nothing was measured for is a dash, not a red 0.
 */
@Component({
  selector: 'app-analytics-overview',
  standalone: true,
  imports: [LoaderComponent, TranslateModule, CardHeaderComponent, LollipopChartComponent, RadarChartComponent, BarcodeStripComponent, RevenueCompareComponent],
  template: `
    <!-- The period switch, at the end of the page's title row. -->
    <ng-template #rangeCtl>
      <div class="seg seg-period" role="group" [attr.aria-label]="'DASH.RANGE' | translate">
        @for (r of ranges; track r.value) {
          <button type="button" class="seg-item seg-lg" [class.is-active]="range() === r.value" [attr.aria-pressed]="range() === r.value" (click)="range.set(r.value)">{{ r.key | translate }}</button>
        }
      </div>
    </ng-template>

    <div class="grid gap-3" [class.lg:grid-cols-2]="showProduction() && showChairs()">
      <!-- ── Production against the plan ─────────────────────────────── -->
      @if (showProduction()) {
        <section class="card flex flex-col px-4 pb-4 pt-3.5 lg:min-h-[23rem]">
          <app-card-header icon="trending-up" [title]="'DASH.PRODUCTION' | translate" [subtitle]="productionSub()" [loading]="!financeReady()">
            @if (productionTrend(); as d) {
              <span class="inline-flex h-6 items-center rounded-full bg-periwinkle px-2.5 text-2xs font-medium text-petrol-900 tabular-nums">{{ d }}</span>
            }
          </app-card-header>
          @if (!financeReady()) {
            <app-loader block class="min-h-[14rem] flex-1" />
          } @else {
            <div class="mt-4 flex min-h-0 flex-1 flex-col gap-6 sm:flex-row">
              <dl class="flex shrink-0 flex-col sm:w-40">
                <div>
                  <dd class="hero-figure">{{ productionHero() }}</dd>
                  <dt class="caption mt-1">{{ productionHeroCaption() }}</dt>
                </div>
                @if (planPct() !== null) {
                  <div class="mt-6">
                    <dd class="figure">{{ wholeMoney(finance()?.production) }}</dd>
                    <dt class="caption mt-0.5">{{ 'ANA.OVERVIEW.PRODUCED' | translate }}</dt>
                  </div>
                }
                @if (dueByNow(); as due) {
                  <div class="mt-4">
                    <dd class="figure" [class.text-critical-700]="behind()">{{ wholeMoney(due) }}</dd>
                    <dt class="caption mt-0.5">{{ 'ANA.OVERVIEW.DUE_BY_NOW' | translate }}</dt>
                  </div>
                }
                @if (bestBucket(); as best) {
                  <div class="mt-4">
                    <dd class="figure">{{ best.label }} · {{ wholeMoney(best.value) }}</dd>
                    <dt class="caption mt-0.5">{{ 'ANA.OVERVIEW.BEST_SO_FAR' | translate }}</dt>
                  </div>
                }
              </dl>
              <div class="h-[14rem] min-w-0 flex-1 sm:h-auto sm:min-h-[14rem]">
                @if (trendPoints().length) {
                  <app-lollipop-chart class="h-full" [points]="trendPoints()" [current]="trendCurrent()" [label]="trendLabel() | translate" />
                }
              </div>
            </div>
          }
        </section>
      }

      <!-- ── Chair utilization ────────────────────────────────────────── -->
      @if (showChairs()) {
        <section class="card flex flex-col px-4 pb-4 pt-3.5 lg:min-h-[23rem]">
          <app-card-header icon="armchair" [title]="'ANA.OVERVIEW.CHAIRS' | translate" [loading]="!chairsReady()"
                           [subtitle]="'ANA.OVERVIEW.CHAIRS_SUB' | translate: { range: rangeLabel(), count: chairs().length, target: targets.chairUtilization }" />
          @if (!chairsReady()) {
            <app-loader block class="min-h-[14rem] flex-1" />
          } @else if (chairLoad(); as u) {
            <div class="mt-4 flex items-start justify-between gap-4">
              <div>
                <p class="hero-figure">{{ u.utilizationPercent ?? 0 }}%</p>
                <p class="caption mt-1">{{ 'ANA.OVERVIEW.AVG_OCCUPANCY' | translate }} · {{ 'ANA.OVERVIEW.VS_TARGET' | translate: { n: signed((u.utilizationPercent ?? 0) - targets.chairUtilization) } }}</p>
              </div>
              @if (chairs().length) {
                <div class="text-end">
                  <p class="figure" [class.text-critical-700]="chairsBelow() > 0">{{ 'ANA.OVERVIEW.N_OF_M' | translate: { n: chairsBelow(), m: chairs().length } }}</p>
                  <p class="caption mt-0.5">{{ 'ANA.OVERVIEW.CHAIRS_BELOW' | translate }}</p>
                </div>
              }
            </div>
            @if (chairs().length) {
              <ul class="mt-5 grid min-h-[10rem] flex-1 gap-3" [style.grid-template-columns]="'repeat(' + chairs().length + ', minmax(0, 1fr))'">
                @for (c of chairs(); track c.id) {
                  <li class="flex min-w-0 flex-col border-s-[1.5px] ps-2" [class.border-ink-900]="!c.under" [class.border-ember]="c.under">
                    <p class="caption truncate">{{ c.name }}</p>
                    <p class="mt-1 text-[1.75rem] font-light leading-none tracking-[-0.03em]">{{ c.load }}%</p>
                    <p class="mt-1.5 truncate text-3xs" [class.text-critical-700]="c.under" [class.text-ink-500]="!c.under">
                      {{ (c.under ? 'ANA.OVERVIEW.UNDER_TARGET' : 'ANA.OVERVIEW.OVER_TARGET') | translate: { n: c.gap } }}
                    </p>
                    <app-barcode-strip class="mt-auto h-[5.5rem] pt-3" [value]="c.load / 100" [riskFrom]="c.under ? 0 : null" [ticks]="18" />
                  </li>
                }
              </ul>
            } @else {
              <p class="caption mt-auto">{{ 'ANA.OVERVIEW.NO_CHAIRS' | translate }}</p>
            }
          } @else {
            <p class="caption mt-4">{{ 'ANA.OVERVIEW.UNAVAILABLE' | translate }}</p>
          }
        </section>
      }

      <!-- ── Clinical KPIs against their targets ──────────────────────── -->
      @if (showChairs()) {
        <section class="card px-4 pb-4 pt-3.5" [class.lg:col-span-2]="showProduction()">
          <app-card-header icon="activity" [title]="'DASH.KPI_TITLE' | translate" [loading]="!chairsReady()"
                           [subtitle]="'ANA.OVERVIEW.KPI_SUB' | translate: { range: rangeLabel() }" />
          <div class="mt-4 grid items-center gap-6 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
            <div class="mx-auto aspect-[250/210] w-full max-w-[20rem] px-6">
              @if (chairsReady()) {
                <app-radar-chart [axes]="radarAxes()" />
              } @else {
                <app-loader block class="h-full" />
              }
            </div>
            <ul class="min-w-0">
              @for (k of kpiRows(); track k.key) {
                <li class="kpi-row">
                  <span class="truncate text-sm font-medium">{{ k.key | translate }}</span>
                  <app-barcode-strip class="h-6" [value]="(k.value ?? 0) / 100" [riskFrom]="k.under ? 0 : null" [ticks]="64" />
                  <span class="whitespace-nowrap text-end text-xs text-ink-500">
                    <span class="font-semibold" [class.text-critical-700]="k.under" [class.text-ink-900]="!k.under">{{ k.value === null ? '—' : k.value + '%' }}</span>
                    · {{ 'ANA.OVERVIEW.TARGET' | translate: { n: k.target } }}
                  </span>
                </li>
              }
            </ul>
          </div>
          @if (clinical(); as c) {
            <p class="caption mt-3">{{ 'DASH.KPI_NOTE_RANGE' | translate: { visits: c.visitsBooked ?? 0, quotes: c.quotesDecided ?? 0 } }}</p>
          }
        </section>
      }
    </div>
    @if (showProduction()) { <app-revenue-compare class="mt-3" /> }
  `,
  styles: [`
    :host { display: block; }
    .figure { font-size: var(--text-xl); line-height: 1.15; letter-spacing: -0.02em; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .border-ember { border-color: rgb(var(--ember)); }
    .kpi-row {
      display: grid; grid-template-columns: minmax(6rem, 9rem) minmax(0, 1fr) minmax(7rem, auto); align-items: center; column-gap: 1.25rem;
      min-height: 3rem; box-shadow: 0 1px 0 rgb(var(--ink-900) / .06);
    }
    .kpi-row:last-child { box-shadow: none; }
    @media (max-width: 640px) { .kpi-row { grid-template-columns: 1fr auto; row-gap: .25rem; padding-block: .5rem; } .kpi-row app-barcode-strip { grid-column: 1 / -1; grid-row: 2; } }
  `],
})
export class AnalyticsOverviewComponent {
  private readonly translate = inject(TranslateService);
  private readonly permissions = inject(PermissionService);
  private readonly financeApi = inject(FinanceApi);
  private readonly analyticsApi = inject(AnalyticsApi);
  private readonly directory = inject(PatientDirectoryApi);
  private readonly profile = inject(PracticeProfileService);
  private readonly pageLabel = inject(PageLabelService);
  private readonly router = inject(Router);
  private readonly rangeCtl = viewChild<TemplateRef<unknown>>('rangeCtl');

  readonly targets = ANALYTICS_TARGETS;
  /** The month first: at nine in the morning a day has nothing to report yet. */
  readonly range = signal<Range>('month');
  readonly ranges = [
    { value: 'today', key: 'DASH.RANGE_TODAY', accent: 'ANA.OVERVIEW.TODAY' },
    { value: 'week', key: 'DASH.RANGE_WEEK', accent: 'ANA.OVERVIEW.THIS_WEEK' },
    { value: 'month', key: 'DASH.RANGE_MONTH', accent: 'ANA.OVERVIEW.THIS_MONTH' },
  ] as const;

  readonly finance = signal<FinanceDashboard | null>(null);
  private readonly series = signal<ProductionSeries | null>(null);
  private readonly previousProduction = signal<number | null>(null);
  private readonly goals = signal<GoalTracking | null>(null);
  readonly chairLoad = signal<ChairUtilization | null>(null);
  readonly clinical = signal<ClinicalKpis | null>(null);
  private readonly patientKpis = signal<DirectoryKpis | null>(null);
  readonly financeReady = signal(false);
  readonly chairsReady = signal(false);
  private readonly tick = signal(0);
  /** Now on the clinic's clock, worked out again every minute and when the clock arrives. */
  private readonly clock = computed(() => { this.tick(); return clinicNow(); });
  /** Bumped when a navigation under /analytics ends: the title service forgets the label on each one. */
  private readonly navTick = signal(0);

  readonly showProduction = computed(() => this.permissions.can('FINANCE_VIEW'));
  readonly showChairs = computed(() => this.permissions.can('ANALYTICS_VIEW'));

  constructor() {
    const destroy = inject(DestroyRef);
    const timer = setInterval(() => this.tick.update((n) => n + 1), 60_000);
    const nav = this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => this.navTick.update((n) => n + 1));
    destroy.onDestroy(() => {
      clearInterval(timer);
      nav.unsubscribe();
      this.pageLabel.clear(this);
    });
    // "Analytics, today": the muted half names the period, the switch sits at the end of the row.
    effect(() => {
      this.navTick();
      const label = this.t('COMMON.ANALYTICS') + ',';
      const accent = this.t(this.ranges.find((r) => r.value === this.range())!.accent);
      const ctl = this.rangeCtl() ?? null;
      untracked(() => {
        this.pageLabel.set(label, this, accent);
        this.pageLabel.setControls(ctl);
      });
    });
    effect(() => {
      this.range();
      untracked(() => void this.load());
    });
  }

  // ── Loading ──────────────────────────────────────────────────────────

  /** The whole chosen period: today, Monday to Sunday, or the first to the last of the month. */
  private period(now: Date): { from: Date; to: Date } {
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

  private async load(): Promise<void> {
    await this.permissions.ready();
    const range = this.range();
    const now = clinicNow();
    const { from, to } = this.period(now);
    // An answer is kept only while its period is still the chosen one.
    const keep = <T>(set: (v: T) => void) => (v: T) => { if (this.range() === range) set(v); };
    const work: Promise<unknown>[] = [];
    if (this.showChairs()) {
      this.chairsReady.set(false);
      work.push(Promise.allSettled([
        // Up to today: the days still to come are not booked yet, and would count as empty chairs.
        this.analyticsApi.chairUtilization(isoDay(from), isoDay(now)).then(keep((v) => this.chairLoad.set(v)), () => this.chairLoad.set(null)),
        this.analyticsApi.clinicalKpis(isoDay(from), isoDay(to)).then(keep((v) => this.clinical.set(v)), () => this.clinical.set(null)),
        this.patientKpis() ? Promise.resolve() : this.directory.kpis().then((k) => this.patientKpis.set(k), () => undefined),
      ]).then(() => { if (this.range() === range) this.chairsReady.set(true); }));
    }
    if (this.showProduction()) {
      this.financeReady.set(false);
      // Money is counted to date; the chart shows the whole period, what is still to come as hollow marks.
      const bucket: SeriesBucket = range === 'today' ? 'HOUR' : range === 'week' ? 'DAY' : 'MONTH';
      const seriesFrom = range === 'month' ? `${now.getFullYear()}-01-01` : isoDay(from);
      const seriesTo = range === 'month' ? `${now.getFullYear()}-12-31` : isoDay(to);
      work.push(Promise.allSettled([
        this.financeApi.dashboard(isoDay(from), isoDay(now)).then(keep((f) => this.finance.set(f)), () => this.finance.set(null)),
        this.financeApi.productionSeries(seriesFrom, seriesTo, bucket).then(keep((s) => this.series.set(s)), () => this.series.set(null)),
        this.loadPreviousProduction(range, now),
        this.goals() ? Promise.resolve() : this.analyticsApi.goalTracking(now.getFullYear()).then((g) => this.goals.set(g), () => undefined),
      ]).then(() => { if (this.range() === range) this.financeReady.set(true); }));
    }
    await Promise.allSettled(work);
  }

  /** The same stretch of the period before: today against the same weekday last week, to this hour; week and month to date. */
  private loadPreviousProduction(range: Range, now: Date): Promise<void> {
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
    this.previousProduction.set(null);
    return this.financeApi.productionSeries(isoDay(from), isoDay(to), bucket).then((s) => {
      if (this.range() !== range) return;
      const hour = now.getHours();
      const total = (s?.points ?? [])
        .filter((p) => bucket !== 'HOUR' || Number((p.start ?? '').split('T')[1]?.slice(0, 2) ?? 0) <= hour)
        .reduce((sum, p) => sum + (p.production ?? 0), 0);
      this.previousProduction.set(total);
    }, () => this.previousProduction.set(null));
  }

  // ── Production ───────────────────────────────────────────────────────

  readonly rangeLabel = computed(() => this.t(this.ranges.find((r) => r.value === this.range())!.key));

  /** What the practice planned to produce over the period, from its saved goals (Goals tab). */
  readonly productionPlan = computed(() => {
    const month = clinicNow().getMonth() + 1;
    const target = this.goals()?.months?.find((m) => m.month === month)?.target ?? 0;
    if (target <= 0) return null;
    if (this.range() === 'month') return target;
    if (this.range() === 'week') return (target * 12) / 52;
    const days = this.goals()?.inputs?.workingDaysPerMonth ?? 0;
    return days > 0 ? target / days : null;
  });

  readonly planPct = computed(() => {
    const plan = this.productionPlan();
    return plan ? Math.round(((this.finance()?.production ?? 0) / plan) * 100) : null;
  });

  readonly productionHero = computed(() => {
    const pct = this.planPct();
    return pct !== null ? `${pct}%` : this.wholeMoney(this.finance()?.production);
  });

  readonly productionHeroCaption = computed(() => {
    if (this.planPct() === null) return this.t('ANA.OVERVIEW.NO_PLAN');
    const key = this.range() === 'today' ? 'ANA.OVERVIEW.OF_PLAN_TODAY' : this.range() === 'week' ? 'ANA.OVERVIEW.OF_PLAN_WEEK' : 'ANA.OVERVIEW.OF_PLAN_MONTH';
    return this.t(key);
  });

  readonly productionSub = computed(() => {
    const plan = this.productionPlan();
    const actual = this.wholeMoney(this.finance()?.production);
    return plan ? `${this.rangeLabel()} · ${this.t('DASH.OF_GOAL', { actual, target: this.wholeMoney(plan) })}` : `${this.rangeLabel()} · ${actual}`;
  });

  /** The part of the plan due by now: the plan spread evenly over the period, up to this hour. */
  readonly dueByNow = computed(() => {
    const plan = this.productionPlan();
    return plan ? plan * elapsedShare(this.range(), this.clock()) : null;
  });

  /** More than a tenth under what was due by now. */
  readonly behind = computed(() => (this.finance()?.production ?? 0) < (this.dueByNow() ?? 0) * 0.9);

  readonly productionTrend = computed(() => {
    const before = this.previousProduction();
    const now = this.finance()?.production;
    if (!before || now === undefined || now === null) return null;
    const pct = Math.round(((now - before) / before) * 100);
    const versus = this.range() === 'today'
      ? this.t('DASH.VS_LAST_DAY', { day: new Intl.DateTimeFormat(this.locale(), { weekday: 'short' }).format(this.clock()) })
      : this.t(this.range() === 'week' ? 'DASH.VS_LAST_WEEK' : 'DASH.VS_LAST_MONTH');
    return `${this.signed(pct)}% ${versus}`;
  });

  /** The series' buckets: the clinic's hours (any hour that billed included), the week's days, or the year's months. */
  private readonly buckets = computed(() => {
    const s = this.series();
    if (!s) return [];
    const points = s.points.map((p) => {
      const [date, time] = (p.start ?? '').split('T');
      const [y, m, d] = date.split('-').map(Number);
      return { at: new Date(y, m - 1, d, time ? Number(time.slice(0, 2)) : 0), production: p.production ?? 0 };
    });
    return s.bucket === 'HOUR' ? points.filter((p) => (p.at.getHours() >= DAY_START && p.at.getHours() < DAY_END) || p.production > 0) : points;
  });

  private bucketLabel(at: Date): string {
    const bucket = this.series()?.bucket;
    if (bucket === 'HOUR') return String(at.getHours()).padStart(2, '0');
    return new Intl.DateTimeFormat(this.locale(), bucket === 'DAY' ? { weekday: 'short' } : { month: 'short' }).format(at);
  }

  readonly trendPoints = computed<LollipopPoint[]>(() => {
    const bucket = this.series()?.bucket;
    const narrow = bucket === 'HOUR' ? null : new Intl.DateTimeFormat(this.locale(), bucket === 'DAY' ? { weekday: 'narrow' } : { month: 'narrow' });
    return this.buckets().map((p) => ({
      label: narrow ? narrow.format(p.at) : String(p.at.getHours()).padStart(2, '0'),
      value: p.production,
      display: this.wholeMoney(p.production),
    }));
  });

  readonly trendCurrent = computed(() => {
    const bucket = this.series()?.bucket;
    const now = this.clock();
    const same = (a: Date) => bucket === 'HOUR' ? a.toDateString() === now.toDateString() && a.getHours() === now.getHours()
      : bucket === 'DAY' ? a.toDateString() === now.toDateString()
        : a.getFullYear() === now.getFullYear() && a.getMonth() === now.getMonth();
    const buckets = this.buckets();
    const i = buckets.findIndex((b) => same(b.at));
    if (i >= 0) return i;
    return buckets.length && buckets[0].at > now ? -1 : buckets.length;
  });

  /** The bucket that produced most so far, when anything was produced. */
  readonly bestBucket = computed(() => {
    const upTo = Math.min(this.trendCurrent(), this.buckets().length - 1);
    const best = this.buckets().slice(0, upTo + 1).reduce<{ at: Date; production: number } | null>(
      (top, b) => (b.production > (top?.production ?? 0) ? b : top), null);
    return best ? { label: this.bucketLabel(best.at), value: best.production } : null;
  });

  readonly trendLabel = computed(() => {
    const bucket = this.series()?.bucket;
    return bucket === 'HOUR' ? 'DASH.PRODUCTION_BY_HOUR' : bucket === 'DAY' ? 'DASH.PRODUCTION_BY_DAY' : 'DASH.PRODUCTION_BY_MONTH';
  });

  // ── Chairs ───────────────────────────────────────────────────────────

  readonly chairs = computed(() => (this.chairLoad()?.chairs ?? []).slice(0, 6).map((c) => {
    const load = c.utilizationPercent ?? 0;
    return { id: c.chairId ?? c.name ?? '', name: c.name ?? '—', load, ...versusTarget(load, ANALYTICS_TARGETS.chairUtilization) };
  }));

  readonly chairsBelow = computed(() => this.chairs().filter((c) => c.under).length);

  // ── Clinical KPIs ────────────────────────────────────────────────────

  readonly kpiRows = computed(() => {
    const c = this.clinical();
    const k = this.patientKpis();
    const active = k?.active ?? 0;
    const followed = active > 0 ? Math.round(((active - (k?.activeWithoutUpcoming ?? 0)) / active) * 100) : null;
    const rows: { key: string; value: number | null; target: number }[] = [
      { key: 'DASH.KPI_ACCEPTED', value: c?.acceptancePercent ?? null, target: ANALYTICS_TARGETS.acceptance },
      { key: 'DASH.KPI_CONFIRMED', value: c?.confirmationPercent ?? null, target: ANALYTICS_TARGETS.confirmation },
      { key: 'DASH.KPI_ATTENDED', value: c?.attendancePercent ?? null, target: ANALYTICS_TARGETS.attendance },
      { key: 'DASH.KPI_COMPLETED', value: c?.completionPercent ?? null, target: ANALYTICS_TARGETS.completion },
      { key: 'DASH.KPI_FOLLOWED', value: followed, target: ANALYTICS_TARGETS.followed },
    ];
    return rows.map((r) => ({ ...r, under: r.value !== null && r.value < r.target }));
  });

  readonly radarAxes = computed<RadarAxis[]>(() => this.kpiRows().map((r) => ({ label: this.t(r.key), value: r.value, target: r.target })));

  // ── Formatting ───────────────────────────────────────────────────────

  signed(n: number): string {
    return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '±0';
  }

  /** Money without cents: planned amounts are never exact to the cent. */
  wholeMoney(amount: number | null | undefined): string {
    const lang = this.locale();
    const text = `${formatNumber(Math.round(amount ?? 0), lang, 0)} ${this.profile.currency()}`;
    return lang === 'ar' ? `⁦${text}⁩` : text;
  }

  /**
   * Bumped whenever translations arrive or the language changes: ngx-translate announces the
   * language before its file has loaded, so the language alone would not redo the labels.
   */
  private readonly i18nTick = toSignal(
    merge(this.translate.onLangChange, this.translate.onTranslationChange).pipe(scan((n) => n + 1, 0)),
    { initialValue: 0 },
  );

  private locale(): string {
    this.i18nTick();
    return this.translate.currentLang || this.translate.getDefaultLang() || 'fr';
  }

  private t(key: string, params?: Record<string, unknown>): string {
    this.i18nTick();
    return this.translate.instant(key, params);
  }
}
