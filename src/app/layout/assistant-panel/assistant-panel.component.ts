import { Component, ElementRef, HostListener, OnDestroy, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AssistantPanelService } from '../../core/assistant/assistant-panel.service';
import { AssistantService, ChatEntry, ProposalStep } from '../../core/assistant/assistant.service';
import { DictationService } from '../../core/assistant/dictation.service';
import { ProposalLine, proposalLines } from '../../core/assistant/proposal-lines';
import { ConsultationService } from '../../core/consultation/consultation.service';
import { LanguageService } from '../../core/services/language.service';
import { IconComponent, IconName } from '../../shared/ui/icon.component';

/** Codes with a sentence of their own under `ASSISTANT.ERROR`; any other reads as FAILED. */
export const ERROR_CODES = ['NOT_SET_UP', 'OFF', 'NOT_ALLOWED', 'BUDGET_REACHED', 'BUSY', 'PROPOSAL_EXPIRED', 'UNKNOWN_FILE', 'STOPPED', 'MODEL_FAILED',
  'BAD_REQUEST', 'FAILED', 'LOST', 'SESSION', 'OFFLINE', 'MIC', 'TRANSCRIBE', 'TOO_MANY', 'TOO_BIG', 'FILE_TYPE', 'UPLOAD'] as const;

interface Block { kind: 'p' | 'ul'; lines: string[] }

/** The answer is plain text: lines, and lists as lines starting with "- ". */
export function blocks(text: string): Block[] {
  const out: Block[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const bullet = line.match(/^[-•*]\s+(.*)/);
    const kind = bullet ? 'ul' : 'p';
    const last = out[out.length - 1];
    if (last?.kind === 'ul' && kind === 'ul') last.lines.push(bullet![1]);
    else out.push({ kind, lines: [bullet ? bullet[1] : line] });
  }
  return out;
}

/**
 * The assistant's panel, on the side of every page, opened from the header or the ⌘K palette. What it
 * wants to change is only shown here, value by value: it is written once the person presses Confirm.
 */
