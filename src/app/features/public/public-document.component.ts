import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { api } from '../../core/api/url';
import { filenameFromDisposition } from '../../core/services/download.service';
import { PublicShellComponent } from './public-shell.component';
import { LoaderComponent } from '../../shared/ui/loader.component';

/**
 * Public expiring document download page linked from automated WhatsApp messages
 * when a Devis, Invoice, Medical Report, or Treatment Plan is printed.
 */
@Component({
  selector: 'app-public-document',
  standalone: true,
  imports: [LoaderComponent, TranslateModule, PublicShellComponent],
  template: `
    <app-public-shell clinic="">
      @if (state() === 'loading') {
        <app-loader block class="min-h-[50vh]" [size]="56" />
      } @else if (state() === 'invalid') {
        <section class="card card-pad text-center">
          <h1 class="text-xl font-bold text-ink-900">{{ 'PUB.INVALID_TITLE' | translate }}</h1>
          <p class="mt-2 text-ink-600">{{ 'PUB.INVALID_TEXT' | translate }}</p>
        </section>
      } @else {
        <section class="card card-pad space-y-4 text-center">
          <h1 class="text-xl font-bold text-ink-900">{{ 'PUB.DOC.READY_TITLE' | translate }}</h1>
          <p class="text-sm text-ink-600">{{ fileName() }}</p>
          <div class="flex flex-wrap justify-center gap-3">
            <a class="btn btn-primary" [href]="blobUrl()" [download]="fileName()">
              {{ 'PUB.DOC.DOWNLOAD' | translate }}
            </a>
          </div>
        </section>
      }
    </app-public-shell>
  `,
})
export class PublicDocumentComponent implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly token = inject(ActivatedRoute).snapshot.paramMap.get('token') ?? '';

  protected readonly state = signal<'loading' | 'ready' | 'invalid'>('loading');
  protected readonly blobUrl = signal('');
  protected readonly fileName = signal('document.pdf');

  constructor() {
    void this.load();
  }

  ngOnDestroy(): void {
    const url = this.blobUrl();
    if (url) {
      URL.revokeObjectURL(url);
    }
  }

  private async load(): Promise<void> {
    try {
      const response = await firstValueFrom(
        this.http.get(api(`/public/documents/${encodeURIComponent(this.token)}`), {
          responseType: 'blob',
          observe: 'response',
        }),
      );
      if (!response.body) {
        this.state.set('invalid');
        return;
      }
      const name = filenameFromDisposition(response.headers.get('Content-Disposition'), 'document.pdf');
      const url = URL.createObjectURL(response.body);
      this.fileName.set(name);
      this.blobUrl.set(url);
      this.state.set('ready');

      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      this.state.set('invalid');
    }
  }
}
