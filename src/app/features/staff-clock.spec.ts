import { HttpBackend, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HeaderComponent } from '../layout/header/header.component';
import { AuthService } from '../core/services/auth.service';
import { ConfirmDialogService } from '../core/services/confirm-dialog.service';
import { LiveEventsService } from '../core/services/live-events.service';
import { PhoneScreenService } from '../core/services/phone-screen.service';
import { PermissionService } from '../core/services/permission.service';
import { ScheduleService } from '../core/services/schedule.service';
import { setClinicClock } from '../core/utils/clinic-clock';
import { AbsencesComponent } from './front-desk/absences.component';
import { FrontDeskComponent } from './front-desk/front-desk.component';
import { WaitingListComponent } from './front-desk/waiting-list.component';
import { DashboardComponent } from './dashboard/dashboard.component';
import { BookingRequestsComponent } from './intake/booking-requests.component';
import { ScheduleComponent } from './schedule/schedule.component';
import { SterilizationCyclesComponent } from './sterilization/sterilization-cycles.component';

/**
 * What the staff screens really send, with the clinic on a clock no computer running these tests is
 * likely to share (5 h 45 ahead of UTC): 10:00 at the clinic is 04:15 UTC, whatever this computer thinks.
 */
const ME = {
  id: 'u1', email: 'aicha@example.com', role: 'ADMIN', practiceId: 'c1', practitionerId: null,
  permissions: ['AGENDA_VIEW', 'WAITING_ROOM_MANAGE', 'BOOKING_REVIEW', 'STERILIZATION_MANAGE'],
  clinicClock: { timeZone: 'Asia/Kathmandu', offsets: [{ from: null, minutes: 345 }] },
};
const TEN = '2027-01-12T04:15:00.000Z';
const VISIT = { id: 'a1', patientId: 'p1', patientName: 'Nadia Zniber', practitionerId: 'd1', dateTime: '2027-01-12T04:15:00Z', durationMinutes: 30, type: 'Checkup', status: 'SCHEDULED' };

