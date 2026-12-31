import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { InstallService } from '../../core/install/install.service';
import { CabinetService } from '../../core/services/cabinet.service';
import { HelpPanelService } from '../../core/services/help-panel.service';
import { NavModel } from '../../core/services/nav-model.service';
import { ThemeService } from '../../core/services/theme.service';
import { SidebarComponent } from './sidebar.component';

describe('SidebarComponent: what a narrow phone finds in the menu', () => {
  const theme = { toggle: vi.fn(), effective: signal<'light' | 'dark'>('light') };

  function mount(drawer: boolean) {
    theme.toggle.mockClear();
    TestBed.configureTestingModule({
      imports: [SidebarComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: ThemeService, useValue: theme },
        { provide: CabinetService, useValue: { cabinetInfo: signal(null) } },
        { provide: InstallService, useValue: { way: signal(null), show: vi.fn() } },
        { provide: NavModel, useValue: { visibleGroups: signal([]), primaryItems: signal([]), moreGroups: signal([]), inMore: signal(false), count: () => 0 } },
      ],
    });
    const fixture = TestBed.createComponent(SidebarComponent);
    fixture.componentRef.setInput('drawer', drawer);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('switches the theme from the drawer', () => {
    const { el } = mount(true);
    el.querySelector<HTMLButtonElement>('[data-drawer-theme]')!.click();
    expect(theme.toggle).toHaveBeenCalledOnce();
  });

  it('opens help and asks for the drawer to close first', () => {
    const { fixture, el } = mount(true);
    const help = TestBed.inject(HelpPanelService);
    const order: string[] = [];
    fixture.componentInstance.helpAsked.subscribe(() => order.push(help.open() ? 'help already open' : 'close'));
    el.querySelector<HTMLButtonElement>('[data-drawer-help]')!.click();
    expect(order).toEqual(['close']);
    expect(help.open()).toBe(true);
  });

  it('has neither outside the drawer', () => {
    const { el } = mount(false);
    expect(el.querySelector('[data-drawer-theme]')).toBeNull();
    expect(el.querySelector('[data-drawer-help]')).toBeNull();
  });
});
