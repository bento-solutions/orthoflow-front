import { PageHeaderComponent } from '../../shared/ui/page-header.component';
import { IconComponent } from '../../shared/ui/icon.component';
import { formatDate } from '../../core/utils/format';
import { Component, ElementRef, afterRenderEffect, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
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
import { map } from 'rxjs/operators';
import { ModalComponent } from '../../shared/ui/modal.component';
import { AppDatePipe } from '../../shared/pipes/app-date.pipe';
import { PatientPickerComponent, PickedPatient } from '../../shared/ui/patient-picker.component';
import { clinicDate, clinicIso, clinicNow, fromClinicInput, toClinicInput } from '../../core/utils/clinic-clock';
import { LoaderComponent } from '../../shared/ui/loader.component';
import { GoogleCalendarService } from '../../core/services/google-calendar.service';
import { loadable } from '../../core/utils/loadable';
import { ClinicEvent, FrontDeskApi } from '../front-desk/front-desk-api.service';
import { BlockedTime, blockedOn } from './blocked-times';

type CalendarView = 'day' | 'week' | 'month' | 'year';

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
            <button type="button" [class.active]="view() === 'day'" [attr.aria-pressed]="view() === 'day'" (click)="view.set('day')">{{ 'SCHEDULE.DAY' | translate }}</button>
            <button type="button" [class.active]="view() === 'week'" [attr.aria-pressed]="view() === 'week'" (click)="view.set('week')">{{ 'SCHEDULE.WEEK' | translate }}</button>
            <button type="button" [class.active]="view() === 'month'" [attr.aria-pressed]="view() === 'month'" (click)="view.set('month')">{{ 'SCHEDULE.MONTH' | translate }}</button>
            <button type="button" [class.active]="view() === 'year'" [attr.aria-pressed]="view() === 'year'" (click)="view.set('year')">{{ 'SCHEDULE.YEAR' | translate }}</button>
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
        @switch (scheduleService.loaded() ? view() : 'loading') {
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
                      @for (event of day.events; track event.id) {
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
                          (click)="openEditModal(event); $event.stopPropagation()"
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
                    </div>
                  </div>
                  }
                }
              </div>
            </div>
          }
          @case ('week') {
            <div #week class="week-view">
              <div class="week-header-row">
                <div class="time-gutter"></div>
                @for (day of weekDays(); track day.date.toISOString()) {
                  <div class="week-day-header" [class.today]="day.isToday">
                    <span class="week-day-name">{{ 'SCHEDULE.WEEKDAYS.' + weekdays[day.date.getDay()] | translate }}</span>
                    <span class="week-day-number">{{ day.date.getDate() }}</span>
                  </div>
                }
              </div>
              <div class="week-body">
                <div class="time-column">
                  @for (hour of hours(); track hour) {
                    <div class="time-slot">{{ hour }}:00</div>
                  }
                </div>
                @for (day of weekDays(); track day.date.toISOString()) {
                  <div class="week-day-column" [class.today]="day.isToday">
                    @for (hour of hours(); track hour) {
                      <!-- A shortcut for the mouse: the new-appointment button does the same, day and hour included. -->
                      <div
                        class="hour-row"
                        aria-hidden="true"
                        (click)="openAddModalWithTime(hour, day.date)"
                        (dragover)="onDragOver($event)"
                        (drop)="onDrop($event, day.date, hour)"
                      ></div>
                    }
                    @for (block of blockedOf(day.date); track block.key) {
                      <div class="blocked-time" [class.whole-clinic]="!block.event.practitionerId" [attr.title]="blockTitle(block.event)"
                        [style.top.%]="shareOfDay(block.from)" [style.height.%]="shareOfDay(block.to - block.from)"
                        [style.inset-inline-start.%]="lanes().get(block.key)?.start ?? 0" [style.width.%]="lanes().get(block.key)?.width ?? 100">
                        <span>{{ blockTitle(block.event) }}</span>
                      </div>
                    }
                    @for (event of day.events; track event.id) {
                      <div
                        class="day-event-card"
                        [style.top.%]="eventTop(event)"
                        [style.height.%]="eventHeight(event)"
                        [style.inset-inline-start.%]="lanes().get(event.id)?.start ?? 0"
                        [style.inset-inline-end]="'auto'"
                        [style.width.%]="lanes().get(event.id)?.width ?? 100"
                        [style.box-shadow]="barShadow(event)"
                        [attr.title]="eventTitle(event)"
                        [class]="event.type.toLowerCase()"
                        [attr.data-status]="event.status"
                        [attr.data-tint]="tintOf(event)"
                          [class.status-late]="event.status === 'LATE' || event.replyStatus === 'CONFIRMED_LATE'"
                        [class.status-cancelled]="event.status === 'CANCELLED' || event.replyStatus === 'CANNOT_COME'"
                        [class.dragging]="draggingId() === event.id"
                        draggable="true"
                        tabindex="0"
                        role="button"
                        (dragstart)="onDragStart($event, event)"
                        (dragend)="draggingId.set(null)"
                        (click)="openEditModal(event); $event.stopPropagation()"
                        (keydown.enter)="openEditModal(event); $event.stopPropagation()"
                        (keydown.space)="$event.preventDefault(); openEditModal(event); $event.stopPropagation()"
                      >
                        <div class="card-time">{{ formatTime(event.dateTime) }}</div>
                        <span class="patient">{{ getPatientName(event.patientId) }}</span>
                        @if (event.status === 'LATE' || event.replyStatus === 'CONFIRMED_LATE') {
                          <span class="status-flag status-flag-late">{{ 'SCHEDULE.STATUS.LATE' | translate }}</span>
                        } @else if (event.status === 'CANCELLED' || event.replyStatus === 'CANNOT_COME') {
                          <span class="status-flag status-flag-cancelled">{{ 'SCHEDULE.STATUS.CANCELLED' | translate }}</span>
                        }
                        @if (event.chairName) {
                          <span class="chair-tag">{{ event.chairName }}</span>
                        }
                      </div>
                    }
                  </div>
                }
              </div>
            </div>
          }
          @case ('day') {
            <div class="day-view">
              <div class="time-column">
                @for (hour of hours(); track hour) {
                  <div class="time-slot">{{ hour }}:00</div>
                }
              </div>
              <div
                class="events-column"
                (dragover)="onDragOver($event)"
                (drop)="onDrop($event, currentDate(), null)"
              >
                @for (hour of hours(); track hour) {
                  <div class="hour-row" aria-hidden="true" (click)="openAddModalWithTime(hour)"></div>
                }
                @for (block of blockedOf(currentDate()); track block.key) {
                  <div class="blocked-time" [class.whole-clinic]="!block.event.practitionerId" [attr.title]="blockTitle(block.event)"
                    [style.top.%]="shareOfDay(block.from)" [style.height.%]="shareOfDay(block.to - block.from)"
                    [style.inset-inline-start.%]="lanes().get(block.key)?.start ?? 0" [style.width.%]="lanes().get(block.key)?.width ?? 100">
                    <span>{{ blockTitle(block.event) }}</span>
                  </div>
                }
                @for (event of dayEvents(); track event.id) {
                  <div
                    class="day-event-card"
                    [style.top.%]="eventTop(event)"
                    [style.height.%]="eventHeight(event)"
                    [style.inset-inline-start.%]="lanes().get(event.id)?.start ?? 0"
                    [style.inset-inline-end]="'auto'"
                    [style.width.%]="lanes().get(event.id)?.width ?? 100"
                    [style.box-shadow]="barShadow(event)"
                    [attr.title]="eventTitle(event)"
                    [class]="event.type.toLowerCase()"
                    [attr.data-status]="event.status"
                        [attr.data-tint]="tintOf(event)"
                          [class.status-late]="event.status === 'LATE' || event.replyStatus === 'CONFIRMED_LATE'"
                    [class.status-cancelled]="event.status === 'CANCELLED' || event.replyStatus === 'CANNOT_COME'"
                    [class.dragging]="draggingId() === event.id"
                    draggable="true"
                    tabindex="0"
                    role="button"
                    (dragstart)="onDragStart($event, event)"
                    (dragend)="draggingId.set(null)"
                    (click)="openEditModal(event)"
                    (keydown.enter)="openEditModal(event)"
                    (keydown.space)="$event.preventDefault(); openEditModal(event)"
                  >
                    <div class="card-time">{{ formatTime(event.dateTime) }}</div>
                    <div class="card-content">
                      <span class="patient">{{ getPatientName(event.patientId) }}</span>
                      <span class="type">{{ event.appointmentTypeId ? config.labelOf(event) : ('SCHEDULE.TYPES.' + event.type.toUpperCase() | translate) }}</span>
                      @if (event.status === 'LATE' || event.replyStatus === 'CONFIRMED_LATE') {
                        <span class="status-flag status-flag-late">{{ 'SCHEDULE.STATUS.LATE' | translate }}</span>
                      } @else if (event.status === 'CANCELLED' || event.replyStatus === 'CANNOT_COME') {
                        <span class="status-flag status-flag-cancelled">{{ 'SCHEDULE.STATUS.CANCELLED' | translate }}</span>
                      }
                      @if (event.chairName) {
                        <span class="chair-tag">{{ event.chairName }}</span>
                      }
                      @if (event.notes) {
                        <p class="notes">{{ event.notes }}</p>
                      }
                    </div>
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

      <!-- Appointment Modal -->
      @if (showModal()) {
        <app-modal [open]="true" [title]="(editingAppointment() ? 'SCHEDULE.FORM.TITLE_EDIT' : 'SCHEDULE.FORM.TITLE_ADD') | translate" (closed)="closeModal()">
          <form id="appointment-form" [formGroup]="appointmentForm" (ngSubmit)="saveAppointment()">
            <div class="form-group">
              <!-- Searched on the server as you type: a list of every patient stopped at the first 200 (audit P1). -->
              <span class="form-label" id="schedule-patient-label">{{ 'SCHEDULE.FORM.PATIENT' | translate }}</span>
              <app-patient-picker [value]="pickedPatient()" (valueChange)="pickPatient($event)"
                [label]="'SCHEDULE.FORM.PATIENT' | translate" />
            </div>

            <div class="form-row stacks">
              <div class="form-group">
                <label for="schedule-dateTime">{{ 'SCHEDULE.FORM.DATE_TIME' | translate }}</label>
                <input id="schedule-dateTime" type="datetime-local" formControlName="dateTime">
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
                <input id="schedule-durationMinutes" type="number" min="5" step="5" formControlName="durationMinutes">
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
            @if (editingAppointment()) {
              <button type="button" class="btn btn-danger" (click)="deleteAppointment()">
                <app-icon class="mi" name="delete" size="1em" />
                {{ 'COMMON.DELETE' | translate }}
              </button>
            }
            <button type="button" class="btn btn-secondary ms-auto" (click)="closeModal()">{{ 'COMMON.CANCEL' | translate }}</button>
            <button type="submit" form="appointment-form" class="btn btn-primary" [disabled]="appointmentForm.invalid">{{ 'COMMON.SAVE' | translate }}</button>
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
      height: calc(100dvh - 15.5rem);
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
      background: rgb(var(--ink-50));
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      padding: 0.5rem 0.75rem;
      font-size: var(--text-base);
      color: var(--text);
      max-width: 12rem;
    }

    .search-box {
      position: relative;
      background: rgb(var(--ink-50));
      border: 1px solid var(--border);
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
    .calendar-day.other-month .event-pill { opacity: 0.75; }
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

    /* A visit is drawn by its state, as on the dashboard's timeline: booked is white, unconfirmed has an
       ember outline, in the waiting room is periwinkle, in the chair is ink, finished is muted, a no-show
       or a cancellation is hatched. The appointment type keeps its own colour as the chip's leading edge. */
    .event-pill, .day-event-card { background: var(--surface-raised); color: var(--text); box-shadow: inset 0 0 0 1px rgb(var(--ink-900) / 0.1); }
    .event-pill[data-status='SCHEDULED'], .day-event-card[data-status='SCHEDULED'] { box-shadow: inset 0 0 0 1.5px rgb(var(--ember)); }
    .event-pill[data-status='ARRIVED'], .day-event-card[data-status='ARRIVED'] { background: rgb(var(--periwinkle)); color: rgb(21 22 23); box-shadow: none; }
    .event-pill[data-status='IN_CHAIR'], .day-event-card[data-status='IN_CHAIR'] { background: var(--surface-inverse); color: var(--text-inverse); box-shadow: none; }
    .event-pill[data-status='COMPLETED'], .day-event-card[data-status='COMPLETED'] { background: rgb(var(--ink-900) / 0.05); color: rgb(var(--ink-900) / 0.45); box-shadow: none; }
    .event-pill[data-status='NO_SHOW'], .day-event-card[data-status='NO_SHOW'] { background-color: rgb(var(--ink-900) / 0.05); background-image: var(--hatch); color: rgb(var(--ink-900) / 0.45); box-shadow: none; }

    /* Colour by practitioner or by type: the fill is one of five theme tints, and the state is carried by
       shape instead: ember outline for unconfirmed, a bar at the start for the waiting room (ember) and the
       chair (ink), faded for finished, hatched for a no-show. */
    [data-tint='0'] { --tint: rgb(var(--periwinkle) / 0.6); }
    [data-tint='1'] { --tint: rgb(var(--butter) / 0.6); }
    [data-tint='2'] { --tint: rgb(var(--steel) / 0.45); }
    [data-tint='3'] { --tint: rgb(var(--ember) / 0.22); }
    [data-tint='4'] { --tint: rgb(var(--ink-900) / 0.1); }
    .event-pill[data-tint], .day-event-card[data-tint] { background-color: var(--tint); color: var(--text); box-shadow: none; border-inline-start: 4px solid transparent; }
    .event-pill[data-tint][data-status='SCHEDULED'], .day-event-card[data-tint][data-status='SCHEDULED'] { box-shadow: inset 0 0 0 1.5px rgb(var(--ember)); }
    .event-pill[data-tint][data-status='ARRIVED'], .day-event-card[data-tint][data-status='ARRIVED'] { border-inline-start-color: rgb(var(--ember)); font-weight: 600; }
    .event-pill[data-tint][data-status='IN_CHAIR'], .day-event-card[data-tint][data-status='IN_CHAIR'] { border-inline-start-color: var(--surface-inverse); font-weight: 600; }
    .event-pill[data-tint][data-status='COMPLETED'], .day-event-card[data-tint][data-status='COMPLETED'] { opacity: 0.45; }
    .event-pill[data-tint][data-status='NO_SHOW'], .day-event-card[data-tint][data-status='NO_SHOW'] { background-image: var(--hatch); color: rgb(var(--ink-900) / 0.45); }

    .legend { display: flex; flex-wrap: wrap; gap: 0.25rem 0.875rem; margin: 0; padding: 0.375rem 1.25rem; list-style: none; border-bottom: 1px solid var(--border); font-size: var(--text-xs); color: rgb(var(--ink-500)); }
    .legend li { display: flex; align-items: center; gap: 0.375rem; white-space: nowrap; }
    .swatch { width: 0.875rem; height: 0.875rem; border-radius: var(--radius-xs); background: var(--tint, var(--surface-raised)); box-shadow: inset 0 0 0 1px rgb(var(--ink-900) / 0.1); border-inline-start: 0 solid transparent; box-sizing: border-box; }
    .swatch[data-status='SCHEDULED'] { box-shadow: inset 0 0 0 1.5px rgb(var(--ember)); }
    .swatch[data-status='COMPLETED'] { background: rgb(var(--ink-900) / 0.08); box-shadow: none; }
    .swatch[data-status='NO_SHOW'] { background-color: rgb(var(--ink-900) / 0.05); background-image: var(--hatch); box-shadow: none; }
    .legend .swatch[data-status='ARRIVED'] { background: rgb(var(--periwinkle)); box-shadow: none; }
    .legend .swatch[data-status='IN_CHAIR'] { background: var(--surface-inverse); box-shadow: none; }
    .legend.by-tint .swatch[data-status='ARRIVED'] { background: var(--surface-raised); box-shadow: inset 0 0 0 1px rgb(var(--ink-900) / 0.1); border-inline-start: 4px solid rgb(var(--ember)); }
    .legend.by-tint .swatch[data-status='IN_CHAIR'] { background: var(--surface-raised); box-shadow: inset 0 0 0 1px rgb(var(--ink-900) / 0.1); border-inline-start: 4px solid var(--surface-inverse); }

    .status-late { box-shadow: inset 0 0 0 1.5px rgb(var(--ember)) !important; background: var(--surface-raised) !important; color: var(--text) !important; }
    .status-cancelled { background-color: rgb(var(--ink-900) / 0.05) !important; background-image: var(--hatch) !important; color: rgb(var(--ink-900) / 0.45) !important; box-shadow: none !important; text-decoration: line-through; }
    .status-flag { display: inline-block; font-size: var(--text-3xs); font-weight: 500; padding: 1px 6px; border-radius: var(--radius-full); margin-inline-start: 4px; text-decoration: none; }
    .status-flag-late { background: rgb(var(--ember) / 0.1); color: rgb(var(--ember)); }
    .status-flag-cancelled { background: rgb(var(--critical-600)); color: rgb(var(--on-inverse)); }

    /* Day View */
    .day-view {
      display: flex;
      height: 100%;
    }

    .time-column {
      display: flex;
      flex-direction: column;
      width: 80px;
      border-inline-end: 1px solid var(--border);
      background: rgb(var(--ink-50));
    }

    .time-slot {
      flex: 1 1 0;
      min-height: 1.5rem;
      padding: 0.125rem 0.5rem;
      font-size: var(--text-xs);
      color: rgb(var(--ink-500));
      text-align: end;
    }

    .events-column {
      flex: 1;
      display: flex;
      flex-direction: column;
      position: relative;
      background: var(--surface);
    }

    .hour-row {
      flex: 1 1 0;
      min-height: 1.5rem;
      border-bottom: 1px solid rgb(var(--ink-100));
      cursor: cell;
    }
    .hour-row:hover { background: rgb(var(--ink-50)); }

    .day-event-card {
      position: absolute;
      box-sizing: border-box;
      background-clip: padding-box;
      border: 1px solid transparent;
      border-inline-start: 4px solid var(--action);
      border-radius: var(--radius-chip);
      padding: 0.5rem 1rem;
      display: flex;
      gap: 1rem;
      min-height: 1.5rem;
      overflow: hidden;
      z-index: 1;
      cursor: pointer;
      transition: transform 0.2s;
    }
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

    .day-event-card.emergency { border-inline-start-color: rgb(var(--critical-500)); }
    .day-event-card.dragging { opacity: 0.4; }

    .card-time { font-weight: 700; color: rgb(var(--petrol-800)); font-size: var(--text-base); }
    .card-content .patient { display: block; font-weight: 700; color: rgb(var(--ink-900)); }
    .card-content .type { font-size: var(--text-xs); color: rgb(var(--ink-500)); }
    .card-content .notes { font-size: var(--text-xs); color: rgb(var(--ink-500)); margin: 0.25rem 0 0 0; }
    .chair-tag {
      display: inline-block;
      font-size: var(--text-xs);
      font-weight: 600;
      padding: 0.05rem 0.4rem;
      border-radius: var(--radius-full);
      background: rgb(var(--petrol-100));
      color: rgb(var(--petrol-800));
      margin-inline-start: 0.35rem;
    }

    /* Week View */
    .week-view {
      display: flex;
      flex-direction: column;
      height: 100%;
      overflow: auto;
    }
    .week-header-row {
      display: grid;
      grid-template-columns: 80px repeat(7, 1fr);
      border-bottom: 1px solid var(--border);
      background: rgb(var(--ink-50));
      position: sticky;
      top: 0;
      z-index: 2;
    }
    .time-gutter { border-inline-end: 1px solid var(--border); }
    .week-day-header {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 0.6rem 0;
      border-inline-end: 1px solid rgb(var(--ink-100));
    }
    .week-day-header.today { background: rgb(var(--white) / 0.6); }
    .week-day-name { font-size: var(--text-2xs); font-weight: 400; color: rgb(var(--ink-500)); }
    .week-day-number { font-size: var(--text-lg); font-weight: 500; color: rgb(var(--ink-900)); }
    .week-day-header.today .week-day-number { color: rgb(var(--petrol-800)); }
    .week-body {
      display: grid;
      grid-template-columns: 80px repeat(7, 1fr);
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
    .week-day-column .day-event-card {
      padding: 0.15rem 0.4rem;
      flex-flow: row wrap;
      align-content: flex-start;
      column-gap: 0.3rem;
      row-gap: 0;
      font-size: var(--text-xs);
    }
    .week-day-column .card-time { font-size: var(--text-xs); }
    .week-day-column .patient { font-weight: 700; color: rgb(var(--ink-900)); font-size: var(--text-xs); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

    /* Appointment form */
    .form-group { margin-bottom: 1.5rem; }
    .form-group label, .form-group .form-label { display: block; margin-bottom: 0.5rem; font-weight: 600; font-size: var(--text-base); color: rgb(var(--ink-500)); }
    .form-group input, .form-group select, .form-group textarea {
      width: 100%;
      padding: 0.75rem;
      border: 1px solid var(--border);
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
      color: rgb(var(--ink-500));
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
      color: rgb(var(--ink-500));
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
    .small .day-view { height: auto; }
    .small .hour-row, .small .time-slot { flex: none; height: 4.5rem; }
    /* The shortest visit drawn is half an hour: 44 px of it for a finger. */
    @media (pointer: coarse) { .small .hour-row, .small .time-slot { height: 5.5rem; } }
    .small .time-column { width: 3rem; flex: none; }
    .small .time-slot { padding-inline: 0.25rem; }
    /* Three doctors side by side leave a visit a third of a phone: the hour over the name, one line each. */
    .small .day-event-card { flex-flow: column nowrap; gap: 0; padding: 0.125rem 0.375rem; line-height: 1.25; }
    .small .card-time { font-size: var(--text-xs); }
    .small .card-content { min-width: 0; }
    .small .day-event-card .patient { font-size: var(--text-sm); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    /* A week needs room for seven days: it slides sideways, under hours that stay. */
    .small .week-header-row, .small .week-body { grid-template-columns: 3rem repeat(7, 6.5rem); width: max-content; }
    .small .week-body { flex: none; }
    .small .week-body .time-column, .small .time-gutter { position: sticky; inset-inline-start: 0; z-index: 2; background: var(--surface); }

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

  view = signal<CalendarView>(this.small() ? 'day' : 'month');
  currentDate = signal(clinicNow());
  showModal = signal(false);
  editingAppointment = signal<Appointment | null>(null);
  draggingId = signal<string | null>(null);
  patientFilterTerm = signal('');

  appointmentForm: FormGroup;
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
      if (!this.small() || !week || today < 0) return;
      const column = week.querySelectorAll<HTMLElement>('.week-day-header')[today];
      week.scrollLeft = (getComputedStyle(week).direction === 'rtl' ? -1 : 1) * today * column.offsetWidth;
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
    const all = this.scheduleService.appointments().filter(app => !doctor || app.practitionerId === doctor);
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

  formattedCurrentDate = computed(() => {
    const date = this.currentDate();
    const v = this.view();
    const locale = this.translate.currentLang || 'en';

    if (v === 'day') return date.toLocaleDateString(locale, { month: 'long', day: 'numeric', year: 'numeric' });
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
    return [event.practitionerName, event.type].filter(Boolean).join(' · ');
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
   * Visits that overlap on a day sit side by side instead of on top of each other: each gets a lane,
   * and a group of overlapping visits shares the day's width. A practitioner's own events take a lane
   * too; one that closes the whole clinic lies behind, over the full width.
   */
  lanes = computed(() => {
    const out = new Map<string, { start: number; width: number }>();
    const byDay = new Map<string, { id: string; start: number; end: number }[]>();
    const add = (day: string, id: string, start: number, end: number) => byDay.set(day, [...(byDay.get(day) ?? []), { id, start, end }]);
    for (const a of this.filteredAppointments()) {
      const start = this.getEventTop(a);
      add(clinicDate(a.dateTime).toDateString(), String(a.id), start, start + Math.max(30, a.durationMinutes || 30));
    }
    for (const [day, blocks] of this.blockedByDay()) {
      for (const b of blocks) if (b.event.practitionerId) add(day, b.key, b.from, b.to);
    }
    for (const events of byDay.values()) {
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

  /** How much of the working day a visit takes; never drawn shorter than half an hour. */
  eventHeight(event: Appointment): number {
    return (Math.max(30, event.durationMinutes || 30) / Math.max(60, this.hours().length * 60)) * 100;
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

  openAddModal(date?: Date) {
    this.editingAppointment.set(null);
    this.pickedPatient.set(null);
    this.appointmentForm.reset({
      patientId: '',
      dateTime: toClinicInput(date || clinicNow()),
      chairId: '',
      practitionerId: this.practitionerFilter() || this.permissions.practitionerId() || '',
      appointmentTypeId: '',
      durationMinutes: 30,
      type: 'Checkup',
      status: 'SCHEDULED',
      notes: '',
      applianceStep: null
    });
    this.showModal.set(true);
  }

  openAddModalWithTime(hour: number, day?: Date) {
    const date = new Date(day || this.currentDate());
    date.setHours(hour, 0, 0, 0);
    this.openAddModal(date);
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

  async onDrop(event: DragEvent, day: Date, hour: number | null): Promise<void> {
    event.preventDefault();
    const id = event.dataTransfer?.getData('text/plain') || this.draggingId();
    this.draggingId.set(null);
    if (!id) return;

    const appointment = this.scheduleService.appointments().find(a => a.id === id);
    if (!appointment) return;

    const original = clinicDate(appointment.dateTime);
    const newDate = new Date(day);
    if (hour !== null) {
      newDate.setHours(hour, 0, 0, 0);
    } else {
      newDate.setHours(original.getHours(), original.getMinutes(), 0, 0);
    }
    if (newDate.getTime() === original.getTime()) return;

    const dateTime = clinicIso(newDate);
    const conflict = this.findConflict(appointment.patientId, dateTime, appointment.id);
    if (conflict) {
      const proceed = await this.confirmDialog.confirm(
        this.translate.instant('SCHEDULE.UI.CONFLICT_RESCHEDULE', { patient: this.getPatientName(appointment.patientId), time: this.formatTime(conflict.dateTime) }),
        { confirmLabel: this.translate.instant('SCHEDULE.UI.RESCHEDULE_ANYWAY') }
      );
      if (!proceed) return;
    }

    this.scheduleService.updateAppointment(appointment.id, { dateTime }).subscribe({
      next: () => this.toast.success(this.translate.instant('SCHEDULE.UI.RESCHEDULED')),
      error: (err) => {
        console.error('Error rescheduling appointment', err);
        this.toast.error(err.error?.detail || err.error?.message || 'Could not reschedule the appointment.');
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
    if (this.appointmentForm.invalid) return;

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

    obs.subscribe({
      next: () => {
        this.toast.success(this.translate.instant(editing ? 'SCHEDULE.UI.UPDATED' : 'SCHEDULE.UI.SCHEDULED'));
        this.closeModal();
      },
      error: async (err) => {
        console.error('Error saving appointment', err);
        const detail: string = err.error?.detail || err.error?.message || '';
        // A blocked slot (a doctor's leave, a closure) is a warning, not a wall: the person may know better.
        if (err.status === 409 && detail.startsWith('This slot is blocked') && !data.ignoreBlocks) {
          if (await this.confirmDialog.confirm(detail, { confirmLabel: this.translate.instant('SCHEDULE.SCHEDULE_ANYWAY') })) {
            const retry = editing
              ? this.scheduleService.updateAppointment(editing.id, { ...data, ignoreBlocks: true })
              : this.scheduleService.addAppointment({ ...data, ignoreBlocks: true });
            retry.subscribe({
              next: () => { this.toast.success(this.translate.instant(editing ? 'SCHEDULE.UI.UPDATED' : 'SCHEDULE.UI.SCHEDULED')); this.closeModal(); },
              error: (e) => this.toast.error(e.error?.detail || 'Could not save the appointment. Please try again.')
            });
          }
          return;
        }
        this.toast.error(detail || 'Could not save the appointment. Please try again.');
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
