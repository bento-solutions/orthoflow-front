import { Component, ElementRef, HostListener, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Notification, NotificationService, notificationLink } from '../../core/services/notification.service';
import { pollEvery } from '../../core/services/live-refresh';
import { IconComponent, IconName } from '../../shared/ui/icon.component';
import { AppDatePipe } from '../../shared/pipes/app-date.pipe';
import { clinicIso, clinicNow } from '../../core/utils/clinic-clock';
import { LoaderComponent } from '../../shared/ui/loader.component';

type Tone = 'critical' | 'calendar' | 'money' | 'neutral';

/** What a notification is about, as an icon and a tint, so the list can be read at a glance. */
function kindOf(n: Notification): { icon: IconName; tone: Tone } {
  switch (n.purpose) {
    case 'URGENT_ALERT':
      return { icon: 'alert-triangle', tone: 'critical' };
    case 'BOOKING_RECEIVED':
    case 'BOOKING_CONFIRMED':
    case 'BOOKING_DECLINED':
      return { icon: 'calendar-plus', tone: 'calendar' };
    case 'LAB_ORDER_RECEIVED':
      return { icon: 'flask', tone: 'neutral' };
    case 'TASK_ASSIGNED':
      return { icon: 'clipboard-check', tone: 'neutral' };
    case 'INTERNAL_MESSAGE':
      return { icon: 'message', tone: 'neutral' };
    case 'CHEQUE_REJECTED':
    case 'INVOICE_DUE_REMINDER':
    case 'INSTALMENT_REMINDER':
      return { icon: 'wallet', tone: 'money' };
    case 'PATIENT_DOCUMENT':
      return { icon: 'file-text', tone: 'neutral' };
    case 'RECALL':
      return { icon: 'history', tone: 'calendar' };
    default:
      return n.purpose?.startsWith('APPOINTMENT_') ? { icon: 'calendar', tone: 'calendar' } : { icon: 'bell', tone: 'neutral' };
  }
}

type Group = { key: 'TODAY' | 'YESTERDAY' | 'EARLIER'; items: Notification[] };