describe('staff screens keep the clinic\'s time', () => {
  let sent: HttpRequest<unknown>[];
  let answers: Record<string, unknown>;
  const last = (method: string, path: string) => sent.filter(r => r.method === method && r.url.endsWith(path)).at(-1)!;
  const body = (method: string, path: string) => last(method, path).body as Record<string, unknown>;
  const settle = async () => { for (let i = 0; i < 4; i++) { TestBed.tick(); await new Promise(r => setTimeout(r)); } };

  /** The screen's own class with the real services behind it; only the network is played. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const open = async (type: any): Promise<any> => {
    await TestBed.inject(PermissionService).ready();
    const screen = TestBed.runInInjectionContext(() => new type());
    await settle();
    return screen;
  };

  beforeEach(async () => {
    // Tuesday 12 January 2027, 09:40 at the clinic.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-01-12T03:55:00Z') });
    sent = [];
    answers = { '/me': ME, '/appointments': [VISIT], '/front-desk': { waiting: [], chairs: [] }, '/settings/practice': { workingHoursStart: 8, workingHoursEnd: 19 } };
    const backend = {
      handle: (r: HttpRequest<unknown>) => {
        sent.push(r);
        const path = Object.keys(answers).find(p => r.url.endsWith('/api/v1' + p));
        return of(new HttpResponse({ status: 200, body: r.method === 'GET' ? (path ? answers[path] : []) : { ...VISIT, ...(r.body as object) } }));
      },
    };
    TestBed.configureTestingModule({
      imports: [TranslateModule.forRoot()],
      providers: [
        provideRouter([]), provideHttpClient(), { provide: HttpBackend, useValue: backend },
        { provide: AuthService, useValue: { token: signal('jwt'), currentUser: signal(null), onSignOut: () => undefined } },
        { provide: LiveEventsService, useValue: { of: () => of(), changes$: of(), connected: signal(true) } },
        { provide: ConfirmDialogService, useValue: { confirm: async () => true } },
      ],
    });
    TestBed.inject(PermissionService);
    await settle();
  });

  afterEach(async () => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
    // A screen that was still asking who is signed in sets this clinic's clock when the answer comes: after
    // it, or the next file's tests would run on Kathmandu's time.
    await new Promise(resolve => setTimeout(resolve));
    setClinicClock(null);
  });

  describe('the agenda', () => {
    it('saves the time typed', async () => {
      const agenda = await open(ScheduleComponent);
      agenda.openAddModal();
      agenda.appointmentForm.patchValue({ patientId: 'p2', dateTime: '2027-01-12T10:00' });
      await agenda.saveAppointment();
      expect(body('POST', '/appointments')['dateTime']).toBe(TEN);
    });

    it('opens a visit at its time, and saving it untouched does not move it', async () => {
      const agenda = await open(ScheduleComponent);
      agenda.openEditModal(VISIT);
      expect(agenda.appointmentForm.value.dateTime).toBe('2027-01-12T10:00');
      await agenda.saveAppointment();
      expect(body('PUT', '/appointments/a1')['dateTime']).toBe(TEN);
    });

    it('draws a visit at its hour and drops it on the hour chosen', async () => {
      const agenda = await open(ScheduleComponent);
      expect(agenda.formatTime(VISIT.dateTime)).toBe('10:00');
      expect(agenda.getEventTop(VISIT)).toBe(120);
      // The quarter of an hour under the pointer is the one booked.
      const drop = { preventDefault: () => undefined, offsetY: 0, currentTarget: { offsetHeight: 64 }, dataTransfer: { getData: () => 'a1' } };
      await agenda.onDrop(drop, new Date(2027, 0, 13), 11);
      expect(body('PUT', '/appointments/a1')['dateTime']).toBe('2027-01-13T05:15:00.000Z');
      await agenda.onDrop({ ...drop, offsetY: 50 }, new Date(2027, 0, 14), 11, 'd2');
      expect(body('PUT', '/appointments/a1')['dateTime']).toBe('2027-01-14T06:00:00.000Z');
      expect(body('PUT', '/appointments/a1')['practitionerId']).toBe('d2');
    });

    it('opens on the week at a desk and on the day on a phone, where a day of the month opens that day', async () => {
      localStorage.removeItem('vocaldent.schedule.view');
      const desk = await open(ScheduleComponent);
      expect(desk.view()).toBe('week');
      // The view chosen is the one the next visit opens on.
      desk.setView('month');
      expect((await open(ScheduleComponent)).view()).toBe('month');
      localStorage.removeItem('vocaldent.schedule.view');
      TestBed.resetTestingModule();
      const small = signal(true);
      TestBed.configureTestingModule({
        imports: [TranslateModule.forRoot()],
        providers: [
          provideRouter([]), provideHttpClient(), { provide: HttpBackend, useValue: { handle: () => of(new HttpResponse({ status: 200, body: [] })) } },
          { provide: AuthService, useValue: { token: signal('jwt'), currentUser: signal(null), onSignOut: () => undefined } },
          { provide: LiveEventsService, useValue: { of: () => of(), changes$: of(), connected: signal(true) } },
          { provide: PhoneScreenService, useValue: { small, phone: small } },
        ],
      });
      const agenda = TestBed.runInInjectionContext(() => new ScheduleComponent()) as any;
      expect(agenda.view()).toBe('day');
      agenda.view.set('month');
      agenda.openDay(new Date(2027, 0, 20));
      expect(agenda.view()).toBe('day');
      expect(agenda.currentDate().getDate()).toBe(20);
      // A filter hidden behind the button still shows that it is on.
      expect(agenda.filtering()).toBe(false);
      agenda.practitionerFilter.set('d1');
      expect(agenda.filtering()).toBe(true);
    });

    it('lists visits by the clock, whatever order they came in, and gives each practitioner a column of the day', async () => {
      answers['/appointments'] = [
        { ...VISIT, id: 'b', dateTime: '2027-01-12T05:15:00Z' }, { ...VISIT, id: 'a', dateTime: '2027-01-12T03:15:00Z' }, { ...VISIT, id: 'c', dateTime: '2027-01-12T04:15:00Z' },
      ];
      await TestBed.inject(ScheduleService).refreshAppointments();
      const agenda = await open(ScheduleComponent);
      expect(agenda.filteredAppointments().map((a: { id: string }) => a.id)).toEqual(['a', 'c', 'b']);
      expect(agenda.columns()).toHaveLength(7);
      agenda.openDay(new Date(2027, 0, 12));
      expect(agenda.columns().flatMap((c: { events: { id: string }[] }) => c.events.map(e => e.id))).toEqual(['a', 'c', 'b']);
    });

    it('marks what is missing instead of refusing in silence', async () => {
      const agenda = await open(ScheduleComponent);
      agenda.openAddModal();
      await agenda.saveAppointment();
      expect(agenda.invalid('patientId')).toBe(true);
      expect(agenda.invalid('dateTime')).toBe(false);
      // A new visit starts on a quarter of an hour, not at "now".
      expect(Number(agenda.appointmentForm.value.dateTime.slice(-2)) % 15).toBe(0);
    });

    it('puts an evening visit on the clinic\'s day', async () => {
      // 18:30 UTC on the 12th is already 00:15 on the 13th at the clinic.
      answers['/appointments'] = [{ ...VISIT, dateTime: '2027-01-12T18:30:00Z' }];
      await TestBed.inject(ScheduleService).refreshAppointments();
      const agenda = await open(ScheduleComponent);
      const day = agenda.calendarDays().find((d: { events: unknown[] }) => d.events.length);
      expect(day.date.getDate()).toBe(13);
    });
  });

  it('booking requests: confirms at the time shown', async () => {
    const screen = await open(BookingRequestsComponent);
    await screen.openConfirm({ id: 'r1', startsAt: '2027-01-12T04:15:00Z', phone: '', lastName: '' });
    expect(screen.startsAt()).toBe('2027-01-12T10:00');
    await screen.confirm();
    expect(body('POST', '/r1/confirm')['startsAt']).toBe(TEN);
  });

  it('leave and clinic events: saves both ends as typed', async () => {
    const screen = await open(AbsencesComponent);
    screen.abs.reset({ practitionerId: 'd1', from: '2027-01-12T10:00', to: '2027-01-12T18:00', reason: 'LEAVE', notes: '' });
    await screen.saveAbsence();
    expect(body('POST', '/scheduling/absences')).toMatchObject({ startsAt: TEN, endsAt: '2027-01-12T12:15:00.000Z' });
    screen.evt.reset({ title: 'Réunion', from: '2027-01-12T10:00', to: '2027-01-12T11:00', color: '#64748b', notes: '' });
    await screen.saveEvent();
    expect(body('POST', '/scheduling/events')).toMatchObject({ startsAt: TEN, endsAt: '2027-01-12T05:15:00.000Z' });
  });

  it('waiting list: books the time typed', async () => {
    const screen = await open(WaitingListComponent);
    screen.openSchedule({ id: 'w1', patientName: 'Nadia Zniber' });
    screen.slot.set('when', '2027-01-12T10:00');
    await screen.saveSchedule();
    expect(body('POST', '/waiting-list/w1/schedule')['dateTime']).toBe(TEN);
  });

  it('front desk: asks for the clinic\'s day and fills the gap it shows', async () => {
    const screen = await open(FrontDeskComponent);
    const days = sent.filter(r => r.url.endsWith('/appointments')).map(r => [r.params.get('from'), r.params.get('to')]);
    expect(days).toContainEqual(['2027-01-11T18:15:00.000Z', '2027-01-12T18:15:00.000Z']);
    // It is 09:40 and the doctor is busy from 10:00 to 10:30: a 30-minute visit goes in after it.
    const entry = { id: 'w1', durationMinutes: 30, practitionerId: 'd1' };
    expect(screen.slotFor(entry).label).toBe('10:30');
    await screen.fillSlot(entry);
    expect(body('POST', '/waiting-list/w1/schedule')['dateTime']).toBe('2027-01-12T04:45:00.000Z');
  });

  it('sterilization: a cycle starts now, and ends when typed', async () => {
    const screen = await open(SterilizationCyclesComponent);
    expect(screen.form.value().startedAt).toBe('2027-01-12T09:40');
    screen.form.reset({ ...screen.form.value(), autoclaveId: 'k1', finishedAt: '2027-01-12T10:00' });
    screen.chosen.set(new Set(['i1']));
    await screen.create();
    expect(body('POST', '/cycles')).toMatchObject({ startedAt: '2027-01-12T03:55:00.000Z', finishedAt: TEN });
  });

  it('the header and the dashboard show the clinic\'s time', async () => {
    expect((await open(HeaderComponent)).today()).toMatch(/09:40$/);
    const dashboard = await open(DashboardComponent);
    expect(dashboard.nowMinutes()).toBe(9 * 60 + 40);
    expect(dashboard.clockOf(VISIT)).toMatch(/10:00$/);
  });
});
