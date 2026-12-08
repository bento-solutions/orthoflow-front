import { Component, computed, input, output } from '@angular/core';
import { VisitChipComponent } from './visit-chip.component';
import { VisitState } from './visit-state';

export interface TimelineRow {
  id: string;
  label: string;
  sub?: string;
}

export interface TimelineVisit {
  id: string;
  row: string;
  /** Minutes from midnight. */
  start: number;
  end: number;
  state: VisitState;
  name: string;
  detail?: string;
  dimmed?: boolean;
  clickable?: boolean;
}

const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Rem: a chip's height, a row's height with one chip, the space between stacked chips. */
const CHIP = { large: 3.5, normal: 2.25 };
const ROW = { large: 4.25, normal: 2.9375 };
const GAP = 0.25;
/** Rem per hour at least on a small screen, where the day scrolls sideways; a desktop sees the whole day. */
const PER_HOUR = { large: 10, normal: 9.5 };

/**
 * A day as rows (chairs, practitioners or days) against the hours: gridlines, visit chips placed
 * by their times, and the ember "now" marker. Positions use inline-start, so Arabic mirrors.
 *
 * Chips never cover one another: visits whose times overlap in a row are stacked one above the
 * other, and that row grows to hold them.
 */
@Component({
  selector: 'app-day-timeline',
  standalone: true,
  imports: [VisitChipComponent],
  template: `
    <!-- From a laptop up (lg) the whole working day fits the card: no sideways scrolling. -->
    <div class="pe-7 ps-[3.125rem] pt-1 lg:!min-w-0" [class.large]="large()" [style.min-width.rem]="width()">
      <div class="relative" [style.height.rem]="large() ? 1.25 : 0.875">
        @for (h of hours(); track h) {
          <span class="hour" [style.visibility]="underNow(h) ? 'hidden' : null" [style.inset-inline-start.%]="pct(h)">{{ label(h) }}</span>
        }
        @if (nowPct() !== null) {
          <span class="now-pill" [style.inset-inline-start.%]="nowPct()">{{ label(now()!) }}</span>
        }
      </div>
      <div class="relative">
        @for (h of hours(); track h) { <span class="gridline" [style.inset-inline-start.%]="pct(h)"></span> }
        @if (nowPct() !== null) { <span class="now-line" [style.inset-inline-start.%]="nowPct()"></span> }
        @for (row of rows(); track row.id) {
          <div class="relative" [style.height.rem]="layout().height.get(row.id) ?? rowHeight()">
            <div class="row-label">
              <p class="truncate text-xs font-semibold">{{ row.label }}</p>
              @if (row.sub) { <p class="row-sub truncate">{{ row.sub }}</p> }
            </div>
            @for (v of visitsOf(row.id); track v.id) {
              <div class="slot" [style.top.rem]="layout().top.get(v.id) ?? 0"
                   [style.inset-inline-start]="'calc(' + pct(v.start) + '% + 6px)'" [style.width]="'calc(' + (pct(v.end) - pct(v.start)) + '% - 4px)'">
                <app-visit-chip [state]="v.state" [name]="v.name" [detail]="v.detail ?? ''" [showTag]="v.end - v.start >= 75"
                                [dimmed]="!!v.dimmed" [clickable]="!!v.clickable" (pick)="pick.emit(v)" />
              </div>
            }
          </div>
        }
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .hour { position: absolute; top: 0; transform: translateX(-50%); font-size: var(--text-3xs); line-height: 1; color: rgb(var(--ink-900) / .45); }
    :host-context([dir='rtl']) .hour, :host-context([dir='rtl']) .now-pill { transform: translateX(50%); }
    .now-pill { position: absolute; top: 0; z-index: 20; transform: translateX(-50%); padding: 4px 7px; border-radius: var(--radius-full); background: rgb(var(--ember)); color: rgb(255 255 255); font-size: var(--text-3xs); font-weight: 600; line-height: 1; }
    .gridline { position: absolute; top: 0; bottom: 0; width: 1px; background: rgb(var(--ink-900) / .07); }
    .now-line { position: absolute; top: 0; bottom: 0; z-index: 10; pointer-events: none; border-inline-start: 1px dashed rgb(var(--ember)); }
    .row-label { position: absolute; inset-inline-start: -3.125rem; top: 50%; width: 2.875rem; transform: translateY(-50%); line-height: 1.2; }
    .row-sub { font-size: var(--text-3xs); color: rgb(var(--ink-900) / .45); }
    .slot { position: absolute; }
    /* The dashboard's larger day: taller rows and chips, larger labels. */
    .large { --visit-chip-h: 3.5rem; --visit-chip-name: var(--text-base); --visit-chip-detail: var(--text-xs); }
    .large .hour { font-size: var(--text-xs); }
    .large .row-label p:first-child { font-size: var(--text-base); }
    .large .row-sub { font-size: var(--text-2xs); }
  `],
})
export class DayTimelineComponent {
  readonly rows = input.required<TimelineRow[]>();
  readonly visits = input.required<TimelineVisit[]>();
  /** The working day, in minutes from midnight. */
  readonly dayStart = input(9 * 60);
  readonly dayEnd = input(18 * 60);
  /** Minutes from midnight of "now"; null hides the marker. */
  readonly now = input<number | null>(null);
  /** How wide the hours are drawn at least; a week of half-hour visits needs more room than a day. */
  readonly minWidth = input(47.5);
  /** Taller rows and chips, and at least five rem per hour so short visits keep a readable name. */
  readonly large = input(false);
  readonly pick = output<TimelineVisit>();

