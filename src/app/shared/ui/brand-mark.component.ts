import { ChangeDetectionStrategy, Component, input } from '@angular/core';

let nextId = 0;

/**
 * The OrthoFlow mark: a tooth crossed by a flow line, on a dark steel tile. The same drawing as
 * public/favicon.svg and the install icons, so the tab, the home-screen icon and the screens agree.
 * Decorative by default; pass a label where the mark is the only name on a control.
 */
@Component({
  selector: 'app-brand-mark',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-block shrink-0 leading-none' },
  template: `
    <svg
      viewBox="0 0 512 512"
      [attr.width]="size()"
      [attr.height]="size()"
      [attr.role]="label() ? 'img' : null"
      [attr.aria-label]="label() || null"
      [attr.aria-hidden]="label() ? null : 'true'"
      focusable="false"
      class="block"
    >
      <defs>
        <linearGradient [attr.id]="id + 't'" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#2A2F37" />
          <stop offset="1" stop-color="#121417" />
        </linearGradient>
        <linearGradient [attr.id]="id + 'g'" x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stop-color="#F2F6FF" />
          <stop offset="0.55" stop-color="#B8CBF7" />
          <stop offset="1" stop-color="#6F8BE0" />
        </linearGradient>
        <linearGradient [attr.id]="id + 'r'" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.16" />
          <stop offset="1" stop-color="#FFFFFF" stop-opacity="0" />
        </linearGradient>
        <mask [attr.id]="id + 'm'" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
          <rect width="100" height="100" fill="#fff" />
          <path fill="none" stroke="#000" stroke-width="5" d="M8 47C20 40 30 40 40 46C46 49.6 54 49.6 60 46C70 40 80 40 92 47" />
        </mask>
      </defs>
      <rect width="512" height="512" rx="116" [attr.fill]="'url(#' + id + 't)'" />
      <rect x="3" y="3" width="506" height="506" rx="113" fill="none" stroke-width="6" [attr.stroke]="'url(#' + id + 'r)'" />
      <g transform="translate(256 258) scale(4.05) translate(-50 -52)">
        <path
          [attr.mask]="'url(#' + id + 'm)'"
          [attr.fill]="'url(#' + id + 'g)'"
          d="M30 22C21.5 22 16 29 16 38.5C16 48 20.5 54.5 23.5 62.5C26.5 71 27.5 83 33 83C38.5 83 39.5 72.5 41.5 66C43.3 60.2 45.5 57.5 50 57.5C54.5 57.5 56.7 60.2 58.5 66C60.5 72.5 61.5 83 67 83C72.5 83 73.5 71 76.5 62.5C79.5 54.5 84 48 84 38.5C84 29 78.5 22 70 22C62.5 22 58 26.5 50 26.5C42 26.5 37.5 22 30 22Z"
        />
      </g>
    </svg>
  `,
})
export class BrandMarkComponent {
  readonly size = input(40);
  readonly label = input<string>('');
  protected readonly id = `of-mark-${nextId++}-`;
}
