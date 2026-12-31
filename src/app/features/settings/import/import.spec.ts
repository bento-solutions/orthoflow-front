import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiErrors } from '../../../core/services/api-error.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { ImportApi, ImportCheck, ImportJob, ImportOptions } from '../../../core/services/import-api.service';
import { PermissionService } from '../../../core/services/permission.service';
import { PhoneScreenService } from '../../../core/services/phone-screen.service';
import { ImportSettingsComponent } from './import-settings.component';

const CHECK: ImportCheck = {
  kind: 'PATIENTS', sure: true, titled: true, sheet: 0, sheets: [{ index: 0, name: '', lines: 4 }],
  columns: [
    { index: 0, title: 'Nom', samples: ['ALAOUI'], field: 'lastName', guessed: false, reserved: false },
    { index: 1, title: 'Prénom', samples: ['Fatima'], field: 'firstName', guessed: false, reserved: false },
    { index: 2, title: 'Solde', samples: ['200'], guessed: false, reserved: false },
  ],
  fields: [{ key: 'lastName', label: 'Nom', required: true }, { key: 'firstName', label: 'Prénom', required: true }, { key: 'dateOfBirth', label: 'Date de naissance', required: false }],
  counts: { total: 3, ready: 1, update: 0, exists: 1, problem: 1, removed: 0, warnings: 0 }, missingPatients: 0, priceChanges: 0,
  lines: [
    { number: 2, status: 'READY', values: { lastName: 'ALAOUI', firstName: 'Fatima', dateOfBirth: '1985-03-25' }, raw: { lastName: 'ALAOUI', firstName: 'Fatima' }, messages: [] },
    { number: 3, status: 'PROBLEM', values: {}, raw: { firstName: 'Omar' }, messages: [{ field: 'lastName', blocking: true, text: 'Il manque le nom' }] },
    { number: 4, status: 'EXISTS', values: { lastName: 'TAZI' }, raw: { lastName: 'TAZI' }, messages: [] },
  ],
};
const JOB = {
  id: 'j1', kind: 'PATIENTS', fileName: 'liste.xlsx', status: 'DONE', total: 1, created: 1, updated: 0, existing: 1, leftOut: 1, failed: 0, failedLines: [],
  startedBy: 'Sara', startedAt: '2026-12-31T10:00:00Z', undoable: true, undoneRemoved: 0, undoneKept: 0,
} as unknown as ImportJob;

describe('Settings › Import', () => {
  const api = { kinds: vi.fn(), list: vi.fn(), check: vi.fn(), start: vi.fn(), job: vi.fn(), undo: vi.fn(), problems: vi.fn(), template: vi.fn() };
  const confirm = { confirm: vi.fn() };

  beforeEach(() => {
    vi.resetAllMocks();
    api.kinds.mockResolvedValue([{ kind: 'PATIENTS', allowed: true, fields: [] }, { kind: 'TREATMENTS', allowed: false, fields: [] }]);
    api.list.mockResolvedValue([]);
    api.check.mockResolvedValue(CHECK);
    configure();
  });

  function configure() {
    TestBed.configureTestingModule({
      imports: [ImportSettingsComponent, TranslateModule.forRoot()],
      providers: [provideRouter([]), { provide: ImportApi, useValue: api }, { provide: ConfirmDialogService, useValue: confirm },
        { provide: PermissionService, useValue: { can: () => true } },
        { provide: ApiErrors, useValue: { report: vi.fn(), message: (e: Error) => e.message } }],
    });
  }

  const settle = async (f: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
    for (let i = 0; i < 4; i++) {
      f.detectChanges();
      await new Promise(r => setTimeout(r));
      await f.whenStable();
    }
    f.detectChanges();
  };

  async function chooseFile() {
    const f = TestBed.createComponent(ImportSettingsComponent);
    await settle(f);
    const el = f.nativeElement as HTMLElement;
    const input = el.querySelector<HTMLInputElement>('[data-testid=import-file]')!;
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'liste.xlsx')], configurable: true });
    input.dispatchEvent(new Event('change'));
    await settle(f);
    return { f, el };
  }
  const click = (el: HTMLElement, id: string) => el.querySelector<HTMLButtonElement>(`[data-testid=${id}]`)!.click();

  it('shows what the file holds before anything is saved', async () => {
    const { el } = await chooseFile();
    expect(el.querySelector('[data-testid=tally-ready]')!.textContent).toContain('1');
    expect(el.querySelector('table')!.textContent).toContain('25/03/1985');
    expect(api.start).not.toHaveBeenCalled();
  });

  it('sends a line put right on screen, then imports with it', async () => {
    api.start.mockResolvedValue(JOB);
    const { f, el } = await chooseFile();
    click(el, 'tally-problem');
    await settle(f);
    const input = el.querySelector<HTMLInputElement>('[data-line="3"] input')!;
    input.value = 'BENALI';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await settle(f);
    expect((api.check.mock.lastCall![1] as ImportOptions).corrections).toEqual({ 3: { lastName: 'BENALI' } });
    click(el, 'import-go');
    await settle(f);
    expect(api.start.mock.lastCall![1]).toMatchObject({ kind: 'PATIENTS', sheet: 0, corrections: { 3: { lastName: 'BENALI' } } });
    expect(el.querySelector('[data-testid=import-done]')).not.toBeNull();
  });

  it('asks what a file is when it is not sure, and does not import before the answer', async () => {
    api.check.mockResolvedValue({ ...CHECK, sure: false });
    const { el } = await chooseFile();
    expect(el.querySelector<HTMLButtonElement>('[data-testid=import-go]')!.disabled).toBe(true);
  });

  it('keeps on the page why a file could not be read', async () => {
    api.check.mockRejectedValue(new Error("C'est une photo"));
    const { el } = await chooseFile();
    expect(el.querySelector('[data-testid=import-refused]')!.textContent).toContain("C'est une photo");
    expect(el.querySelector('[data-testid=import-file]')).not.toBeNull();
  });

  it('takes an import back only after a yes', async () => {
    api.list.mockResolvedValue([JOB]);
    api.undo.mockResolvedValue({ ...JOB, status: 'UNDONE', undoneRemoved: 1 });
    const f = TestBed.createComponent(ImportSettingsComponent);
    await settle(f);
    const undo = () => (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-testid=import-history] button')!.click();
    confirm.confirm.mockResolvedValue(false);
    undo();
    await settle(f);
    expect(api.undo).not.toHaveBeenCalled();
    confirm.confirm.mockResolvedValue(true);
    undo();
    await settle(f);
    expect(api.undo).toHaveBeenCalledWith('j1');
  });

  it('offers a file from the computer, or just a file on a phone', async () => {
    const button = async (phone: boolean) => {
      TestBed.overrideProvider(PhoneScreenService, { useValue: { phone: () => phone } });
      const f = TestBed.createComponent(ImportSettingsComponent);
      await settle(f);
      return (f.nativeElement as HTMLElement).querySelector('.drop .btn')!.textContent!.trim();
    };
    expect(await button(false)).toBe('IMPORT.CHOOSE');
    TestBed.resetTestingModule();
    configure();
    expect(await button(true)).toBe('IMPORT.CHOOSE_PHONE');
  });
});
