import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { PatientDirectoryApi } from '../../../features/patients/patient-directory-api.service';
import { CommandRegistryService } from '../../../core/services/command-registry.service';
import { PermissionService } from '../../../core/services/permission.service';
import { PhoneScreenService } from '../../../core/services/phone-screen.service';
import { CommandPaletteComponent } from './command-palette.component';

describe('search and commands', () => {
  let onPhone = false;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CommandPaletteComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: PhoneScreenService, useValue: { phone: () => onPhone } },
        { provide: PermissionService, useValue: { can: () => true, canAny: () => true } },
        { provide: PatientDirectoryApi, useValue: {} },
      ],
    });
  });

  function open(phone: boolean) {
    onPhone = phone;
    const registry = TestBed.inject(CommandRegistryService);
    const fixture = TestBed.createComponent(CommandPaletteComponent);
    registry.toggle();
    fixture.detectChanges();
    return { fixture, registry, el: fixture.nativeElement as HTMLElement };
  }

  it('names the keys on a computer', () => {
    const { el } = open(false);
    expect([...el.querySelectorAll('kbd')].map(k => k.textContent)).toContain('Esc');
    expect(el.querySelector('.palette-close')).toBeNull();
  });

  it('names no key on a phone, and closes by a button instead', () => {
    const { el, fixture, registry } = open(true);
    expect(el.querySelector('kbd')).toBeNull();
    el.querySelector<HTMLButtonElement>('.palette-close')!.click();
    fixture.detectChanges();
    expect(registry.isOpen()).toBe(false);
    expect(el.querySelector('.palette-panel')).toBeNull();
  });
});
