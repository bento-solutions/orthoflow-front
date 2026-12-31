import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ApiErrors } from '../../../core/services/api-error.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { ImportApi, ImportJob, ImportKind, ImportKindInfo, ImportOptions } from '../../../core/services/import-api.service';
import { ToastService } from '../../../core/services/toast.service';
import { loadable } from '../../../core/utils/loadable';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { IconComponent, IconName } from '../../../shared/ui/icon.component';
import { LoaderComponent } from '../../../shared/ui/loader.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { ImportCheckComponent } from './import-check.component';
import { counted, saveBlob } from './import-text';
import { PhoneScreenService } from '../../../core/services/phone-screen.service';

const MAX_BYTES = 15 * 1024 * 1024;

const KIND_ICON: Record<ImportKind, IconName> = {
  PATIENTS: 'users', APPOINTMENTS: 'calendar', TREATMENTS: 'receipt', STOCK: 'box', SUPPLIERS: 'building',
};
/** Where to see what came in. */
const KIND_PATH: Record<ImportKind, string> = {
  PATIENTS: '/patients', APPOINTMENTS: '/schedule', TREATMENTS: '/treatments', STOCK: '/stock', SUPPLIERS: '/stock',
};
const WHERE = ['SOFTWARE', 'EXCEL', 'PHONE', 'CALENDAR', 'PAPER'] as const;

/**
 * Settings › Import, for someone who has a file and no idea what a column mapping is. One place to
 * drop it, whatever it is; Vocaldent says what it found; one button adds it; one button takes it back.
 */
