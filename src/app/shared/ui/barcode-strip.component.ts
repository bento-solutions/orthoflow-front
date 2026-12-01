import { Component, computed, input } from '@angular/core';

/**
 * A row of thin vertical ticks. Ink is the filled share, ember the share at risk, faded the rest.
 * `value` is the filled share (0 to 1); ember runs from `riskFrom` to `value`.
 */
@Component({
  selector: 'app-barcode-strip',
  standalone: true,
  template: `
    <svg [attr.viewBox]="'0 0 ' + ticks() * 4 + ' 40'" preserveAspectRatio="none" aria-hidden="true" class="block h-full w-full">
      @for (t of marks(); track $index) {
        <rect [attr.x]="$index * 4" [attr.y]="(40 - t.h) / 2" width="1.5" [attr.height]="t.h"
              [class.ink]="t.tone === 'ink'" [class.risk]="t.tone === 'risk'" [class.faded]="t.tone === 'empty'" />
      }
    </svg>
  `,
  styles: [`
    :host { display: block; }
    .ink { fill: rgb(var(--ink-900)); }
    .risk { fill: rgb(var(--ember)); }
    .faded { fill: rgb(var(--ink-900) / 0.15); }
  `],
})
export class BarcodeStripComponent {
  readonly value = input(0);
  readonly riskFrom = input<number | null>(null);
  readonly ticks = input(20);
  /** Vary the tick heights like a waveform. */
  readonly wave = input(false);

  protected readonly marks = computed(() => {
    const n = this.ticks();
    const value = this.value();
    const risk = this.riskFrom();
    return Array.from({ length: n }, (_, i) => {
      const pos = (i + 0.5) / n;
      const tone = pos > value ? 'empty' : risk !== null && pos >= risk ? 'risk' : 'ink';
      const h = this.wave() ? 8 + 32 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)) : 40;
      return { tone, h };
    });
  });
}
