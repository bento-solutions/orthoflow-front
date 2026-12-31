import type { TranslateService } from '@ngx-translate/core';

/** A sentence with a figure in it: `KEY_ONE` for one, `KEY_MANY` otherwise. */
export function counted(translate: TranslateService, key: string, count: number): string {
  return translate.instant(`${key}_${count === 1 ? 'ONE' : 'MANY'}`, { count });
}

export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