  protected readonly hours = computed(() => {
    const out: number[] = [];
    for (let h = this.dayStart(); h <= this.dayEnd(); h += 60) out.push(h);
    return out;
  });
  protected readonly width = computed(() => Math.max(this.minWidth(), (this.hours().length - 1) * (this.large() ? PER_HOUR.large : PER_HOUR.normal)));
  protected readonly rowHeight = computed(() => this.large() ? ROW.large : ROW.normal);

  /**
   * Where each chip sits (its top, in rem) and how tall each row is. Visits that overlap form a
   * group; each takes the first lane free at its start, and the group is centred in its row.
   */
  protected readonly layout = computed(() => {
    const chip = this.large() ? CHIP.large : CHIP.normal;
    const top = new Map<string, number>();
    const height = new Map<string, number>();
    for (const row of this.rows()) {
      const visits = this.visitsOf(row.id).sort((a, b) => a.start - b.start || a.end - b.end);
      const groups: { visits: TimelineVisit[]; lanes: number }[] = [];
      const lane = new Map<string, number>();
      let ends: number[] = [];
      let groupEnd = -Infinity;
      for (const v of visits) {
        if (v.start >= groupEnd) {
          groups.push({ visits: [], lanes: 0 });
          ends = [];
        }
        let at = ends.findIndex(e => e <= v.start);
        if (at < 0) { at = ends.length; ends.push(v.end); } else { ends[at] = v.end; }
        lane.set(v.id, at);
        const group = groups[groups.length - 1];
        group.visits.push(v);
        group.lanes = ends.length;
        groupEnd = Math.max(v.start >= groupEnd ? v.end : groupEnd, v.end);
      }
      const most = Math.max(1, ...groups.map(g => g.lanes));
      const rowHeight = Math.max(this.rowHeight(), most * chip + (most + 1) * GAP);
      height.set(row.id, rowHeight);
      for (const g of groups) {
        const first = (rowHeight - (g.lanes * chip + (g.lanes - 1) * GAP)) / 2;
        for (const v of g.visits) top.set(v.id, first + lane.get(v.id)! * (chip + GAP));
      }
    }
    return { top, height };
  });
  protected readonly nowPct = computed(() => {
    const now = this.now();
    return now !== null && now >= this.dayStart() && now <= this.dayEnd() ? this.pct(now) : null;
  });

  protected pct(min: number): number {
    const span = Math.max(1, this.dayEnd() - this.dayStart());
    return ((Math.min(Math.max(min, this.dayStart()), this.dayEnd()) - this.dayStart()) / span) * 100;
  }
  /** The hour the "now" marker sits on: its label would show through from behind the marker, cut in half. */
  protected underNow(hour: number): boolean {
    const now = this.now();
    return this.nowPct() !== null && now !== null && Math.abs(hour - now) < 26;
  }
  protected label(min: number): string {
    return clock(min);
  }
  protected visitsOf(row: string): TimelineVisit[] {
    return this.visits().filter(v => v.row === row);
  }
}
