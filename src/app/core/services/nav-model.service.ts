import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs/operators';
import type { IconName } from '../../shared/ui/icon.component';
import type { Permission } from '../models/permission';
import { AuthService } from './auth.service';
import { NavCounts } from './nav-counts.service';
import { PermissionService } from './permission.service';

export interface NavItem {
  key: string;
  path: string;
  icon: IconName;
  exact?: boolean;
  /** Shown only to someone holding at least one of these. No list means everyone. */
  permission?: Permission[];
  /** Which small count to show beside the label. */
  badge?: 'tasks' | 'messages' | 'inbox' | 'intake';
}

export interface NavGroup {
  key: string;
  items: NavItem[];
}

/**
 * The product's destinations, who may see them, and which of them a role uses every day.
 * The top bar's pills and the drawer on a narrow screen both read it, so they cannot disagree.
 */
@Injectable({ providedIn: 'root' })
export class NavModel {
  private readonly permissions = inject(PermissionService);
  private readonly counts = inject(NavCounts);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly groups: NavGroup[] = [
    {
      key: 'NAV.CLINICAL',
      items: [
        { key: 'COMMON.OVERVIEW', path: '/', icon: 'grid', exact: true },
        { key: 'COMMON.PATIENTS', path: '/patients', icon: 'users', permission: ['PATIENT_READ'] },
        { key: 'COMMON.SCHEDULE', path: '/schedule', icon: 'calendar', permission: ['AGENDA_VIEW'] },
        { key: 'NAV.FRONT_DESK', path: '/front-desk', icon: 'clock', permission: ['AGENDA_VIEW', 'WAITING_ROOM_MANAGE'] },
        { key: 'NAV.RECALLS', path: '/recalls', icon: 'phone', permission: ['AGENDA_VIEW'] },
        { key: 'COMMON.TREATMENTS', path: '/treatments', icon: 'activity' },
        { key: 'NAV.LAB_ORDERS', path: '/lab-orders', icon: 'flask', permission: ['LAB_ORDERS_MANAGE'] },
        { key: 'NAV.STERILIZATION', path: '/sterilization', icon: 'shield', permission: ['STERILIZATION_MANAGE'] },
        { key: 'NAV.TASKS', path: '/tasks', icon: 'clipboard', permission: ['TASKS_MANAGE'], badge: 'tasks' },
        { key: 'NAV.PRESCRIPTION_TEMPLATES', path: '/prescription-templates', icon: 'file-text', permission: ['CLINICAL_WRITE'] },
      ],
    },
    {
      key: 'NAV.PRACTICE',
      items: [
        { key: 'COMMON.BILLING', path: '/billing', icon: 'receipt', permission: ['BILLING_READ'] },
        { key: 'NAV.INSURANCE_FORMS', path: '/insurance-forms', icon: 'shield', permission: ['BILLING_READ'] },
        { key: 'NAV.FINANCE', path: '/finance', icon: 'wallet', permission: ['FINANCE_VIEW', 'BILLING_READ'] },
        { key: 'NAV.RETROCESSIONS', path: '/retrocessions', icon: 'percent', permission: ['RETROCESSION_VIEW'] },
        { key: 'COMMON.STOCK', path: '/stock', icon: 'box', permission: ['STOCK_READ'] },
        { key: 'COMMON.ANALYTICS', path: '/analytics', icon: 'chart', permission: ['ANALYTICS_VIEW', 'FINANCE_VIEW'] },
      ],
    },
    {
      key: 'NAV.COMMUNICATION',
      items: [
        { key: 'NAV.MESSAGES', path: '/messages', icon: 'message', badge: 'messages' },
        { key: 'NAV.COMMUNICATION', path: '/communication', icon: 'send', permission: ['MESSAGING_VIEW'], badge: 'inbox' },
        { key: 'NAV.BOOKING', path: '/booking', icon: 'inbox', permission: ['BOOKING_REVIEW'], badge: 'intake' },
        { key: 'NAV.SURVEYS', path: '/surveys', icon: 'check-circle', permission: ['SURVEYS_VIEW'] },
      ],
    },
    {
      key: 'NAV.SYSTEM',
      items: [
        { key: 'COMMON.SETTINGS', path: '/settings', icon: 'settings', permission: ['SETTINGS_MANAGE', 'USERS_MANAGE'] },
        { key: 'NAV.ACCOUNT', path: '/account', icon: 'user' },
      ],
    },
  ];

  /** The destinations each role uses every day, in that order; the rest go under More (P2-8). */
  private static readonly DAILY: Readonly<Record<string, readonly string[]>> = {
    ASSISTANT: ['/', '/schedule', '/front-desk', '/patients', '/billing'],
    DOCTOR: ['/', '/patients', '/schedule', '/treatments'],
    ADMIN: ['/', '/patients', '/schedule', '/treatments', '/billing'],
  };

  /** The groups this person may see, with empty ones dropped so no heading hangs over nothing. */
  readonly visibleGroups = computed(() =>
    this.groups
      .map(group => ({ ...group, items: group.items.filter(item => this.permissions.can(...(item.permission ?? []))) }))
      .filter(group => group.items.length > 0),
  );

  readonly primaryItems = computed(() => {
    const daily = NavModel.DAILY[this.auth.currentUser()?.role ?? 'DOCTOR'] ?? NavModel.DAILY['DOCTOR'];
    const all = this.visibleGroups().flatMap(g => g.items);
    return daily.map(path => all.find(item => item.path === path)).filter((item): item is NavItem => !!item);
  });

  readonly moreGroups = computed(() => {
    const primary = new Set(this.primaryItems().map(item => item.path));
    return this.visibleGroups()
      .map(group => ({ ...group, items: group.items.filter(item => !primary.has(item.path)) }))
      .filter(group => group.items.length > 0);
  });

  readonly url = toSignal(this.router.events.pipe(
    filter((e): e is NavigationEnd => e instanceof NavigationEnd),
    map(e => e.urlAfterRedirects),
  ), { initialValue: this.router.url });

  /** The screen on show is one of the entries under More. */
  readonly inMore = computed(() => this.moreGroups().some(g => g.items.some(item =>
    item.path !== '/' && (this.url() ?? '').split(/[?#]/)[0].startsWith(item.path))));

  /** The counts of everything under More, for the dot on its pill. */
  readonly moreCount = computed(() => this.moreGroups().reduce((n, g) => n + g.items.reduce((m, item) => m + this.count(item.badge), 0), 0));

  count(badge: NavItem['badge']): number {
    return badge === 'tasks' ? this.counts.tasksDue() : badge === 'messages' ? this.counts.messages() : badge === 'inbox' ? this.counts.inbox() : badge === 'intake' ? this.counts.intakeTotal() : 0;
  }
}
