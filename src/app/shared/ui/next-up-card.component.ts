import { Component, input, output } from '@angular/core';
import { IconComponent } from './icon.component';

/** The patient to deal with next, on the periwinkle-to-pink gradient. */
@Component({
  selector: 'app-next-up-card',
  standalone: true,
  imports: [IconComponent],
  template: `
    <div class="bg-nextup flex h-full flex-col rounded-tab p-[1.125rem] text-white">
      <p class="eyebrow text-white/75">{{ eyebrow() }}</p>
      <p class="mt-2 truncate text-[1.125rem] font-medium leading-tight tracking-[-0.01em]">{{ name() }}</p>
      @for (line of lines(); track $index) {
        <p class="truncate text-2xs text-white/70" [class.mt-1]="$first" [class.mt-2]="!$first">{{ line }}</p>
      }
      <ng-content />
      @if (actionLabel(); as label) {
        <!-- On a phone the card is only as tall as its text, so the button brings its own space above. -->
        <div class="mt-auto flex max-md:pt-3">
          <button type="button" class="inline-flex h-7 w-fit items-center gap-2 rounded-full bg-petrol-900 px-3 text-xs font-medium text-white transition-transform duration-1 active:scale-95"
                  [disabled]="busy()" (click)="action.emit()">
            {{ label }} <app-icon name="arrow-right" [size]="12" class="rtl:rotate-180" />
          </button>
        </div>
      }
    </div>
  `,
  styles: [':host { display: block; }'],
})
export class NextUpCardComponent {
  readonly eyebrow = input('');
  readonly name = input('');
  readonly lines = input<string[]>([]);
  readonly actionLabel = input<string | null>(null);
  readonly busy = input(false);
  readonly action = output<void>();
}
