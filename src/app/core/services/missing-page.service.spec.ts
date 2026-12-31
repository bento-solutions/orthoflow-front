import '@angular/compiler';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withNavigationErrorHandler } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UploadProgressService } from '../uploads/upload-progress';
import { MissingPageService, isMissingScript, openMissingPage } from './missing-page.service';
import { ToastService } from './toast.service';

const GONE = new TypeError('Failed to fetch dynamically imported module: https://x.test/chunk-ABCD1234.js');

describe('MissingPageService', () => {
  const uploading = signal(false);
  const info = vi.fn();
  let fetchMock: ReturnType<typeof vi.fn>;
  let load: ReturnType<typeof vi.spyOn>;
  let service: MissingPageService;
  let error: unknown;

  beforeEach(() => {
    uploading.set(false);
    info.mockClear();
    sessionStorage.clear();
    error = GONE;
    fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'treatments', loadComponent: () => Promise.reject(error) }], withNavigationErrorHandler(openMissingPage)),
        { provide: ToastService, useValue: { info } },
        { provide: TranslateService, useValue: { instant: (key: string) => key } },
        { provide: UploadProgressService, useValue: { active: uploading } },
      ],
    });
    service = TestBed.inject(MissingPageService);
    load = vi.spyOn(service as unknown as { load(url: string): void }, 'load').mockImplementation(() => undefined);
  });

  afterEach(() => vi.unstubAllGlobals());

  const click = () => TestBed.inject(Router).navigateByUrl('/treatments?type=ortho').catch(() => undefined);

  it('loads the address for real when the page\'s script is gone', async () => {
    await click();
    await vi.waitFor(() => expect(load).toHaveBeenCalledExactlyOnceWith('/treatments?type=ortho'));
    expect(info).not.toHaveBeenCalled();
  });

  it('leaves any other failure alone', async () => {
    error = new Error('Cannot read properties of undefined');
    await click();
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  });

  it('does not loop: a page that fails again right after is said, not loaded again', async () => {
    await service.open('/treatments');
    await service.open('/treatments');
    expect(load).toHaveBeenCalledOnce();
    expect(info).toHaveBeenCalledExactlyOnceWith('COMMON.PAGE_NOT_OPENED', expect.any(Number));
  });

  it('keeps the app on screen when the server cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await service.open('/treatments');
    expect(load).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith('COMMON.PAGE_NOT_OPENED', expect.any(Number));
  });

  it('never cuts off a consultation or an upload', async () => {
    service.hold.set(true);
    await service.open('/treatments');
    service.hold.set(false);
    uploading.set(true);
    await service.open('/treatments');
    expect(load).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledTimes(2);
    expect(info).toHaveBeenLastCalledWith('COMMON.PAGE_AFTER_WORK', expect.any(Number));
  });

  it('knows what each browser says', () => {
    for (const message of ['Failed to fetch dynamically imported module: x', 'error loading dynamically imported module: x', 'Importing a module script failed.', "'text/html' is not a valid JavaScript MIME type."]) {
      expect(isMissingScript(new TypeError(message))).toBe(true);
    }
    expect(isMissingScript(new Error('Http failure response'))).toBe(false);
    expect(isMissingScript(null)).toBe(false);
  });
});
