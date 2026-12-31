import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { PhoneScreenService } from '../../core/services/phone-screen.service';
import { DetailPanelComponent } from './detail-panel.component';

@Component({
  imports: [DetailPanelComponent],
  template: `<button id="row" (click)="open.set(true)">row</button>
    <app-detail-panel title="Invoice 12" [open]="open()" (closed)="open.set(false)"><ng-template><p class="detail">350</p></ng-template></app-detail-panel>`,
})
class HostComponent {
  readonly open = signal(false);
}

describe('DetailPanelComponent', () => {
  const small = signal(false);
  const show = async () => {
    const fixture = TestBed.createComponent(HostComponent);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    return { fixture, find: (css: string) => document.querySelector<HTMLElement>(css) };
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HostComponent, TranslateModule.forRoot()], providers: [{ provide: PhoneScreenService, useValue: { small, phone: small } }] });
  });

  it('is a card beside the list on a computer, opened or not', async () => {
    small.set(false);
    const { find } = await show();
    expect(find('aside .detail')?.textContent).toBe('350');
    expect(find('[aria-modal=true]')).toBeNull();
  });

  it('is a sheet on a phone, only once a row is tapped, and gives the focus back', async () => {
    small.set(true);
    const { fixture, find } = await show();
    expect(find('.detail')).toBeNull();
    find('#row')!.focus();
    find('#row')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(find('[aria-modal=true] .detail')?.textContent).toBe('350');
    expect(find('[aria-modal=true] h2')?.textContent).toBe('Invoice 12');
    // It is read first, so it opens at its top rather than at its first button or field.
    expect(document.activeElement).toBe(find('[aria-modal=true]'));
    find('[aria-modal=true] header button')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(find('[aria-modal=true]')).toBeNull();
    expect(document.activeElement?.id).toBe('row');
  });
});