@Component({
  selector: 'app-assistant-panel',
  standalone: true,
  imports: [TranslateModule, IconComponent],
  template: `
    @if (panel.open()) {
      <aside class="assistant-panel animate-scale-in fixed z-[var(--z-drawer)] flex flex-col rounded-card bg-card shadow-xl outline-none"
        [class.above-drawer]="consultation.isOpen()" role="dialog" aria-modal="false" aria-labelledby="assistant-title" tabindex="-1"
        (dragenter)="onDrag($event)" (dragover)="onDrag($event)" (dragleave)="onDragLeave($event)" (drop)="onDrop($event)">
        @if (dragging()) {
          <div class="drop-target pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-tab text-base font-medium text-ink-900">
            <span class="grid justify-items-center gap-2"><app-icon name="upload" [size]="22" />{{ 'ASSISTANT.DROP' | translate }}</span>
          </div>
        }
        <header class="flex items-center gap-3 px-5 pb-3 pt-5">
          <span class="icon-circle h-9 w-9" aria-hidden="true"><app-icon name="sparkle" [size]="17" /></span>
          <div class="min-w-0 flex-1 leading-tight">
            <h2 id="assistant-title" class="text-md font-medium text-ink-900">{{ 'ASSISTANT.TITLE' | translate }}</h2>
            <p class="caption mt-0.5">{{ 'ASSISTANT.SUBTITLE' | translate }}</p>
          </div>
          @if (chat.log().length) {
            <button type="button" class="btn btn-ghost btn-icon" [disabled]="chat.busy()" (click)="newChat()" [attr.aria-label]="'ASSISTANT.NEW' | translate" [title]="'ASSISTANT.NEW' | translate"><app-icon name="edit" [size]="16" /></button>
          }
          <button type="button" class="btn btn-ghost btn-icon -me-1" (click)="close()" [attr.aria-label]="'COMMON.CLOSE' | translate"><app-icon name="close" [size]="17" /></button>
        </header>

        <div #scroller class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-5 pb-4" role="log" aria-live="polite" tabindex="0" [attr.aria-label]="'ASSISTANT.CONVERSATION' | translate">
          @if (blocked(); as code) {
            <p class="flex items-start gap-2 rounded-tab bg-surface px-4 py-3 text-base text-ink-900 shadow-xs"><app-icon name="info" [size]="15" class="mt-0.5" />{{ errorKey(code) | translate }}</p>
          }
          @if (!chat.log().length) {
            <div class="my-auto py-6">
              <p class="text-xl font-light text-ink-900">{{ 'ASSISTANT.EMPTY_TITLE' | translate }}</p>
              <p class="mt-1.5 text-base text-ink-600">{{ 'ASSISTANT.EMPTY_BODY' | translate }}</p>
              <div class="mt-4 flex flex-wrap gap-1.5" role="list" [attr.aria-label]="'HELP.SUGGESTIONS' | translate">
                @for (s of starters(); track s) {
                  <button type="button" role="listitem" class="chip-suggest" [disabled]="!panel.ready()" (click)="starter(s)">{{ s | translate }}</button>
                }
              </div>
            </div>
          }
          @for (e of chat.log(); track e.id) {
            @if (e.role === 'user') {
              <div class="mine text-base" dir="auto">
                @for (f of e.files ?? []; track $index) {
                  <span class="mine-file text-sm"><app-icon [name]="fileIcon(f.kind)" [size]="12" /><span class="truncate">{{ f.name }}</span></span>
                }
                @if (e.text) { <p class="whitespace-pre-line">{{ e.text }}</p> }
              </div>
            } @else {
              <div class="space-y-2 rounded-tab bg-surface p-4 shadow-xs">
                @if (e.used?.length) {
                  <p class="caption flex items-start gap-1.5"><app-icon name="search" [size]="12" class="mt-px" /><span>{{ toolNames(e.used!) }}</span></p>
                }
                @if (e.results?.length) {
                  <ul class="space-y-1" [attr.aria-label]="'ASSISTANT.RESULTS' | translate">
                    @for (r of e.results; track $index) {
                      <li class="flex items-start gap-2 text-base" [class.text-ink-900]="r.ok" [class.text-critical-700]="!r.ok">
                        <app-icon [name]="r.ok ? 'check-circle' : r.skipped ? 'minus' : 'alert-circle'" [size]="14" class="mt-0.5" />
                        <span>{{ toolName(r.tool) }}@if (r.skipped) { · {{ 'ASSISTANT.NOT_RUN' | translate }} } @else if (!r.ok) { · {{ r.message || ('ASSISTANT.NOT_DONE' | translate) }} }</span>
                      </li>
                    }
                  </ul>
                }
                @if (e.error; as code) {
                  <p class="flex items-start gap-2 text-base" [class.text-critical-700]="code !== 'STOPPED'" [class.text-ink-600]="code === 'STOPPED'">
                    <app-icon [name]="code === 'STOPPED' ? 'stop-circle' : 'alert-circle'" [size]="14" class="mt-0.5" />{{ errorKey(code) | translate }}
                  </p>
                }
                @for (b of blocksOf(e); track $index) {
                  @if (b.kind === 'p') { <p class="text-base leading-relaxed text-ink-900" dir="auto">{{ b.lines[0] }}</p> }
                  @else { <ul class="list-disc space-y-1 ps-5 text-base text-ink-900" dir="auto">@for (l of b.lines; track $index) { <li>{{ l }}</li> }</ul> }
                }
                @if (e.proposal; as p) {
                  <!-- The exact changes Confirm makes, in order. -->
                  <section class="rounded-chip bg-card p-3" [attr.aria-label]="'ASSISTANT.WILL_WRITE' | translate">
                    <p class="caption">{{ (e.decision === 'pending' ? 'ASSISTANT.WILL_WRITE' : e.decision === 'confirmed' ? 'ASSISTANT.CONFIRMED' : 'ASSISTANT.DECLINED') | translate }}</p>
                    <ol class="mt-2 space-y-3">
                      @for (step of p.steps; track $index) {
                        <li>
                          <p class="flex items-center gap-2 text-base font-medium text-ink-900">
                            @if (p.steps.length > 1) { <span class="step-number" aria-hidden="true">{{ $index + 1 }}</span> }{{ toolName(step.tool) }}
                          </p>
                          <dl class="mt-1 space-y-0.5 text-sm">
                            @for (l of linesOf(step); track $index) {
                              <div class="flex gap-2"><dt class="w-[7rem] shrink-0 text-ink-500">{{ l.label }}</dt><dd class="min-w-0 whitespace-pre-line break-words text-ink-900" dir="auto">{{ l.value }}</dd></div>
                            }
                          </dl>
                        </li>
                      }
                    </ol>
                    @if (e.decision === 'pending') {
                      <div class="mt-3 flex gap-2">
                        <button type="button" class="btn btn-primary btn-sm flex-1" [disabled]="chat.busy()" (click)="confirm()"><app-icon name="check" [size]="13" /> {{ 'COMMON.CONFIRM' | translate }}</button>
                        <button type="button" class="btn btn-secondary btn-sm flex-1" [disabled]="chat.busy()" (click)="decline()">{{ 'COMMON.CANCEL' | translate }}</button>
                      </div>
                    }
                  </section>
                }
                @if (e.stale) {
                  <button type="button" class="btn btn-ghost btn-sm -ms-2" (click)="chat.redraw()"><app-icon name="refresh" [size]="13" /> {{ 'ASSISTANT.REDRAW' | translate }}</button>
                }
              </div>
            }
          }
          @if (chat.busy()) {
            <div class="rounded-tab bg-surface p-4 shadow-xs">
              <p class="flex items-center gap-2 text-base text-ink-900"><span class="ask-spinner" aria-hidden="true"></span>{{ workingKey() | translate }}</p>
              @if (chat.progress().length) { <p class="caption mt-1.5 ps-[1.375rem]">{{ toolNames(chat.progress()) }}</p> }
            </div>
          }
        </div>

        <form class="px-3 pb-3" (submit)="$event.preventDefault(); send()">
          @if (dictation.problem() && !chat.busy()) {
            <p class="mb-2 px-2 text-sm text-critical-700" role="alert">{{ errorKey(dictation.problem()!) | translate }}</p>
          }
          @if (chat.attachments().length) {
            <ul class="mb-2 flex flex-wrap gap-1.5" [attr.aria-label]="'ASSISTANT.ATTACHED' | translate">
              @for (a of chat.attachments(); track a.id) {
                <li class="attachment text-sm" [class.text-critical-700]="a.state === 'failed'">
                  @if (a.state === 'uploading') { <span class="ask-spinner" aria-hidden="true"></span> } @else { <app-icon [name]="a.state === 'failed' ? 'alert-circle' : fileIcon(a.kind)" [size]="13" /> }
                  <span class="max-w-[11rem] truncate" [title]="a.name">{{ a.name }}</span>
                  @if (a.error) { <span>· {{ errorKey(a.error) | translate }}</span> }
                  <button type="button" class="btn btn-ghost btn-icon btn-icon-xs" (click)="chat.detach(a.id)" [attr.aria-label]="('ASSISTANT.REMOVE' | translate) + ' ' + a.name"><app-icon name="close" [size]="11" /></button>
                </li>
              }
            </ul>
          }
          <input #picker type="file" class="hidden" multiple [accept]="accept" (change)="onPick(picker)" tabindex="-1" [attr.aria-label]="'ASSISTANT.ATTACH' | translate" />
          <div class="ask-box">
            <label class="sr-only" for="assistant-box">{{ 'ASSISTANT.PLACEHOLDER' | translate }}</label>
            <textarea #box id="assistant-box" class="ask-input" rows="2" maxlength="8000" dir="auto" [value]="draft()" (input)="onInput(box)" (keydown.enter)="onEnter($event)"
              [disabled]="!panel.ready()" [placeholder]="(dictation.state() === 'listening' ? 'ASSISTANT.LISTENING' : dictation.state() === 'transcribing' ? 'ASSISTANT.TRANSCRIBING' : 'ASSISTANT.PLACEHOLDER') | translate"></textarea>
            <div class="flex items-center gap-1 px-2 pb-2">
              <button type="button" class="btn btn-ghost btn-icon h-8 min-h-8 w-8" [disabled]="!panel.ready()" (click)="picker.click()" [attr.aria-label]="'ASSISTANT.ATTACH' | translate" [title]="'ASSISTANT.ATTACH' | translate"><app-icon name="plus" [size]="16" /></button>
              <!-- The consultation is using the microphone, and would hear this too. -->
              @if (canDictate && !consultation.isRecording()) {
                <button type="button" class="btn btn-ghost btn-icon h-8 min-h-8 w-8" [class.is-listening]="dictation.state() === 'listening'" [disabled]="!panel.ready() || dictation.state() === 'transcribing'"
                  (click)="dictate()" [attr.aria-pressed]="dictation.state() === 'listening'" [attr.aria-label]="'ASSISTANT.DICTATE' | translate" [title]="'ASSISTANT.DICTATE' | translate">
                  @if (dictation.state() === 'transcribing') { <span class="ask-spinner" aria-hidden="true"></span> } @else { <app-icon [name]="dictation.state() === 'listening' ? 'stop-circle' : 'mic'" [size]="16" /> }
                </button>
              }
              <span class="caption ms-1 min-w-0 truncate">{{ 'ASSISTANT.CHECK' | translate }}</span>
              @if (chat.busy()) {
                <button type="button" class="btn btn-primary btn-icon ms-auto h-8 min-h-8 w-8" [disabled]="chat.phase() === 'stopping'" (click)="chat.stop()" [attr.aria-label]="'ASSISTANT.STOP' | translate" [title]="'ASSISTANT.STOP' | translate"><app-icon name="stop-circle" [size]="16" /></button>
              } @else {
                <button type="submit" class="btn btn-primary btn-icon ms-auto h-8 min-h-8 w-8" [disabled]="!canSend()" [attr.aria-label]="'ASSISTANT.SEND' | translate" [title]="'ASSISTANT.SEND' | translate"><app-icon name="arrow-up-right" [size]="15" /></button>
              }
            </div>
          </div>
        </form>
      </aside>
    }
  `,
  styles: [`
    .assistant-panel { top: 4.5rem; bottom: 0.75rem; inset-inline-end: 0.75rem; width: min(26rem, calc(100vw - 1.5rem)); transform-origin: top right; }
    /* The consultation's bar runs along the bottom: its End button stays in reach. */
    .assistant-panel.above-drawer { bottom: calc(4.75rem + env(safe-area-inset-bottom, 0px)); }
    [dir='rtl'] .assistant-panel { transform-origin: top left; }
    .drop-target { background: var(--surface-raised); border: 2px dashed var(--action); }
    .mine { max-width: 85%; align-self: flex-end; padding: 0.625rem 0.875rem; border-radius: var(--radius-tab); border-end-end-radius: var(--radius-xs); background: var(--surface-inverse); color: var(--text-inverse); overflow-wrap: anywhere; }
    .mine-file { display: flex; align-items: center; gap: 0.375rem; opacity: 0.85; }
    .step-number { display: inline-grid; place-items: center; width: 1.125rem; height: 1.125rem; border-radius: var(--radius-full); background: var(--surface-inverse); color: var(--text-inverse); font-size: var(--text-2xs); flex: none; }
    .attachment { display: inline-flex; align-items: center; gap: 0.375rem; max-width: 100%; padding-inline: 0.625rem 0.25rem; min-height: 1.875rem; border-radius: var(--radius-full); background: rgb(var(--ink-900) / 0.05); }
    .is-listening { background: rgb(var(--critical-500) / 0.12); color: var(--status-critical-text); }
    .ask-box { border-radius: var(--radius-tab); background: var(--surface-raised); box-shadow: var(--shadow-xs); border: 1px solid transparent; transition: border-color var(--dur-1) var(--ease-out), box-shadow var(--dur-1) var(--ease-out); }
    .ask-box:focus-within { border-color: var(--action); box-shadow: 0 0 0 3px rgb(var(--petrol-500) / 0.15); }
    .ask-input { display: block; width: 100%; min-height: 3.25rem; max-height: 10rem; resize: none; border: 0; background: transparent; padding: 0.75rem 1rem 0.25rem; font: inherit; font-size: var(--text-base); line-height: var(--leading-snug); color: var(--text); outline: none; }
    .ask-input::placeholder { color: var(--text-muted); }
    /* The ring goes round the whole box, buttons included, not round the text alone. */
    .ask-input:focus, .ask-input:focus-visible { outline: none !important; box-shadow: none; }
    .ask-spinner { flex: none; width: 0.875rem; height: 0.875rem; border-radius: var(--radius-full); border: 2px solid rgb(var(--ink-900) / 0.15); border-top-color: var(--action); animation: assistant-spin 0.8s linear infinite; }
    @keyframes assistant-spin { to { transform: rotate(360deg); } }
    .chip-suggest { min-height: 1.875rem; padding: 0.25rem 0.75rem; border-radius: var(--radius-full); background: rgb(var(--ink-900) / 0.05); font-size: var(--text-sm); font-weight: 500; color: var(--text); text-align: start; transition: background-color var(--dur-1) var(--ease-out); }
    .chip-suggest:hover:not(:disabled) { background: rgb(var(--ink-900) / 0.09); }
    .chip-suggest:disabled { opacity: 0.5; cursor: default; }
    @media (prefers-reduced-motion: reduce) { .ask-spinner { animation: none; } }
    @media (max-width: 639px) { .assistant-panel { inset-inline: 0.5rem; width: auto; } }
  `],
})
export class AssistantPanelComponent implements OnDestroy {
  protected readonly panel = inject(AssistantPanelService);
  protected readonly chat = inject(AssistantService);
  protected readonly dictation = inject(DictationService);
  protected readonly consultation = inject(ConsultationService);
  private readonly translate = inject(TranslateService);
  private readonly language = inject(LanguageService);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly box = viewChild<ElementRef<HTMLTextAreaElement>>('box');
  private opener: HTMLElement | null = null;

