import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { PermissionService } from '../../core/services/permission.service';
import { ANALYTICS_TABS } from './analytics-tabs';

/** Reports on how the practice is doing. The tabs come first, and the overview is one of them: above every report it pushed the report itself off the screen (audit H10). */
@Component({
  selector: 'app-analytics-layout',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet, TranslateModule],
  template: `
    <nav class="tabs mb-4" [attr.aria-label]="'COMMON.ANALYTICS' | translate">
      @for (tab of visible(); track tab.path) {
        <a class="tab whitespace-nowrap" [routerLink]="tab.path" routerLinkActive="is-active" ariaCurrentWhenActive="page">{{ tab.key | translate }}</a>
      }
    </nav>
    <router-outlet />
  `,
})
export class AnalyticsLayoutComponent {
  private readonly permissions = inject(PermissionService);
  protected readonly visible = computed(() => ANALYTICS_TABS.filter(t => this.permissions.can(...t.permission)));
}
