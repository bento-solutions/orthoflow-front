import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ApiErrors } from '../../../core/services/api-error.service';
import { ImportApi, ImportCheck, ImportCheckedLine, ImportFileColumn, ImportKind, ImportOptions } from '../../../core/services/import-api.service';
import { PermissionService } from '../../../core/services/permission.service';
import { IconComponent } from '../../../shared/ui/icon.component';
import { LoaderComponent } from '../../../shared/ui/loader.component';
import { counted, saveBlob } from './import-text';

type Tab = 'ready' | 'exists' | 'problem' | 'removed';

/** What each tab shows; the lines that change something already there stand with the new ones. */
const TAB_OF: Record<ImportCheckedLine['status'], Tab> = {
  READY: 'ready', UPDATE: 'ready', EXISTS: 'exists', PROBLEM: 'problem', REMOVED: 'removed', HEADING: 'removed',
};

/** Shown first in the table; the others follow in the order of the fields. */
const FIRST: Partial<Record<ImportKind, string[]>> = { APPOINTMENTS: ['patient', 'date', 'time'] };

/**
 * The file as it will be recorded, before anything is. The person sees in plain words what was
 * found, puts right the lines that cannot go in, and says yes. Every change asks the server
 * again, so what is on screen is always what would happen.
 */
@Component({
  selector: 'app-import-check',
  standalone: true,
  imports: [FormsModule, TranslateModule, IconComponent, LoaderComponent],
  template: `
    <section class="card" [attr.aria-busy]="busy()">
      <div class="card-head flex-wrap gap-3">
        <div class="min-w-0">
          <p class="truncate text-sm text-ink-500"><app-icon name="file-text" [size]="14" class="me-1 inline-block align-text-bottom" />{{ file().name }}</p>
          @if (check(); as c) {
            <h2 class="mt-1 text-xl font-bold text-ink-900" data-testid="import-found">
              {{ (c.sure ? 'IMPORT.CHECK.FOUND' : 'IMPORT.CHECK.ASK') | translate: { list: ('IMPORT.KINDS.' + c.kind + '.LIST' | translate) } }}
            </h2>
          } @else {
            <h2 class="mt-1 text-xl font-bold text-ink-900">{{ 'IMPORT.READING' | translate }}</h2>
          }
        </div>
        <button type="button" class="btn btn-secondary btn-sm" (click)="cancelled.emit()"><app-icon name="arrow-left" [size]="14" class="rtl:rotate-180" />{{ 'IMPORT.CHECK.OTHER_FILE' | translate }}</button>
      </div>

      @if (check(); as c) {
        <div class="space-y-5 px-5 pb-5">
          <!-- What it is: one line when it is known, a question when it is not. -->
          @if (c.sure && !choosing()) {
            <button type="button" class="text-sm font-medium text-ink-600 underline" (click)="choosing.set(true)">{{ 'IMPORT.CHECK.NOT_THIS' | translate }}</button>
          } @else {
            <div class="flex flex-wrap gap-2" role="group" [attr.aria-label]="'IMPORT.CHECK.WHAT' | translate">
              @for (k of kinds(); track k) {
                <button type="button" class="btn btn-sm" [class.btn-primary]="k === c.kind && !!kind()" [class.btn-secondary]="k !== c.kind || !kind()" [attr.aria-pressed]="k === c.kind" (click)="choose(k)">
                  {{ 'IMPORT.KINDS.' + k + '.NAME' | translate }}
                </button>
              }
            </div>
          }
          @if (c.sheets.length > 1) {
            <label class="flex flex-wrap items-center gap-2 text-sm text-ink-700">{{ 'IMPORT.CHECK.SHEET' | translate }}
              <select class="select w-auto" [ngModel]="c.sheet" (ngModelChange)="chooseSheet($event)">
                @for (s of c.sheets; track s.index) { <option [ngValue]="s.index">{{ s.name || (('IMPORT.CHECK.TABLE' | translate) + ' ' + (s.index + 1)) }} ({{ s.lines }})</option> }
              </select></label>
          }

          <!-- The answer in three figures; each opens its lines. -->
          <div class="grid gap-3 sm:grid-cols-3">
            <button type="button" class="tally" [class.is-open]="tab() === 'ready'" [attr.aria-pressed]="tab() === 'ready'" (click)="tab.set('ready')" data-testid="tally-ready">
              <app-icon name="check-circle" [size]="22" class="text-petrol-700" />
              <span><b class="tnum">{{ c.counts.ready + c.counts.update }}</b> {{ 'IMPORT.CHECK.READY' | translate }}<small>{{ 'IMPORT.CHECK.READY_HINT' | translate }}</small></span>
            </button>
            <button type="button" class="tally" [class.is-open]="tab() === 'exists'" [attr.aria-pressed]="tab() === 'exists'" (click)="tab.set('exists')" data-testid="tally-exists">
              <app-icon name="copy" [size]="22" class="text-ink-500" />
              <span><b class="tnum">{{ c.counts.exists }}</b> {{ 'IMPORT.CHECK.EXISTS' | translate }}<small>{{ 'IMPORT.CHECK.EXISTS_HINT' | translate }}</small></span>
            </button>
            <button type="button" class="tally" [class.is-open]="tab() === 'problem'" [class.has-problem]="c.counts.problem > 0" [attr.aria-pressed]="tab() === 'problem'" (click)="tab.set('problem')" data-testid="tally-problem">
              <app-icon name="alert-triangle" [size]="22" />
              <span><b class="tnum">{{ c.counts.problem }}</b> {{ 'IMPORT.CHECK.PROBLEM' | translate }}<small>{{ 'IMPORT.CHECK.PROBLEM_HINT' | translate }}</small></span>
            </button>
          </div>

          @if (c.kind === 'APPOINTMENTS' && mayAddPatients() && (c.missingPatients > 0 || createPatients())) {
            <label class="offer"><input type="checkbox" [ngModel]="createPatients()" (ngModelChange)="set({ createPatients: $event })" />
              <span><b>{{ c.missingPatients > 0 ? counted(translate, 'IMPORT.CHECK.ADD_PATIENTS', c.missingPatients) : ('IMPORT.CHECK.ADD_PATIENTS_ON' | translate) }}</b>
                <small>{{ 'IMPORT.CHECK.ADD_PATIENTS_HINT' | translate }}</small></span></label>
          }
          @if (c.kind === 'TREATMENTS' && (c.priceChanges > 0 || updateExisting())) {
            <label class="offer"><input type="checkbox" [ngModel]="updateExisting()" (ngModelChange)="set({ updateExisting: $event })" />
              <span><b>{{ 'IMPORT.CHECK.NEW_PRICES' | translate }}</b><small>{{ 'IMPORT.CHECK.NEW_PRICES_HINT' | translate }}</small></span></label>
          }

          <!-- The lines. -->
          @if (tab() === 'problem' && c.counts.problem > 0) {
            <div>
              <p class="mb-3 text-sm text-ink-700">{{ 'IMPORT.CHECK.FIX_HINT' | translate }}
                <button type="button" class="font-semibold text-ink-900 underline" (click)="download()">{{ 'IMPORT.CHECK.DOWNLOAD' | translate }}</button></p>
              <ul class="divide-y divide-ink-100 rounded-xl border border-ink-200">
                @for (l of lines(); track l.number) {
                  <li class="px-4 py-3" [attr.data-line]="l.number">
                    <div class="flex flex-wrap items-baseline justify-between gap-2">
                      <p class="min-w-0 text-sm text-ink-600"><span class="font-semibold text-ink-900">{{ 'IMPORT.CHECK.LINE' | translate: { n: l.number } }}</span> · {{ about(l) }}</p>
                      <button type="button" class="btn btn-ghost btn-sm" (click)="remove(l.number)">{{ 'IMPORT.CHECK.REMOVE' | translate }}</button>
                    </div>
                    <div class="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      @for (f of toFix(l); track f.key) {
                        <label class="field"><span class="label">{{ f.label }}</span>
                          <input class="input input-invalid" [name]="f.key + l.number" [ngModel]="l.raw[f.key] ?? ''" [ngModelOptions]="{ updateOn: 'blur' }"
                                 (ngModelChange)="correct(l.number, f.key, $event)" (keydown.enter)="$any($event.target).blur()" [attr.aria-describedby]="'why-' + l.number + f.key" />
                          <span class="error-text" [id]="'why-' + l.number + f.key">{{ f.why }}</span></label>
                      }
                    </div>
                  </li>
                }
              </ul>
            </div>
          } @else if (lines().length > 0) {
            <div class="table-wrap border border-ink-200"><div class="table-scroll max-h-[26rem]" tabindex="0" role="region" [attr.aria-label]="'IMPORT.CHECK.TABLE' | translate">
              <table class="data-table">
                <thead><tr>
                  <th scope="col">{{ 'IMPORT.CHECK.LINE_SHORT' | translate }}</th>
                  @for (f of shownFields(); track f.key) { <th scope="col">{{ f.label }}</th> }
                </tr></thead>
                <tbody>
                  @for (l of lines(); track l.number) {
                    <tr>
                      <td class="tnum text-ink-500">{{ l.number }}</td>
                      @for (f of shownFields(); track f.key) { <td class="max-w-[16rem] truncate" [title]="value(f.key, l)">{{ value(f.key, l) }}</td> }
                    </tr>
                    @if (l.messages.length || l.status === 'REMOVED') {
                      <tr class="remark"><td></td><td class="whitespace-normal" [attr.colspan]="shownFields().length">
                        @for (m of l.messages; track $index) { <p><app-icon name="info" [size]="13" class="me-1 inline-block align-text-bottom" />{{ m.text }}</p> }
                        @if (l.status === 'REMOVED') { <button type="button" class="btn btn-secondary btn-sm" (click)="putBack(l.number)">{{ 'IMPORT.CHECK.PUT_BACK' | translate }}</button> }
                      </td></tr>
                    }
                  }
                </tbody>
              </table>
            </div></div>
            @if (more() > 0) { <p class="text-sm text-ink-500">{{ 'IMPORT.CHECK.MORE' | translate: { count: more() } }}</p> }
          } @else {
            <p class="rounded-xl bg-ink-50 px-4 py-6 text-center text-sm text-ink-600">{{ 'IMPORT.CHECK.NONE_' + tab().toUpperCase() | translate }}</p>
          }

          <div class="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            @if (namesExample(); as e) {
              <p class="text-ink-700">{{ 'IMPORT.CHECK.NAMES' | translate: e }}
                <button type="button" class="font-semibold text-ink-900 underline" (click)="set({ swapNames: !swapNames() })">{{ 'IMPORT.CHECK.SWAP' | translate }}</button></p>
            }
            @if (c.counts.removed > 0) {
              <button type="button" class="text-ink-600 underline" (click)="tab.set('removed')">{{ counted(translate, 'IMPORT.CHECK.REMOVED', c.counts.removed) }}</button>
            }
          </div>

          <!-- The file's columns: closed when there is nothing to say about them. -->
          <details class="rounded-xl border border-ink-200" [open]="columnsOpen()" (toggle)="columnsOpen.set($any($event.target).open)">
            <summary class="cursor-pointer px-4 py-3 text-sm font-semibold text-ink-900">
              {{ 'IMPORT.COLUMNS.TITLE' | translate }}
              <span class="font-normal text-ink-600">
                @if (unused().length) { · {{ 'IMPORT.COLUMNS.UNUSED' | translate: { names: unusedNames() } }} } @else { · {{ 'IMPORT.COLUMNS.ALL' | translate }} }
              </span>
            </summary>
            <div class="border-t border-ink-100 px-4 py-3">
              <p class="mb-3 text-sm text-ink-600">{{ 'IMPORT.COLUMNS.HINT' | translate }}</p>
              <ul class="divide-y divide-ink-100">
                @for (col of c.columns; track col.index) {
                  <li class="grid items-center gap-2 py-2 sm:grid-cols-[1fr_auto_1fr]">
                    <div class="min-w-0"><p class="truncate font-medium text-ink-900">{{ title(col) }}</p><p class="truncate text-xs text-ink-500">{{ col.samples.join(' · ') }}</p></div>
                    <app-icon name="arrow-right" [size]="14" class="hidden text-ink-400 rtl:rotate-180 sm:block" />
                    @if (col.reserved) {
                      <p class="text-sm text-ink-600"><app-icon name="lock" [size]="13" class="me-1 inline-block align-text-bottom" />{{ 'IMPORT.COLUMNS.RESERVED' | translate }}</p>
                    } @else {
                      <select class="select" [attr.aria-label]="title(col)" [ngModel]="col.field ?? ''" (ngModelChange)="map(col.index, $event)">
                        <option value="">{{ 'IMPORT.COLUMNS.NOT_USED' | translate }}</option>
                        @for (f of c.fields; track f.key) { <option [value]="f.key">{{ f.label }}</option> }
                      </select>
                    }
                  </li>
                }
              </ul>
            </div>
          </details>
        </div>

        <div class="go-bar">
          <p class="min-w-0 text-sm text-ink-600">
            @if (busy()) { <app-loader class="me-1.5" [size]="16" />{{ 'IMPORT.CHECK.RECHECKING' | translate }} }
            @else if (c.counts.problem > 0 && toAdd() > 0) { {{ counted(translate, 'IMPORT.CHECK.LEFT_OUT', c.counts.problem) }} }
            @else { {{ 'IMPORT.CHECK.UNDO_LATER' | translate }} }
          </p>
          <button type="button" class="btn btn-primary btn-lg" [disabled]="busy() || starting() || toAdd() === 0 || (!c.sure && !kind())" (click)="go()" data-testid="import-go">
            <app-icon name="check" [size]="18" />{{ !c.sure && !kind() ? ('IMPORT.CHECK.CHOOSE_FIRST' | translate) : counted(translate, 'IMPORT.GO.' + c.kind, toAdd()) }}
          </button>
        </div>
      } @else {
        <app-loader block />
      }
    </section>
  `,
  styles: [`
    .tally {
      display: flex; align-items: flex-start; gap: 0.75rem; padding: 0.875rem 1rem; text-align: start;
      border: 1px solid rgb(var(--ink-200)); border-radius: var(--radius-xl); background: var(--surface); color: rgb(var(--ink-700));
    }
    .tally:hover { border-color: rgb(var(--ink-400)); }
    .tally.is-open { border-color: rgb(var(--ink-900)); box-shadow: inset 0 0 0 1px rgb(var(--ink-900)); }
    .tally b { font-size: var(--text-xl); color: rgb(var(--ink-900)); }
    .tally small, .offer small { display: block; font-size: var(--text-sm); font-weight: 400; color: rgb(var(--ink-600)); }
    .tally.has-problem { color: var(--status-critical-text); }
    .tally.has-problem b { color: var(--status-critical-text); }
    .offer { display: flex; align-items: flex-start; gap: 0.75rem; padding: 0.875rem 1rem; border-radius: var(--radius-xl); background: rgb(var(--ink-50)); cursor: pointer; color: rgb(var(--ink-900)); }
    .offer input { margin-top: 0.25rem; }
    .remark td { padding-top: 0; border-top: 0; font-size: var(--text-sm); color: rgb(var(--ink-700)); }
    tr:has(+ .remark) td { border-bottom: 0; }
    .go-bar {
      position: sticky; bottom: 0; z-index: 5; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem;
      padding: 0.875rem 1.25rem; border-top: 1px solid rgb(var(--ink-200)); background: var(--surface);
      border-end-start-radius: var(--radius-card); border-end-end-radius: var(--radius-card);
    }
  `],
})
export class ImportCheckComponent implements OnInit {
  private readonly imports = inject(ImportApi);
  private readonly errors = inject(ApiErrors);
  private readonly permissions = inject(PermissionService);
  protected readonly translate = inject(TranslateService);
  protected readonly counted = counted;