  protected readonly accept = '.pdf,.xlsx,.xls,.csv,.txt,.png,.jpg,.jpeg,.webp';
  protected readonly canDictate = DictationService.supported();
  protected readonly draft = signal('');
  protected readonly dragging = signal(false);

  protected readonly blocked = computed(() => {
    const state = this.panel.state();
    return state === 'ready' || state === 'unknown' ? null : state;
  });
  protected readonly canSend = computed(() => this.panel.ready() && !this.chat.uploading()
    && (this.draft().trim() !== '' || this.chat.attachments().some(a => a.state === 'ready')));
  protected readonly workingKey = computed(() => this.chat.phase() === 'stopping' ? 'ASSISTANT.STOPPING'
    : this.chat.phase() === 'applying' ? 'ASSISTANT.APPLYING' : 'ASSISTANT.THINKING');
  protected readonly starters = signal<string[]>([]);

  constructor() {
    // The newest message stays in view.
    effect(() => {
      this.chat.log();
      this.chat.progress();
      this.chat.busy();
      const el = this.scroller()?.nativeElement;
      if (el) setTimeout(() => el.scrollTo?.({ top: el.scrollHeight }));
    });
    // Focus goes to the box when the panel opens, and back to what opened it when it closes.
    effect(() => {
      const box = this.box()?.nativeElement;
      untracked(() => {
        if (box) {
          this.opener = document.activeElement as HTMLElement | null;
          // On a patient's file, what one asks is about that patient.
          this.starters.set(/^\/patients\/[0-9a-f-]{36}/.test(location.pathname)
            ? ['ASSISTANT.START.PATIENT_SUMMARY', 'ASSISTANT.START.PATIENT_BALANCE', 'ASSISTANT.START.PATIENT_BOOK']
            : ['ASSISTANT.START.TODAY', 'ASSISTANT.START.DEBTS', 'ASSISTANT.START.TASK']);
          void this.panel.check();
          setTimeout(() => box.focus());
        } else {
          this.opener?.focus?.();
          this.opener = null;
        }
      });
    });
    // Where the person was typing the request stays where it was once the answer is in.
    let wasBusy = false;
    effect(() => {
      const busy = this.chat.busy();
      if (wasBusy && !busy) setTimeout(() => document.activeElement === document.body && this.box()?.nativeElement.focus());
      wasBusy = busy;
    });
  }

