import { NgTemplateOutlet } from '@angular/common';
import { Component, TemplateRef, contentChild, inject, input, output } from '@angular/core';
import { PhoneScreenService } from '../../core/services/phone-screen.service';
import { ModalComponent } from './modal.component';

/**
 * What a row of a list opens: a card beside the list where there is room for one, always there; on
 * a phone, where "beside" would be far below the last row, a sheet over the list that opens when a
 * row is tapped. The content goes in an `ng-template`:
 * `<app-detail-panel [title]="…" [open]="open()" (closed)="open.set(false)"><ng-template>…</ng-template></app-detail-panel>`.
 */
@Component({
  selector: 'app-detail-panel',
  standalone: true,
  imports: [NgTemplateOutlet, ModalComponent],
  template: `
    @if (small()) {
      <!-- Kept while closed, so that closing it gives the focus back to the row. -->
      <app-modal [open]="open()" [title]="title()" [focusField]="false" (closed)="closed.emit()">
        @if (open()) { <ng-container [ngTemplateOutlet]="content()" /> }
      </app-modal>
    } @else {
      <aside class="card p-4 xl:mt-[2.625rem]" [attr.aria-label]="title()">
        <ng-container [ngTemplateOutlet]="content()" />
      </aside>
    }
  `,
  styles: [`:host { display: contents; }`],
})
export class DetailPanelComponent {
  readonly title = input.required<string>();
  /** Whether the sheet is open. The card beside the list is always there. */
  readonly open = input(false);
  readonly closed = output<void>();

  protected readonly small = inject(PhoneScreenService).small;
  protected readonly content = contentChild.required(TemplateRef);
}
