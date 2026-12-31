import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { api } from '../../../core/api/url';
import type { Req, Wire } from '../../../core/api/wire';
import { AssistantPanelService } from '../../../core/assistant/assistant-panel.service';
import { ApiErrors } from '../../../core/services/api-error.service';
import { ToastService } from '../../../core/services/toast.service';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import { IconComponent } from '../../../shared/ui/icon.component';
import { LoaderComponent } from '../../../shared/ui/loader.component';

type Settings = Wire<'AssistantSettingsView'>;
type Autonomy = Settings['autonomy'];
/** From asking about everything to asking least. */
export const AUTONOMY_LEVELS: readonly Autonomy[] = ['ASK', 'STANDARD', 'FULL'];

/** Whether the clinic uses the assistant, who may, and how much it may cost in a month. Off until someone turns it on. */
@Component({
  selector: 'app-assistant-settings',
  standalone: true,
  imports: [LoaderComponent, FormsModule, TranslateModule, MoneyPipe, IconComponent],
  template: `
    @if (settings(); as s) {
      <form class="space-y-6" (ngSubmit)="save()">
        <section class="card card-pad space-y-4">
          <div>
            <h2 class="text-lg font-bold text-ink-900">{{ 'SET.ASSISTANT.TITLE' | translate }}</h2>
            <p class="text-sm text-ink-500">{{ 'SET.ASSISTANT.HINT' | translate }}</p>
          </div>
          @if (!s.configured) {
            <p class="flex items-start gap-2 text-sm text-critical-700" role="status"><app-icon name="alert-circle" [size]="15" class="mt-0.5" />{{ 'SET.ASSISTANT.NOT_SET_UP' | translate }}</p>
          }
          <label class="flex items-start gap-2 text-sm">
            <input type="checkbox" class="mt-1" name="enabled" [ngModel]="enabled()" (ngModelChange)="enabled.set($event)" />
            <span><span class="font-semibold">{{ 'SET.ASSISTANT.ENABLED' | translate }}</span><span class="hint block">{{ 'SET.ASSISTANT.PRIVACY' | translate }}</span></span>
          </label>
          <div class="grid gap-4 sm:grid-cols-2">
            <label class="field"><span class="label">{{ 'SET.ASSISTANT.BUDGET' | translate }}</span>
              <input class="input" type="number" min="0" max="10000" step="1" name="budget" [ngModel]="budget()" (ngModelChange)="budget.set($event)" />
              <span class="hint">{{ 'SET.ASSISTANT.BUDGET_HINT' | translate }}</span></label>
            <div class="field"><span class="label">{{ 'SET.ASSISTANT.SPENT' | translate }}</span>
              <p class="text-xl font-light text-ink-900" data-testid="assistant-spent">{{ s.spentThisMonthUsd | money:'USD' }}</p>
            </div>
          </div>
        </section>

        <section class="card card-pad">
          <fieldset class="space-y-3">
            <legend class="text-lg font-bold text-ink-900">{{ 'SET.ASSISTANT.AUTONOMY' | translate }}</legend>
            <p class="text-sm text-ink-500">{{ 'SET.ASSISTANT.AUTONOMY_HINT' | translate }}</p>
            @for (level of levels; track level) {
              <label class="flex items-start gap-2 text-sm">
                <input type="radio" class="mt-1" name="autonomy" [value]="level" [checked]="autonomy() === level" (change)="autonomy.set(level)" />
                <span><span class="font-semibold">{{ 'SET.ASSISTANT.LEVEL.' + level | translate }}</span><span class="hint block">{{ 'SET.ASSISTANT.LEVEL_HINT.' + level | translate }}</span></span>
              </label>
            }
          </fieldset>
        </section>

        <section class="card">
          <div class="card-head"><div>
            <h2 class="text-lg font-bold text-ink-900">{{ 'SET.ASSISTANT.PEOPLE' | translate }}</h2>
            <p class="text-sm text-ink-500">{{ 'SET.ASSISTANT.PEOPLE_HINT' | translate }}</p>
          </div></div>
          <div class="table-wrap"><div class="table-scroll">
            <table class="data-table table-cards">
              <thead><tr>
                <th scope="col">{{ 'SET.ASSISTANT.ACCESS' | translate }}</th><th scope="col">{{ 'COMMON.NAME' | translate }}</th><th scope="col">{{ 'SET.USERS.ROLE' | translate }}</th>
                <th scope="col" class="!text-end">{{ 'SET.ASSISTANT.USED' | translate }}</th>
              </tr></thead>
              <tbody>
                @for (m of s.members; track m.id) {
                  <tr>
                    <td [attr.data-label]="'SET.ASSISTANT.ACCESS' | translate"><input type="checkbox" [name]="'member-' + m.id" [checked]="allowed().has(m.id)" (change)="allow(m.id, $any($event.target).checked)" [attr.aria-label]="('SET.ASSISTANT.ACCESS' | translate) + ' — ' + m.name" /></td>
                    <td class="font-semibold cell-title">{{ m.name }}</td>
                    <td [attr.data-label]="'SET.USERS.ROLE' | translate">{{ 'SET.USERS.ROLES.' + m.role | translate }}</td>
                    <td [attr.data-label]="'SET.ASSISTANT.USED' | translate" class="text-end">{{ m.costUsd | money:'USD' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div></div>
        </section>
        <div class="flex justify-end"><button type="submit" class="btn btn-primary" [disabled]="saving() || budget() === null">{{ 'COMMON.SAVE' | translate }}</button></div>
      </form>
    } @else {
      <app-loader block class="card min-h-40" />
    }
  `,
})
export class AssistantSettingsComponent {
  private readonly http = inject(HttpClient);
  private readonly errors = inject(ApiErrors);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly panel = inject(AssistantPanelService);

  protected readonly settings = signal<Settings | null>(null);
  protected readonly enabled = signal(false);
  /** Null while the field is empty. */
  protected readonly budget = signal<number | null>(0);
  protected readonly allowed = signal<ReadonlySet<string>>(new Set());
  protected readonly autonomy = signal<Autonomy>('STANDARD');
  protected readonly levels = AUTONOMY_LEVELS;
  protected readonly saving = signal(false);

  constructor() {
    firstValueFrom(this.http.get<Settings>(api('/assistant/settings'))).then(s => this.show(s)).catch(e => this.errors.report(e));
  }

  private show(s: Settings): void {
    this.settings.set(s);
    this.enabled.set(s.enabled);
    this.budget.set(s.monthlyBudgetUsd);
    this.autonomy.set(s.autonomy);
    this.allowed.set(new Set(s.members.filter(m => m.allowed).map(m => m.id)));
  }

  protected allow(id: string, on: boolean): void {
    this.allowed.update(set => {
      const next = new Set(set);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  protected async save(): Promise<void> {
    const budget = this.budget();
    if (budget === null || this.saving()) return;
    this.saving.set(true);
    try {
      const body: Req<'AssistantSettingsUpdate'> = { enabled: this.enabled(), monthlyBudgetUsd: budget, userIds: [...this.allowed()], autonomy: this.autonomy() };
      this.show(await firstValueFrom(this.http.put<Settings>(api('/assistant/settings'), body)));
      this.toast.success(this.translate.instant('COMMON.SAVED'));
      // The button in the header appears, or goes, at once for the person saving.
      void this.panel.check();
    } catch (error) {
      this.errors.report(error);
    } finally {
      this.saving.set(false);
    }
  }
}