  ngOnDestroy(): void {
    this.dictation.cancel();
  }

  protected close(): void {
    this.dictation.cancel();
    this.panel.hide();
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    // A dialog over the page takes Escape first; a request or a change waiting is not put away by a stray key.
    if (this.panel.open() && !this.chat.busy() && !this.chat.awaitingConfirm() && !document.querySelector('[aria-modal="true"]')) this.close();
  }

  // ── Asking ──

  protected send(): void {
    if (!this.canSend() || this.chat.busy()) return;
    const text = this.draft();
    this.setDraft('');
    void this.chat.ask(text);
  }

  protected starter(key: string): void {
    void this.chat.ask(this.translate.instant(key));
  }

  protected confirm(): void {
    void this.chat.confirm();
    this.box()?.nativeElement.focus();
  }

  protected decline(): void {
    void this.chat.decline();
    this.box()?.nativeElement.focus();
  }

  protected newChat(): void {
    this.chat.reset();
    this.box()?.nativeElement.focus();
  }

  /** Enter sends; Shift+Enter starts a new line. */
  protected onEnter(event: Event): void {
    const key = event as KeyboardEvent;
    if (key.shiftKey || key.isComposing) return;
    event.preventDefault();
    this.send();
  }

  protected onInput(box: HTMLTextAreaElement): void {
    this.draft.set(box.value);
    this.grow(box);
  }

