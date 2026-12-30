import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The Vocaldent mark: seven bars of a voice, standing like a tooth on its two roots, white on an ink
 * tile. The same drawing as public/favicon.svg and the install icons (tools/brand/icons.mjs), so the
 * tab, the home-screen icon and the screens agree. Decorative by default; pass a label where the mark
 * is the only name on a control.
 */
@Component({
  selector: 'app-brand-mark',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-block shrink-0 leading-none' },
  template: `
    <svg
      viewBox="0 0 64 64"
      [attr.width]="size()"
      [attr.height]="size()"
      [attr.role]="label() ? 'img' : null"
      [attr.aria-label]="label() || null"
      [attr.aria-hidden]="label() ? null : 'true'"
      focusable="false"
      class="block"
    >
      <rect width="64" height="64" rx="16" fill="#151617" />
      <g fill="#fff" transform="translate(12.2 15.7) scale(1.1716)">
        <rect x="0" y="8" width="2.6" height="9" rx="1.3" />
        <rect x="5.2" y="0" width="2.6" height="28" rx="1.3" />
        <rect x="10.4" y="2" width="2.6" height="18" rx="1.3" />
        <rect x="15.6" y="4.5" width="2.6" height="13" rx="1.3" />
        <rect x="20.8" y="2" width="2.6" height="18" rx="1.3" />
        <rect x="26" y="0" width="2.6" height="28" rx="1.3" />
        <rect x="31.2" y="8" width="2.6" height="9" rx="1.3" />
      </g>
    </svg>
  `,
})
export class BrandMarkComponent {
  readonly size = input(40);
  readonly label = input<string>('');
}
