import { PageHeaderComponent } from '../../shared/ui/page-header.component';
import { IconComponent } from '../../shared/ui/icon.component';
import { formatDate } from '../../core/utils/format';
import { Component, ElementRef, afterRenderEffect, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { ScheduleService } from '../../core/services/schedule.service';
import { PatientService } from '../../core/services/patient.service';
import { Appointment } from '../../core/models/patient.model';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { PracticeSettingsService } from '../../core/services/practice-settings.service';
import { PractitionerService } from '../../core/services/practitioner.service';
import { PhoneScreenService } from '../../core/services/phone-screen.service';
import { PermissionService } from '../../core/services/permission.service';
import { AgendaConfigService, APPOINTMENT_STATUSES, AppointmentType } from '../../core/services/agenda-config.service';
import { LiveEventsService } from '../../core/services/live-events.service';
import { pollEvery, refreshOnLive } from '../../core/services/live-refresh';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { finalize, map } from 'rxjs/operators';
import { ModalComponent } from '../../shared/ui/modal.component';
import { AppDatePipe } from '../../shared/pipes/app-date.pipe';
import { PatientPickerComponent, PickedPatient } from '../../shared/ui/patient-picker.component';
import { clinicDate, clinicIso, clinicNow, fromClinicInput, toClinicInput } from '../../core/utils/clinic-clock';
import { VISIT_PILL, VISIT_STATE_KEY, VisitState, visitState } from '../../shared/ui/visit-state';
import { ApiErrors } from '../../core/services/api-error.service';
import { serverDetail } from '../../core/interceptors/server-language.interceptor';
import { LoaderComponent } from '../../shared/ui/loader.component';
import { GoogleCalendarService } from '../../core/services/google-calendar.service';
import { loadable } from '../../core/utils/loadable';
import { ClinicEvent, FrontDeskApi } from '../front-desk/front-desk-api.service';
import { BlockedTime, blockedOn } from './blocked-times';

type CalendarView = 'day' | 'week' | 'month' | 'year';

/** One column of the day or week grid. */
interface CalendarColumn {
  key: string;
  date: Date;
  isToday: boolean;
  label: string;
  /** Set when the column is one practitioner's: what is booked in it is theirs. */
  practitionerId?: string;
  tint: number | null;
  events: Appointment[];
  blocks: BlockedTime[];
}

/** A visit is never drawn shorter than this, so its line of text fits; a finger needs half an hour's height. */
const MIN_DRAWN = 25;
const MIN_DRAWN_SMALL = 30;
const VIEW_KEY = 'vocaldent.schedule.view';

@Component({
  selector: 'app-schedule',
  standalone: true,
  imports: [LoaderComponent, PageHeaderComponent, IconComponent, AppDatePipe, ModalComponent, CommonModule, RouterModule, TranslateModule, ReactiveFormsModule, FormsModule, PatientPickerComponent],
  template: `
    <div class="schedule-container" [class.small]="small()" [class.options-open]="optionsOpen()" [class.rtl]="translate.currentLang === 'ar'">
      <app-page-header />
      <header class="schedule-header">
        <div class="header-left">
          <div class="view-switcher" role="group" [attr.aria-label]="'SCHEDULE.TITLE' | translate">
            <button type="button" [class.active]="view() === 'day'" [attr.aria-pressed]="view() === 'day'" (click)="setView('day')">{{ 'SCHEDULE.DAY' | translate }}</button>
            <button type="button" [class.active]="view() === 'week'" [attr.aria-pressed]="view() === 'week'" (click)="setView('week')">{{ 'SCHEDULE.WEEK' | translate }}</button>
            <button type="button" [class.active]="view() === 'month'" [attr.aria-pressed]="view() === 'month'" (click)="setView('month')">{{ 'SCHEDULE.MONTH' | translate }}</button>
            <button type="button" [class.active]="view() === 'year'" [attr.aria-pressed]="view() === 'year'" (click)="setView('year')">{{ 'SCHEDULE.YEAR' | translate }}</button>
          </div>
          @if (small()) {
            <button type="button" class="btn btn-secondary btn-icon options-toggle" [class.filtering]="filtering()" aria-controls="schedule-options" [attr.aria-expanded]="optionsOpen()"
              [attr.aria-label]="'SCHEDULE.OPTIONS' | translate" (click)="optionsOpen.set(!optionsOpen())"><app-icon name="filter" [size]="18" /></button>
          }
          <button type="button" class="btn btn-primary" [class.btn-icon]="small()" [attr.aria-label]="small() ? ('SCHEDULE.NEW_APPOINTMENT' | translate) : null" (click)="openAddModal()">
            <app-icon name="plus" [size]="small() ? 18 : 16" />
            @if (!small()) { {{ 'SCHEDULE.NEW_APPOINTMENT' | translate }} }
          </button>
          @if (google.status(); as g) {
            @if (g.configured && g.allowed) {
              <a class="btn btn-secondary" [class.option]="g.state !== 'NEEDS_RECONNECT'" routerLink="/account" fragment="google-calendar">
                @switch (g.state) {
                  @case ('CONNECTED') { <app-icon [style.color]="'var(--status-active-text)'" name="check-circle" [size]="15" /> {{ 'GCAL.TITLE' | translate }} }
                  @case ('NEEDS_RECONNECT') { <app-icon class="text-critical-700" name="alert-triangle" [size]="15" /> {{ 'GCAL.RECONNECT' | translate }} }
                  @default { <app-icon name="calendar" [size]="15" /> {{ 'GCAL.CONNECT' | translate }} }
                }
              </a>
            }
          }
        </div>

        <div class="header-right">
          <div class="date-nav">
            <button type="button" class="icon-btn" [attr.aria-label]="'SCHEDULE.PREVIOUS' | translate" (click)="navigate(-1)">
              <app-icon class="mi" name="chevron_left" size="1em" />
            </button>
            <span class="current-date">{{ formattedCurrentDate() }}</span>
            <button type="button" class="icon-btn" [attr.aria-label]="'SCHEDULE.NEXT' | translate" (click)="navigate(1)">
              <app-icon class="mi" name="chevron_right" size="1em" />
            </button>
            <button type="button" class="btn-schedule-ghost" (click)="goToToday()">{{ 'SCHEDULE.TODAY' | translate }}</button>
          </div>
          <div class="filters option" id="schedule-options">
            <select class="filter-select" [attr.aria-label]="'COMMON.PRACTITIONER' | translate" [value]="practitionerFilter()" (change)="practitionerFilter.set($any($event.target).value)">
              <option value="">{{ 'COMMON.ALL_PRACTITIONERS' | translate }}</option>
              @for (p of practitioners.active(); track p.id) {
                <option [value]="p.id">{{ p.displayName }}</option>
              }
            </select>
            <select class="filter-select" [attr.aria-label]="'SCHEDULE.COLOR_BY' | translate" [value]="colorBy()" (change)="setColorBy($any($event.target).value)">
              @for (m of colorModes; track m) {
                <option [value]="m" [selected]="colorBy() === m">{{ 'SCHEDULE.COLOR_BY' | translate }} : {{ 'SCHEDULE.COLOR_' + m.toUpperCase() | translate }}</option>
              }
            </select>
            <div class="search-box">
              <app-icon class="mi" name="search" size="1em" />
              <input [attr.aria-label]="'SCHEDULE.FILTER_PLACEHOLDER' | translate" type="text" [placeholder]="'SCHEDULE.FILTER_PLACEHOLDER' | translate" (input)="onPatientFilter($event)" />
            </div>
          </div>
        </div>
      </header>

      <ul class="legend option" [class.by-tint]="colorBy() !== 'state'" [attr.aria-label]="'SCHEDULE.LEGEND' | translate">
        @for (l of legend(); track l.label) {
          <li><span class="swatch" [attr.data-tint]="l.tint" [attr.data-status]="l.status"></span>{{ l.label }}</li>
        }
      </ul>

      <div class="calendar-body" [attr.data-color-by]="colorBy()">
        @switch (!scheduleService.loaded() ? 'loading' : view() === 'day' || view() === 'week' ? 'grid' : view()) {
          @case ('loading') { <app-loader block class="min-h-[50vh]" [size]="72" /> }
          @case ('month') {
            <div class="month-view">
              <div class="weekday-header">
                @for (day of weekdayOrder; track day) {
                  <div class="weekday">{{ 'SCHEDULE.WEEKDAYS.' + day | translate }}</div>
                }
              </div>
              <div class="calendar-grid">
                @for (day of calendarDays(); track day.date.toISOString()) {
                  @if (small()) {
                    <!-- No room for names: how many visits, and a press opens the day. -->
                    <button type="button" class="calendar-day" [class.other-month]="!day.isCurrentMonth" [class.today]="day.isToday" (click)="openDay(day.date)"
                      [attr.aria-label]="'SCHEDULE.DAY_WITH_COUNT' | translate: { date: day.date | appDate:'long', count: day.events.length }">
                      <span class="day-number">{{ day.date.getDate() }}</span>
                      @if (day.events.length) { <span class="day-count">{{ day.events.length }}</span> }
                    </button>
                  } @else {
                  <!-- The cell is a container, not a control. It used to be
                       role="button" wrapping the event pills, which are
                       buttons too — an interactive element inside an
                       interactive element (axe nested-interactive), so
                       screen readers could not reach the appointments
                       inside a day. The day number is now the "add on this
                       day" control, making both actions siblings. -->
                  <div
                    class="calendar-day"
                    [class.other-month]="!day.isCurrentMonth"
                    [class.today]="day.isToday"
                    (click)="openAddModal(day.date)"
                  >
                    <button
                      type="button"
                      class="day-number"
                      [attr.aria-label]="('SCHEDULE.ADD_APPOINTMENT_ON' | translate: { date: day.date | appDate:'long' })"
                      (click)="openAddModal(day.date); $event.stopPropagation()"
                    >{{ day.date.getDate() }}</button>
                    <div class="day-events">
                      @for (block of blockedOf(day.date); track block.key) {
                        <span class="event-pill blocked-pill" [attr.title]="blockTitle(block.event)">
                          @if (!block.allDay) { <span class="event-time">{{ formatTime(block.event.startsAt) }}</span> }
                          <span class="event-patient">{{ blockTitle(block.event) }}</span>
                        </span>
                      }
                      @for (event of day.events.slice(0, monthRows); track event.id) {
                        <button
                          type="button"
                          class="event-pill"
                          [class]="'event-pill ' + event.type.toLowerCase()"
                          [attr.data-status]="event.status"
                        [attr.data-tint]="tintOf(event)"
                          [class.status-late]="event.status === 'LATE' || event.replyStatus === 'CONFIRMED_LATE'"
                          [class.status-cancelled]="event.status === 'CANCELLED' || event.replyStatus === 'CANNOT_COME'"
                          [style.box-shadow]="barShadow(event)"
                          [attr.title]="eventTitle(event)"
                          (click)="openSummary(event); $event.stopPropagation()"
                        >
                          <span class="event-time">{{ formatTime(event.dateTime) }}</span>
                          <span class="event-patient">{{ getPatientName(event.patientId) }}</span>
                          @if (event.status === 'LATE' || event.replyStatus === 'CONFIRMED_LATE') {
                            <span class="status-flag status-flag-late">{{ 'SCHEDULE.STATUS.LATE' | translate }}</span>
                          } @else if (event.status === 'CANCELLED' || event.replyStatus === 'CANNOT_COME') {
                            <span class="status-flag status-flag-cancelled">{{ 'SCHEDULE.STATUS.CANCELLED' | translate }}</span>
                          }
                        </button>
                      }
                      @if (day.events.length > monthRows) {
                        <button type="button" class="more-visits" (click)="openDay(day.date); $event.stopPropagation()">{{ 'SCHEDULE.MORE_VISITS' | translate: { count: day.events.length - monthRows } }}</button>
                      }
                    </div>
                  </div>
                  }
                }
              </div>
            </div>
          }
          @case ('grid') {
            <!-- Seven days, or one day with a column for each practitioner. -->
            <div #week class="week-view" [class.one-column]="columns().length === 1" [style.--columns]="columns().length" [style.--tracks]="tracks()">
              @if (columns().length > 1) {
                <div class="week-header-row">
                  <div class="time-gutter"></div>
                  @for (column of columns(); track column.key) {
                    <div class="week-day-header" [class.today]="view() === 'week' && column.isToday">
                      @if (view() === 'week') {
                        <span class="week-day-name">{{ 'SCHEDULE.WEEKDAYS.' + weekdays[column.date.getDay()] | translate }}</span>
                        <button type="button" class="week-day-number" [attr.aria-label]="'SCHEDULE.DAY_WITH_COUNT' | translate: { date: column.date | appDate:'long', count: column.events.length }" (click)="openDay(column.date)">{{ column.date.getDate() }}</button>
                      } @else {
                        <span class="who-name"><span class="swatch" aria-hidden="true" [attr.data-tint]="column.tint"></span>{{ column.label }}</span>
                        <span class="week-day-name">{{ 'SCHEDULE.VISITS_COUNT' | translate: { count: column.events.length } }}</span>
                      }
                    </div>
                  }
                </div>
              }
              <div class="week-body">
                <div class="time-column">
                  @for (hour of hours(); track hour) {
                    <div class="time-slot">{{ hour }}:00</div>
                  }
                </div>
                @for (column of columns(); track column.key) {
                  <div class="week-day-column" [class.today]="view() === 'week' && column.isToday">
                    @for (hour of hours(); track hour) {
                      <!-- A shortcut for the mouse: the new-appointment button does the same, day and hour included. -->
                      <div
                        class="hour-row"
                        aria-hidden="true"
                        (click)="openAddModalWithTime(hour, column.date, column.practitionerId)"
                        (dragover)="onDragOver($event)"
                        (drop)="onDrop($event, column.date, hour, column.practitionerId)"
                      ></div>
                    }
                    @if (column.isToday && nowShare() !== null) { <div class="now-line" aria-hidden="true" [style.top.%]="nowShare()"></div> }
                    @for (block of column.blocks; track block.key) {
                      <div class="blocked-time" [class.whole-clinic]="!block.event.practitionerId" [attr.title]="blockTitle(block.event)"
                        [style.top.%]="shareOfDay(block.from)" [style.height.%]="shareOfDay(block.to - block.from)"
                        [style.inset-inline-start.%]="lanes().get(block.key)?.start ?? 0" [style.width.%]="lanes().get(block.key)?.width ?? 100">
                        <span>{{ blockTitle(block.event) }}</span>
                      </div>
                    }
                    @for (event of column.events; track event.id) {
                      <div
                        class="day-event-card"
                        [class]="event.type.toLowerCase()"
                        [style.top.%]="eventTop(event)"
                        [style.height.%]="eventHeight(event)"
                        [style.inset-inline-start.%]="lanes().get(event.id)?.start ?? 0"
                        [style.width.%]="lanes().get(event.id)?.width ?? 100"
                        [style.box-shadow]="barShadow(event)"
                        [attr.title]="eventTitle(event)"
                        [attr.data-status]="event.status"
                        [attr.data-tint]="tintOf(event)"
                        [class.narrow]="isNarrow(event)"
                        [class.status-late]="event.status === 'LATE' || event.replyStatus === 'CONFIRMED_LATE'"
                        [class.status-cancelled]="event.status === 'CANCELLED' || event.replyStatus === 'CANNOT_COME'"
                        [class.dragging]="draggingId() === event.id"
                        draggable="true"
                        tabindex="0"
                        role="button"
                        (dragstart)="onDragStart($event, event)"
                        (dragend)="draggingId.set(null)"
                        (click)="openSummary(event); $event.stopPropagation()"
                        (keydown.enter)="openSummary(event); $event.stopPropagation()"
                        (keydown.space)="$event.preventDefault(); openSummary(event); $event.stopPropagation()"
                      >
                        <!-- Time and name on one line, whatever the length of the visit; the rest only when there is a line for it. -->
                        <div class="card-line"><span class="card-time" [class.room]="linesOf(event) > 2">{{ formatTime(event.dateTime) }}</span> <span class="patient">{{ getPatientName(event.patientId) }}</span></div>
                        @if (linesOf(event) > (isNarrow(event) ? 2 : 1)) {
                          <div class="card-details">
                            @if (event.status === 'LATE' || event.replyStatus === 'CONFIRMED_LATE') {
                              <span class="status-flag status-flag-late">{{ 'SCHEDULE.STATUS.LATE' | translate }}</span>
                            } @else if (event.status === 'CANCELLED' || event.replyStatus === 'CANNOT_COME') {
                              <span class="status-flag status-flag-cancelled">{{ 'SCHEDULE.STATUS.CANCELLED' | translate }}</span>
                            }
                            <span>{{ typeOf(event) }}</span>
                            @if (event.chairName) { <span>· {{ event.chairName }}</span> }
                          </div>
                        }
                        @if (view() === 'day' && linesOf(event) > 2 && event.notes) { <p class="card-details">{{ event.notes }}</p> }
                      </div>
                    }
                  </div>
                }
              </div>
            </div>
          }
          @case ('year') {
             <div class="year-view">
                @for (month of yearMonths; track month.index) {
                  <div class="year-month-card">
                    <h3>{{ month.date | date:'MMMM':undefined:translate.currentLang }}</h3>
                    <div class="mini-grid">
                      @for (d of month.days; track d) {
                        <div class="mini-day" [class.has-event]="monthHasEvent(month.index, d)">
                          {{ d }}
                        </div>
                      }
                    </div>
                  </div>
                }
             </div>
          }
        }
      </div>

      <!-- A visit at a glance: what it is, and what one does with it. The form is one step further. -->
      @if (summary(); as visit) {
        <app-modal [open]="true" size="sm" [title]="getPatientName(visit.patientId)" (closed)="summary.set(null)">
          <div class="flex flex-col gap-3" data-testid="visit-summary">
            <p class="flex flex-wrap items-center gap-2"><span class="pill" [class]="'pill ' + pillOf(visit)">{{ stateKeyOf(visit) | translate }}</span> <span class="font-medium">{{ visit.dateTime | appDate:'long' }} · {{ formatTime(visit.dateTime) }}</span></p>
            <dl class="visit-facts">
              <div><dt>{{ 'SCHEDULE.FORM.TYPE' | translate }}</dt><dd>{{ typeOf(visit) }} · {{ 'SCHEDULE.MINUTES' | translate: { count: visit.durationMinutes || 30 } }}</dd></div>
              <div><dt>{{ 'COMMON.PRACTITIONER' | translate }}</dt><dd>{{ visit.practitionerName || ('SCHEDULE.FORM.NO_PRACTITIONER' | translate) }}</dd></div>
              @if (visit.chairName) { <div><dt>{{ 'SCHEDULE.FORM.CHAIR' | translate }}</dt><dd>{{ visit.chairName }}</dd></div> }
              @if (visit.patientPhone) { <div><dt>{{ 'COMMON.PHONE' | translate }}</dt><dd><a class="link" dir="ltr" [href]="'tel:' + visit.patientPhone">{{ visit.patientPhone }}</a></dd></div> }
              @if (visit.notes) { <div><dt>{{ 'SCHEDULE.FORM.NOTES' | translate }}</dt><dd class="whitespace-pre-line">{{ visit.notes }}</dd></div> }
            </dl>
          </div>
          <div modal-footer class="flex w-full flex-wrap items-center gap-2">
            @if (cancellable(visit)) { <button type="button" class="btn btn-ghost text-critical-700" [disabled]="acting()" (click)="cancelVisit(visit)">{{ 'SCHEDULE.CANCEL_VISIT' | translate }}</button> }
            <span class="ms-auto"></span>
            @if (canEdit()) { <button type="button" class="btn btn-secondary" (click)="openEditModal(visit)">{{ 'SCHEDULE.MOVE_OR_EDIT' | translate }}</button> }
            @if (canCheckIn(visit)) { <button type="button" class="btn btn-secondary" [disabled]="acting()" (click)="checkIn(visit)">{{ 'SCHEDULE.MARK_ARRIVED' | translate }}</button> }
            @if (canOpenFile()) { <a class="btn btn-primary no-underline" [routerLink]="['/patients', visit.patientId]">{{ 'SCHEDULE.OPEN_FILE' | translate }}</a> }
          </div>
        </app-modal>
      }

      <!-- Appointment Modal -->
      @if (showModal()) {
        <app-modal [open]="true" [title]="(editingAppointment() ? 'SCHEDULE.FORM.TITLE_EDIT' : 'SCHEDULE.FORM.TITLE_ADD') | translate" (closed)="closeModal()">
          <form id="appointment-form" [formGroup]="appointmentForm" (ngSubmit)="saveAppointment()">
            <div class="form-group" [class.has-error]="invalid('patientId')">
              <!-- Searched on the server as you type: a list of every patient stopped at the first 200 (audit P1). -->
              <span class="form-label" id="schedule-patient-label">{{ 'SCHEDULE.FORM.PATIENT' | translate }} <span class="required" aria-hidden="true">*</span></span>
              <app-patient-picker [value]="pickedPatient()" (valueChange)="pickPatient($event)"
                [label]="'SCHEDULE.FORM.PATIENT' | translate" />
              @if (invalid('patientId')) { <span class="field-error" role="alert">{{ 'SCHEDULE.FORM.PATIENT_MISSING' | translate }}</span> }
            </div>

            <div class="form-row stacks">
              <div class="form-group">
                <label for="schedule-dateTime">{{ 'SCHEDULE.FORM.DATE_TIME' | translate }} <span class="required" aria-hidden="true">*</span></label>
                <input id="schedule-dateTime" type="datetime-local" step="300" formControlName="dateTime" aria-required="true"
                  [attr.aria-invalid]="invalid('dateTime') || !!saveError()" [attr.aria-describedby]="saveError() ? 'schedule-save-error' : null">
                @if (invalid('dateTime')) { <span class="field-error" role="alert">{{ 'SCHEDULE.FORM.DATE_MISSING' | translate }}</span> }
                @if (saveError(); as problem) { <span class="field-error" id="schedule-save-error" role="alert">{{ problem }}</span> }
              </div>
              <div class="form-group">
                <label for="schedule-practitionerId">{{ 'COMMON.PRACTITIONER' | translate }}</label>
                <select id="schedule-practitionerId" formControlName="practitionerId">
                  <option value="">{{ 'SCHEDULE.FORM.NO_PRACTITIONER' | translate }}</option>
                  @for (p of practitioners.active(); track p.id) {
                    <option [value]="p.id">{{ p.displayName }}</option>
                  }
                </select>
              </div>
            </div>

            <div class="form-row">
              <div class="form-group">
                <label for="schedule-appointmentTypeId">{{ 'SCHEDULE.FORM.TYPE' | translate }}</label>
                <select id="schedule-appointmentTypeId" formControlName="appointmentTypeId" (change)="onTypeChange()">
                  <option value="">—</option>
                  @for (type of config.types(); track type.id) {
                    <option [value]="type.id">{{ config.label(type) }}</option>
                  }
                </select>
              </div>
              <div class="form-group">
                <label for="schedule-status">{{ 'SCHEDULE.FORM.STATUS' | translate }}</label>
                <select id="schedule-status" formControlName="status">
                  @for (status of appointmentStatuses; track status) {
                    <option [value]="status">{{ 'SCHEDULE.STATUS.' + status | translate }}</option>
                  }
                </select>
              </div>
            </div>

            <div class="form-row">
              <div class="form-group">
                <label for="schedule-chairId">{{ 'SCHEDULE.FORM.CHAIR' | translate }}</label>
                <select id="schedule-chairId" formControlName="chairId">
                  <option value="">{{ 'SCHEDULE.FORM.NO_CHAIR' | translate }}</option>
                  @for (chair of scheduleService.chairs(); track chair.id) {
                    <option [value]="chair.id">{{ chair.name }}</option>
                  }
                </select>
              </div>
              <div class="form-group">
                <label for="schedule-durationMinutes">{{ 'SCHEDULE.FORM.DURATION_MINUTES' | translate }}</label>
                <input id="schedule-durationMinutes" type="number" min="5" step="5" formControlName="durationMinutes" [attr.aria-invalid]="invalid('durationMinutes')">
                @if (invalid('durationMinutes')) { <span class="field-error" role="alert">{{ 'SCHEDULE.FORM.DURATION_WRONG' | translate }}</span> }
              </div>
            </div>

            <div class="form-group">
              <label for="schedule-applianceStep">{{ 'SCHEDULE.FORM.APPLIANCE_STEP' | translate }}</label>
              <input id="schedule-applianceStep" type="number" formControlName="applianceStep">
            </div>

            <div class="form-group">
              <label for="schedule-notes">{{ 'SCHEDULE.FORM.NOTES' | translate }}</label>
              <textarea id="schedule-notes" formControlName="notes" rows="3"></textarea>
            </div>
          </form>
          <div modal-footer class="flex w-full flex-wrap items-center gap-2">
            <span class="caption w-full"><span class="required" aria-hidden="true">*</span> {{ 'COMMON.REQUIRED_FIELDS' | translate }}</span>
            @if (editingAppointment()) {
              <button type="button" class="btn btn-ghost text-critical-700" (click)="deleteAppointment()">
                <app-icon class="mi" name="delete" size="1em" />
                {{ 'COMMON.DELETE' | translate }}
              </button>
            }
            <button type="button" class="btn btn-secondary ms-auto" (click)="closeModal()">{{ 'COMMON.CANCEL' | translate }}</button>
            <button type="submit" form="appointment-form" class="btn btn-primary" [disabled]="acting()">{{ 'COMMON.SAVE' | translate }}</button>
          </div>
        </app-modal>
      }
    </div>
  `,
  styles: [`
    .schedule-container {
      display: flex;
      flex-direction: column;
      /* The title row above and the frame's edge below: the whole working day fits one screen. */
      height: calc(100dvh - 10.5rem);
      min-height: 26rem;
      margin-bottom: -4.5rem;
      background: var(--card);
      border-radius: var(--radius-card);
      box-shadow: var(--shadow-sm);
      overflow: hidden;
      position: relative;
    }

    .rtl { direction: rtl; }

    /* The page header sits inside the calendar card here, so it takes the card's inner padding
       instead of the page-level spacing (it used to touch the card's top and side borders). */
    .schedule-container > app-page-header { display: contents; }
    .header-left { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem; }
    .schedule-container > app-page-header ::ng-deep .page-header { margin-bottom: 0; }

    .schedule-header {
      padding: 0.75rem 1.25rem;
      border-bottom: 1px solid var(--border);
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 0.75rem 1.5rem;
    }

    .header-left h1 {
      margin: 0 0 1rem 0;
      font-size: var(--text-xl);
    }

    .view-switcher {
      display: flex;
      background: var(--surface-raised);
      padding: 3px;
      border-radius: var(--radius-full);
      box-shadow: var(--shadow-xs);
    }

    .view-switcher button {
      border: none;
      background: transparent;
      padding: 0.375rem 0.875rem;
      border-radius: var(--radius-full);
      font-size: var(--text-sm);
      font-weight: 500;
      color: var(--text);
      cursor: pointer;
      transition: background-color var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
    }

    .view-switcher button.active {
      background: var(--action);
      color: var(--on-action);
    }

    .header-right {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      align-items: center;
      gap: 0.75rem 1.25rem;
    }

    .date-nav {
      display: flex;
      align-items: center;
      gap: 1rem;
    }

    .current-date {
      font-weight: 700;
      font-size: var(--text-lg);
      min-width: 150px;
      text-align: center;
    }

    .filters {
      display: flex;
      gap: 1rem;
    }

    .filter-select {
      background: var(--surface-raised);
      border: 1px solid var(--field-border);
      border-radius: var(--radius-lg);
      padding: 0.5rem 0.75rem;
      font-size: var(--text-base);
      color: var(--text);
      max-width: 12rem;
    }

    .search-box {
      position: relative;
      background: var(--surface-raised);
      border: 1px solid var(--field-border);
      border-radius: var(--radius-lg);
      display: flex;
      align-items: center;
      padding: 0 0.75rem;
    }

    .search-box input {
      border: none;
      background: transparent;
      padding: 0.5rem;
      outline: none;
      font-size: var(--text-base);
    }

    .search-box app-icon.mi { font-size: var(--text-lg); color: rgb(var(--ink-500)); }

    .calendar-body {
      flex: 1;
      overflow: auto;
    }

    /* Month View */
    .month-view {
      height: 100%;
      display: flex;
      flex-direction: column;
    }

    .weekday-header {
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      border-bottom: 1px solid rgb(var(--ink-900) / 0.06);
    }

    .weekday {
      padding: 0.625rem 0.75rem;
      text-align: center;
      font-size: var(--text-2xs);
      font-weight: 400;
      color: var(--text-muted);
    }

    .calendar-grid {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      grid-auto-rows: 1fr;
      flex: 1;
    }

    .calendar-day {
      border-inline-end: 1px solid rgb(var(--ink-100));
      border-bottom: 1px solid rgb(var(--ink-100));
      padding: 0.5rem;
      min-height: 120px;
      transition: background 0.2s;
      cursor: pointer;
    }

    .calendar-day:hover { background: rgb(var(--ink-50)); }
    /* Adjacent-month cells are de-emphasised by tint, not by a blanket
       opacity: halving the alpha dropped the date numerals to 1.92:1,
       which is unreadable. The tinted ground plus a muted (but AA) numeral
       gives the same "not this month" reading at 4.87:1. */
    .calendar-day.other-month { background: rgb(var(--ink-100)); }
    .calendar-day.other-month .day-number { color: var(--text-muted-on-tint); }
    .calendar-day.today { background: rgb(var(--white) / 0.7); }
    .calendar-day.today .day-number {
      background: var(--action);
      color: white;
      width: 24px;
      height: 24px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: var(--radius-sm);
    }

    .day-number {
      border: 0;
      background: none;
      padding: 0;
      cursor: pointer;
      font-family: inherit;
      font-size: var(--text-sm);
      font-weight: 600;
      color: rgb(var(--ink-800));
      margin-bottom: 0.5rem;
      display: inline-block;
    }

    .day-events {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }

    .event-pill {
      /* now a <button>; reset the UA styles it brings with it */
      border: 0;
      cursor: pointer;
      font-family: inherit;
      text-align: start;
      width: 100%;
      font-size: var(--text-xs);
      padding: 0.25rem 0.5rem;
      border-radius: var(--radius-xs);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      display: flex;
      gap: 0.25rem;
      font-weight: 500;
      transition: transform var(--dur-1) var(--ease-out);
    }
    .event-pill:hover { transform: scale(1.02); }

    /* A visit is drawn by its state, in the five meanings of tokens.css, as on the dashboard's timeline:
       confirmed is white, unconfirmed amber, in the waiting room blue, in the chair ink, finished green,
       a no-show hatched red, a cancellation struck out. */
    .event-pill, .day-event-card { background: var(--surface-raised); color: var(--text); box-shadow: inset 0 0 0 1px rgb(var(--ink-900) / 0.22); }
    .event-pill[data-status='SCHEDULED'], .day-event-card[data-status='SCHEDULED'] { background: var(--status-attention-tint); color: var(--status-attention-text); box-shadow: none; }
    .event-pill[data-status='ARRIVED'], .day-event-card[data-status='ARRIVED'] { background: rgb(var(--periwinkle)); color: rgb(21 22 23); box-shadow: none; }
    .event-pill[data-status='IN_CHAIR'], .day-event-card[data-status='IN_CHAIR'] { background: var(--surface-inverse); color: var(--text-inverse); box-shadow: var(--chair-outline); }
    .event-pill[data-status='COMPLETED'], .day-event-card[data-status='COMPLETED'] { background: var(--status-done-tint); color: var(--status-done-text); box-shadow: none; }
    .event-pill[data-status='NO_SHOW'], .day-event-card[data-status='NO_SHOW'] { background-color: rgb(var(--critical-50)); background-image: var(--hatch-ember); color: rgb(var(--critical-800)); box-shadow: none; }

    /* Colour by practitioner or by type: the bar at the start and a light fill say who or what, in colours
       kept apart from the states' (--who-*); the state is then told by shape and weight, and in words in
       the summary: amber outline for unconfirmed, a filled start for the waiting room, ink for the chair. */
    [data-tint='0'] { --who: var(--who-0); }
    [data-tint='1'] { --who: var(--who-1); }
    [data-tint='2'] { --who: var(--who-2); }
    [data-tint='3'] { --who: var(--who-3); }
    [data-tint='4'] { --who: var(--who-4); }
    /* Mixed into the surface rather than laid over it, so that the hour lines and the present hour pass behind the names. */
    .event-pill[data-tint], .day-event-card[data-tint] { background-color: color-mix(in srgb, rgb(var(--who)) 16%, var(--surface)); color: var(--text); box-shadow: none; border-inline-start: 4px solid rgb(var(--who)); }
    .event-pill[data-tint][data-status='SCHEDULED'], .day-event-card[data-tint][data-status='SCHEDULED'] { box-shadow: inset 0 0 0 1.5px var(--status-attention); }
    .event-pill[data-tint][data-status='ARRIVED'], .day-event-card[data-tint][data-status='ARRIVED'] { background-color: color-mix(in srgb, rgb(var(--who)) 36%, var(--surface)); font-weight: 600; }
    .event-pill[data-tint][data-status='IN_CHAIR'], .day-event-card[data-tint][data-status='IN_CHAIR'] { background-color: var(--surface-inverse); color: var(--text-inverse); font-weight: 600; box-shadow: var(--chair-outline); }
    .event-pill[data-tint][data-status='COMPLETED'], .day-event-card[data-tint][data-status='COMPLETED'] { background-color: color-mix(in srgb, rgb(var(--who)) 7%, var(--surface)); color: rgb(var(--ink-700)); border-inline-start-color: rgb(var(--who) / 0.45); }
    .event-pill[data-tint][data-status='NO_SHOW'], .day-event-card[data-tint][data-status='NO_SHOW'] { background-image: var(--hatch-ember); color: rgb(var(--critical-800)); }

    .legend { display: flex; flex-wrap: wrap; gap: 0.25rem 0.875rem; margin: 0; padding: 0.375rem 1.25rem; list-style: none; border-bottom: 1px solid var(--border); font-size: var(--text-xs); color: rgb(var(--ink-700)); }
    .legend li { display: flex; align-items: center; gap: 0.375rem; white-space: nowrap; }
    .swatch { flex: none; width: 0.875rem; height: 0.875rem; border-radius: var(--radius-xs); background: var(--surface-raised); box-shadow: inset 0 0 0 1px rgb(var(--ink-900) / 0.3); box-sizing: border-box; }
    .swatch[data-tint] { background: rgb(var(--who)); box-shadow: none; }
    .swatch[data-status='SCHEDULED'] { background: var(--status-attention-tint); box-shadow: none; }
    .swatch[data-status='COMPLETED'] { background: var(--status-done-tint); box-shadow: inset 0 0 0 1px var(--status-done); }
    .swatch[data-status='NO_SHOW'] { background-color: rgb(var(--critical-50)); background-image: var(--hatch-ember); box-shadow: inset 0 0 0 1px var(--status-critical); }
    .swatch[data-status='ARRIVED'] { background: rgb(var(--periwinkle)); box-shadow: none; }
    .swatch[data-status='IN_CHAIR'] { background: var(--surface-inverse); box-shadow: var(--chair-outline); }
    .legend.by-tint .swatch[data-status='SCHEDULED'] { background: var(--surface-raised); box-shadow: inset 0 0 0 1.5px var(--status-attention); }
    .legend.by-tint .swatch[data-status='ARRIVED'] { background: rgb(var(--who-4) / 0.5); }
    .legend.by-tint .swatch[data-status='COMPLETED'] { background: rgb(var(--who-4) / 0.12); box-shadow: inset 0 0 0 1px rgb(var(--who-4) / 0.45); }

    .status-late { box-shadow: inset 0 0 0 1.5px var(--status-attention) !important; }
    .event-pill.status-cancelled, .day-event-card.status-cancelled { background: rgb(var(--ink-900) / 0.05) !important; color: var(--text-muted) !important; box-shadow: none !important; }
    .status-cancelled .patient, .status-cancelled .event-patient { text-decoration: line-through; }
    .status-flag { display: inline-block; font-size: var(--text-3xs); font-weight: 500; padding: 1px 6px; border-radius: var(--radius-full); }
    .status-flag-late { background: var(--status-attention-tint); color: var(--status-attention-text); }
    .status-flag-cancelled { background: var(--status-critical-tint); color: var(--status-critical-text); }
    .more-visits { border: 0; background: none; padding: 0.125rem 0.5rem; text-align: start; font: inherit; font-size: var(--text-xs); font-weight: 600; color: var(--text); text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }

    /* Day and week */
    .time-column {
      display: flex;
      flex-direction: column;
      border-inline-end: 1px solid var(--border);
      background: rgb(var(--ink-50));
    }

    .time-slot {
      flex: 1 1 0;
      min-height: var(--hour);
      padding: 0.125rem 0.5rem;
      font-size: var(--text-xs);
      color: rgb(var(--ink-600));
      text-align: end;
    }

    .hour-row {
      flex: 1 1 0;
      min-height: var(--hour);
      border-bottom: 1px solid rgb(var(--ink-100));
      cursor: cell;
    }
    .hour-row:hover { background: rgb(var(--ink-50)); }

    .day-event-card {
      position: absolute;
      inset-inline-end: auto;
      box-sizing: border-box;
      background-clip: padding-box;
      border: 1px solid transparent;
      border-inline-start: 4px solid transparent;
      border-radius: var(--radius-chip);
      padding: 0.1875rem 0.375rem;
      overflow: hidden;
      z-index: 1;
      cursor: pointer;
      font-size: var(--text-xs);
      line-height: 1.3;
      transition: transform 0.2s;
    }
    .card-line { display: flex; align-items: baseline; gap: 0.375rem; min-width: 0; }
    .card-time { flex: none; font-weight: 500; font-variant-numeric: tabular-nums; }
    /* First name over last name rather than half of one name (audit C2). */
    .patient { display: -webkit-box; flex: 0 1 auto; min-width: 0; font-weight: 600; line-height: 1.15; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
    .card-details { display: flex; flex-wrap: nowrap; align-items: center; gap: 0.25rem; margin: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    /* Two or three visits at once in one day of the week: the hours are on the left, so the name takes the line. */
    .narrow { padding: 0.0625rem 0.125rem 0.0625rem 0.25rem; line-height: 1.15; }
    .narrow .card-line { flex-direction: column; gap: 0; }
    .narrow .card-time:not(.room) { display: none; }
    .narrow .patient { max-width: 100%; }
    .now-line { position: absolute; inset-inline: 0; height: 2px; margin-top: -1px; background: rgb(var(--critical-500)); z-index: 0; pointer-events: none; }
    /* Time taken by an event, not a visit: hatched, and the mouse goes through it to the hours beneath,
       since the desk may still book there after a warning. */
    .blocked-time {
      position: absolute; box-sizing: border-box; overflow: hidden; pointer-events: none;
      padding: 0.125rem 0.5rem; line-height: 1.3; border-radius: var(--radius-chip); border: 1px solid rgb(var(--ink-900) / 0.12);
      background-color: rgb(var(--ink-900) / 0.05); background-image: var(--hatch);
      font-size: var(--text-xs); font-weight: 600; color: rgb(var(--ink-800));
    }
    .blocked-time.whole-clinic { border-radius: 0; border-inline: 0; }
    .event-pill.blocked-pill { cursor: default; background-color: rgb(var(--ink-900) / 0.05); background-image: var(--hatch); box-shadow: none; color: rgb(var(--ink-800)); }
    .event-pill.blocked-pill:hover { transform: none; }
    .event-pill .event-patient { min-width: 0; overflow: hidden; text-overflow: ellipsis; }

    .day-event-card:hover { transform: translateY(-2px); }

    .day-event-card.dragging { opacity: 0.4; }

    .week-view {
      --columns: 7;
      --tracks: repeat(var(--columns), minmax(0, 1fr));
      --hour: 4.5rem;
      --gutter: 3.75rem;
      display: flex;
      flex-direction: column;
      height: 100%;
      overflow: auto;
    }
    .week-header-row {
      display: grid;
      grid-template-columns: var(--gutter) var(--tracks);
      min-width: min-content;
      border-bottom: 1px solid var(--border);
      background: var(--surface);
      position: sticky;
      top: 0;
      z-index: 3;
    }
    .time-gutter { border-inline-end: 1px solid var(--border); }
    .week-day-header {
      display: flex;
      flex-direction: column;
      align-items: center;
      min-width: 0;
      padding: 0.375rem 0.25rem;
      border-inline-end: 1px solid rgb(var(--ink-100));
    }
    .week-day-header.today { background: rgb(var(--white) / 0.6); }
    .week-day-name { font-size: var(--text-2xs); font-weight: 400; color: rgb(var(--ink-600)); }
    .week-day-number { border: 0; background: none; min-width: 2rem; padding: 0 0.375rem; border-radius: var(--radius-full); font-family: inherit; font-size: var(--text-lg); font-weight: 500; color: rgb(var(--ink-900)); cursor: pointer; }
    .week-day-number:hover { background: rgb(var(--ink-900) / 0.06); }
    .week-day-header.today .week-day-number { background: var(--action); color: var(--on-action); }
    .who-name { display: flex; align-items: center; gap: 0.375rem; max-width: 100%; font-size: var(--text-sm); font-weight: 600; }
    .week-body {
      display: grid;
      grid-template-columns: var(--gutter) var(--tracks);
      min-width: min-content;
      grid-template-rows: 1fr;
      flex: 1;
    }
    .week-day-column {
      display: flex;
      flex-direction: column;
      position: relative;
      border-inline-end: 1px solid rgb(var(--ink-100));
      background: var(--surface);
    }
    .week-day-column.today { background: rgb(var(--white) / 0.6); }
    .week-day-column .hour-row {
      border-bottom: 1px solid rgb(var(--ink-100));
      cursor: cell;
    }
    .week-day-column .hour-row:hover { background: rgb(var(--ink-100)); }
    .visit-facts { display: grid; gap: 0.5rem; margin: 0; }
    .visit-facts > div { display: grid; grid-template-columns: minmax(6rem, 30%) minmax(0, 1fr); gap: 0.75rem; }
    .visit-facts dt { color: var(--text-muted); font-size: var(--text-sm); }
    .visit-facts dd { margin: 0; font-weight: 500; overflow-wrap: anywhere; }

    /* Appointment form */
    .form-group { margin-bottom: 1rem; }
    .form-group [aria-invalid='true'] { border-color: rgb(var(--critical-500)); }
    .form-group .field-error { display: block; margin-top: 0.25rem; }
    .required { color: rgb(var(--critical-700)); }
    .form-group label, .form-group .form-label { display: block; margin-bottom: 0.375rem; font-weight: 600; font-size: var(--text-sm); color: rgb(var(--ink-700)); }
    .form-group input, .form-group select, .form-group textarea {
      width: 100%;
      padding: 0.625rem 0.75rem;
      background: var(--surface-raised);
      border: 1px solid var(--field-border);
      border-radius: var(--radius-lg);
      outline: none;
      font-size: var(--text-base);
    }
    .form-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 1.5rem; }
    form > .form-group:last-child { margin-bottom: 0; }
    @media (max-width: 480px) { .form-row.stacks { grid-template-columns: minmax(0, 1fr); } }

    /* Year View */
    .year-view {
      padding: 2rem;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
      gap: 2rem;
    }

    .year-month-card h3 { font-size: var(--text-md); margin-bottom: 1rem; }
    .mini-grid {
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      gap: 2px;
    }
    .mini-day {
      font-size: var(--text-xs);
      padding: 2px;
      text-align: center;
      color: rgb(var(--ink-600));
    }
    .mini-day.has-event {
      background: var(--action);
      color: white;
      border-radius: 2px;
    }




    .calendar-day:focus-visible,
    .event-pill:focus-visible,
    .day-event-card:focus-visible {
      outline: 2px solid var(--focus-ring);
      outline-offset: -2px;
    }

    /* Named distinctly from the shared .btn-ghost (which this doesn't
       match: it keeps a visible border) so it doesn't shadow the
       canonical class. */
    .btn-schedule-ghost {
      background: transparent;
      border: 1px solid var(--border);
      padding: 0.5rem 1rem;
      border-radius: var(--radius-lg);
      font-size: var(--text-sm);
      font-weight: 600;
      color: var(--text);
      cursor: pointer;
    }

    /* Small screens. The hours keep a height of their own and the page scrolls: when the card was fitted
       to the screen, the controls above left the visits 14 px of a phone. The filters and the legend wait
       behind a button. */
    .small { height: auto; min-height: 0; margin-bottom: 0; }
    .small:not(.options-open) .option { display: none; }
    .small > app-page-header { padding: 1rem 1rem 0; }
    .small .schedule-header { flex-direction: column; align-items: stretch; gap: 0.625rem; padding: 0.75rem; }
    .small .header-left { gap: 0.5rem; }
    .small .view-switcher { flex: 1 1 auto; }
    .small .view-switcher button { flex: 1 1 auto; min-height: 2.5rem; padding-inline: 0.375rem; }
    .small .header-right { flex-direction: column; align-items: stretch; flex-wrap: nowrap; }
    .small .date-nav { gap: 0.25rem; }
    .small .date-nav .icon-btn { flex: none; width: 2.75rem; height: 2.75rem; color: var(--text); }
    .small .current-date { flex: 1; min-width: 0; font-size: var(--text-md); }
    .small .btn-schedule-ghost { min-height: 2.75rem; padding-inline: 0.75rem; }
    .small .filters { flex-direction: column; gap: 0.5rem; }
    .small .filter-select { max-width: none; min-height: 2.75rem; }
    .small .search-box { min-height: 2.75rem; }
    .small .search-box input { flex: 1; min-width: 0; }
    .small .legend { padding-inline: 0.75rem; }
    .options-toggle { position: relative; }
    .options-toggle.filtering::after { content: ''; position: absolute; top: 0.5rem; inset-inline-end: 0.5rem; width: 0.5rem; height: 0.5rem; border-radius: var(--radius-full); background: rgb(var(--ember)); }

    .small .calendar-body { flex: none; height: calc(100dvh - 18.5rem - var(--talk-button-height)); min-height: 17rem; }
    .small .week-view { --hour: 4.5rem; --gutter: 3rem; }
    /* The shortest visit drawn is half an hour: 44 px of it for a finger. */
    @media (pointer: coarse) { .small .week-view { --hour: 5.5rem; } }
    .small .time-slot { padding-inline: 0.25rem; }
    /* Three doctors side by side leave a visit a third of a phone: the hour over the name, one line each. */
    .small .day-event-card:not(.narrow) { padding: 0.125rem 0.375rem; }
    .small .card-line { flex-direction: column; gap: 0; }
    .small .patient { max-width: 100%; }
    .small .day-event-card:not(.narrow) .patient { font-size: var(--text-sm); }
    /* A week needs room for seven days: it slides sideways, under hours that stay. */
    .small .week-view:not(.one-column) .week-header-row, .small .week-view:not(.one-column) .week-body { grid-template-columns: var(--gutter) repeat(var(--columns), 6.5rem); width: max-content; }
    .week-body .time-column, .time-gutter { position: sticky; inset-inline-start: 0; z-index: 2; background: var(--surface); }

    @media (max-width: 350px) {
      .small .view-switcher button { padding-inline: 0.25rem; font-size: var(--text-xs); }
      .small .header-left { gap: 0.25rem; }
    }
    /* On its side: every control on one line, the filters under it. */
    @media (min-width: 640px) {
      .small .schedule-header { flex-direction: row; flex-wrap: nowrap; }
      .small.options-open .schedule-header { flex-wrap: wrap; }
      .small .header-left { flex: none; flex-wrap: nowrap; }
      .small .header-right { flex: 1; }
      .small .filters { flex-direction: row; }
      .small .calendar-body { height: calc(100dvh - 9rem); }
    }

    .small .calendar-day { display: flex; flex-direction: column; align-items: center; gap: 0.25rem; min-height: 3.25rem; padding: 0.375rem 0; border-block-start: 0; border-inline-start: 0; font: inherit; color: inherit; background-color: transparent; }
    .small .calendar-day.other-month { background: rgb(var(--ink-100)); }
    .small .calendar-day.today { background: rgb(var(--white) / 0.7); }
    .small .day-number { margin: 0; }
    .small .weekday { padding-inline: 0; }
    .day-count { min-width: 1.5rem; padding: 0.0625rem 0.375rem; border-radius: var(--radius-full); background: rgb(var(--periwinkle)); color: rgb(21 22 23); font-size: var(--text-xs); font-weight: 600; text-align: center; }
    .small .year-view { grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr)); gap: 1.25rem; padding: 1rem; }
  `]
})
export class ScheduleComponent {
  scheduleService = inject(ScheduleService);
  private toast = inject(ToastService);
  private confirmDialog = inject(ConfirmDialogService);
  private practiceSettings = inject(PracticeSettingsService);
  patientService = inject(PatientService);
  practitioners = inject(PractitionerService);
  config = inject(AgendaConfigService);
  private permissions = inject(PermissionService);
  private live = inject(LiveEventsService);
  practitionerFilter = signal('');
  translate = inject(TranslateService);
  fb = inject(FormBuilder);

  /** A phone, or a window as narrow as one: the calendar has its own layout there. */
  protected readonly small = inject(PhoneScreenService).small;
  /** The filters and the legend, folded away on a small screen. */
  protected readonly optionsOpen = signal(false);
  protected readonly filtering = computed(() => !!this.practitionerFilter() || !!this.patientFilterTerm().trim());
  private readonly week = viewChild<ElementRef<HTMLElement>>('week');

  view = signal<CalendarView>(this.storedView());
  /** How many visits a month's day lists before "N more". */
  protected readonly monthRows = 4;
  protected readonly summary = signal<Appointment | null>(null);
  protected readonly acting = signal(false);
  /** Why the server refused the booking, shown beside the time it is about. */
  protected readonly saveError = signal('');
  private readonly errors = inject(ApiErrors);
  /** Moves the line that marks the present hour. */
  private readonly now = signal(clinicNow());
  currentDate = signal(clinicNow());
  showModal = signal(false);
  editingAppointment = signal<Appointment | null>(null);
  draggingId = signal<string | null>(null);
  patientFilterTerm = signal('');

  appointmentForm: FormGroup;
  private readonly page = inject(DOCUMENT);
  appointmentStatuses = APPOINTMENT_STATUSES;

  weekdays = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  /** The week as it is drawn: Monday first. */
  weekdayOrder = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
  // Configurable per-clinic (audit VIII.6/P2#29) via Settings > Scheduling;
  // defaults to the old hardcoded 8 AM-7 PM until the real value loads.
  hours = computed(() => {
    const { workingHoursStart, workingHoursEnd } = this.practiceSettings.settings();
    return Array.from({ length: workingHoursEnd - workingHoursStart }, (_, i) => i + workingHoursStart);
  });

  constructor() {
    this.appointmentForm = this.fb.group({
      patientId: ['', Validators.required],
      dateTime: ['', Validators.required],
      chairId: [''],
      practitionerId: [''],
      appointmentTypeId: [''],
      durationMinutes: [30, [Validators.min(5)]],
      type: ['Checkup', Validators.required],
      status: ['SCHEDULED', Validators.required],
      notes: [''],
      applianceStep: [null]
    });

    this.practiceSettings.load().subscribe({
      error: () => {} // keep the hardcoded default hours; not worth a toast for a background preference load
    });

    // Someone at the front desk checking a patient in changes this screen too.
    this.live.of('appointment').pipe(takeUntilDestroyed()).subscribe(() => this.scheduleService.refreshAppointments());
    pollEvery(() => {
      this.now.set(clinicNow());
      this.scheduleService.refreshAppointments(undefined, { silent: true });
      void this.loadBlocked(this.onScreen());
    });

    void this.google.refresh().catch(() => undefined);
    // Closures and what comes from Google: whenever the days on screen change, or the events do.
    effect(() => {
      const span = this.onScreen();
      untracked(() => void this.loadBlocked(span));
    });
    refreshOnLive(['agenda-config'], () => void this.loadBlocked(this.onScreen()));

    // A week is wider than a phone: start at today, not at Monday.
    afterRenderEffect(() => {
      const week = this.week()?.nativeElement;
      const today = this.weekDays().findIndex(day => day.isToday);
      if (this.view() !== 'week' || !this.small() || !week || today < 0) return;
      const column = week.querySelectorAll<HTMLElement>('.week-day-header')[today];
      week.scrollLeft = (getComputedStyle(week).direction === 'rtl' ? -1 : 1) * today * column.offsetWidth;
    });

    // The day opens on the present hour, not on the morning that is over.
    let opened = '';
    afterRenderEffect(() => {
      const grid = this.week()?.nativeElement;
      const key = `${this.view()}|${this.currentDate().toDateString()}`;
      if (!grid || opened === key) return;
      opened = key;
      const share = untracked(() => this.nowShare());
      const body = grid.querySelector<HTMLElement>('.week-body');
      const today = grid.querySelector<HTMLElement>('.week-day-column.today');
      // A week wider than the screen opens on today, not on the Monday that is over.
      if (today && grid.scrollWidth > grid.clientWidth + 4) today.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      if (share === null || !body || !untracked(() => this.columns()).some(c => c.isToday)) return;
      const scroller = grid.scrollHeight > grid.clientHeight + 4 ? grid : grid.parentElement;
      if (scroller) scroller.scrollTop = Math.max(0, (share / 100) * body.offsetHeight - scroller.clientHeight / 3);
    });

    this.openBookingFromAddress();
  }

  // ── Time taken by events: closures, meetings, a practitioner's own Google Calendar ──

  protected readonly google = inject(GoogleCalendarService);
  private readonly frontDesk = inject(FrontDeskApi);
  private readonly blocked = loadable<ClinicEvent[]>([]);

  /** First day on screen, and the day after the last. The year shows visits only. */
  private readonly onScreen = computed<{ from: Date; to: Date } | null>(() => {
    const date = this.currentDate();
    const day = (offset: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
    switch (this.view()) {
      case 'day': return { from: day(0), to: day(1) };
      case 'week': { const monday = -((date.getDay() + 6) % 7); return { from: day(monday), to: day(monday + 7) }; }
      case 'month': return { from: new Date(date.getFullYear(), date.getMonth(), 1), to: new Date(date.getFullYear(), date.getMonth() + 1, 1) };
      case 'year': return null;
    }
  });

  private async loadBlocked(span: { from: Date; to: Date } | null): Promise<void> {
    if (span) await this.blocked.load(() => this.frontDesk.events(span.from, span.to), { silent: true });
  }

  /** By day, for the chosen practitioner. Looking for a patient leaves only their visits. */
  private readonly blockedByDay = computed(() => {
    const out = new Map<string, BlockedTime[]>();
    const span = this.onScreen();
    if (!span || this.patientFilterTerm().trim()) return out;
    const doctor = this.practitionerFilter();
    const events = this.blocked.data().filter(e => !doctor || !e.practitionerId || e.practitionerId === doctor);
    const { workingHoursStart, workingHoursEnd } = this.practiceSettings.settings();
    for (let day = span.from; day < span.to; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
      const list = blockedOn(events, day, workingHoursStart, workingHoursEnd);
      if (list.length) out.set(day.toDateString(), list);
    }
    return out;
  });

  protected blockedOf(day: Date): BlockedTime[] {
    return this.blockedByDay().get(day.toDateString()) ?? [];
  }

  /** What it is, or only that the time is taken, and whose time when the agenda shows everyone. */
  protected blockTitle(event: ClinicEvent): string {
    const name = event.mine ? event.title : this.translate.instant('GCAL.BUSY');
    const who = event.practitionerId && !this.practitionerFilter() ? this.practitioners.active().find(p => p.id === event.practitionerId)?.displayName : null;
    return who ? `${name} · ${who}` : name;
  }

  /** Minutes as a share of the working day, as visits are placed. */
  protected shareOfDay(minutes: number): number {
    return (minutes / Math.max(60, this.hours().length * 60)) * 100;
  }

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  /**
   * "Book appointment" in a patient file comes here as `?book=<patientId>`: the new-appointment
   * form opens with that patient filled in. The address is cleaned at once, so a reload or Back
   * does not open it again. Only the id travels: no name in the history of a shared computer.
   */
  private openBookingFromAddress(): void {
    const id = this.route.snapshot.queryParamMap.get('book');
    // "New appointment" among the quick actions: the form, with nobody chosen yet.
    if (!id && this.route.snapshot.queryParamMap.has('new')) {
      this.openAddModal();
      void this.router.navigate([], { relativeTo: this.route, queryParams: { new: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
    if (!id) return;
    this.openAddModal();
    const current = this.patientService.currentPatient();
    const name = current?.id === id ? `${current.firstName} ${current.lastName}`.trim() : this.patientService.nameFor(id) ?? '';
    this.pickPatient({ id, name, phone: current?.id === id ? current.phone || undefined : undefined });
    void this.router.navigate([], { relativeTo: this.route, queryParams: { book: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  yearMonths = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(clinicNow().getFullYear(), i, 1);
    const lastDay = new Date(clinicNow().getFullYear(), i + 1, 0).getDate();
    return {
      date: d,
      index: i,
      days: Array.from({ length: lastDay }, (_, k) => k + 1)
    };
  });

  /** Appointments filtered by the patient search box — shared by every view. */
  filteredAppointments = computed(() => {
    const term = this.patientFilterTerm().trim().toLowerCase();
    const doctor = this.practitionerFilter();
    const all = this.scheduleService.appointments()
      .filter(app => !doctor || app.practitionerId === doctor)
      // By the clock, whatever order they came in: every view reads this list (UX audit C2).
      .sort((a, b) => Date.parse(a.dateTime) - Date.parse(b.dateTime) || this.getPatientName(a.patientId).localeCompare(this.getPatientName(b.patientId)));
    if (!term) return all;
    return all.filter(app => this.getPatientName(app.patientId).toLowerCase().includes(term));
  });

  calendarDays = computed(() => {
    const date = this.currentDate();
    const start = new Date(date.getFullYear(), date.getMonth(), 1);
    const end = new Date(date.getFullYear(), date.getMonth() + 1, 0);
    const appointments = this.filteredAppointments();

    const days = [];

    // Previous month filler
    const prevMonthEnd = new Date(date.getFullYear(), date.getMonth(), 0);
    for (let i = (start.getDay() + 6) % 7; i > 0; i--) {
      days.push({
        date: new Date(date.getFullYear(), date.getMonth() - 1, prevMonthEnd.getDate() - i + 1),
        isCurrentMonth: false,
        isToday: false,
        events: []
      });
    }

    // Current month days
    const today = clinicNow();
    for (let i = 1; i <= end.getDate(); i++) {
      const d = new Date(date.getFullYear(), date.getMonth(), i);
      days.push({
        date: d,
        isCurrentMonth: true,
        isToday: d.toDateString() === today.toDateString(),
        events: appointments.filter(app =>
          clinicDate(app.dateTime).toDateString() === d.toDateString()
        )
      });
    }

    return days;
  });

  dayEvents = computed(() => {
    return this.filteredAppointments().filter(app =>
      clinicDate(app.dateTime).toDateString() === this.currentDate().toDateString()
    );
  });

  /** The Monday-to-Sunday week containing currentDate, each day pre-loaded with its events. */
  weekDays = computed(() => {
    const date = this.currentDate();
    const today = clinicNow();
    const appointments = this.filteredAppointments();
    const startOfWeek = new Date(date);
    startOfWeek.setDate(date.getDate() - ((date.getDay() + 6) % 7));

    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(startOfWeek);
      d.setDate(startOfWeek.getDate() + i);
      return {
        date: d,
        isToday: d.toDateString() === today.toDateString(),
        events: appointments.filter(app => clinicDate(app.dateTime).toDateString() === d.toDateString())
      };
    });
  });

  /**
   * What the grid draws: the week's seven days, or one day with a column for each practitioner who is
   * at work or has a visit, so that three dentists no longer share one (UX audit C2). One practitioner
   * chosen in the filter, or a phone, keeps a single column.
   */
  protected readonly columns = computed<CalendarColumn[]>(() => {
    if (this.view() === 'week') {
      return this.weekDays().map(d => ({ key: d.date.toDateString(), date: d.date, isToday: d.isToday, label: '', tint: null, events: d.events, blocks: this.blockedOf(d.date) }));
    }
    const date = this.currentDate();
    const day = { date, isToday: date.toDateString() === clinicNow().toDateString(), tint: null };
    const events = this.dayEvents();
    const blocks = this.blockedOf(date);
    const doctors = this.practitioners.active();
    if (this.small() || this.practitionerFilter() || doctors.length < 2) {
      return [{ ...day, key: 'all', label: '', events, blocks }];
    }
    const columns: CalendarColumn[] = doctors.map((p, i) => ({
      ...day, key: p.id, practitionerId: p.id, label: p.displayName, tint: i % 5,
      events: events.filter(e => e.practitionerId === p.id),
      blocks: blocks.filter(b => !b.event.practitionerId || b.event.practitionerId === p.id),
    }));
    const others = events.filter(e => !doctors.some(p => p.id === e.practitionerId));
    if (others.length) {
      columns.push({ ...day, key: 'none', label: this.translate.instant('SCHEDULE.FORM.NO_PRACTITIONER'), events: others, blocks: blocks.filter(b => !b.event.practitionerId) });
    }
    return columns;
  });

  /** Where the present hour falls in the working day; null outside it. */
  protected readonly nowShare = computed(() => {
    const now = this.now();
    const share = this.shareOfDay((now.getHours() - this.practiceSettings.settings().workingHoursStart) * 60 + now.getMinutes());
    return share >= 0 && share <= 100 ? share : null;
  });

  /** A visit that shares its column with others at the same hour. */
  protected isNarrow(event: Appointment): boolean {
    return (this.lanes().get(String(event.id))?.width ?? 100) < 100;
  }

  /**
   * The days' widths in the week: a day with visits side by side takes room from the quiet ones, so
   * that four names at the same hour can be read. Practitioners keep equal columns.
   */
  protected readonly tracks = computed<string | null>(() => {
    if (this.view() !== 'week') return null;
    const lanes = this.lanes();
    return this.columns().map(column => {
      const side = Math.max(1, ...column.events.map(e => Math.round(100 / (lanes.get(String(e.id))?.width ?? 100))));
      // Never narrower than a first name for each of them: on a tablet the week slides sideways instead.
      return `minmax(${column.events.length ? Math.max(6, side * 4.25) : 3.5}rem, ${column.events.length ? 1 + Math.min(side - 1, 4) * 0.4 : 0.7}fr)`;
    }).join(' ');
  });

  /** How many lines of text a visit's block has room for. */
  protected linesOf(event: Appointment): number {
    return Math.floor((event.durationMinutes || 30) / 20);
  }

  protected typeOf(event: Appointment): string {
    return event.appointmentTypeId ? this.config.labelOf(event) : this.translate.instant('SCHEDULE.TYPES.' + event.type.toUpperCase());
  }

  // ── The visit's summary ──────────────────────────────────────────────

  protected readonly canEdit = computed(() => this.permissions.can('AGENDA_MANAGE'));
  protected readonly canOpenFile = computed(() => this.permissions.can('PATIENT_READ'));

  protected openSummary(event: Appointment): void {
    this.summary.set(event);
  }

  private stateOf(event: Appointment): VisitState {
    return visitState(event.replyStatus === 'CANNOT_COME' ? 'CANCELLED' : event.status);
  }

  protected pillOf(event: Appointment): string {
    return VISIT_PILL[this.stateOf(event)];
  }

  protected stateKeyOf(event: Appointment): string {
    return VISIT_STATE_KEY[this.stateOf(event)];
  }

  /** Someone can arrive today only, and only once. */
  protected canCheckIn(event: Appointment): boolean {
    return this.permissions.can('WAITING_ROOM_MANAGE') && ['SCHEDULED', 'CONFIRMED', 'LATE'].includes(event.status)
      && clinicDate(event.dateTime).toDateString() === clinicNow().toDateString();
  }

  protected cancellable(event: Appointment): boolean {
    return this.canEdit() && ['SCHEDULED', 'CONFIRMED', 'LATE'].includes(event.status);
  }

  protected async checkIn(event: Appointment): Promise<void> {
    this.acting.set(true);
    try {
      await this.frontDesk.checkIn(event.id);
      this.summary.set(null);
      this.toast.success(this.translate.instant('SCHEDULE.UI.ARRIVED', { patient: this.getPatientName(event.patientId) }));
      void this.scheduleService.refreshAppointments(undefined, { silent: true });
    } catch (error) {
      this.errors.report(error, 'SCHEDULE.UI.SAVE_FAILED');
    } finally {
      this.acting.set(false);
    }
  }

  /** The visit stays in the history as cancelled; deleting it for good is in the form. */
  protected async cancelVisit(event: Appointment): Promise<void> {
    const sure = await this.confirmDialog.confirm(
      this.translate.instant('SCHEDULE.UI.CANCEL_CONFIRM', { patient: this.getPatientName(event.patientId), time: this.formatTime(event.dateTime) }),
      { danger: true, confirmLabel: this.translate.instant('SCHEDULE.CANCEL_VISIT'), cancelLabel: this.translate.instant('SCHEDULE.KEEP_VISIT') },
    );
    if (!sure) return;
    this.acting.set(true);
    this.scheduleService.updateAppointment(event.id, { status: 'CANCELLED' }).subscribe({
      next: () => { this.acting.set(false); this.summary.set(null); this.toast.success(this.translate.instant('SCHEDULE.UI.CANCELLED')); },
      error: (error) => { this.acting.set(false); this.errors.report(error, 'SCHEDULE.UI.SAVE_FAILED'); },
    });
  }

  /** The view the person last chose on this computer; the week to begin with. A phone opens on the day. */
  private storedView(): CalendarView {
    if (this.small()) return 'day';
    try {
      const view = localStorage.getItem(VIEW_KEY);
      return view === 'day' || view === 'month' || view === 'year' ? view : 'week';
    } catch {
      return 'week';
    }
  }

  protected setView(view: CalendarView): void {
    this.view.set(view);
    if (this.small()) return;
    try { localStorage.setItem(VIEW_KEY, view); } catch { /* private browsing: the choice lasts the visit */ }
  }

  formattedCurrentDate = computed(() => {
    const date = this.currentDate();
    const v = this.view();
    const locale = this.translate.currentLang || 'en';

    if (v === 'day') return date.toLocaleDateString(locale, { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' });
    if (v === 'week') {
      const week = this.weekDays();
      const start = week[0].date;
      const end = week[6].date;
      // Always include the month on both ends — Intl's day+year-only
      // pattern (no month) renders as a malformed fallback string like
      // "(day: 22)" in some browsers rather than a clean date, so the
      // same-month "16 – 22, 2026" shorthand isn't worth the risk.
      const startLabel = start.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
      const endLabel = end.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' });
      return `${startLabel} – ${endLabel}`;
    }
    if (v === 'month') return date.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    return date.getFullYear().toString();
  });

  navigate(dir: number) {
    const date = new Date(this.currentDate());
    const v = this.view();
    if (v === 'day') date.setDate(date.getDate() + dir);
    else if (v === 'week') date.setDate(date.getDate() + dir * 7);
    else if (v === 'month') date.setMonth(date.getMonth() + dir);
    else date.setFullYear(date.getFullYear() + dir);
    this.currentDate.set(date);
  }

  /** From the small month: that day, hour by hour. */
  protected openDay(day: Date): void {
    this.currentDate.set(day);
    this.view.set('day');
  }

  goToToday() {
    this.currentDate.set(clinicNow());
  }

  /** A bar on the leading edge in the practitioner's colour, so a column of mixed doctors reads at a glance. */
  // ── What the colour of a visit says ──────────────────────────────────

  readonly colorModes = ['practitioner', 'type', 'state'] as const;
  /** The person's own choice, kept on this device. */
  colorBy = signal<'practitioner' | 'type' | 'state'>(this.storedColorBy());

  private storedColorBy(): 'practitioner' | 'type' | 'state' {
    try {
      const v = localStorage.getItem('orthoflow.schedule.colorBy');
      return v === 'type' || v === 'state' ? v : 'practitioner';
    } catch {
      return 'practitioner';
    }
  }

  setColorBy(value: string): void {
    const mode = value === 'type' || value === 'state' ? value : 'practitioner';
    this.colorBy.set(mode);
    try { localStorage.setItem('orthoflow.schedule.colorBy', mode); } catch { /* private browsing: the choice lasts the visit */ }
  }

  /** Which of the five tints a visit takes: its practitioner's or its type's place in the list. Null when colour says the state. */
  tintOf(event: Appointment): number | null {
    const mode = this.colorBy();
    if (mode === 'state') return null;
    const index = mode === 'practitioner'
      ? this.practitioners.active().findIndex(p => p.id === event.practitionerId)
      : this.config.types().findIndex(t => t.id === event.appointmentTypeId);
    return index < 0 ? 4 : index % 5;
  }

  legend = computed<{ label: string; tint: number | null; status: string | null }[]>(() => {
    const mode = this.colorBy();
    this.lang();
    const marks = [
      { label: this.translate.instant('VISIT.UNCONFIRMED'), tint: null, status: 'SCHEDULED' },
      { label: this.translate.instant('VISIT.IN_LOBBY'), tint: null, status: 'ARRIVED' },
      { label: this.translate.instant('VISIT.IN_CHAIR'), tint: null, status: 'IN_CHAIR' },
      { label: this.translate.instant('VISIT.FINISHED'), tint: null, status: 'COMPLETED' },
      { label: this.translate.instant('VISIT.NO_SHOW'), tint: null, status: 'NO_SHOW' },
    ];
    if (mode === 'state') return [{ label: this.translate.instant('VISIT.BOOKED'), tint: null, status: 'CONFIRMED' }, ...marks];
    const tints = mode === 'practitioner'
      ? this.practitioners.active().map((p, i) => ({ label: p.displayName, tint: i % 5, status: null }))
      : this.config.types().map((t, i) => ({ label: this.config.label(t), tint: i % 5, status: null }));
    return [...tints, ...marks];
  });

  private readonly lang = toSignal(this.translate.onLangChange.pipe(map(e => e.lang)), { initialValue: this.translate.currentLang });

  barShadow(event: Appointment): string {
    if (this.colorBy() !== 'state') return '';
    const color = event.practitionerColor || event.typeColor;
    if (!color) return '';
    return `inset ${this.translate.currentLang === 'ar' ? '-' : ''}4px 0 0 ${color}`;
  }

  eventTitle(event: Appointment): string {
    return [this.formatTime(event.dateTime), this.getPatientName(event.patientId), this.typeOf(event), event.practitionerName, event.chairName, this.translate.instant('SCHEDULE.STATUS.' + event.status)].filter(Boolean).join(' · ');
  }

  /** Picking a type brings its usual length, but never overwrites one the person set for an existing visit. */
  onTypeChange(): void {
    const type = this.config.types().find(t => t.id === this.appointmentForm.value.appointmentTypeId) as AppointmentType | undefined;
    if (!type) return;
    this.appointmentForm.patchValue({ type: type.nameFr });
    if (!this.editingAppointment()) {
      this.appointmentForm.patchValue({ durationMinutes: type.defaultDurationMinutes });
    }
  }

  /** The patient chosen in the appointment form. */
  readonly pickedPatient = signal<PickedPatient | null>(null);

  pickPatient(patient: PickedPatient | null): void {
    this.pickedPatient.set(patient);
    this.appointmentForm.patchValue({ patientId: patient?.id ?? '' });
    this.appointmentForm.get('patientId')?.markAsTouched();
  }

  /** Names as the appointments carry them; the loaded patient list is only the first 200 patients. */
  private readonly namesFromAppointments = computed(() => {
    const names = new Map<string, string>();
    for (const a of this.scheduleService.appointments()) {
      if (a.patientName) names.set(a.patientId, a.patientName);
    }
    return names;
  });

  getPatientName(id: string) {
    const picked = this.pickedPatient();
    return this.namesFromAppointments().get(id)
      || this.patientService.nameFor(id)
      || (picked?.id === id ? picked.name : '')
      || this.translate.instant('SCHEDULE.UNKNOWN_PATIENT');
  }

  formatTime(iso: string) {
    const locale = this.translate.currentLang || 'en';
    return formatDate(iso, 'time', locale);
  }

  getEventTop(event: Appointment) {
    const date = clinicDate(event.dateTime);
    const hours = date.getHours() + date.getMinutes() / 60;
    return (hours - this.practiceSettings.settings().workingHoursStart) * 60; // 60px per hour
  }

  /** Where a visit starts, as a share of the working day: the hours stretch to fill the screen. */
  eventTop(event: Appointment): number {
    return (this.getEventTop(event) / Math.max(60, this.hours().length * 60)) * 100;
  }

  /**
   * Visits that overlap in a column sit side by side instead of on top of each other: each gets a lane,
   * and a group of overlapping visits shares the day's width. A practitioner's own events take a lane
   * too; one that closes the whole clinic lies behind, over the full width.
   */
  lanes = computed(() => {
    const out = new Map<string, { start: number; width: number }>();
    const byColumn: { id: string; start: number; end: number }[][] = [];
    for (const column of this.columns()) {
      byColumn.push([
        ...column.events.map(a => {
          const start = this.getEventTop(a);
          return { id: String(a.id), start, end: start + Math.max(this.minDrawn(), a.durationMinutes || 30) };
        }),
        ...column.blocks.filter(b => b.event.practitionerId).map(b => ({ id: b.key, start: b.from, end: b.to })),
      ]);
    }
    for (const events of byColumn) {
      const sorted = [...events].sort((a, b) => a.start - b.start);
      let group: { id: string; lane: number }[] = [];
      let laneEnds: number[] = [];
      const flush = () => {
        for (const g of group) out.set(g.id, { start: (g.lane / laneEnds.length) * 100, width: 100 / laneEnds.length });
        group = [];
        laneEnds = [];
      };
      for (const a of sorted) {
        const { id, start, end } = a;
        if (group.length && laneEnds.every(e => e <= start)) flush();
        let lane = laneEnds.findIndex(e => e <= start);
        if (lane < 0) lane = laneEnds.length;
        laneEnds[lane] = end;
        group.push({ id, lane });
      }
      flush();
    }
    return out;
  });

  private minDrawn(): number {
    return this.small() ? MIN_DRAWN_SMALL : MIN_DRAWN;
  }

  /** How much of the working day a visit takes; never drawn too short for its line of text. */
  eventHeight(event: Appointment): number {
    return (Math.max(this.minDrawn(), event.durationMinutes || 30) / Math.max(60, this.hours().length * 60)) * 100;
  }

  monthHasEvent(monthIndex: number, day: number) {
    const year = this.currentDate().getFullYear();
    return this.scheduleService.appointments().some(app => {
      const d = clinicDate(app.dateTime);
      return d.getFullYear() === year && d.getMonth() === monthIndex && d.getDate() === day;
    });
  }

  onPatientFilter(event: Event) {
    const value = (event.target as HTMLInputElement).value;
    this.patientFilterTerm.set(value);
  }

  /**
   * The next quarter of an hour that is still to come and free for that practitioner. A day without
   * an hour (pressed in the month) starts at opening time.
   */
  private nextFreeSlot(from: Date, practitionerId: string): Date {
    const { workingHoursStart, workingHoursEnd } = this.practiceSettings.settings();
    const slot = new Date(from);
    if (slot.getHours() < workingHoursStart) slot.setHours(workingHoursStart, 0, 0, 0);
    slot.setMinutes(Math.ceil((slot.getMinutes() + (slot.getSeconds() ? 1 : 0)) / 15) * 15, 0, 0);
    const taken = practitionerId
      ? this.scheduleService.appointments().filter(a => a.practitionerId === practitionerId && !['CANCELLED', 'NO_SHOW', 'COMPLETED'].includes(a.status))
        .map(a => ({ from: clinicDate(a.dateTime).getTime(), to: clinicDate(a.dateTime).getTime() + (a.durationMinutes || 30) * 60_000 }))
      : [];
    for (let tries = 0; tries < 400; tries++) {
      if (slot.getHours() >= workingHoursEnd || (slot.getHours() === workingHoursEnd - 1 && slot.getMinutes() > 30)) {
        slot.setDate(slot.getDate() + 1);
        slot.setHours(workingHoursStart, 0, 0, 0);
        continue;
      }
      const start = slot.getTime();
      if (!taken.some(t => t.from < start + 30 * 60_000 && t.to > start)) break;
      slot.setMinutes(slot.getMinutes() + 15);
    }
    return slot;
  }

  /** Empty and already touched: a mark under the field, once the person has tried to save. */
  protected invalid(name: string): boolean {
    const control = this.appointmentForm.get(name);
    return !!control && control.invalid && control.touched;
  }

  openAddModal(date?: Date, practitioner?: string) {
    this.editingAppointment.set(null);
    this.pickedPatient.set(null);
    this.saveError.set('');
    const practitionerId = practitioner || this.practitionerFilter() || this.permissions.practitionerId() || '';
    const asked = date && (date.getHours() || date.getMinutes()) ? date : null;
    const day = date ?? (this.view() === 'day' && this.currentDate() > clinicNow() ? new Date(new Date(this.currentDate()).setHours(0, 0, 0, 0)) : clinicNow());
    const today = day.toDateString() === clinicNow().toDateString();
    this.appointmentForm.reset({
      patientId: '',
      dateTime: toClinicInput(asked ?? this.nextFreeSlot(today ? clinicNow() : day, practitionerId)),
      chairId: '',
      practitionerId,
      appointmentTypeId: '',
      durationMinutes: 30,
      type: 'Checkup',
      status: 'SCHEDULED',
      notes: '',
      applianceStep: null
    });
    this.showModal.set(true);
  }

  openAddModalWithTime(hour: number, day?: Date, practitionerId?: string) {
    const date = new Date(day || this.currentDate());
    date.setHours(hour, 0, 0, 0);
    this.openAddModal(date, practitionerId);
  }

  // ── Drag-to-reschedule ──────────────────────────────────────────────
  // Native HTML5 drag & drop — no library needed for a single-axis (time
  // slot) drop target. dragstart stashes the appointment id in both the
  // dataTransfer payload and a signal (for the CSS "lifted" style); drop
  // reads the target day/hour from the slot the pointer released over and
  // asks the server to move it, running through the exact same conflict
  // check as a manual edit so a drag can't silently create a double-booking.

  onDragStart(event: DragEvent, appointment: Appointment): void {
    this.draggingId.set(appointment.id);
    event.dataTransfer?.setData('text/plain', appointment.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  }

  async onDrop(event: DragEvent, day: Date, hour: number, practitionerId?: string): Promise<void> {
    event.preventDefault();
    const row = event.currentTarget as HTMLElement | null;
    // To the quarter of an hour under the pointer.
    const quarter = row?.offsetHeight ? Math.min(3, Math.max(0, Math.floor((event.offsetY / row.offsetHeight) * 4))) : 0;
    const id = event.dataTransfer?.getData('text/plain') || this.draggingId();
    this.draggingId.set(null);
    if (!id) return;

    const appointment = this.scheduleService.appointments().find(a => a.id === id);
    if (!appointment) return;

    const original = clinicDate(appointment.dateTime);
    const newDate = new Date(day);
    newDate.setHours(hour, quarter * 15, 0, 0);
    const moved = practitionerId && practitionerId !== appointment.practitionerId ? { practitionerId } : {};
    if (newDate.getTime() === original.getTime() && !('practitionerId' in moved)) return;

    const dateTime = clinicIso(newDate);
    const conflict = this.findConflict(appointment.patientId, dateTime, appointment.id);
    if (conflict) {
      const proceed = await this.confirmDialog.confirm(
        this.translate.instant('SCHEDULE.UI.CONFLICT_RESCHEDULE', { patient: this.getPatientName(appointment.patientId), time: this.formatTime(conflict.dateTime) }),
        { confirmLabel: this.translate.instant('SCHEDULE.UI.RESCHEDULE_ANYWAY') }
      );
      if (!proceed) return;
    }

    this.scheduleService.updateAppointment(appointment.id, { dateTime, ...moved }).subscribe({
      next: () => this.toast.success(this.translate.instant('SCHEDULE.UI.RESCHEDULED')),
      error: (err) => {
        console.error('Error rescheduling appointment', err);
        this.errors.report(err, 'SCHEDULE.UI.MOVE_FAILED');
      }
    });
  }

  /**
   * Client-side double-booking check for the same PATIENT (audit VIII.6 —
   * advisory, not a hard guarantee under concurrent edits: two tabs can
   * still race past this). Chair-level conflicts are a separate axis and
   * ARE enforced with a hard guarantee — a Postgres exclusion constraint
   * (V21__scheduling_resources.sql) rejects an overlapping chair booking
   * server-side even if this client-side check is bypassed or stale.
   * Flags any other non-cancelled appointment for the same patient within
   * 30 minutes of the target time.
   */
  private findConflict(patientId: string, dateTime: string, excludeId?: string): Appointment | null {
    const THIRTY_MIN = 30 * 60 * 1000;
    return this.scheduleService.appointments().find(a => {
      if (a.id === excludeId || a.patientId !== patientId || a.status === 'CANCELLED') return false;
      return Math.abs(new Date(a.dateTime).getTime() - Date.parse(dateTime)) < THIRTY_MIN;
    }) || null;
  }

  openEditModal(appointment: Appointment) {
    this.summary.set(null);
    this.saveError.set('');
    this.appointmentForm.markAsUntouched();
    this.editingAppointment.set(appointment);
    this.pickedPatient.set({ id: appointment.patientId, name: this.getPatientName(appointment.patientId), phone: appointment.patientPhone || undefined });
    this.appointmentForm.patchValue({
      patientId: appointment.patientId,
      dateTime: toClinicInput(clinicDate(appointment.dateTime)),
      chairId: appointment.chairId || '',
      practitionerId: appointment.practitionerId || '',
      appointmentTypeId: appointment.appointmentTypeId || '',
      durationMinutes: appointment.durationMinutes ?? 30,
      type: appointment.type,
      status: appointment.status,
      notes: appointment.notes,
      applianceStep: appointment.applianceStep
    });
    this.showModal.set(true);
  }

  closeModal() {
    this.showModal.set(false);
    this.editingAppointment.set(null);
  }

  async saveAppointment() {
    this.saveError.set('');
    if (this.appointmentForm.invalid) {
      // The button always answers: it marks what is missing and goes to the first of them.
      this.appointmentForm.markAllAsTouched();
      setTimeout(() => this.page.querySelector<HTMLElement>('#appointment-form .has-error input, #appointment-form [aria-invalid="true"]')?.focus());
      return;
    }

    // The <input type="datetime-local"> value ("2026-08-25T01:34", no
    // timezone/seconds) isn't a valid OffsetDateTime on the wire — Jackson
    // rejects it with a 500 (it was previously only converted correctly on
    // the drag-to-reschedule path below, never on this direct-save path).
    const data = {
      ...this.appointmentForm.value,
      dateTime: fromClinicInput(this.appointmentForm.value.dateTime),
      chairId: this.appointmentForm.value.chairId || null,
      practitionerId: this.appointmentForm.value.practitionerId || null,
      appointmentTypeId: this.appointmentForm.value.appointmentTypeId || null
    };
    const editing = this.editingAppointment();

    const conflict = this.findConflict(data.patientId, data.dateTime, editing?.id);
    if (conflict) {
      const proceed = await this.confirmDialog.confirm(
        this.translate.instant('SCHEDULE.UI.CONFLICT_SCHEDULE', { patient: this.getPatientName(data.patientId), time: this.formatTime(conflict.dateTime) }),
        { confirmLabel: this.translate.instant('SCHEDULE.UI.SCHEDULE_ANYWAY') }
      );
      if (!proceed) return;
    }

    const obs = editing
      ? this.scheduleService.updateAppointment(editing.id, data)
      : this.scheduleService.addAppointment(data);

    this.acting.set(true);
    obs.pipe(finalize(() => this.acting.set(false))).subscribe({
      next: () => {
        this.toast.success(this.translate.instant(editing ? 'SCHEDULE.UI.UPDATED' : 'SCHEDULE.UI.SCHEDULED'));
        this.closeModal();
      },
      error: async (err) => {
        console.error('Error saving appointment', err);
        // A blocked slot (a doctor's leave, a closure) is a warning, not a wall: the person may know better.
        if (err.status === 409 && serverDetail(err).startsWith('This slot is blocked') && !data.ignoreBlocks) {
          if (await this.confirmDialog.confirm(this.errors.message(err), { confirmLabel: this.translate.instant('SCHEDULE.SCHEDULE_ANYWAY') })) {
            const retry = editing
              ? this.scheduleService.updateAppointment(editing.id, { ...data, ignoreBlocks: true })
              : this.scheduleService.addAppointment({ ...data, ignoreBlocks: true });
            retry.subscribe({
              next: () => { this.toast.success(this.translate.instant(editing ? 'SCHEDULE.UI.UPDATED' : 'SCHEDULE.UI.SCHEDULED')); this.closeModal(); },
              error: (e) => this.saveError.set(this.errors.message(e, 'SCHEDULE.UI.SAVE_FAILED'))
            });
          }
          return;
        }
        // Said in the form, beside the time, where it can be put right (UX audit H6).
        this.saveError.set(this.errors.message(err, 'SCHEDULE.UI.SAVE_FAILED'));
        setTimeout(() => this.page.querySelector('#schedule-save-error')?.scrollIntoView({ block: 'nearest' }));
      }
    });
  }

  async deleteAppointment() {
    const app = this.editingAppointment();
    if (!app) return;

    const confirmed = await this.confirmDialog.confirm(
      this.translate.instant('COMMON.DELETE_CONFIRM'),
      { danger: true, confirmLabel: this.translate.instant('COMMON.DELETE') }
    );
    if (confirmed) {
      this.scheduleService.deleteAppointment(app.id).subscribe({
        next: () => {
          this.toast.success(this.translate.instant('SCHEDULE.UI.DELETED'));
          this.closeModal();
        },
        error: (err) => {
          console.error('Error deleting appointment', err);
          this.toast.error(this.translate.instant('SCHEDULE.UI.DELETE_FAILED'));
        }
      });
    }
  }
}