  /** What was said goes in the box, to be read over before it is sent: names are often misheard. */
  protected async dictate(): Promise<void> {
    if (this.dictation.state() === 'listening') {
      this.dictation.stop();
      return;
    }
    const heard = await this.dictation.listen();
    if (!heard) return;
    const before = this.draft().trimEnd();
    this.setDraft(before ? `${before} ${heard}` : heard);
    this.box()?.nativeElement.focus();
  }

  private setDraft(text: string): void {
    this.draft.set(text);
    const box = this.box()?.nativeElement;
    if (!box) return;
    box.value = text;
    this.grow(box);
  }

  private grow(box: HTMLTextAreaElement): void {
    box.style.height = 'auto';
    if (box.value) box.style.height = `${box.scrollHeight}px`;
  }

  // ── Files ──

  protected onPick(picker: HTMLInputElement): void {
    if (picker.files?.length) this.chat.attach(Array.from(picker.files));
    picker.value = '';
  }

  protected onDrag(event: DragEvent): void {
    if (!this.panel.ready() || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    this.dragging.set(true);
  }

  protected onDragLeave(event: DragEvent): void {
    if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) this.dragging.set(false);
  }

  protected onDrop(event: DragEvent): void {
    if (!this.dragging()) return;
    event.preventDefault();
    this.dragging.set(false);
    this.chat.attach(Array.from(event.dataTransfer?.files ?? []));
  }

  protected fileIcon(kind: string): IconName {
    return kind === 'picture' ? 'image' : kind === 'sheet' ? 'grid' : 'file-text';
  }

  // ── Words ──

  protected errorKey(code: string): string {
    return `ASSISTANT.ERROR.${(ERROR_CODES as readonly string[]).includes(code) ? code : 'FAILED'}`;
  }

  protected toolName(tool: string): string {
    return this.lookup(`ASSISTANT.TOOL.${tool.toUpperCase()}`) ?? tool;
  }

  protected toolNames(used: string[]): string {
    return [...new Set(used.map(t => this.toolName(t)))].join(' · ');
  }

  protected blocksOf(entry: ChatEntry): Block[] {
    return blocks(entry.text);
  }

  protected linesOf(step: ProposalStep): ProposalLine[] {
    return proposalLines(step.arguments, step.names, this.language.currentLang(), (key, params) => this.lookup(key, params));
  }

  private lookup(key: string, params?: Record<string, unknown>): string | null {
    const text = this.translate.instant(key, params) as string;
    return text === key ? null : text;
  }
}
