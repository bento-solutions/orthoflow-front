import { DOCUMENT, Injectable, computed, inject, signal } from '@angular/core';
import { NavigationError } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { UploadProgressService } from '../uploads/upload-progress';
import { ToastService } from './toast.service';

const TRIED_KEY = 'vocaldent_page_reload';
/** The same page failing again this soon after a full load is not an old tab: loading once more would only loop. */
const TRIED_RECENTLY_MS = 30_000;

/** What Chrome, Firefox and Safari say when a script imported on demand does not arrive. */
export function isMissingScript(error: unknown): boolean {
  const message = error instanceof Error ? error.message : '';
  return /dynamically imported module|importing a module script failed|not a valid javascript mime type/i.test(message);
}

/**
 * Opens a page whose code could not be fetched. Each release replaces the page scripts, so a tab
 * left open since before it asks for files that are gone: the router then gives up without a word,
 * and the link looks dead (31 Dec 2026: treatments, settings, account). Loading the address for
 * real brings the new version and the page together.
 */
@Injectable({ providedIn: 'root' })
export class MissingPageService {
  private readonly document = inject(DOCUMENT);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly uploads = inject(UploadProgressService);

  /** Set by a screen whose work a full page load would lose, such as a consultation being recorded. */
  readonly hold = signal(false);
  private readonly busy = computed(() => this.hold() || this.uploads.active());

  async open(url: string): Promise<void> {
    if (this.busy()) return this.say('COMMON.PAGE_AFTER_WORK');
    // Offline, a full load would replace the app with the browser's error page.
    if (this.triedRecently(url) || !(await this.serverAnswers())) return this.say('COMMON.PAGE_NOT_OPENED');
    // Something may have started during the check.
    if (this.busy()) return this.say('COMMON.PAGE_AFTER_WORK');
    if (!this.remember(url)) return this.say('COMMON.PAGE_NOT_OPENED');
    this.load(url);
  }

  protected load(url: string): void {
    this.document.location.assign(url);
  }

  private async serverAnswers(): Promise<boolean> {
    try {
      return (await fetch('/', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(8000) })).ok;
    } catch {
      return false;
    }
  }

  private triedRecently(url: string): boolean {
    try {
      const tried = JSON.parse(sessionStorage.getItem(TRIED_KEY) ?? 'null') as { url: string; at: number } | null;
      return tried?.url === url && Date.now() - tried.at < TRIED_RECENTLY_MS;
    } catch {
      return false;
    }
  }

  /** False when it cannot be written down: without it, nothing would stop a loop. */
  private remember(url: string): boolean {
    try {
      sessionStorage.setItem(TRIED_KEY, JSON.stringify({ url, at: Date.now() }));
      return true;
    } catch {
      return false;
    }
  }

  private say(key: string): void {
    this.toast.info(this.translate.instant(key), 10_000);
  }
}

/** For `withNavigationErrorHandler`. Any other failure is left as it was. */
export function openMissingPage(failure: NavigationError): void {
  if (isMissingScript(failure.error)) void inject(MissingPageService).open(failure.url);
}