  readonly file = input.required<File>();
  readonly kinds = input.required<ImportKind[]>();
  readonly starting = input(false);
  readonly cancelled = output<void>();
  /** The first reading failed: the server's words on what to do with the file. */
  readonly refused = output<unknown>();
  readonly started = output<{ options: ImportOptions; problems: number }>();

  protected readonly check = signal<ImportCheck | null>(null);
  protected readonly busy = signal(false);
  protected readonly tab = signal<Tab>('ready');
  protected readonly choosing = signal(false);
  protected readonly columnsOpen = signal(false);

  private readonly options = signal<ImportOptions>({});
  protected readonly kind = computed(() => this.options().kind);
  protected readonly createPatients = computed(() => !!this.options().createPatients);
  protected readonly updateExisting = computed(() => !!this.options().updateExisting);
  protected readonly swapNames = computed(() => !!this.options().swapNames);
  private latest = 0;

  protected readonly toAdd = computed(() => (this.check()?.counts.ready ?? 0) + (this.check()?.counts.update ?? 0));
  protected readonly lines = computed(() => (this.check()?.lines ?? []).filter(l => TAB_OF[l.status] === this.tab()));
  /** Lines of this tab beyond those the server sends to look at. */
  protected readonly more = computed(() => {
    const n = this.check()?.counts;
    if (!n) return 0;
    const all = { ready: n.ready + n.update, exists: n.exists, problem: n.problem, removed: n.removed }[this.tab()];
    return all - this.lines().length;
  });
  protected readonly shownFields = computed(() => {
    const c = this.check();
    if (!c) return [];
    const used = new Set(this.lines().flatMap(l => Object.keys(this.cells(l))));
    const first = FIRST[c.kind] ?? [];
    const rank = (key: string) => (first.includes(key) ? first.indexOf(key) : first.length);
    return c.fields.filter(f => used.has(f.key)).sort((a, b) => rank(a.key) - rank(b.key));
  });
  protected readonly unused = computed(() => (this.check()?.columns ?? []).filter(c => !c.field || c.reserved));
  protected readonly unusedNames = computed(() => this.unused().map(c => this.title(c)).join(', '));
  /** "Nom : ALAOUI, Prénom : Fatima", from the first line: the one mistake that is easy to see and tedious to undo. */
  protected readonly namesExample = computed(() => {
    if (this.check()?.kind !== 'PATIENTS') return null;
    const l = this.check()?.lines.find(x => x.values['lastName'] && x.values['firstName']);
    return l ? { last: l.values['lastName'], first: l.values['firstName'] } : null;
  });

