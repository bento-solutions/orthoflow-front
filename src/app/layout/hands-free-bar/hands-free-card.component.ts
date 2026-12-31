import { Component, computed, inject, input } from '@angular/core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AssistantPanelService } from '../../core/assistant/assistant-panel.service';
import { AssistantService } from '../../core/assistant/assistant.service';
import { HandsFreeService } from '../../core/hands-free/hands-free.service';
import { IconComponent } from '../../shared/ui/icon.component';
import { AssistantStepsComponent } from '../assistant-panel/assistant-steps.component';

/**
 * What was asked by voice and what came of it, with every value and the Confirm button when one is
 * needed. Shown above the hands-free bar on a computer and above the talk button on a phone.
 */
@Component({
  selector: 'app-hands-free-card',
  standalone: true,
  imports: [TranslateModule, IconComponent, AssistantStepsComponent],
  template: `
    <div class="animate-scale-in space-y-2 rounded-card bg-card p-4 shadow-xl">
      <div class="flex items-start gap-2">
        <p class="min-w-0 flex-1 text-sm text-ink-600" dir="auto">
          @if (service.heard()) { « {{ service.heard() }} » } @else { {{ 'HANDS_FREE.SAY_IT' | translate }} }
        </p>
        <button type="button" class="btn btn-ghost btn-icon" [class.btn-icon-xs]="!touch()" [class.-my-2]="touch()" (click)="panel.show()" [attr.aria-label]="'HANDS_FREE.OPEN_CHAT' | translate" [title]="'HANDS_FREE.OPEN_CHAT' | translate"><app-icon name="message" [size]="13" /></button>
        @if (service.state() !== 'thinking' && !pending()) {
          <button type="button" class="btn btn-ghost btn-icon" [class.btn-icon-xs]="!touch()" [class.-my-2]="touch()" (click)="service.dismiss()" [attr.aria-label]="'COMMON.CLOSE' | translate"><app-icon name="close" [size]="13" /></button>
        }
      </div>
      @if (service.reply(); as r) {
        <div class="hf-answer space-y-2">
          @if (r.error) {
            <p class="flex items-start gap-2 text-base text-critical-700"><app-icon name="alert-circle" [size]="14" class="mt-0.5" />{{ errorKey(r.error) | translate }}</p>
          }
          @if (r.text) { <p class="whitespace-pre-line text-base text-ink-900" dir="auto">{{ r.text }}</p> }
          @for (failed of failures(); track $index) {
            <p class="flex items-start gap-2 text-sm text-critical-700"><app-icon name="alert-circle" [size]="13" class="mt-0.5" /><span dir="auto">{{ failed.message || ('ASSISTANT.' + (failed.skipped ? 'NOT_RUN' : 'NOT_DONE') | translate) }}</span></p>
          }
          @if (r.ran; as ran) { <app-assistant-steps [steps]="ran.steps" heading="ASSISTANT.RAN" /> }
          @if (r.proposal; as p) {
            @if (pending()) {
              <app-assistant-steps [steps]="p.steps" heading="ASSISTANT.WILL_WRITE">
                <div class="mt-3 flex gap-2">
                  <button type="button" class="btn btn-primary flex-1" [class.btn-sm]="!touch()" [class.min-h-11]="touch()" [disabled]="chat.busy()" (click)="service.confirm()"><app-icon name="check" [size]="13" /> {{ 'COMMON.CONFIRM' | translate }}</button>
                  <button type="button" class="btn btn-secondary flex-1" [class.btn-sm]="!touch()" [class.min-h-11]="touch()" [disabled]="chat.busy()" (click)="service.decline()">{{ 'COMMON.CANCEL' | translate }}</button>
                </div>
              </app-assistant-steps>
            }
          }
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .hf-answer { max-height: min(24rem, 50vh); overflow-y: auto; overscroll-behavior: contain; }
  `],
})
export class HandsFreeCardComponent {
  protected readonly service = inject(HandsFreeService);
  protected readonly chat = inject(AssistantService);
  protected readonly panel = inject(AssistantPanelService);
  private readonly translate = inject(TranslateService);

  /** Pressed with a thumb: larger buttons. */
  readonly touch = input(false);

  protected readonly pending = computed(() => {
    const reply = this.service.reply();
    return !!reply && this.chat.log().some(e => e.id === reply.id && e.decision === 'pending');
  });
  protected readonly failures = computed(() => (this.service.reply()?.results ?? []).filter(r => !r.ok));

  protected errorKey(code: string): string {
    const key = `ASSISTANT.ERROR.${code}`;
    return this.translate.instant(key) === key ? 'ASSISTANT.ERROR.FAILED' : key;
  }
}