@Component({
  selector: 'app-import-settings',
  standalone: true,
  imports: [FormsModule, RouterLink, TranslateModule, AppDatePipe, IconComponent, LoaderComponent, ModalComponent, ImportCheckComponent],
  host: { '(document:dragover)': 'over($event)', '(document:dragleave)': 'left($event)', '(document:drop)': 'dropped($event)' },
  template: `
    @if (job(); as j) {
      <section class="card" aria-live="polite">
        <div class="empty">
          @if (j.status === 'RUNNING') {
            <app-loader [size]="44" />
            <h2 class="empty-title">{{ 'IMPORT.RUN.TITLE' | translate }}</h2>
            <progress class="run" [value]="done(j)" [max]="j.total" [attr.aria-label]="'IMPORT.RUN.TITLE' | translate"></progress>
            <p class="empty-text"><span class="tnum">{{ 'IMPORT.RUN.PROGRESS' | translate: { done: done(j), total: j.total } }}</span><br />{{ 'IMPORT.RUN.LEAVE' | translate }}</p>
          } @else if (j.status === 'UNDONE') {
            <span class="empty-icon" aria-hidden="true"><app-icon name="undo" [size]="22" /></span>
            <h2 class="empty-title">{{ 'IMPORT.UNDO.DONE' | translate }}</h2>
            <p class="empty-text">{{ undoneText(j) }}</p>
            <button type="button" class="btn btn-primary" (click)="again()">{{ 'IMPORT.DONE.ANOTHER' | translate }}</button>
          } @else {
            <span class="empty-icon" aria-hidden="true"><app-icon [name]="j.status === 'DONE' && !j.failed ? 'check-circle' : 'alert-triangle'" [size]="22" /></span>
            <h2 class="text-xl font-bold text-ink-900" data-testid="import-done">{{ outcome(j) }}</h2>
            <div class="empty-text space-y-1">
              @if (j.status === 'INTERRUPTED') { <p>{{ 'IMPORT.DONE.INTERRUPTED' | translate }}</p> }
              @if (j.existing > 0) { <p>{{ counted(translate, 'IMPORT.DONE.EXISTING', j.existing) }}</p> }
              @if (j.leftOut > 0) { <p>{{ counted(translate, 'IMPORT.DONE.LEFT_OUT', j.leftOut) }}</p> }
              @if (j.failed > 0) { <p>{{ 'IMPORT.DONE.FAILED' | translate: { count: j.failed, lines: j.failedLines.slice(0, 20).join(', ') } }}</p> }
            </div>
            <div class="flex flex-wrap justify-center gap-2">
              <a class="btn btn-primary" [routerLink]="path[j.kind]">{{ 'IMPORT.DONE.SEE_' + j.kind | translate }}</a>
              @if (problemsLeft() > 0) { <button type="button" class="btn btn-secondary" (click)="downloadProblems()"><app-icon name="download" [size]="16" />{{ 'IMPORT.DONE.DOWNLOAD' | translate }}</button> }
              <button type="button" class="btn btn-secondary" (click)="again()">{{ 'IMPORT.DONE.ANOTHER' | translate }}</button>
            </div>
            @if (j.undoable) { <button type="button" class="text-sm text-ink-600 underline" [disabled]="undoing()" (click)="undo(j)">{{ 'IMPORT.UNDO.ASK' | translate }}</button> }
          }
        </div>
      </section>
    } @else if (file(); as f) {
      <app-import-check [file]="f" [kinds]="allowed()" [starting]="starting()" (cancelled)="again()" (refused)="refused($event)" (started)="start($event)" />
    } @else {
      <section class="card">
        <div class="card-head">
          <div>
            <h2 class="text-lg font-bold text-ink-900">{{ 'IMPORT.TITLE' | translate }}</h2>
            <p class="text-sm text-ink-600">{{ 'IMPORT.HINT' | translate }}</p>
          </div>
        </div>
        <div class="px-5 pb-5">
          @if (problem(); as p) {
            <div class="mb-4 flex items-start gap-3 rounded-xl border border-ink-200 bg-ink-50 px-4 py-3" role="alert" data-testid="import-refused">
              <app-icon name="alert-triangle" [size]="20" class="mt-0.5 text-ink-900" />
              <p class="text-base text-ink-900">{{ p }}</p>
            </div>
          }
          <label class="drop" [class.is-over]="hovering()">
            <input type="file" class="sr-only" (change)="picked($event)" data-testid="import-file" />
            <span class="empty-icon" aria-hidden="true"><app-icon name="upload" [size]="24" /></span>
            <span class="text-lg font-bold text-ink-900">{{ 'IMPORT.DROP' | translate }}</span>
            <span class="btn btn-primary btn-lg" aria-hidden="true">{{ (phone() ? 'IMPORT.CHOOSE_PHONE' : 'IMPORT.CHOOSE') | translate }}</span>
            <span class="text-sm text-ink-600">{{ 'IMPORT.FORMATS' | translate }}</span>
          </label>
          <p class="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-ink-600">
            <span><app-icon name="shield" [size]="15" class="me-1 inline-block align-text-bottom" />{{ 'IMPORT.SAFE' | translate }}</span>
            <button type="button" class="btn btn-ghost btn-sm" (click)="pasting.set(true)"><app-icon name="clipboard" [size]="15" />{{ 'IMPORT.PASTE.OPEN' | translate }}</button>
          </p>
        </div>
      </section>

      <div class="mt-6 grid gap-6 lg:grid-cols-2">
        <section class="card">
          <div class="card-head"><h2 class="text-base font-bold text-ink-900">{{ 'IMPORT.WHERE.TITLE' | translate }}</h2></div>
          <div class="divide-y divide-ink-100 px-5 pb-3">
            @for (w of where; track w) {
              <details class="py-3">
                <summary class="cursor-pointer font-medium text-ink-900">{{ 'IMPORT.WHERE.' + w + '_Q' | translate }}</summary>
                <p class="mt-2 whitespace-pre-line text-sm text-ink-700">{{ 'IMPORT.WHERE.' + w + '_A' | translate }}</p>
              </details>
            }
          </div>
        </section>
        <section class="card">
          <div class="card-head"><div><h2 class="text-base font-bold text-ink-900">{{ 'IMPORT.TEMPLATES.TITLE' | translate }}</h2>
            <p class="text-sm text-ink-600">{{ 'IMPORT.TEMPLATES.HINT' | translate }}</p></div></div>
          <ul class="divide-y divide-ink-100 pb-2">
            @for (k of allowed(); track k) {
              <li class="flex items-center gap-3 px-5 py-2.5">
                <app-icon [name]="icon[k]" [size]="18" class="text-ink-500" />
                <span class="flex-1 font-medium text-ink-900">{{ 'IMPORT.KINDS.' + k + '.NAME' | translate }}</span>
                <button type="button" class="btn btn-secondary btn-sm" (click)="template(k)" [attr.aria-label]="('IMPORT.TEMPLATES.GET' | translate) + ' : ' + ('IMPORT.KINDS.' + k + '.NAME' | translate)">
                  <app-icon name="download" [size]="14" />{{ 'IMPORT.TEMPLATES.GET' | translate }}</button>
              </li>
            } @empty { @if (kinds.loading()) { <li><app-loader block /></li> } }
          </ul>
        </section>
      </div>

      @if (history.data().length > 0) {
        <section class="card mt-6">
          <div class="card-head"><h2 class="text-base font-bold text-ink-900">{{ 'IMPORT.HISTORY.TITLE' | translate }}</h2></div>
          <ul class="divide-y divide-ink-100 pb-2" data-testid="import-history">
            @for (j of history.data(); track j.id) {
              <li class="flex flex-wrap items-center gap-3 px-5 py-3">
                <app-icon [name]="icon[j.kind]" [size]="18" class="text-ink-500" />
                <div class="min-w-0 flex-1">
                  <p class="font-medium text-ink-900">{{ j.status === 'RUNNING' ? ('IMPORT.RUN.TITLE' | translate) : outcome(j) }}
                    @if (j.status === 'UNDONE') { <span class="pill pill-idle ms-1">{{ 'IMPORT.HISTORY.UNDONE' | translate }}</span> }
                    @if (j.status === 'INTERRUPTED') { <span class="pill pill-attention ms-1">{{ 'IMPORT.HISTORY.INTERRUPTED' | translate }}</span> }</p>
                  <p class="truncate text-sm text-ink-600">{{ j.startedAt | appDate: 'datetime' }} · {{ j.startedBy }} · {{ j.fileName }}</p>
                </div>
                @if (j.undoable) { <button type="button" class="btn btn-secondary btn-sm" [disabled]="undoing()" (click)="undo(j)"><app-icon name="undo" [size]="14" />{{ 'IMPORT.UNDO.BUTTON' | translate }}</button> }
              </li>
            }
          </ul>
        </section>
      }
    }

    <app-modal [open]="pasting()" [title]="'IMPORT.PASTE.TITLE' | translate" size="lg" (closed)="pasting.set(false)">
      <p class="mb-3 text-sm text-ink-700">{{ 'IMPORT.PASTE.HINT' | translate }}</p>
      <textarea class="textarea mono h-56 w-full whitespace-pre" name="pasted" [attr.aria-label]="'IMPORT.PASTE.TITLE' | translate" [placeholder]="'IMPORT.PASTE.PLACEHOLDER' | translate" [ngModel]="pasted()" (ngModelChange)="pasted.set($event)"></textarea>
      <div modal-footer>
        <button type="button" class="btn btn-secondary" (click)="pasting.set(false)">{{ 'COMMON.CANCEL' | translate }}</button>
        <button type="button" class="btn btn-primary" [disabled]="!pasted().trim()" (click)="usePasted()">{{ 'IMPORT.PASTE.GO' | translate }}</button>
      </div>
    </app-modal>
  `,
  styles: [`
    .drop {
      display: flex; flex-direction: column; align-items: center; gap: 0.875rem; padding: 2.75rem 1.5rem; text-align: center; cursor: pointer;
      border: 2px dashed rgb(var(--ink-300)); border-radius: var(--radius-xl); transition: border-color 0.15s, background 0.15s;
    }
    .drop:hover, .drop.is-over { border-color: rgb(var(--ink-900)); background: rgb(var(--ink-50)); }
    .drop:focus-within { outline: 2px solid rgb(var(--ink-900)); outline-offset: 2px; }
    .run { width: min(24rem, 100%); height: 0.625rem; }
  `],
})
export class ImportSettingsComponent {
  private readonly imports = inject(ImportApi);
  private readonly errors = inject(ApiErrors);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(ToastService);
  protected readonly phone = inject(PhoneScreenService).phone;
  protected readonly translate = inject(TranslateService);
  protected readonly counted = counted;
  protected readonly icon = KIND_ICON;
  protected readonly path = KIND_PATH;
  protected readonly where = WHERE;

