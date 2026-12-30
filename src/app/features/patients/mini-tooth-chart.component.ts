import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { DentalChartApiService, ToothStateResponse } from '../../core/services/dental-chart-api.service';
import { LoaderComponent } from '../../shared/ui/loader.component';

// FDI numbering, as seen facing the patient.
const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

type Mark = 'none' | 'treated' | 'todo' | 'gone';

/** What the chart records for a tooth, reduced to what a glance needs: done, to do, absent. */
function markOf(status: string | undefined): Mark {
  switch (status) {
    case undefined: case 'present': return 'none';
    case 'extracted': return 'gone';
    case 'caries': case 'fracture': case 'impacted': return 'todo';
    default: return 'treated';
  }
}

/**
 * The patient's adult chart at a glance: two rows of sixteen bars. Ink is a tooth that has had
 * work, an ember outline one that needs it, a dashed outline one that is gone. Read-only; the
 * full chart is in the patient's file.
 */
@Component({
  selector: 'app-mini-tooth-chart',
  standalone: true,
  imports: [LoaderComponent, TranslateModule],
  template: `
    @if (loading()) { <app-loader block class="min-h-[7.5rem]" /> } @else {
    <div class="space-y-3.5" role="img" [attr.aria-label]="summary()">
      @for (row of rows(); track $index; let lower = $last) {
        <div class="flex justify-between">
          @for (t of row; track t.fdi) {
            <div class="tooth" [class.lower]="lower" [class.gap-mid]="$index === 8" [title]="t.fdi">
              <span class="num">{{ t.fdi }}</span>
              <span class="bar" [class]="'bar bar-' + t.mark"></span>
            </div>
          }
        </div>
      }
    </div>
    }
    <ul class="mt-4 flex gap-5 text-2xs text-ink-600">
      <li class="flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-ink-900"></span>{{ 'PAT.PANEL.TREATED' | translate }}</li>
      <li class="flex items-center gap-1.5"><span class="h-2 w-2 rounded-full border-[1.5px] border-ember"></span>{{ 'PAT.PANEL.TO_TREAT' | translate }}</li>
    </ul>
  `,
  styles: [`
    :host { display: block; }
    .tooth { display: flex; flex-direction: column; align-items: center; gap: .25rem; width: 9px; }
    .tooth.lower { flex-direction: column-reverse; }
    .tooth.gap-mid { margin-inline-start: .375rem; }
    .num { font-size: var(--text-3xs); line-height: 1; color: rgb(var(--ink-900) / .45); transform: scale(.8); }
    .bar { width: 9px; height: 2.25rem; border-radius: var(--radius-full); }
    .bar-none { background: rgb(var(--ink-900) / .07); }
    .bar-treated { background: rgb(var(--ink-900)); }
    .bar-todo { border: 1.5px solid rgb(var(--ember)); }
    .bar-gone { border: 1px dashed rgb(var(--ink-900) / .25); }
  `],
})
export class MiniToothChartComponent {
  readonly patientId = input.required<string>();
  private readonly api = inject(DentalChartApiService);
  private readonly teeth = signal<ToothStateResponse[]>([]);
  protected readonly loading = signal(true);

  constructor() {
    effect((onCleanup) => {
      const id = this.patientId();
      untracked(() => { this.teeth.set([]); this.loading.set(true); });
      const sub = this.api.getChart(id, 'adult').subscribe({ next: (c) => { this.teeth.set(c.teeth ?? []); this.loading.set(false); }, error: () => { this.teeth.set([]); this.loading.set(false); } });
      onCleanup(() => sub.unsubscribe());
    });
  }

  protected readonly rows = computed(() => {
    const byFdi = new Map(this.teeth().map((t) => [String(t.fdi), t.status as string]));
    const row = (fdis: number[]) => fdis.map((fdi) => ({ fdi, mark: markOf(byFdi.get(String(fdi))) }));
    return [row(UPPER), row(LOWER)];
  });

  protected readonly summary = computed(() => {
    const all = this.rows().flat();
    return `${all.filter((t) => t.mark === 'treated').length} / ${all.filter((t) => t.mark === 'todo').length}`;
  });
}