  ngOnInit(): void {
    void this.recheck();
  }

  protected mayAddPatients(): boolean {
    return this.permissions.can('PATIENT_WRITE');
  }

  private async recheck(): Promise<void> {
    const mine = ++this.latest;
    this.busy.set(true);
    try {
      const found = await this.imports.check(this.file(), this.options());
      if (mine !== this.latest) return;
      const first = !this.check();
      this.check.set(found);
      const n = found.counts;
      if (first) {
        this.columnsOpen.set(n.ready + n.update + n.exists === 0);
        if (n.ready + n.update === 0) this.tab.set(n.problem > 0 ? 'problem' : 'exists');
      } else if (this.tab() === 'problem' && n.problem === 0) {
        this.tab.set('ready');
      }
    } catch (e) {
      if (mine !== this.latest) return;
      if (this.check()) this.errors.report(e);
      else this.refused.emit(e);
    } finally {
      if (mine === this.latest) this.busy.set(false);
    }
  }

  protected set(change: Partial<ImportOptions>): void {
    this.options.update(o => ({ ...o, ...change }));
    void this.recheck();
  }

  /** Another kind has other fields: the columns are recognised anew. */
  protected choose(kind: ImportKind): void {
    this.choosing.set(false);
    this.tab.set('ready');
    this.set({ kind, mapping: undefined, corrections: undefined, removed: undefined });
  }

