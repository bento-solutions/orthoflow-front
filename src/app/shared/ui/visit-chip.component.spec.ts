import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { VisitChipComponent } from './visit-chip.component';

describe('VisitChipComponent', () => {
  it('keeps the whole name in the chip and its tooltip, and has initials ready for a visit too short for it', () => {
    TestBed.configureTestingModule({ imports: [VisitChipComponent], providers: [provideTranslateService()] });
    const fixture = TestBed.createComponent(VisitChipComponent);
    fixture.componentRef.setInput('state', 'lobby');
    fixture.componentRef.setInput('name', 'Hind  Lahbabi');
    fixture.componentRef.setInput('detail', 'Détartrage');
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.chip-name')?.textContent).toContain('Lahbabi');
    expect(el.querySelector('.chip-initials')?.textContent).toBe('HL');
    expect(el.querySelector('.chip-initials')?.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('.chip')?.getAttribute('title')).toBe('Hind  Lahbabi · Détartrage');
  });
});