/** The bell in the header: a count, and a list of what the system has told this person, by day. */
@Component({
  selector: 'app-notification-bell',
  standalone: true,
  imports: [LoaderComponent, AppDatePipe, TranslateModule, IconComponent],
  template: `
    <!-- On a phone the panel is placed by the top bar, not by the bell: it takes the whole width. -->
    <div class="sm:relative">
      <button type="button" class="btn btn-ghost btn-icon relative" (click)="toggle()" aria-haspopup="dialog" [attr.aria-expanded]="open()"
        [class.is-open]="open()"
        [attr.aria-label]="('COMMON.NOTIFICATIONS' | translate) + (notifications.unread() ? ' (' + notifications.unread() + ')' : '')">
        <app-icon name="bell" [size]="16" />
        @if (notifications.unread() > 0) {
          <span class="nav-badge bell-badge" aria-hidden="true">{{ notifications.unread() > 9 ? '9+' : notifications.unread() }}</span>
        }
      </button>
      @if (open()) {
        <div role="dialog" [attr.aria-label]="'COMMON.NOTIFICATIONS' | translate"
          class="animate-scale-in absolute inset-x-0 top-12 z-[var(--z-overlay)] flex flex-col sm:inset-x-auto sm:end-0 sm:top-11 sm:w-[24rem] sm:max-w-[calc(100vw-1.5rem)] rounded-card bg-card p-2 shadow-lg">
          <header class="flex items-center gap-2 px-3 pb-2 pt-2.5 max-sm:flex-wrap">
            <h2 class="whitespace-nowrap text-md font-medium text-ink-900">{{ 'COMMON.NOTIFICATIONS' | translate }}</h2>
            @if (notifications.unread() > 0) {
              <span class="pill pill-ink pill-nodot pill-round tabular-nums">{{ notifications.unread() }}</span>
            }
            @if (notifications.unread() > 0) {
              <button type="button" class="btn btn-ghost btn-sm ms-auto -me-1 whitespace-nowrap" (click)="markAll()">
                <app-icon name="check" [size]="14" /> {{ 'COMMON.MARK_ALL_READ' | translate }}
              </button>
            }
          </header>

          <div class="seg seg-period mx-1 mb-1 self-start" role="group" [attr.aria-label]="'NOTIF.FILTER' | translate">
            <button type="button" class="seg-item" [class.is-active]="!unreadOnly()" [attr.aria-pressed]="!unreadOnly()" (click)="unreadOnly.set(false)">{{ 'COMMON.ALL' | translate }}</button>
            <button type="button" class="seg-item" [class.is-active]="unreadOnly()" [attr.aria-pressed]="unreadOnly()" (click)="unreadOnly.set(true)">
              {{ 'NOTIF.UNREAD' | translate }}@if (notifications.unread() > 0) {<span class="seg-count">{{ notifications.unread() }}</span>}
            </button>
          </div>

          <div class="max-h-[min(28rem,70vh)] overflow-y-auto overscroll-contain px-1 pb-1">
            @for (group of groups(); track group.key) {
              <p class="caption px-3 pb-1.5 pt-3" [id]="'notif-group-' + group.key">{{ 'NOTIF.' + group.key | translate }}</p>
              <ul role="list" class="space-y-1" [attr.aria-labelledby]="'notif-group-' + group.key">
                @for (n of group.items; track n.id) {
                  <li>
                    <button type="button" class="notif-row" [class.is-unread]="!n.read" (click)="go(n)">
                      <span class="notif-icon" [attr.data-tone]="kind(n).tone" aria-hidden="true"><app-icon [name]="kind(n).icon" [size]="15" /></span>
                      <span class="min-w-0 flex-1">
                        <span class="flex items-baseline gap-2">
                          <span class="truncate text-base text-ink-900" [class.font-semibold]="!n.read" [class.font-medium]="n.read">{{ n.subject }}</span>
                          <time class="ms-auto shrink-0 text-2xs tabular-nums text-ink-500" [attr.datetime]="n.createdAt">
                            {{ group.key !== 'EARLIER' ? (n.createdAt | appDate:'time') : (n.createdAt | appDate) }}
                          </time>
                        </span>
                        @if (n.body) { <span class="mt-0.5 line-clamp-2 block text-sm leading-snug text-ink-600">{{ n.body }}</span> }
                      </span>
                      @if (!n.read) { <span class="notif-dot" aria-hidden="true"></span><span class="sr-only">{{ 'NOTIF.UNREAD' | translate }}</span> }
                    </button>
                  </li>
                }
              </ul>
            } @empty {
              @if (notifications.loading() && !notifications.items().length) { <app-loader block /> } @else {
              <div class="flex flex-col items-center gap-2 px-6 py-10 text-center">
                <span class="icon-circle h-11 w-11"><app-icon name="bell" [size]="18" /></span>
                <p class="text-base font-medium text-ink-900">{{ (unreadOnly() ? 'NOTIF.ALL_READ' : 'COMMON.NO_NOTIFICATIONS') | translate }}</p>
                <p class="caption max-w-[16rem]">{{ 'NOTIF.EMPTY_HINT' | translate }}</p>
              </div>
              }
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .bell-badge { position: absolute; top: -0.25rem; inset-inline-end: -0.25rem; min-width: 1.125rem; line-height: 1.125rem; padding: 0 0.3125rem; box-shadow: 0 0 0 2px rgb(var(--white)); }
    .is-open { background: var(--surface-inverse) !important; color: var(--text-inverse) !important; }
    .notif-row {
      display: flex; align-items: flex-start; gap: 0.75rem; width: 100%;
      padding: 0.625rem 0.75rem; border-radius: var(--radius-tab); text-align: start;
      background: transparent; transition: background-color var(--dur-1) var(--ease-out), box-shadow var(--dur-1) var(--ease-out);
    }
    .notif-row:hover { background: rgb(var(--ink-900) / 0.04); }
    .notif-row.is-unread { background: var(--surface-raised); box-shadow: var(--shadow-xs); }
    .notif-row.is-unread:hover { box-shadow: var(--shadow-sm); }
    .notif-row:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    .notif-icon { display: grid; place-items: center; flex: none; width: 2.125rem; height: 2.125rem; border-radius: var(--radius-full); background: rgb(var(--ink-900) / 0.06); color: var(--text); }
    .notif-row.is-unread .notif-icon[data-tone='neutral'] { background: rgb(var(--ink-50)); }
    .notif-icon[data-tone='critical'] { background: rgb(var(--critical-500) / 0.12); color: rgb(var(--critical-700)); }
    .notif-icon[data-tone='calendar'] { background: rgb(var(--periwinkle) / 0.55); color: rgb(var(--petrol-900)); }
    .notif-icon[data-tone='money'] { background: rgb(var(--butter) / 0.7); color: rgb(21 22 23); }
    .notif-dot { flex: none; width: 0.5rem; height: 0.5rem; margin-top: 0.375rem; border-radius: var(--radius-full); background: var(--action); }
  `],
})
export class NotificationBellComponent {
  protected readonly notifications = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly host = inject(ElementRef<HTMLElement>);
  protected readonly open = signal(false);
  protected readonly unreadOnly = signal(false);
  protected readonly kind = kindOf;

  /** Today, yesterday and the rest, newest first; empty groups are left out. */
  protected readonly groups = computed<Group[]>(() => {
    const start = clinicNow();
    start.setHours(0, 0, 0, 0);
    const today = Date.parse(clinicIso(start));
    const yesterday = today - 86_400_000;
    const groups: Group[] = [{ key: 'TODAY', items: [] }, { key: 'YESTERDAY', items: [] }, { key: 'EARLIER', items: [] }];
    for (const n of this.notifications.items()) {
      if (this.unreadOnly() && n.read) continue;
      const at = n.createdAt ? new Date(n.createdAt).getTime() : 0;
      groups[at >= today ? 0 : at >= yesterday ? 1 : 2].items.push(n);
    }
    return groups.filter(g => g.items.length);
  });

  constructor() {
    pollEvery(() => {
      if (this.open()) {
        void this.notifications.load();
      }
    });
  }

  protected toggle(): void {
    this.open.update(v => !v);
    if (this.open()) {
      void this.notifications.load();
    }
  }

  protected async markAll(): Promise<void> {
    await this.notifications.markAllRead();
  }

  protected async go(notification: Notification): Promise<void> {
    this.open.set(false);
    if (!notification.read && notification.id) {
      await this.notifications.markRead(notification.id);
    }
    const link = notificationLink(notification.relatedType, notification.relatedId);
    if (link) {
      await this.router.navigateByUrl(link);
    }
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }

  @HostListener('keydown.escape')
  protected onEscape(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.host.nativeElement.querySelector('button')?.focus();
  }
}