  protected chooseSheet(sheet: number): void {
    this.tab.set('ready');
    this.set({ sheet, mapping: undefined, corrections: undefined, removed: undefined });
  }

  /** The whole mapping is sent, so the columns recognised so far stay as they are; a field is filled by one column. */
  protected map(index: number, field: string): void {
    const mapping: Record<string, string> = {};
    for (const c of this.check()?.columns ?? []) mapping[c.index] = c.index === index ? field : c.field === field ? '' : c.field ?? '';
    this.set({ mapping, kind: this.check()?.kind });
  }

  protected correct(line: number, field: string, value: string): void {
    const corrections = { ...this.options().corrections };
    corrections[line] = { ...corrections[line], [field]: value };
    this.set({ corrections });
  }

  protected remove(line: number): void {
    this.set({ removed: [...(this.options().removed ?? []), line] });
  }

  protected putBack(line: number): void {
    this.set({ removed: (this.options().removed ?? []).filter(n => n !== line) });
  }

  /** The fields a line cannot do without, each with what is wrong with it. */
  protected toFix(line: ImportCheckedLine): { key: string; label: string; why: string }[] {
    return line.messages.filter(m => m.blocking && m.field).map(m => ({ key: m.field, label: this.label(m.field), why: m.text }));
  }

  /** What the line does say, to recognise it by. */
  protected about(line: ImportCheckedLine): string {
    const wrong = new Set(line.messages.filter(m => m.blocking).map(m => m.field));
    return Object.entries(line.raw).filter(([key]) => !wrong.has(key)).slice(0, 5).map(([, v]) => v).join(' · ') || '…';
  }

