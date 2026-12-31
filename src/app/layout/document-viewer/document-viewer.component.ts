import { Component, ElementRef, computed, effect, inject, viewChild } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { TranslateModule } from '@ngx-translate/core';
import { AssistantPanelService } from '../../core/assistant/assistant-panel.service';
import { DocumentViewerService } from '../../core/assistant/document-viewer.service';
import { HandsFreePreferencesService } from '../../core/hands-free/hands-free-preferences.service';
import { IconComponent } from '../../shared/ui/icon.component';

/**
 * The document the assistant was asked to show. Not a modal: the assistant stays in reach beside it,
 * as its Confirm button may be about this very document.
 */
@Component({
  selector: 'app-document-viewer',
  standalone: true,
  imports: [TranslateModule, IconComponent],
  template: `
    @if (viewer.shown(); as doc) {
      <section #panel class="viewer animate-scale-in fixed flex flex-col rounded-card bg-card shadow-xl outline-none" [class.beside-assistant]="assistant.open()" [class.beside-bar]="!assistant.open() && handsFree.enabled()"
        role="dialog" aria-modal="false" aria-labelledby="document-viewer-title" tabindex="-1" (keydown.escape)="viewer.close()">
        <header class="flex items-center gap-3 px-5 py-3">
          <h2 id="document-viewer-title" class="min-w-0 flex-1 truncate text-md font-medium text-ink-900" dir="auto">{{ doc.name || ('DOC_VIEWER.KIND.' + doc.kind | translate) }}</h2>
          <a class="btn btn-ghost btn-sm" [href]="doc.url" target="_blank" rel="noopener">{{ 'DOC_VIEWER.NEW_TAB' | translate }}</a>
          <button type="button" class="btn btn-ghost btn-icon -me-1" (click)="viewer.close()" [attr.aria-label]="'COMMON.CLOSE' | translate"><app-icon name="close" [size]="17" /></button>
        </header>
        <div class="min-h-0 flex-1 px-3 pb-3">
          @if (doc.as === 'pdf') {
            <iframe class="h-full w-full rounded-tab border-0" [src]="frame()" [title]="doc.name || ('DOC_VIEWER.KIND.' + doc.kind | translate)"></iframe>
          } @else {
            <img class="h-full w-full object-contain" [src]="doc.url" [alt]="doc.name" />
          }
        </div>
      </section>
    }
  `,
  styles: [`
    /* Beside the assistant, or the hands-free bar and its answers; on a small screen under them, as they come later at the same level. */
    .viewer { z-index: var(--z-drawer); top: 4.5rem; bottom: calc(4.75rem + var(--consultation-drawer-height)); inset-inline: max(.75rem, calc(50vw - 32rem)); }
    .viewer.beside-assistant { inset-inline: .75rem 28rem; }
    .viewer.beside-bar { inset-inline: 24rem max(.75rem, calc(50vw - 40rem)); }
    @media (max-width: 1023px) { .viewer, .viewer.beside-assistant, .viewer.beside-bar { inset-inline: .5rem; } }
    @media print { .viewer { display: none; } }
  `],
})
export class DocumentViewerComponent {
  protected readonly viewer = inject(DocumentViewerService);
  protected readonly assistant = inject(AssistantPanelService);
  protected readonly handsFree = inject(HandsFreePreferencesService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');

  /** Our own blob of type application/pdf, never an address from outside; the width filled, without the list of pages. */
  protected readonly frame = computed<SafeResourceUrl | null>(() => {
    const doc = this.viewer.shown();
    return doc?.as === 'pdf' ? this.sanitizer.bypassSecurityTrustResourceUrl(`${doc.url}#navpanes=0&view=FitH`) : null;
  });

  private opener: HTMLElement | null = null;

  constructor() {
    effect(() => {
      const panel = this.panel()?.nativeElement;
      if (panel) {
        this.opener ??= document.activeElement as HTMLElement | null;
        // Not from someone who is typing the next request.
        if (!this.opener?.matches('input, textarea, [contenteditable="true"]')) panel.focus();
      } else {
        const back = this.opener;
        this.opener = null;
        if (back?.isConnected && (document.activeElement === document.body || !document.activeElement)) back.focus();
      }
    });
  }
}
