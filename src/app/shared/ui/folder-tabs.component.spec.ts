import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { FolderTabsComponent } from './folder-tabs.component';

describe('FolderTabsComponent', () => {
  function create(scrollWidth: number, clientWidth: number) {
    TestBed.configureTestingModule({ imports: [FolderTabsComponent], providers: [provideRouter([]), provideTranslateService()] });
    const fixture = TestBed.createComponent(FolderTabsComponent);
    fixture.componentRef.setInput('tabs', [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]);
    fixture.componentRef.setInput('active', 'a');
    fixture.componentRef.setInput('addLabel', 'Add');
    fixture.detectChanges();
    const strip: HTMLElement = fixture.nativeElement.querySelector('[role=tablist]');
    Object.defineProperty(strip, 'scrollWidth', { value: scrollWidth });
    Object.defineProperty(strip, 'clientWidth', { value: clientWidth });
    const scrollTo = (left: number) => {
      strip.scrollLeft = left;
      strip.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();
    };
    return { el: fixture.nativeElement as HTMLElement, strip, scrollTo };
  }

  it('offers the tabs that do not fit, and the way back once they are seen (UX audit M12)', () => {
    const { el, scrollTo } = create(900, 500);
    scrollTo(0);
    expect(el.querySelector('.folder-more')?.getAttribute('aria-label')).toBe('COMMON.MORE_TABS');
    scrollTo(400);
    expect(el.querySelector('.folder-more')).not.toBeNull();
  });

  it('shows no such button when every tab fits, and keeps buttons that are not tabs out of the tab list', () => {
    const { el, strip, scrollTo } = create(520, 500);
    scrollTo(0);
    expect(el.querySelector('.folder-more')).toBeNull();
    expect([...strip.children].every(c => c.getAttribute('role') === 'tab')).toBe(true);
    expect(el.querySelector('.folder-add')).not.toBeNull();
  });
});