  protected readonly kinds = loadable<ImportKindInfo[]>([]);
  protected readonly history = loadable<ImportJob[]>([]);
  protected readonly allowed = computed(() => this.kinds.data().filter(k => k.allowed).map(k => k.kind));

  protected readonly file = signal<File | null>(null);
  protected readonly job = signal<ImportJob | null>(null);
  /** What the server said of a file it could not take: stays on the page, unlike a toast. */
  protected readonly problem = signal('');
  protected readonly problemsLeft = signal(0);
  protected readonly starting = signal(false);
  protected readonly undoing = signal(false);
  protected readonly hovering = signal(false);
  protected readonly pasting = signal(false);
  protected readonly pasted = signal('');
  private options: ImportOptions = {};
  private timer: ReturnType<typeof setTimeout> | undefined;
  private gone = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.gone = true;
      clearTimeout(this.timer);
    });
    void this.kinds.load(() => this.imports.kinds());
    void this.history.load(() => this.imports.list()).then(() => {
      // Back on the page while one runs: it is shown where it is.
      const running = this.history.data().find(j => j.status === 'RUNNING');
      if (running && !this.file() && !this.job()) this.follow(running);
    });
  }

  // ── Choosing a file ──

  protected over(e: DragEvent): void {
    if (!e.dataTransfer?.types.includes('Files')) return;
    // Without this the browser would open the file in place of the app.
    e.preventDefault();
    this.hovering.set(true);
  }

  protected left(e: DragEvent): void {
    if (!e.relatedTarget) this.hovering.set(false);
  }

  protected dropped(e: DragEvent): void {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    this.hovering.set(false);
    const file = e.dataTransfer.files[0];
    if (file && !this.job() && !this.starting()) this.open(file);
  }

  protected picked(e: Event): void {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    // The same file can be chosen again after it was corrected.
    input.value = '';
    if (file) this.open(file);
  }

  private open(file: File): void {
    this.problem.set('');
    if (file.size > MAX_BYTES) {
      this.file.set(null);
      this.problem.set(this.translate.instant('IMPORT.TOO_BIG'));
      return;
    }
    // A new check starts clean, also when one is already on screen.
    this.file.set(null);
    setTimeout(() => this.file.set(file));
  }

  protected usePasted(): void {
    this.pasting.set(false);
    this.open(new File([this.pasted()], this.translate.instant('IMPORT.PASTE.NAME') + '.txt', { type: 'text/plain' }));
    this.pasted.set('');
  }

  protected refused(error: unknown): void {
    this.file.set(null);
    this.problem.set(this.errors.message(error));
  }

  protected template(kind: ImportKind): void {
    this.imports.template(kind).catch(e => this.errors.report(e));
  }

  // ── Importing ──

  protected async start({ options, problems }: { options: ImportOptions; problems: number }): Promise<void> {
    const file = this.file();
    if (!file || this.starting()) return;
    this.starting.set(true);
    this.options = options;
    try {
      const job = await this.imports.start(file, options);
      this.problemsLeft.set(problems);
      this.follow(job);
    } catch (e) {
      this.errors.report(e);
    } finally {
      this.starting.set(false);
    }
  }

  private follow(job: ImportJob): void {
    if (this.gone) return;
    this.job.set(job);
    if (job.status !== 'RUNNING') {
      void this.history.load(() => this.imports.list(), { silent: true });
      return;
    }
    this.timer = setTimeout(async () => {
      try {
        this.follow(await this.imports.job(job.id));
      } catch {
        // The import goes on without us; the next question will find it.
        this.follow(job);
      }
    }, 900);
  }

  protected done(j: ImportJob): number {
    return j.created + j.updated + j.failed;
  }

  protected outcome(j: ImportJob): string {
    const parts = [];
    if (j.created > 0 || j.updated === 0) parts.push(counted(this.translate, 'IMPORT.ADDED.' + j.kind, j.created));
    if (j.updated > 0) parts.push(counted(this.translate, 'IMPORT.UPDATED', j.updated));
    return parts.join(', ');
  }

  protected again(): void {
    this.job.set(null);
    this.file.set(null);
    this.problem.set('');
    this.problemsLeft.set(0);
  }

  protected async downloadProblems(): Promise<void> {
    const file = this.file();
    if (!file) return;
    try {
      saveBlob(await this.imports.problems(file, this.options), this.translate.instant('IMPORT.CHECK.DOWNLOAD_NAME') + '.xlsx');
    } catch (e) {
      this.errors.report(e);
    }
  }

  // ── Taking it back ──

  protected async undo(j: ImportJob): Promise<void> {
    const yes = await this.confirm.confirm(this.translate.instant('IMPORT.UNDO.CONFIRM', { what: this.outcome(j) }), {
      title: this.translate.instant('IMPORT.UNDO.TITLE'), confirmLabel: this.translate.instant('IMPORT.UNDO.YES'), cancelLabel: this.translate.instant('IMPORT.UNDO.NO'), danger: true,
    });
    if (!yes || this.undoing()) return;
    this.undoing.set(true);
    try {
      const undone = await this.imports.undo(j.id);
      if (this.job()) this.job.set(undone);
      else this.toast.success(this.undoneText(undone), 8000);
      await this.history.load(() => this.imports.list(), { silent: true });
    } catch (e) {
      this.errors.report(e);
    } finally {
      this.undoing.set(false);
    }
  }

  protected undoneText(j: ImportJob): string {
    const text = counted(this.translate, 'IMPORT.UNDO.REMOVED', j.undoneRemoved);
    return j.undoneKept > 0 ? `${text} ${counted(this.translate, 'IMPORT.UNDO.KEPT', j.undoneKept)}` : text;
  }
}
