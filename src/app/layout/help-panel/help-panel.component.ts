import { Component, ElementRef, HostListener, Injector, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { filter, map, startWith } from 'rxjs';
import { Block, helpPageKey, noteBlocks } from '../../core/help/help-pages';
import { FirstRunService } from '../../core/help/first-run';
import { TOURS, TourService, tourFor } from '../../core/help/tours';
import { PermissionService } from '../../core/services/permission.service';
import { ApiErrors } from '../../core/services/api-error.service';
import { HelpAnswer, HelpApi, HelpNote } from '../../core/services/help-api.service';
import { HelpPanelService } from '../../core/services/help-panel.service';
import { CommandRegistryService } from '../../core/services/command-registry.service';
import { LanguageService } from '../../core/services/language.service';
import { IconComponent } from '../../shared/ui/icon.component';

/**
 * The help panel behind the "?" button: a box to ask a question, and the guided tours. Answers
 * come from the help notes (and, when the clinic has switched the assistant on, from the model
 * reading those notes); the panel says which, and never sends more than the question, the
 * language and which screen it was asked from.
 */
@Component({
  selector: 'app-help-panel',
  standalone: true,
  imports: [FormsModule, TranslateModule, IconComponent],
  template: `
    @if (help.open()) {
      <aside class="help-panel animate-scale-in fixed z-[var(--z-drawer)] flex flex-col rounded-card bg-card shadow-xl outline-none" role="dialog" aria-modal="false" [attr.aria-labelledby]="'help-title'" tabindex="-1" #panel>
        <header class="flex items-center gap-3 px-5 pb-3 pt-5">
          <span class="icon-circle h-9 w-9" aria-hidden="true"><app-icon name="help-circle" [size]="17" /></span>
          <div class="min-w-0 flex-1 leading-tight">
            <h2 id="help-title" class="text-md font-medium text-ink-900">{{ 'HELP.TITLE' | translate }}</h2>
            <p class="caption mt-0.5">{{ 'HELP.SUBTITLE' | translate }}</p>
          </div>
          <button type="button" class="btn btn-ghost btn-icon -me-1" (click)="help.hide()" [attr.aria-label]="'COMMON.CLOSE' | translate"><app-icon name="close" [size]="17" /></button>
        </header>

        <div class="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-3 pb-4">
          <!-- Ask: the question box first, because it is what the panel is for. -->
          <section aria-labelledby="ask-title" class="px-2">
            <h3 id="ask-title" class="sr-only">{{ 'HELP.ASK' | translate }}</h3>
            <form class="ask-box" (ngSubmit)="ask()">
              <label class="sr-only" for="help-question">{{ 'HELP.QUESTION' | translate }}</label>
              <textarea id="help-question" class="ask-input" rows="3" name="question" maxlength="500" [placeholder]="'HELP.ASK_PLACEHOLDER' | translate"
                [ngModel]="question()" (ngModelChange)="question.set($event)" (keydown.enter)="onEnter($event)"></textarea>
              <div class="flex items-center gap-2 px-3 pb-2.5">
                <span class="caption flex min-w-0 items-center gap-1"><app-icon name="shield" [size]="12" />{{ 'HELP.PRIVACY_SHORT' | translate }}</span>
                <button type="submit" class="btn btn-primary btn-icon ms-auto h-8 w-8 min-h-8" [disabled]="asking() || question().trim().length < 3"
                  [attr.aria-label]="(asking() ? 'HELP.ASKING' : 'HELP.SEND') | translate" [title]="(asking() ? 'HELP.ASKING' : 'HELP.SEND') | translate">
                  @if (asking()) { <span class="ask-spinner" aria-hidden="true"></span> } @else { <app-icon name="arrow-up-right" [size]="15" /> }
                </button>
              </div>
            </form>

            @if (!answer() && !asking()) {
              <div class="mt-3 flex flex-wrap gap-1.5" role="list" [attr.aria-label]="'HELP.SUGGESTIONS' | translate">
                @for (s of suggestions; track s) {
                  <button type="button" role="listitem" class="chip-suggest" (click)="askSuggestion(s)">{{ s | translate }}</button>
                }
              </div>
            }

            <div aria-live="polite">
              @if (answer(); as a) {
                <div class="mt-3 rounded-tab bg-surface p-4 shadow-xs" role="status">
                  <p class="caption mb-2 flex items-center gap-1.5">
                    <app-icon [name]="a.aiUsed ? 'sparkle' : 'file-text'" [size]="12" />
                    @if (a.aiUsed) { {{ 'HELP.AI_USED' | translate }} } @else { {{ 'HELP.FROM_NOTES' | translate }}@if (note(); as n) { · {{ n.title }} } }
                  </p>
                  @if (answerBlocks().length) {
                    @for (b of answerBlocks(); track $index) {
                      @if (b.kind === 'p') { <p class="mb-2 text-base leading-relaxed text-ink-900 last:mb-0">{{ b.text }}</p> }
                      @else { <ul class="mb-2 list-disc space-y-1 ps-5 text-base text-ink-900 last:mb-0">@for (i of b.items; track $index) { <li>{{ i }}</li> }</ul> }
                    }
                  } @else if (noteLoading()) {
                    <div class="space-y-2" aria-hidden="true"><div class="skeleton h-3 w-full"></div><div class="skeleton h-3 w-4/5"></div><div class="skeleton h-3 w-3/5"></div></div>
                  } @else {
                    <p class="text-base text-ink-700">{{ 'HELP.NO_ANSWER' | translate }}</p>
                  }
                  @if (a.notice && a.aiUsed) { <p class="caption mt-2">{{ a.notice }}</p> }
                  @if (related().length) {
                    <div class="mt-3 flex flex-wrap items-center gap-1.5">
                      <span class="caption me-0.5">{{ 'HELP.RELATED' | translate }}</span>
                      @for (r of related(); track r.pageKey) {
                        <button type="button" class="chip-suggest h-7" (click)="showNote(r.pageKey)">{{ r.title }}</button>
                      }
                    </div>
                  }
                  <button type="button" class="btn btn-ghost btn-sm -ms-2 mt-2" (click)="reset()"><app-icon name="refresh" [size]="13" /> {{ 'HELP.ASK_ANOTHER' | translate }}</button>
                </div>
              }
            </div>
          </section>

          <!-- Learn by doing: the guided tours, and the palette that finds everything. -->
          <section aria-labelledby="learn-title">
            <p id="learn-title" class="caption px-3 pb-1.5">{{ 'HELP.LEARN' | translate }}</p>
            <ul role="list" class="space-y-1">
              @if (pageTour()) {
                <li><button type="button" class="help-row" (click)="startTour('page')">
                  <span class="icon-circle" aria-hidden="true"><app-icon name="pointer" [size]="15" /></span>
                  <span class="min-w-0 flex-1"><span class="block text-base font-medium text-ink-900">{{ 'HELP.PAGE_TOUR' | translate }}</span><span class="caption block">{{ 'HELP.PAGE_TOUR_SUB' | translate }}</span></span>
                  <app-icon name="chevron-right" [size]="15" class="text-ink-500 rtl:rotate-180" />
                </button></li>
              }
              <li><button type="button" class="help-row" (click)="startTour('welcome')">
                <span class="icon-circle" aria-hidden="true"><app-icon name="play" [size]="15" /></span>
                <span class="min-w-0 flex-1"><span class="block text-base font-medium text-ink-900">{{ 'HELP.WELCOME_TOUR' | translate }}</span><span class="caption block">{{ 'HELP.WELCOME_TOUR_SUB' | translate }}</span></span>
                <app-icon name="chevron-right" [size]="15" class="text-ink-500 rtl:rotate-180" />
              </button></li>
              @if (canReplay()) {
                <li><button type="button" class="help-row" (click)="startTour('first-run')">
                  <span class="icon-circle" aria-hidden="true"><app-icon name="rotate-ccw" [size]="15" /></span>
                  <span class="min-w-0 flex-1"><span class="block text-base font-medium text-ink-900">{{ 'FIRST_RUN.REPLAY' | translate }}</span><span class="caption block">{{ 'HELP.REPLAY_SUB' | translate }}</span></span>
                  <app-icon name="chevron-right" [size]="15" class="text-ink-500 rtl:rotate-180" />
                </button></li>
              }
              <li><button type="button" class="help-row" (click)="openPalette()">
                <span class="icon-circle" aria-hidden="true"><app-icon name="search" [size]="15" /></span>
                <span class="min-w-0 flex-1"><span class="block text-base font-medium text-ink-900">{{ 'HELP.PALETTE' | translate }}</span><span class="caption block">{{ 'HELP.PALETTE_SUB' | translate }}</span></span>
                <kbd class="kbd" aria-hidden="true">{{ shortcut }}</kbd>
              </button></li>
            </ul>
          </section>
        </div>
      </aside>
    }
  `,
  styles: [`
    .help-panel { top: 4.5rem; inset-inline-end: 0.75rem; width: min(24rem, calc(100vw - 1.5rem)); max-height: calc(100dvh - 5.25rem); transform-origin: top right; }
    [dir='rtl'] .help-panel { transform-origin: top left; }
    .ask-box { border-radius: var(--radius-tab); background: var(--surface-raised); box-shadow: var(--shadow-xs); border: 1px solid transparent; transition: border-color var(--dur-1) var(--ease-out), box-shadow var(--dur-1) var(--ease-out); }
    .ask-box:focus-within { border-color: var(--action); box-shadow: 0 0 0 3px rgb(var(--petrol-500) / 0.15); }
    .ask-input { display: block; width: 100%; min-height: 4.5rem; resize: none; border: 0; background: transparent; padding: 0.875rem 1rem 0.375rem; font: inherit; font-size: var(--text-base); line-height: var(--leading-snug); color: var(--text); outline: none; }
    .ask-input::placeholder { color: var(--text-muted); }
    .ask-input:focus, .ask-input:focus-visible { outline: none; box-shadow: none; }
    .ask-spinner { width: 0.875rem; height: 0.875rem; border-radius: var(--radius-full); border: 2px solid rgb(var(--white) / 0.35); border-top-color: rgb(var(--white)); animation: help-spin 0.8s linear infinite; }
    @keyframes help-spin { to { transform: rotate(360deg); } }
    .chip-suggest { height: 1.875rem; padding-inline: 0.75rem; border-radius: var(--radius-full); background: rgb(var(--ink-900) / 0.05); font-size: var(--text-sm); font-weight: 500; color: var(--text); transition: background-color var(--dur-1) var(--ease-out); }
    .chip-suggest:hover { background: rgb(var(--ink-900) / 0.09); }
    .help-row { display: flex; align-items: center; gap: 0.75rem; width: 100%; padding: 0.625rem 0.75rem; border-radius: var(--radius-tab); text-align: start; transition: background-color var(--dur-1) var(--ease-out), box-shadow var(--dur-1) var(--ease-out); }
    .help-row:hover { background: var(--surface-raised); box-shadow: var(--shadow-xs); }
    .help-row:hover .icon-circle { background: var(--surface-inverse); color: var(--text-inverse); }
    .help-row:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    @media (prefers-reduced-motion: reduce) { .ask-spinner { animation: none; } }
  `],
})
export class HelpPanelComponent {
  protected readonly help = inject(HelpPanelService);
  private readonly api = inject(HelpApi);
  private readonly errors = inject(ApiErrors);
  private readonly language = inject(LanguageService);
  private readonly router = inject(Router);
  private readonly tours = inject(TourService);
  private readonly injector = inject(Injector);
  private readonly permissions = inject(PermissionService);
  private readonly commands = inject(CommandRegistryService);
  private readonly translate = inject(TranslateService);
  /** The getting-started guide is about the clinical screens, so it is offered to those who write in them. */
  protected readonly canReplay = computed(() => this.permissions.can('CLINICAL_WRITE'));
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private opener: HTMLElement | null = null;

  private readonly url = toSignal(this.router.events.pipe(filter(e => e instanceof NavigationEnd), map(() => this.router.url), startWith(this.router.url)), { initialValue: '/' });
  protected readonly pageKey = computed(() => helpPageKey(this.url()));
  protected readonly pageTour = computed(() => tourFor(this.url()));

  /** Questions people ask in their first weeks, one press from an answer. */
  protected readonly suggestions = ['HELP.SUGGEST.ADD_PATIENT', 'HELP.SUGGEST.BOOK', 'HELP.SUGGEST.INVOICE'] as const;
  /** ⌘K on a Mac, iPhone or iPad; Ctrl K everywhere else. */
  protected readonly shortcut = /Mac|iPhone|iPad|iPod/i.test((typeof navigator !== 'undefined' && (navigator.platform || navigator.userAgent)) || '') ? '⌘K' : 'Ctrl K';

  protected readonly question = signal('');
  protected readonly asking = signal(false);
  protected readonly answer = signal<HelpAnswer | null>(null);
  /** Without the assistant the server names the notes that match; the best one is shown as the answer. */
  protected readonly note = signal<HelpNote | null>(null);
  protected readonly noteLoading = signal(false);
  protected readonly answerBlocks = computed<Block[]>(() => noteBlocks(this.answer()?.answer || this.note()?.body || ''));
  /** The other matching notes, one press from being the answer. */
  protected readonly related = computed(() => {
    const a = this.answer();
    if (!a || a.aiUsed) return [];
    return (a.sources ?? []).filter(s => s.pageKey !== this.note()?.pageKey).slice(0, 3);
  });

  constructor() {
    // Each opening starts from an empty question.
    effect(() => {
      if (this.help.open()) {
        untracked(() => this.reset());
      }
    });
    // Focus moves into the panel when it opens and back to what opened it when it closes.
    effect(() => {
      const el = this.panel()?.nativeElement;
      untracked(() => {
        if (el) {
          this.opener = (document.activeElement as HTMLElement | null) ?? null;
          queueMicrotask(() => (el.querySelector<HTMLElement>('#help-question') ?? el).focus());
        } else if (this.opener) {
          this.opener.focus?.();
          this.opener = null;
        }
      });
    });
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.help.open()) {
      this.help.hide();
    }
  }

  /** Enter sends; Shift+Enter starts a new line. */
  protected onEnter(event: Event): void {
    if ((event as KeyboardEvent).shiftKey) return;
    event.preventDefault();
    void this.ask();
  }

  protected reset(): void {
    this.answer.set(null);
    this.note.set(null);
    this.question.set('');
  }

  protected async showNote(pageKey: string | undefined): Promise<void> {
    if (!pageKey) return;
    this.noteLoading.set(true);
    this.note.set(null);
    try {
      this.note.set(await this.api.note(pageKey, this.language.currentLang()));
    } catch {
      /* the panel says there is no answer */
    } finally {
      this.noteLoading.set(false);
    }
  }

  protected askSuggestion(key: string): void {
    this.question.set(this.translate.instant(key));
    void this.ask();
  }

  protected openPalette(): void {
    this.help.hide();
    this.commands.open();
  }

  protected async ask(): Promise<void> {
    const question = this.question().trim();
    if (question.length < 3 || this.asking()) {
      return;
    }
    this.asking.set(true);
    try {
      const answer = await this.api.ask(question, this.language.currentLang(), this.pageKey() ?? undefined);
      this.note.set(null);
      this.answer.set(answer);
      if (!answer.answer?.trim() && answer.sources?.length) {
        await this.showNote(answer.sources[0].pageKey);
      }
    } catch (error) {
      this.errors.report(error);
    } finally {
      this.asking.set(false);
    }
  }

  protected async startTour(which: 'page' | 'welcome' | 'first-run'): Promise<void> {
    if (which === 'first-run') {
      this.help.hide();
      await new Promise(resolve => setTimeout(resolve, 150));
      // Fetched when asked for: the guide brings the voice and consultation services with it.
      await this.injector.get(FirstRunService).replay();
      return;
    }
    const tour = which === 'welcome' ? TOURS.find(t => t.id === 'welcome') : this.pageTour();
    if (!tour) {
      return;
    }
    // The tour points at the screen, so the drawer gets out of the way first.
    this.help.hide();
    await new Promise(resolve => setTimeout(resolve, 150));
    await this.tours.start(tour);
  }
}
