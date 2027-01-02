import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRouteSnapshot, NavigationEnd, Router, RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { filter, map, startWith } from 'rxjs/operators';
import { PageLabelService } from '../../core/services/page-label.service';
import { IconComponent } from '../../shared/ui/icon.component';

interface Crumb {
  /** Translation key of the route's own title. */
  key: string;
  url: string;
}

/** The titled routes on the way to the current screen, each with the address that leads to it. */
export function routeCrumbs(root: ActivatedRouteSnapshot): Crumb[] {
  const crumbs: Crumb[] = [];
  let url = '';
  for (let route: ActivatedRouteSnapshot | null = root; route; route = route.firstChild) {
    const segments = route.url.map((s) => s.path).join('/');
    if (segments) url += '/' + segments;
    const key = route.routeConfig?.title;
    // Empty-path children and layouts share their parent's address: one crumb for each title.
    if (typeof key === 'string' && crumbs[crumbs.length - 1]?.key !== key) crumbs.push({ key, url: url || '/' });
  }
  return crumbs;
}

/**
 * The page's title row: the trail that leads here in small type, then the screen's own name as the
 * one heading. A screen may give the title a muted second half ("Patients, 1,248 active") and its
 * own controls. The practice and the day are in the top bar, once (UX audit H8).
 */
@Component({
  selector: 'app-breadcrumbs',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink, TranslateModule, IconComponent],
  template: `
    <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div class="min-w-0">
        @if (trail().length > 2) {
          <nav [attr.aria-label]="'NAV.BREADCRUMB' | translate" class="mb-1 min-w-0">
            <ol class="flex min-w-0 flex-nowrap items-center gap-x-1.5 text-sm text-ink-700">
              @for (crumb of trail(); track crumb.url; let last = $last; let first = $first) {
                @if (!last) {
                  <li class="flex min-w-0 items-center gap-x-1.5">
                    @if (!first) {
                      <app-icon name="chevron-right" [size]="12" class="shrink-0 rtl:rotate-180" aria-hidden="true" />
                    }
                    <a [routerLink]="crumb.url" class="crumb truncate rounded-full font-medium hover:text-ink-900 hover:underline">{{ crumb.key | translate }}</a>
                  </li>
                }
              }
            </ol>
          </nav>
        }
        <div class="flex min-w-0 flex-wrap items-end gap-x-10 gap-y-2">
          <h1 class="display-title" aria-current="page">
            @if (current().label) { {{ current().label }} } @else { {{ current().key | translate }} }
            @if (accent(); as a) { <span class="accent">{{ a }}</span> }
          </h1>
          @if (beside(); as tpl) { <div class="min-w-0"><ng-container *ngTemplateOutlet="tpl" /></div> }
        </div>
      </div>
      @if (controls(); as tpl) { <div class="flex flex-wrap items-center gap-x-6 gap-y-2"><ng-container *ngTemplateOutlet="tpl" /></div> }
    </div>
  `,
  styles: [`
    :host { display: block; }
    /* A finger needs more than a line of small type: the link reaches 44 px without moving anything. */
    @media (pointer: coarse) { .crumb { position: relative; padding-block: 0.85rem; margin-block: -0.85rem; } }
  `],
})
export class BreadcrumbsComponent {
  private readonly router = inject(Router);
  private readonly pageLabel = inject(PageLabelService);
  protected readonly accent = this.pageLabel.accent;
  protected readonly controls = this.pageLabel.controls;
  protected readonly beside = this.pageLabel.beside;

  private readonly crumbs = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      startWith(null),
      map(() => routeCrumbs(this.router.routerState.snapshot.root)),
    ),
    { initialValue: [] as Crumb[] },
  );

  /** Overview first, then the screens down to this one; a screen that names its subject ends on that name. */
  protected readonly trail = computed(() => {
    const crumbs = this.crumbs();
    const home: Crumb = { key: 'COMMON.OVERVIEW', url: '/' };
    const list = crumbs[0]?.key === home.key ? crumbs : [home, ...crumbs];
    const label = this.pageLabel.label();
    return list.map((crumb, i) => ({ ...crumb, label: i === list.length - 1 ? label : null }));
  });

  protected readonly current = computed(() => this.trail()[this.trail().length - 1]);
}
