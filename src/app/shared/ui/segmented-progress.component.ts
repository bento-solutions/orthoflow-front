import { Component, computed, input } from '@angular/core';

/** A plan's progress as segments: done is ink, the stage in progress periwinkle, the rest grey. */
@Component({
  selector: 'app-segmented-progress',
  standalone: true,
  template: `
    <div class="flex gap-[3px]" [style.height.px]="height()" role="progressbar" aria-valuemin="0" [attr.aria-valuemax]="total()" [attr.aria-valuenow]="done()" [attr.aria-label]="label() || null">
      @for (s of segments(); track $index) {
        <span class="h-full flex-1 rounded-full" [class.done]="s === 'done'" [class.current]="s === 'current'" [class.rest]="s === 'rest'"></span>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .done { background: rgb(var(--ink-900)); }
    .current { background: rgb(var(--periwinkle)); }
    .rest { background: rgb(var(--ink-900) / 0.1); }
  `],
})
export class SegmentedProgressComponent {
  readonly done = input(0);
  readonly total = input(1);
  /** Draw the last completed stage as the one in progress. */
  readonly current = input(false);
  readonly height = input(5);
  readonly label = input('');

  protected readonly segments = computed(() => {
    const total = Math.max(1, this.total());
    const done = Math.min(total, Math.max(0, this.done()));
    const inProgress = this.current() && done > 0 && done < total ? done - 1 : -1;
    return Array.from({ length: total }, (_, i) => (i === inProgress ? 'current' : i < done ? 'done' : 'rest'));
  });
}
