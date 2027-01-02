import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { FinanceApi } from '../../core/services/finance-api.service';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { CardHeaderComponent } from '../../shared/ui/card-header.component';
import { clinicNow } from '../../core/utils/clinic-clock';
import { LoaderComponent } from '../../shared/ui/loader.component';

interface MonthFigure {
  key: 'THIS_MONTH' | 'LAST_MONTH' | 'LAST_YEAR';
  label: string;
  production: number;
  collections: number;
}

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Revenue of the current month beside last month and the same month a year ago. Each is a whole
 * calendar month as the finance dashboard counts it; the current one runs to today.
 */
@Component({
  selector: 'app-revenue-compare',
  standalone: true,
  imports: [LoaderComponent, TranslateModule, MoneyPipe, CardHeaderComponent],
  template: `
    <section class="card px-4 pb-4 pt-3.5">
      <app-card-header icon="trending-up" [title]="'ANA.COMPARE.TITLE' | translate" [subtitle]="'ANA.COMPARE.SUB' | translate" expandTo="/finance" />
      @if (figures(); as f) {
        <div class="mt-3 grid gap-3 sm:grid-cols-3">
          @for (m of f; track m.key) {
            <div class="flex min-w-0 flex-col rounded-tab px-4 py-3" [class.bg-petrol-900]="$first" [class.text-white]="$first" [class.bg-surface]="!$first" [class.shadow-xs]="!$first">
              <p class="flex items-center justify-between gap-2 text-xs">
                <span class="truncate font-semibold">{{ 'ANA.COMPARE.' + m.key | translate }}</span>
                <span class="shrink-0" [class.text-ink-500]="!$first">{{ m.label }}@if ($first) { · {{ 'ANA.COMPARE.TO_DATE' | translate }} }</span>
              </p>
              <p class="mt-3 truncate text-[2rem] leading-none tracking-[-0.03em]">{{ m.production | money }}</p>
              <p class="mt-1.5 truncate text-xs" [class.text-ink-500]="!$first">{{ 'ANA.COMPARE.COLLECTED' | translate: { amount: (m.collections | money) } }}</p>
              <div class="mt-3 h-1.5 overflow-hidden rounded-full" [class.bg-white/20]="$first" [class.bg-ink-900/10]="!$first">
                <div class="h-full rounded-full" [class.bg-periwinkle]="$first" [class.bg-petrol-900]="!$first" [style.width.%]="share(m)"></div>
              </div>
              @if (!$first) {
                <p class="mt-2.5 text-xs" [attr.title]="'ANA.COMPARE.VS' | translate: { label: m.label }">
                  @if (delta(m); as d) {
                    <span class="rounded-full px-2 py-0.5 font-semibold" [class.bg-periwinkle]="d.up" [class.text-petrol-900]="d.up" [class.hatch-ember]="!d.up" [class.text-critical-700]="!d.up">{{ d.text }}</span>
                  } @else {
                    <span class="text-ink-500">{{ 'ANA.COMPARE.NO_BASE' | translate }}</span>
                  }
                  <span class="ms-1.5 text-ink-500">{{ 'ANA.COMPARE.VS' | translate: { label: m.label } }}</span>
                </p>
              }
            </div>
          }
        </div>
      } @else {
        <app-loader block class="mt-3 h-32" />
      }
    </section>
  `,
  styles: [`:host { display: block; }`],
})
export class RevenueCompareComponent implements OnInit {
  private readonly api = inject(FinanceApi);
  private readonly translate = inject(TranslateService);

  protected readonly figures = signal<MonthFigure[] | null>(null);
  private readonly max = computed(() => Math.max(1, ...(this.figures() ?? []).map(m => m.production)));

  async ngOnInit(): Promise<void> {
    const now = clinicNow();
    const months: [MonthFigure['key'], Date][] = [
      ['THIS_MONTH', new Date(now.getFullYear(), now.getMonth(), 1)],
      ['LAST_MONTH', new Date(now.getFullYear(), now.getMonth() - 1, 1)],
      ['LAST_YEAR', new Date(now.getFullYear() - 1, now.getMonth(), 1)],
    ];
    const lang = this.translate.currentLang || this.translate.getDefaultLang() || 'fr';
    try {
      this.figures.set(await Promise.all(months.map(async ([key, first], i) => {
        const last = i === 0 ? now : new Date(first.getFullYear(), first.getMonth() + 1, 0);
        const f = await this.api.dashboard(isoDay(first), isoDay(last));
        return {
          key,
          label: new Intl.DateTimeFormat(lang, { month: 'short', year: 'numeric' }).format(first),
          production: f.production ?? 0,
          collections: f.collections ?? 0,
        };
      })));
    } catch {
      this.figures.set([]);
    }
  }

  protected share(m: MonthFigure): number {
    return Math.round((m.production / this.max()) * 100);
  }

  /** How this month stands against that one; nothing when that month had no revenue. */
  protected delta(m: MonthFigure): { text: string; up: boolean } | null {
    const current = this.figures()?.[0]?.production ?? 0;
    if (!m.production) return null;
    const pct = Math.round(((current - m.production) / m.production) * 100);
    return { text: `${pct > 0 ? '+' : ''}${pct}%`, up: pct >= 0 };
  }
}
