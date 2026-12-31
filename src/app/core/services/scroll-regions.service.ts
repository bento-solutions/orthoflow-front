import { Injectable, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { PhoneScreenService } from './phone-screen.service';

const SCROLLERS = '.table-scroll, .overflow-x-auto, .overflow-y-auto, .overflow-auto, .tabs, [role="tablist"]';
const TAB_ROWS = '.tabs, [role="tablist"]';
const OPEN_TAB = '[aria-selected="true"], [aria-current="page"], .is-active, .active';
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const MARK = 'data-scroll-region';

/**
 * Something that scrolls has to be reachable from the keyboard, or what is past its edge cannot
 * be read without a mouse (WCAG 2.1.1). A table wider than a phone is the usual case, and the same
 * table on a desktop screen has nothing to scroll and should not be a stop on the way through the
 * page. So this looks at what each scroller holds right now, for every table in the app without
 * each screen having to ask: when it overflows and nothing inside it can take focus, it can take
 * focus itself, and it says what it is.
 *
 * On a phone it also shows that there is more: `data-more` says on which side something is hidden, and
 * the stylesheet fades that edge out (phone audit S4, S5). And a row of tabs slides to the open one,
 * which could otherwise be off the screen, as when a page is opened by its address.
 */
@Injectable({ providedIn: 'root' })
export class ScrollRegionsService {
  private readonly translate = inject(TranslateService);
  private readonly watched = new Set<HTMLElement>();
  private readonly small = inject(PhoneScreenService).small;
  /** The tab each row was last slid to, so that a person who slides the row by hand is left alone. */
  private readonly shown = new WeakMap<HTMLElement, Element>();
  private readonly tabChanges = typeof MutationObserver === 'undefined' ? null
    : new MutationObserver((changes) => new Set(changes.map((c) => (c.target as HTMLElement).closest<HTMLElement>(TAB_ROWS))).forEach((row) => row && this.reveal(row)));
  private resizes: ResizeObserver | null = null;
  private queued = false;

  start(): void {
    if (this.resizes || typeof ResizeObserver === 'undefined' || typeof MutationObserver === 'undefined') return;
    this.resizes = new ResizeObserver((entries) => entries.forEach((entry) => this.update(entry.target as HTMLElement)));
    new MutationObserver(() => this.queue()).observe(document.body, { childList: true, subtree: true });
    this.queue();
  }

  /** Mutations come in bursts while a screen renders: once per frame is plenty. */
  private queue(): void {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      document.querySelectorAll<HTMLElement>(SCROLLERS).forEach((el) => {
        if (this.watched.has(el)) return;
        this.watched.add(el);
        this.resizes?.observe(el);
        el.addEventListener('scroll', () => this.cue(el), { passive: true });
        if (el.matches(TAB_ROWS)) this.tabChanges?.observe(el, { subtree: true, attributes: true, attributeFilter: ['class', 'aria-selected', 'aria-current'] });
      });
      for (const el of this.watched) {
        if (el.isConnected) {
          this.update(el);
        } else {
          this.watched.delete(el);
          this.resizes?.unobserve(el);
        }
      }
    });
  }

  private update(el: HTMLElement): void {
    this.cue(el);
    if (el.matches(TAB_ROWS)) this.reveal(el);
    const overflows = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
    const needsStop = overflows && !el.querySelector(FOCUSABLE);
    if (needsStop === el.hasAttribute(MARK)) return;
    if (needsStop) {
      el.setAttribute(MARK, '');
      el.tabIndex = 0;
      // A group, not a region: a page can have several, and landmarks must each have their own name.
      el.setAttribute('role', 'group');
      el.setAttribute('aria-label', this.translate.instant('COMMON.SCROLLABLE'));
    } else {
      el.removeAttribute(MARK);
      el.removeAttribute('tabindex');
      el.removeAttribute('role');
      el.removeAttribute('aria-label');
    }
  }

  /** Marks on which side of a scroller something is hidden. */
  private cue(el: HTMLElement): void {
    const hidden = el.scrollWidth - el.clientWidth;
    // Right to left, the browser counts the same distance downwards from 0.
    const at = Math.abs(el.scrollLeft);
    const slides = hidden > 4 && getComputedStyle(el).overflowX !== 'visible';
    const more = !slides ? null : at <= 4 ? 'end' : at >= hidden - 4 ? 'start' : 'both';
    if (more === el.getAttribute('data-more')) return;
    if (more) el.setAttribute('data-more', more); else el.removeAttribute('data-more');
  }

  /** On a phone, slides a row of tabs so that the open one is in its middle. The page itself does not move. */
  private reveal(row: HTMLElement): void {
    const open = row.querySelector(OPEN_TAB);
    if (!open || !this.small() || this.shown.get(row) === open || row.scrollWidth <= row.clientWidth + 1) return;
    const first = !this.shown.has(row);
    this.shown.set(row, open);
    const tab = open.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    const behavior = first ? 'auto' : 'smooth';
    // The first one opens the row at its start, with nothing cut off before it.
    if (open === row.firstElementChild) row.scrollTo({ left: 0, behavior });
    else row.scrollBy({ left: tab.left + tab.width / 2 - (box.left + box.width / 2), behavior });
  }
}
