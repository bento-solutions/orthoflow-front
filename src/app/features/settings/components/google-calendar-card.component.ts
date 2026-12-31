import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ApiErrors } from '../../../core/services/api-error.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { GoogleCalendarService, googleLinkProblem } from '../../../core/services/google-calendar.service';
import { PractitionerService } from '../../../core/services/practitioner.service';
import { ToastService } from '../../../core/services/toast.service';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { IconComponent } from '../../../shared/ui/icon.component';
import { LoaderComponent } from '../../../shared/ui/loader.component';

/** While Google is being read, how often to ask whether it is over. */
const WATCH_MS = 2_000;

/**
 * One's own Google Calendar, linked to one's agenda here. Signing in happens on Google's page, which
 * comes back to this one with `?code&state`; the address is cleaned before the code is used.
 */
@Component({
  selector: 'app-google-calendar-card',
  standalone: true,
  imports: [TranslateModule, AppDatePipe, IconComponent, LoaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // `contents`: the card itself is the grid's cell, and nothing is when there is nothing to show.
  host: { class: 'contents' },
  template: `
    @if (shown()) {
      <section id="google-calendar" class="card card-pad space-y-5" aria-labelledby="google-calendar-title">
        <div>
          <h2 id="google-calendar-title" class="text-lg font-bold text-ink-900">{{ 'GCAL.TITLE' | translate }}</h2>
          <p class="text-sm text-ink-500">{{ 'GCAL.HINT' | translate }}</p>
        </div>

        @if (linking()) {
          <app-loader block />
          <p class="text-center text-sm text-ink-600" role="status">{{ 'GCAL.LINKING' | translate }}</p>
        } @else if (status(); as s) {
          @if (s.state === 'CONNECTED' || s.state === 'NEEDS_RECONNECT') {
            <div class="space-y-1">
              <p class="flex flex-wrap items-center gap-2">
                <span class="font-semibold text-ink-900">{{ s.email }}</span>
                @if (s.state === 'CONNECTED') { <span class="pill pill-active">{{ 'GCAL.CONNECTED' | translate }}</span> }
                @else { <span class="pill pill-critical">{{ 'GCAL.NEEDS_RECONNECT' | translate }}</span> }
              </p>
              <p class="text-sm text-ink-600" role="status">
                @if (s.state === 'NEEDS_RECONNECT') { {{ 'GCAL.RECONNECT_HINT' | translate }} }
                @else if (s.syncing) { {{ 'GCAL.SYNCING' | translate }} }
                @else if (s.lastSyncError) { <span class="text-critical-700">{{ 'GCAL.SYNC_ERROR.' + s.lastSyncError | translate }}</span> }
                @else if (s.lastSyncAt) { {{ 'GCAL.LAST_SYNC' | translate: { when: s.lastSyncAt | appDate:'datetime' } }} }
              </p>
            </div>
          }

          @if (s.canChooseAgenda) {
            <label class="field">
              <span class="label">{{ 'GCAL.AGENDA' | translate }}</span>
              <select class="select" [disabled]="busy()" (change)="chooseAgenda($any($event.target).value)">
                <option value="" [selected]="!agenda()">{{ 'GCAL.WHOLE_CLINIC' | translate }}</option>
                @for (p of practitioners.active(); track p.id) { <option [value]="p.id" [selected]="agenda() === p.id">{{ p.displayName }}</option> }
              </select>
              <span class="hint">{{ (agenda() ? 'GCAL.AGENDA_HINT' : 'GCAL.WHOLE_CLINIC_HINT') | translate }}</span>
            </label>
          } @else if (s.practitionerName) {
            <p class="text-sm text-ink-600">{{ 'GCAL.AGENDA_OF' | translate: { name: s.practitionerName } }}</p>
          }

          @if (s.state === 'CONNECTED') {
            <label class="flex items-start gap-2">
              <input type="checkbox" [checked]="s.showPatientNames" [disabled]="busy()" (change)="showNames($any($event.target).checked)" />
              <span><span class="font-semibold">{{ 'GCAL.NAMES' | translate }}</span><span class="block text-sm text-ink-500">{{ 'GCAL.NAMES_HINT' | translate }}</span></span>
            </label>
            <div class="flex flex-wrap gap-2">
              <button type="button" class="btn btn-secondary btn-sm" [disabled]="busy() || s.syncing" (click)="syncNow()"><app-icon name="refresh" [size]="13" /> {{ 'GCAL.SYNC_NOW' | translate }}</button>
              <button type="button" class="btn btn-ghost btn-sm" [disabled]="busy()" (click)="unlink()">{{ 'GCAL.UNLINK' | translate }}</button>
            </div>
          } @else {
            @if (s.state !== 'NEEDS_RECONNECT') {
              <ul class="space-y-1.5 text-sm text-ink-600">
                @for (line of promises(); track line) {
                  <li class="flex items-start gap-2"><app-icon class="mt-0.5" name="check" [size]="14" /> {{ line | translate }}</li>
                }
              </ul>
            }
            <div class="flex flex-wrap gap-2">
              <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="signIn()"><app-icon name="calendar" [size]="15" /> {{ (s.state === 'NEEDS_RECONNECT' ? 'GCAL.RECONNECT' : 'GCAL.CONNECT') | translate }}</button>
              @if (s.state === 'NEEDS_RECONNECT') { <button type="button" class="btn btn-ghost" [disabled]="busy()" (click)="unlink()">{{ 'GCAL.UNLINK' | translate }}</button> }
            </div>
          }
        }
      </section>
    }
  `,
})
export class GoogleCalendarCardComponent {
  private readonly google = inject(GoogleCalendarService);
  private readonly errors = inject(ApiErrors);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly translate = inject(TranslateService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly practitioners = inject(PractitionerService);

  protected readonly status = this.google.status;
  protected readonly busy = signal(false);
  protected readonly linking = signal(false);
  /** Nothing to offer where Google is not set up, or to someone without an agenda. */
  protected readonly shown = computed(() => this.linking() || (!!this.status()?.configured && !!this.status()?.allowed));

  /** The agenda picked before signing in; once linked, the link's own. */
  private readonly picked = signal<string | null>(null);
  protected readonly agenda = computed(() => {
    const s = this.status();
    if (s && s.state !== 'NONE' && s.state !== 'DISCONNECTED') return s.practitionerId || '';
    return this.picked() ?? s?.practitionerId ?? '';
  });

  /** What linking does. Nothing comes in from Google for the whole clinic, so nothing is promised. */
  protected readonly promises = computed(() =>
    this.status()?.canChooseAgenda && !this.agenda() ? ['GCAL.WHAT_OUT', 'GCAL.WHAT_INITIALS'] : ['GCAL.WHAT_OUT', 'GCAL.WHAT_IN', 'GCAL.WHAT_PRIVATE', 'GCAL.WHAT_INITIALS']);

  constructor() {
    const destroyed = inject(DestroyRef);
    void this.open();

    // Until Google has been read through, the card asks how far it is.
    let timer: ReturnType<typeof setTimeout> | undefined;
    destroyed.onDestroy(() => clearTimeout(timer));
    effect(() => {
      const status = this.status();
      clearTimeout(timer);
      if (status?.syncing) timer = setTimeout(() => untracked(() => void this.google.refresh().catch(() => undefined)), WATCH_MS);
    });
  }

  private async open(): Promise<void> {
    const { queryParamMap: params, fragment } = this.route.snapshot;
    const state = params.get('state');
    const code = params.get('code');
    const refused = params.get('error');
    if (state && (code || refused)) {
      void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
      if (code) {
        this.linking.set(true);
        await this.run(() => this.google.finish(code, state), 'GCAL.LINKED');
        this.linking.set(false);
      } else {
        this.say('DENIED');
      }
    }
    // A link that failed leaves no status, and the card still has to offer another try.
    if (!code || !this.status()) await this.google.refresh().catch(() => undefined);
    if (fragment === 'google-calendar' || state) setTimeout(() => this.host.nativeElement.querySelector('section')?.scrollIntoView({ block: 'center' }));
  }

  protected signIn(): Promise<void> {
    return this.run(() => this.google.signIn(this.agenda() || null));
  }

  protected chooseAgenda(id: string): void {
    const s = this.status();
    if (s?.state === 'CONNECTED') void this.run(() => this.google.change({ practitionerId: id || undefined, showPatientNames: s.showPatientNames }), 'COMMON.SAVED');
    else this.picked.set(id);
  }

  protected showNames(on: boolean): void {
    void this.run(() => this.google.change({ practitionerId: this.agenda() || undefined, showPatientNames: on }), 'COMMON.SAVED');
  }

  protected syncNow(): Promise<void> {
    return this.run(() => this.google.syncNow());
  }

  protected async unlink(): Promise<void> {
    const yes = await this.confirm.confirm(this.translate.instant('GCAL.UNLINK_TEXT'), {
      title: this.translate.instant('GCAL.UNLINK_TITLE'), confirmLabel: this.translate.instant('GCAL.UNLINK'), danger: true,
    });
    if (yes) await this.run(() => this.google.unlink(), 'GCAL.UNLINKED');
  }

  private async run(action: () => Promise<void>, done?: string): Promise<void> {
    this.busy.set(true);
    try {
      await action();
      if (done) this.toast.success(this.translate.instant(done));
    } catch (error) {
      const problem = googleLinkProblem(error);
      if (problem) this.say(problem);
      else this.errors.report(error);
    } finally {
      this.busy.set(false);
    }
  }

  private say(problem: string): void {
    this.toast.error(this.translate.instant('GCAL.PROBLEM.' + problem));
  }
}
