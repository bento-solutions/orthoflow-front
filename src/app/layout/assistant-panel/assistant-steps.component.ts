import { Component, inject, input } from '@angular/core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import type { ProposalStep } from '../../core/assistant/assistant.service';
import { ProposalLine, proposalLines } from '../../core/assistant/proposal-lines';
import { LanguageService } from '../../core/services/language.service';

/** Changes, value by value and in order: those Confirm will make, or those that were made. */
@Component({
  selector: 'app-assistant-steps',
  standalone: true,
  imports: [TranslateModule],
  template: `
    <section class="rounded-chip bg-card p-3" [attr.aria-label]="heading() | translate">
      <p class="caption">{{ heading() | translate }}</p>
      <ol class="mt-2 space-y-3">
        @for (step of steps(); track $index) {
          <li>
            <p class="flex items-center gap-2 text-base font-medium text-ink-900">
              @if (steps().length > 1) { <span class="step-number" aria-hidden="true">{{ $index + 1 }}</span> }{{ toolName(step.tool) }}
            </p>
            <dl class="mt-1 space-y-0.5 text-sm">
              @for (l of linesOf(step); track $index) {
                <div class="flex gap-2"><dt class="w-[7rem] shrink-0 text-ink-500">{{ l.label }}</dt><dd class="min-w-0 whitespace-pre-line break-words text-ink-900" dir="auto">{{ l.value }}</dd></div>
              }
            </dl>
          </li>
        }
      </ol>
      <ng-content />
    </section>
  `,
  styles: [`
    .step-number { display: inline-grid; place-items: center; width: 1.125rem; height: 1.125rem; border-radius: var(--radius-full); background: var(--surface-inverse); color: var(--text-inverse); font-size: var(--text-2xs); flex: none; }
  `],
})
export class AssistantStepsComponent {
  readonly steps = input.required<ProposalStep[]>();
  /** A translation key. */
  readonly heading = input.required<string>();

  private readonly translate = inject(TranslateService);
  private readonly language = inject(LanguageService);

  protected toolName(tool: string): string {
    return this.lookup(`ASSISTANT.TOOL.${tool.toUpperCase()}`) ?? tool;
  }

  protected linesOf(step: ProposalStep): ProposalLine[] {
    return proposalLines(step.arguments, step.names, this.language.currentLang(), (key, params) => this.lookup(key, params));
  }

  private lookup(key: string, params?: Record<string, unknown>): string | null {
    const text = this.translate.instant(key, params) as string;
    return text === key ? null : text;
  }
}
