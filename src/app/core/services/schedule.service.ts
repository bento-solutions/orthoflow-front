import { Injectable, signal, computed, inject } from '@angular/core';
import { Appointment, Chair } from '../models/patient.model';
import { ScheduleApiService } from './schedule-api.service';
import { finalize, tap, Observable } from 'rxjs';
import { clinicNow } from '../utils/clinic-clock';

/** An agenda is read by the clock: one moved or added takes its place, not the end of the list. */
const byTime = (apps: Appointment[]): Appointment[] => [...apps].sort((a, b) => Date.parse(a.dateTime) - Date.parse(b.dateTime));

@Injectable({
  providedIn: 'root'
})
export class ScheduleService {
  private api = inject(ScheduleApiService);

  private appointmentsSignal = signal<Appointment[]>([]);
  private loadingSignal = signal<boolean>(false);
  private errorSignal = signal<string | null>(null);
  private chairsSignal = signal<Chair[]>([]);
  /** The default window's request while it runs. */
  private defaultLoad: Promise<void> | null = null;

  appointments = computed(() => this.appointmentsSignal());
  loading = computed(() => this.loadingSignal());
  /** False until the first list has come back (or failed): an empty agenda before that is one still loading. */
  readonly loaded = signal(false);
  error = computed(() => this.errorSignal());
  chairs = computed(() => this.chairsSignal());

  constructor() {
    this.refreshAppointments();
    this.api.getChairs().subscribe({
      next: (chairs) => this.chairsSignal.set(chairs),
      error: (err) => console.error('Failed to load chairs', err)
    });
  }

  /**
   * Defaults to a bounded window (3 months back, 6 months ahead) instead of
   * the entire appointment history — that used to be loaded in full and
   * filtered client-side to render a single day (audit II.8/VI.4). Pass an
   * explicit range for a narrower or wider fetch.
   */
  refreshAppointments(range?: { from: Date; to: Date }, options?: { silent?: boolean }): Promise<void> {
    // The default window is asked for by the service itself at start and by the screens that
    // open next; one request answers callers who ask while it is still running.
    if (!range && this.defaultLoad) return this.defaultLoad;
    const effectiveRange = range ?? this.defaultRange();
    const silent = options?.silent ?? false;
    if (!silent) {
      this.loadingSignal.set(true);
      this.errorSignal.set(null);
    }
    const done = new Promise<void>((resolve) => {
      this.api.getAppointments(effectiveRange)
        .pipe(finalize(() => {
          if (!silent) {
            this.loadingSignal.set(false);
          }
          this.loaded.set(true);
          resolve();
        }))
        .subscribe({
          next: (apps) => this.appointmentsSignal.set(byTime(apps)),
          error: (err) => {
            console.error('Failed to load appointments', err);
            if (!silent) {
              this.errorSignal.set('Failed to load appointments.');
            }
          }
        });
    });
    if (!range) {
      this.defaultLoad = done;
      void done.then(() => { this.defaultLoad = null; });
    }
    return done;
  }

  private defaultRange(): { from: Date; to: Date } {
    const now = clinicNow();
    const from = new Date(now.getFullYear(), now.getMonth() - 3, 1);
    const to = new Date(now.getFullYear(), now.getMonth() + 7, 0);
    return { from, to };
  }

  getAppointmentsByRange(start: Date, end: Date) {
    return this.appointmentsSignal().filter(app => {
      const date = new Date(app.dateTime);
      return date >= start && date <= end;
    });
  }

  addAppointment(appointment: Partial<Appointment>): Observable<Appointment> {
    this.loadingSignal.set(true);
    return this.api.createAppointment(appointment).pipe(
      tap(newApp => {
        this.appointmentsSignal.update(apps => byTime([...apps, newApp]));
      }),
      finalize(() => this.loadingSignal.set(false))
    );
  }

  updateAppointment(id: string, appointment: Partial<Appointment>): Observable<Appointment> {
    this.loadingSignal.set(true);
    return this.api.updateAppointment(id, appointment).pipe(
      tap(updated => {
        this.appointmentsSignal.update(apps => byTime(apps.map(a => a.id === id ? updated : a)));
      }),
      finalize(() => this.loadingSignal.set(false))
    );
  }

  deleteAppointment(id: string): Observable<void> {
    this.loadingSignal.set(true);
    return this.api.deleteAppointment(id).pipe(
      tap(() => {
        this.appointmentsSignal.update(apps => apps.filter(a => a.id !== id));
      }),
      finalize(() => this.loadingSignal.set(false))
    );
  }
}
