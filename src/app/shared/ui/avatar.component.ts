import { Component, computed, input } from '@angular/core';

/** A person as a circle: their photo when there is one, their initials otherwise. */
@Component({
  selector: 'app-avatar',
  standalone: true,
  template: `
    <span [class]="'avatar tone-' + tone()" [style.width.px]="size()" [style.height.px]="size()" [style.font-size.px]="fontSize()" aria-hidden="true">
      @if (photo(); as src) { <img [src]="src" alt="" class="h-full w-full object-cover" /> } @else { {{ initials() }} }
    </span>
  `,
  styles: [`
    :host { display: inline-flex; flex: none; }
    .avatar { display: grid; place-items: center; overflow: hidden; border-radius: 50%; font-weight: 600; }
    .tone-grey { background: rgb(var(--ink-900) / 0.06); color: rgb(var(--ink-700)); }
    .tone-periwinkle { background: rgb(var(--periwinkle)); color: rgb(21 22 23); }
    .tone-ink { background: var(--surface-inverse); color: var(--text-inverse); }
    .tone-white { background: var(--surface-raised); color: var(--text); }
  `],
})
export class AvatarComponent {
  readonly name = input('');
  readonly photo = input<string | null>(null);
  readonly tone = input<'grey' | 'periwinkle' | 'ink' | 'white'>('grey');
  readonly size = input(30);
  /** A third of the circle, never under the app's smallest text. */
  protected readonly fontSize = computed(() => Math.max(11, this.size() * 0.33));

  protected readonly initials = computed(() =>
    this.name().trim().split(/\s+/).map(w => w[0] ?? '').slice(0, 2).join('').toUpperCase() || '—');
}
