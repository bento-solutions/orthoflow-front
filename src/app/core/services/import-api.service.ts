import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { api } from '../api/url';
import type { Req, Wire } from '../api/wire';
import { DownloadService, readableError } from './download.service';
import { LanguageService } from './language.service';

export type ImportKindInfo = Wire<'ImportKindInfo'>;
export type ImportKind = ImportKindInfo['kind'];
export type ImportField = Wire<'ImportField'>;
export type ImportJob = Wire<'ImportJob'>;
export type ImportCheckedLine = Wire<'ImportCheckedLine'>;
export type ImportLineStatus = ImportCheckedLine['status'];
/** `field` is absent for a column that is not used. */
export type ImportFileColumn = Omit<Wire<'ImportFileColumn'>, 'field'> & { field?: string | null };
export type ImportCheck = Omit<Wire<'ImportCheck'>, 'columns'> & { columns: ImportFileColumn[] };
/** What the person chose on the check screen; sent with the file each time. */
export type ImportOptions = Req<'ImportOptions'>;

/**
 * Settings › Import. The server keeps no file: every step sends it again, with the choices made
 * so far. Its messages come written in the language of the screen.
 */
@Injectable({ providedIn: 'root' })
export class ImportApi {
  private readonly http = inject(HttpClient);
  private readonly downloads = inject(DownloadService);
  private readonly language = inject(LanguageService);

  kinds(): Promise<ImportKindInfo[]> {
    return firstValueFrom(this.http.get<ImportKindInfo[]>(api('/imports/kinds'), { params: this.lang() }));
  }

  template(kind: ImportKind): Promise<void> {
    return this.downloads.download('/imports/template', { kind, ...this.lang() }, 'modele.xlsx');
  }

  check(file: File, options: ImportOptions): Promise<ImportCheck> {
    return firstValueFrom(this.http.post<ImportCheck>(api('/imports/check'), this.form(file, options), { params: this.lang() }));
  }

  start(file: File, options: ImportOptions): Promise<ImportJob> {
    return firstValueFrom(this.http.post<ImportJob>(api('/imports'), this.form(file, options), { params: this.lang() }));
  }

  /** The lines that cannot be imported, as an Excel file with the reason beside each. */
  async problems(file: File, options: ImportOptions): Promise<Blob> {
    try {
      return await firstValueFrom(this.http.post(api('/imports/problems'), this.form(file, options), { params: this.lang(), responseType: 'blob' }));
    } catch (e) {
      throw await readableError(e);
    }
  }

  list(): Promise<ImportJob[]> {
    return firstValueFrom(this.http.get<ImportJob[]>(api('/imports')));
  }

  job(id: string): Promise<ImportJob> {
    return firstValueFrom(this.http.get<ImportJob>(api(`/imports/${id}`)));
  }

  undo(id: string): Promise<ImportJob> {
    return firstValueFrom(this.http.post<ImportJob>(api(`/imports/${id}/undo`), {}, { params: this.lang() }));
  }

  private lang(): { lang: string } {
    return { lang: this.language.currentLang() };
  }

  private form(file: File, options: ImportOptions): FormData {
    const form = new FormData();
    form.append('file', file, file.name);
    form.append('options', new Blob([JSON.stringify(options)], { type: 'application/json' }));
    return form;
  }
}
