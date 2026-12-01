import { PageHeaderComponent } from '../../shared/ui/page-header.component';
import { Component, DestroyRef, ViewChild, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { merge } from 'rxjs';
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
import { Appointment, ChairBoard, FrontDesk, FrontDeskApi, WaitingCard } from './front-desk-api.service';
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

type Tab = 'today' | 'list' | 'absences';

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
  imports: [PageHeaderComponent, FolderTabsComponent, CardHeaderComponent, VisitChipComponent, AppDatePipe, FormsModule, TranslateModule, IconComponent, ModalComponent, PatientPickerComponent, WaitingListComponent, AbsencesComponent, WaitingRoomDesignerComponent],
  template: `
    <app-page-header />

    <app-folder-tabs [tabs]="folderTabs()" [active]="tab()" (activeChange)="setTab($event)">
      <ng-container tabs-end>
        @if (!live.connected()) { <span class="pill pill-attention" role="status">{{ 'FD.OFFLINE' | translate }}</span> }
        <button type="button" class="btn btn-secondary btn-sm" (click)="reload()"><app-icon name="refresh" [size]="15" /> {{ 'COMMON.REFRESH' | translate }}</button>
        @if (canManage()) {
          <button type="button" class="btn btn-primary btn-sm" (click)="openWalkIn()"><app-icon name="user-plus" [size]="15" /> {{ 'FD.WALK_IN' | translate }}</button>
        }
      </ng-container>

    @if (tab() === 'today') {
      @if (board.data(); as b) {
        <div class="px-4 pt-3.5">
          <app-card-header icon="clock" [title]="'FD.FLOW' | translate" [subtitle]="'FD.FLOW_SUB' | translate" />
        </div>
        <section class="flex flex-wrap gap-x-8 gap-y-2 px-5 pt-3" [attr.aria-label]="'FD.KPIS' | translate">
          @for (k of kpis(); track k.key) {
            <div>
              <p class="text-xl leading-tight tracking-[-0.02em] tabular-nums" [class.text-critical-700]="k.tone !== 'ok'" [class.font-semibold]="k.tone === 'critical'" [class.text-ink-900]="k.tone === 'ok'">{{ k.value }}</p>
              <p class="caption mt-0.5">{{ k.key | translate }}@if (k.hint) { · {{ k.hint }} }</p>
            </div>
          }
        </section>

        <!-- The day from left to right: still expected, in the waiting room, in a chair, done. -->
        <div class="grid gap-2.5 p-4 md:grid-cols-2 xl:grid-cols-4">
          <section class="flow-col" [attr.aria-label]="'FD.EXPECTED' | translate">
            <h3 class="flow-head">{{ 'FD.EXPECTED' | translate }} <span class="caption">{{ expected().length }}</span></h3>
            <ul class="space-y-3">
              @for (a of expected(); track a.id) {
                <li>
                  <app-visit-chip [state]="stateOf(a.status)" [name]="a.patientName ?? ''" [detail]="a.type ?? ''" />
                  <div class="mt-1 flex items-center justify-between gap-2 ps-1">
                    <span class="caption min-w-0 truncate">
                      {{ a.dateTime | appDate:'time' }} · {{ a.practitionerName || '—' }}
                      @if (a.patientPhone) { · <span class="ltr-data">{{ a.patientPhone }}</span> }
                    </span>
                    @if (canManage()) { <button type="button" class="btn btn-primary btn-xs" (click)="checkIn(a)">{{ 'FD.CHECK_IN' | translate }}</button> }
                  </div>
                  <div class="mt-1 flex flex-wrap items-center gap-1.5 ps-1">
                    <span
                      class="pill"
                      [class.pill-attention]="a.status === 'LATE' || a.replyStatus === 'CONFIRMED_LATE'"
                      [class.pill-critical]="a.status === 'CANCELLED' || a.replyStatus === 'CANNOT_COME'"
                      [class.pill-booked]="a.status === 'CONFIRMED' && a.replyStatus !== 'CONFIRMED_LATE'"
                      [class.pill-idle]="a.status !== 'LATE' && a.status !== 'CANCELLED' && a.status !== 'CONFIRMED'"
                    >{{ 'SCHEDULE.STATUS.' + a.status | translate }}</span>
                    @if (a.replyStatus) {
                      <span class="caption">{{ 'SCHEDULE.REPLY.' + a.replyStatus | translate }}</span>
                    }
                  </div>
                </li>
              } @empty {
                <li class="caption px-1">{{ 'FD.NOBODY_EXPECTED' | translate }}</li>
              }
            </ul>
          </section>

          <section class="flow-col" [attr.aria-label]="'FD.WAITING_ROOM' | translate">
            <h3 class="flow-head">{{ 'FD.WAITING_ROOM' | translate }} <span class="caption">{{ b.waiting.length }}</span></h3>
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
                      <button type="button" class="btn btn-secondary btn-xs" (click)="assignSeat(w)">
                        {{ (w.seatId ? 'FD.WR.MOVE_SEAT' : 'FD.WR.GIVE_SEAT') | translate }}
                      </button>
                      <button type="button" class="btn btn-secondary btn-icon btn-icon-xs" [disabled]="i === 0" (click)="move(i, -1)" [attr.aria-label]="('FD.MOVE_UP' | translate) + ' ' + w.patientName"><app-icon name="chevron-up" [size]="13" /></button>
                      <button type="button" class="btn btn-secondary btn-icon btn-icon-xs" [disabled]="last" (click)="move(i, 1)" [attr.aria-label]="('FD.MOVE_DOWN' | translate) + ' ' + w.patientName"><app-icon name="chevron-down" [size]="13" /></button>
                    </div>
                    <div class="mt-1.5 flex items-center gap-1">
                      <select class="select select-xs min-w-0 flex-1" [ngModel]="chairChoice()[w.appointmentId] ?? ''" (ngModelChange)="chooseChair(w.appointmentId, $event)" [attr.aria-label]="('FD.CHAIR' | translate) + ' — ' + w.patientName">
                        <option value="">{{ 'FD.CHOOSE_CHAIR' | translate }}</option>
                        @for (c of freeChairs(); track c.chairId) { <option [value]="c.chairId">{{ c.name }}</option> }
                      </select>
                      <button type="button" class="btn btn-primary btn-xs" [disabled]="!chairChoice()[w.appointmentId]" (click)="seat(w)">{{ 'FD.SEAT' | translate }}</button>
                    </div>
                  }
                </li>
              } @empty {
                <li class="caption px-1">{{ 'FD.NOBODY_WAITING' | translate }}</li>
              }
            </ul>
          </section>

          <section class="flow-col" [attr.aria-label]="'FD.CHAIRS' | translate">
            <h3 class="flow-head">{{ 'FD.CHAIRS' | translate }} <span class="caption">{{ b.kpis.chairsOccupied }} / {{ b.kpis.chairsTotal }}</span></h3>
            <ul class="space-y-3">
              @for (c of b.chairs; track c.chairId) {
                <li>
                  @if (c.occupied) {
                    <app-visit-chip state="chair" [name]="c.patientName ?? ''" [detail]="c.name ?? ''" />
                    <div class="mt-1 flex items-center justify-between gap-2 ps-1">
                      <span class="caption min-w-0 truncate">{{ c.practitionerName || '—' }} · {{ c.minutes }} min</span>
                    </div>
                    @if (canManage()) {
                      <div class="mt-1.5 flex flex-wrap items-center gap-1">
                        <button type="button" class="btn btn-secondary btn-xs" (click)="backToWaiting(c)">{{ 'FD.BACK_TO_WAITING' | translate }}</button>
                        <button type="button" class="btn btn-primary btn-xs" (click)="finish(c)">{{ 'FD.FINISH' | translate }}</button>
                      </div>
                    }
                  } @else {
                    <app-visit-chip state="open" [name]="c.name ?? ''" [detail]="'FD.FREE' | translate" />
                  }
                </li>
              }
            </ul>
          </section>

          <section class="flow-col" [attr.aria-label]="'VISIT.FINISHED' | translate">
            <h3 class="flow-head">{{ 'VISIT.FINISHED' | translate }} <span class="caption">{{ finished().length }}</span></h3>
            <ul class="space-y-3">
              @for (a of finished(); track a.id) {
                <li>
                  <app-visit-chip [state]="stateOf(a.status)" [name]="a.patientName ?? ''" [detail]="a.type ?? ''" />
                  <p class="caption mt-1 truncate ps-1">{{ a.dateTime | appDate:'time' }} · {{ a.practitionerName || '—' }} · {{ 'SCHEDULE.STATUS.' + a.status | translate }}</p>
                </li>
              } @empty {
                <li class="caption px-1">{{ 'DASH.EMPTY_LIST' | translate }}</li>
              }
            </ul>
          </section>
        </div>

        <!-- The room's plan: give a seat by picking a patient above, then a free seat here. -->
        <div class="border-t border-ink-900/[0.08] p-4">
          <app-waiting-room-designer class="block" [highlighted]="highlight()" (changed)="reload()" (seatPicked)="highlight.set($event)" />
        </div>
      } @else if (board.loading()) {
        <div class="p-4"><div class="skeleton h-40" aria-busy="true"></div></div>
      }
    }

    @if (tab() === 'list') { <div class="p-4"><app-waiting-list /></div> }
    @if (tab() === 'absences') { <div class="p-4"><app-absences /></div> }
    </app-folder-tabs>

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
  private readonly permissions = inject(PermissionService);
  protected readonly live = inject(LiveEventsService);
  protected readonly config = inject(AgendaConfigService);
  protected readonly practitioners = inject(PractitionerService);

  protected readonly tabs: { id: Tab; key: string }[] = [
    { id: 'today', key: 'FD.TAB_TODAY' },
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
      count: t.id === 'today' && k ? (k.waiting ?? 0) + (k.inTreatment ?? 0) : null,
    }));
  });

  protected setTab(value: string): void {
    if (value === 'today' || value === 'list' || value === 'absences') this.tab.set(value);
  }

  protected stateOf(status: string | undefined): VisitState {
    return visitState(status);
  }

  protected readonly walkInValid = computed(() => !!this.walkInPatient() || (this.walkIn.value().firstName.trim() !== '' && this.walkIn.value().lastName.trim() !== ''));

  constructor() {
    void this.reload();
    const destroyRef = inject(DestroyRef);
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
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    await Promise.all([
      this.board.load(() => this.api.board(), options),
      this.today.load(() => this.api.appointmentsBetween(start, end), options),
    ]);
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
    return this.act(async () => {
      await this.api.seat(w.appointmentId, this.chairChoice()[w.appointmentId]);
      this.chairChoice.update(c => ({ ...c, [w.appointmentId]: '' }));
    });
  }

  protected checkIn(a: Appointment): Promise<void> {
    return this.act(() => this.api.checkIn(a.id));
  }

  protected finish(c: ChairBoard): Promise<void> {
    return this.act(() => this.api.finish(c.appointmentId));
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