  private label(key: string): string {
    return this.check()?.fields.find(f => f.key === key)?.label ?? key;
  }

  protected title(column: ImportFileColumn): string {
    return column.title || this.translate.instant('IMPORT.COLUMNS.UNNAMED', { n: column.index + 1 });
  }

  private cells(line: ImportCheckedLine): Record<string, string> {
    return Object.keys(line.values).length ? line.values : line.raw;
  }

  protected value(key: string, line: ImportCheckedLine): string {
    const v = this.cells(line)[key] ?? '';
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
    if (key === 'gender' && (v === 'M' || v === 'F')) return this.translate.instant('IMPORT.SEX.' + v);
    if (key === 'status' && /^[A-Z_]+$/.test(v)) return this.translate.instant('IMPORT.VISIT.' + v);
    if (key === 'category' && this.check()?.kind === 'STOCK' && /^[A-Z_]+$/.test(v)) return this.translate.instant('STOCK.CATEGORIES.' + v);
    if (key === 'type' && (v === 'LAB' || v === 'SUPPLIER')) return this.translate.instant('IMPORT.SUPPLIER.' + v);
    return v;
  }

  protected async download(): Promise<void> {
    try {
      saveBlob(await this.imports.problems(this.file(), this.options()), this.translate.instant('IMPORT.CHECK.DOWNLOAD_NAME') + '.xlsx');
    } catch (e) {
      this.errors.report(e);
    }
  }

  protected go(): void {
    const options = this.options();
    // The kind on screen is the one the person agreed to.
    this.started.emit({ options: { ...options, kind: options.kind ?? this.check()?.kind, sheet: this.check()?.sheet }, problems: this.check()?.counts.problem ?? 0 });
  }
}
