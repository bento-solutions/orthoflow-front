import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs/operators';
import type { IconName } from '../../shared/ui/icon.component';
import type { Permission } from '../models/permission';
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
  private readonly router = inject(Router);

  readonly groups: NavGroup[] = [
    {
      key: 'NAV.CLINICAL',
      items: [
        { key: 'COMMON.OVERVIEW', path: '/', icon: 'grid', exact: true },
        { key: 'COMMON.PATIENTS', path: '/patients', icon: 'users', permission: ['PATIENT_READ'] },
        { key: 'COMMON.SCHEDULE', path: '/schedule', icon: 'calendar', permission: ['AGENDA_VIEW'] },
        { key: 'NAV.FRONT_DESK', path: '/front-desk', icon: 'concierge', permission: ['AGENDA_VIEW', 'WAITING_ROOM_MANAGE'] },
        { key: 'NAV.RECALLS', path: '/recalls', icon: 'phone', permission: ['AGENDA_VIEW'] },
        { key: 'COMMON.TREATMENTS', path: '/treatments', icon: 'stethoscope' },
        { key: 'NAV.LAB_ORDERS', path: '/lab-orders', icon: 'flask', permission: ['LAB_ORDERS_MANAGE'] },
        { key: 'NAV.STERILIZATION', path: '/sterilization', icon: 'shield', permission: ['STERILIZATION_MANAGE'] },
        { key: 'NAV.TASKS', path: '/tasks', icon: 'clipboard', permission: ['TASKS_MANAGE'], badge: 'tasks' },
        { key: 'NAV.PRESCRIPTION_TEMPLATES', path: '/prescription-templates', icon: 'file-text', permission: ['CLINICAL_WRITE'] },
      ],
    },
    {
      key: 'NAV.PRACTICE',
      items: [
        { key: 'NAV.FINANCE', path: '/finance', icon: 'wallet', permission: ['BILLING_READ'] },
        { key: 'BILLING.QUOTES', path: '/billing/quotes', icon: 'file-text', permission: ['BILLING_READ'] },
        { key: 'NAV.INSURANCE_FORMS', path: '/insurance-forms', icon: 'shield', permission: ['BILLING_READ'] },
        { key: 'NAV.RETROCESSIONS', path: '/retrocessions', icon: 'percent', permission: ['RETROCESSION_VIEW'] },
        { key: 'NAV.INVENTORY', path: '/stock', icon: 'box', permission: ['STOCK_READ'] },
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
        { key: 'COMMON.SETTINGS', path: '/settings', icon: 'settings', permission: ['SETTINGS_MANAGE', 'USERS_MANAGE', 'DATA_IMPORT'] },
        { key: 'NAV.ACCOUNT', path: '/account', icon: 'user' },
      ],
    },
  ];

  /**
   * The top bar's pills: what a clinic opens all day, the calendar third. Stock and the reports are
   * opened now and then, so they are under More with the rest, which leaves room for every pill to
   * keep its name on a laptop (UX audit H4, H5). The same for every role; a pill the person may not
   * open is left out.
   */
  private static readonly PILLS: readonly string[] = ['/', '/patients', '/schedule', '/front-desk', '/treatments', '/finance'];

  /** The groups this person may see, with empty ones dropped so no heading hangs over nothing. */
  readonly visibleGroups = computed(() =>
    this.groups
      .map(group => ({ ...group, items: group.items.filter(item => this.permissions.can(...(item.permission ?? []))) }))
      .filter(group => group.items.length > 0),
  );

  readonly primaryItems = computed(() => {
    const all = this.visibleGroups().flatMap(g => g.items);
    return NavModel.PILLS.map(path => all.find(item => item.path === path)).filter((item): item is NavItem => !!item);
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

  /**
   * Something under More is waiting. Shown as a dot, not a number: the sum added tasks, messages and
   * online requests together, a figure that meant nothing (UX audit H4). Each keeps its own count inside.
   */
  readonly moreWaiting = computed(() => this.moreGroups().some(g => g.items.some(item => this.count(item.badge) > 0)));

  count(badge: NavItem['badge']): number {
    return badge === 'tasks' ? this.counts.tasksDue() : badge === 'messages' ? this.counts.messages() : badge === 'inbox' ? this.counts.inbox() : badge === 'intake' ? this.counts.intakeTotal() : 0;
  }
}
