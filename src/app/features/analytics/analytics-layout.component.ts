import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { PermissionService } from '../../core/services/permission.service';
import { PhoneScreenService } from '../../core/services/phone-screen.service';
import { ANALYTICS_TABS } from './analytics-tabs';
import { CanDirective } from '../../shared/directives/can.directive';
import { RevenueCompareComponent } from './revenue-compare.component';
import { AnalyticsOverviewComponent } from './analytics-overview.component';

/** Reports on how the practice is doing, under the overview (production, chairs, clinical KPIs): what is done and earned per procedure, how long doctors take, the yearly income statement and the revenue goal. */
@Component({
  selector: 'app-analytics-layout',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink, RouterLinkActive, RouterOutlet, TranslateModule, CanDirective, RevenueCompareComponent, AnalyticsOverviewComponent],
  template: `
    <!-- Production, chairs and clinical KPIs first; the month comparison and the reports follow. On a
         phone the report asked for comes first: the overview, the same above each of them, is several
         screens tall there. -->
    <ng-template #overview>
      <app-analytics-overview class="mb-3" />
      <app-revenue-compare *appCan="'FINANCE_VIEW'" class="mb-4" />
    </ng-template>
    @if (!small()) { <ng-container [ngTemplateOutlet]="overview" /> }
    <nav class="tabs mb-6 overflow-x-auto" [attr.aria-label]="'COMMON.ANALYTICS' | translate">
      @for (tab of visible(); track tab.path) {
        <a class="tab whitespace-nowrap" [routerLink]="tab.path" routerLinkActive="is-active" ariaCurrentWhenActive="page">{{ tab.key | translate }}</a>
      }
    </nav>
    <router-outlet />
    @if (small()) { <div class="mt-6"><ng-container [ngTemplateOutlet]="overview" /></div> }
  `,
})
export class AnalyticsLayoutComponent {
  private readonly permissions = inject(PermissionService);
  protected readonly small = inject(PhoneScreenService).small;
  protected readonly visible = computed(() => ANALYTICS_TABS.filter(t => this.permissions.can(...t.permission)));
}
