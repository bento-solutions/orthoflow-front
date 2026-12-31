import { Component, computed, inject } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { AssistantPanelService } from '../../core/assistant/assistant-panel.service';
import { InstallService } from '../../core/install/install.service';
import { BrandMarkComponent } from '../../shared/ui/brand-mark.component';
import { IconComponent, IconName } from '../../shared/ui/icon.component';
import { ModalComponent } from '../../shared/ui/modal.component';

/**
 * Asks a phone's owner to install the app: a sheet from the bottom, with the browser's own Install
 * behind one button, or on an iPhone, where a page may not ask, the three gestures that do it.
 */
@Component({
  selector: 'app-install-prompt',
  standalone: true,
  imports: [TranslateModule, BrandMarkComponent, IconComponent, ModalComponent],
  template: `
    <app-modal [open]="install.open() && !!install.way()" size="sm" [title]="'INSTALL_APP.TITLE' | translate" (closed)="install.later()">
      <div class="flex items-center gap-4">
        <app-brand-mark [size]="52" class="shrink-0" />
        <p class="text-base leading-relaxed text-ink-700">{{ 'INSTALL_APP.TEXT' | translate }}</p>
      </div>
      @if (install.way() === 'share') {
        <ol class="mt-5 space-y-3">
          @for (step of steps; track step.key) {
            <li class="flex items-center gap-3 text-base text-ink-900">
              <span class="icon-circle h-9 w-9 shrink-0" aria-hidden="true"><app-icon [name]="step.icon" [size]="17" /></span>
              <span>{{ step.key | translate }}</span>
            </li>
          }
        </ol>
        <p class="mt-4 text-sm text-ink-600">{{ 'INSTALL_APP.SIGN_IN_AGAIN' | translate }}</p>
      } @else {
        <ul class="mt-5 space-y-3">
          @for (reason of reasons(); track reason.key) {
            <li class="flex items-center gap-3 text-base text-ink-900">
              <span class="icon-circle h-9 w-9 shrink-0" aria-hidden="true"><app-icon [name]="reason.icon" [size]="17" /></span>
              <span>{{ reason.key | translate }}</span>
            </li>
          }
        </ul>
      }
      <div modal-footer class="flex w-full flex-col gap-2 pb-2">
        @if (install.way() === 'prompt') {
          <button type="button" class="btn btn-primary min-h-12 w-full" (click)="install.install()"><app-icon name="download" [size]="16" /> {{ 'INSTALL_APP.INSTALL' | translate }}</button>
          <button type="button" class="btn btn-ghost min-h-11 w-full" (click)="install.later()">{{ 'INSTALL_APP.LATER' | translate }}</button>
        } @else {
          <button type="button" class="btn btn-primary min-h-12 w-full" (click)="install.later()">{{ 'INSTALL_APP.UNDERSTOOD' | translate }}</button>
        }
      </div>
    </app-modal>
  `,
})
export class InstallPromptComponent {
  protected readonly install = inject(InstallService);
  private readonly assistant = inject(AssistantPanelService);

  protected readonly steps: { key: string; icon: IconName }[] = [
    { key: 'INSTALL_APP.STEP_SHARE', icon: 'upload' },
    { key: 'INSTALL_APP.STEP_ADD', icon: 'plus-circle' },
    { key: 'INSTALL_APP.STEP_OPEN', icon: 'check' },
  ];
  protected readonly reasons = computed<{ key: string; icon: IconName }[]>(() => [
    { key: 'INSTALL_APP.WHY_OPEN', icon: 'zap' },
    { key: 'INSTALL_APP.WHY_FULL', icon: 'maximize' },
    // Not every clinic has the assistant.
    ...(this.assistant.offered() ? [{ key: 'INSTALL_APP.WHY_TALK', icon: 'mic' as const }] : []),
  ]);
}
