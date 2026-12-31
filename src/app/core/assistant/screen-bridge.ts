/**
 * The screen, as the assistant sees and works it: the fields and buttons of what is open (the
 * front dialog or drawer, else the page), each with an id, its label, its value and its choices; and
 * the actions it may take on them: fill a field, choose an option, tick a box, press a button.
 *
 * Buttons that save, send, delete, pay or otherwise commit are listed as locked and are never pressed
 * here, whatever the assistant asks: the person presses those. So is everything in the clinical record's
 * own tools (the charts, the consultation), which save as they are touched. {@link ScreenGuard} stops
 * whatever would still save. The server only relays what the model asked for.
 */

export interface ScreenAction {
  /** fill (text, number, date, address…), choose (an option), check (true / false), press (a button). */
  do: 'fill' | 'choose' | 'check' | 'press';
  /** The id from the latest screen: f3, b2, t1… */
  id: string;
  value?: string | number | boolean | null;
}

export interface ScreenResult {
  done: string[];
  refused: string[];
  screen: string;
}

const ID_ATTR = 'data-assistant-id';
const MAX_ITEMS = 160;
const MAX_OPTIONS = 40;
const MAX_TEXT = 120;
/** The page's own text (titles, figures, rows) is read up to this much, before its fields and buttons. */
const MAX_TEXT_LINES = 150;
const MAX_TEXT_CHARS = 12_000;
const MAX_LINE = 240;

/** Elements whose text makes one line: a table row, a list item, a paragraph, a heading… */
const LINE = 'tr, [role="row"], li, [role="listitem"], p, h1, h2, h3, h4, h5, h6, [role="heading"], dt, dd, caption, figcaption, legend, summary, blockquote, pre';
/** Inline elements: their text belongs to the line around them. */
const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'BDO', 'CITE', 'CODE', 'DATA', 'DEL', 'DFN', 'EM', 'I', 'INS', 'KBD', 'MARK', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'VAR']);
/** Cells of a line: a table's are read apart with "|", a term and its value with ":". */
const CELL = 'td, th, dt, dd, [role="cell"], [role="gridcell"], [role="columnheader"], [role="rowheader"]';
/** Text that is not content, or that the fields and buttons listed after it already give. */
const NOT_TEXT = 'script, style, template, noscript, svg, app-icon, [aria-hidden="true"], [hidden], [inert], '
  + 'button, [role="tab"], select, textarea, label, .label, nav ol, app-assistant-panel, app-help-panel';
/** Panels that are not the page. */
const NOT_SCREEN = 'app-assistant-panel, app-help-panel, app-command-palette';
/** Where a press or a choice is itself a clinical entry: read, never worked. */
const CLINICAL = 'app-treatment-chart, app-perio-chart, app-gum-status, app-mini-tooth-chart, app-dental-3d-chart, app-dental-chart, app-tooth-detail, '
  + 'app-consultation-drawer, app-consultation-panel, app-consultation-cockpit, app-voice-session-dock, app-voice-session-panel, app-session-review';

/** Words of buttons that commit something: saving, sending, deleting, paying, starting a consultation… (EN, FR, AR). */
const COMMITS = new RegExp([
  'save', 'send', 'submit', 'delete', 'remove', 'pay', 'confirm', 'publish', 'issue', 'approve', 'validate', 'void', 'refund',
  'archive', 'sign out', 'log ?out', 'import', 'export', 'download', 'print', 'transfer', 'lock', 'revoke', 'reset', 'invite',
  'merge', 'finali[sz]', 'accept', 'reject', 'decline', 'apply', 'convert', 'duplicate', 'generate', 'check.?in', 'mark ', 'cancel .',
  '\\b(book|start|end|finish|call|close|record|post|adjust)\\b',
  'enregistr', 'envoy', 'supprim', 'retir', 'encaiss', 'valid', 'publi', 'archiv', 'deconnect', 'telecharg', 'imprim', 'remplac',
  'clotur', 'emettre', 'rembours', 'revoqu', 'reinitialis', 'invit', 'fusionn', 'termin', 'demarr', 'commenc', 'appel', 'relanc',
  'refus', 'appliqu', 'convert', 'dupliqu', 'gener', 'marqu', 'arrive', 'annuler .', 'ajuster',
  'حفظ', 'ارسال', 'حذف', 'دفع', 'تاكيد', 'نشر', 'اصدار', 'تصدير', 'استيراد', 'طباعه', 'طباعة', 'خروج', 'انهاء', 'بدء', 'قبول', 'رفض', 'دمج', 'تنزيل', 'الغاء .', 'تطبيق', 'اتصال',
].join('|'));

/** The button that only puts a dialog away; "Close the till" is another matter. */
const CLOSES = new Set(['close', 'fermer', 'اغلاق']);

const strip = (s: string): string => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
const cut = (s: string, n = MAX_TEXT): string => (s.length > n ? s.slice(0, n) + '…' : s);
const quote = (s: string): string => JSON.stringify(cut(s));

/** Whether a button commits something, by its name or because it submits its form; such buttons stay with the person. */
export function commits(label: string, submits = false): boolean {
  const name = strip(label);
  return submits || (COMMITS.test(name) && !CLOSES.has(name));
}

const submits = (el: HTMLButtonElement | HTMLInputElement): boolean => el.type === 'submit' && el.form !== null;
const clinical = (el: HTMLElement): boolean => el.closest(CLINICAL) !== null;

/** The front dialog or drawer when one is open, else the page; never the assistant or the help. */
export function screenRoot(doc: Document = document): HTMLElement | null {
  // A document shown over the page is not modal, and the page behind it is not what is being looked at.
  const shown = doc.querySelector<HTMLElement>('app-document-viewer [role="dialog"]');
  if (shown && visible(shown)) return shown;
  const dialogs = [...doc.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')]
    .filter(d => visible(d) && !d.closest(NOT_SCREEN));
  return dialogs.at(-1) ?? doc.querySelector<HTMLElement>('main') ?? doc.body;
}

function visible(el: HTMLElement): boolean {
  if (el.closest('[aria-hidden="true"], [hidden], [inert]')) return false;
  // A document without layout (tests) has no sizes: there, everything present counts as visible.
  const laidOut = el.ownerDocument.documentElement.clientWidth > 0;
  return !laidOut || el.getClientRects().length > 0;
}

/** Text of an element without its icons, nor what `without` matches. */
function textOf(el: Element, without = ''): string {
  const copy = el.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('app-icon, svg, [aria-hidden="true"]' + (without ? ', ' + without : '')).forEach(n => n.remove());
  // Pieces of text in separate elements ("Manual invoice" / "Free-form…") are read as separate words.
  const parts: string[] = [];
  const walker = copy.ownerDocument.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) parts.push(n.textContent ?? '');
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function byIds(doc: Document, ids: string | null): string {
  return (ids ?? '').split(/\s+/).map(id => doc.getElementById(id)).filter(Boolean).map(e => textOf(e!)).join(' ').trim();
}

/** The name a person would use for a field or button. */
export function labelOf(el: HTMLElement): string {
  const doc = el.ownerDocument;
  const aria = el.getAttribute('aria-label')?.trim();
  if (aria) return aria;
  const labelled = byIds(doc, el.getAttribute('aria-labelledby'));
  if (labelled) return labelled;
  if (el.id) {
    const forLabel = [...doc.querySelectorAll('label')].find(l => l.htmlFor === el.id);
    if (forLabel) return textOf(forLabel);
  }
  const wrapping = el.closest('label');
  if (wrapping) {
    const fieldLabel = wrapping.querySelector('.label, .label-required');
    // A label around its control: the control's own text (a choice's options) is not part of its name.
    const t = fieldLabel ? textOf(fieldLabel) : textOf(wrapping, 'select, textarea, button');
    if (t) return t;
  }
  const prev = el.previousElementSibling;
  if (prev?.matches('label, .label, .label-required')) return textOf(prev);
  const parentLabel = el.parentElement?.querySelector(':scope > .label, :scope > .label-required');
  if (parentLabel) return textOf(parentLabel);
  if (el instanceof HTMLButtonElement || el.getAttribute('role') === 'tab' || el instanceof HTMLAnchorElement) {
    const t = textOf(el);
    if (t) return t;
  }
  return (el.getAttribute('placeholder') ?? el.getAttribute('title') ?? '').trim();
}

interface Item { id: string; el: HTMLElement; line: string }

/** The element whose text a piece of text belongs to: its row, item, paragraph, or the block around it. */
function lineOf(el: Element, root: Element): Element {
  // A term and its value wrapped together (<dl><div><dt>ICE</dt><dd>…</dd></div>) make one line.
  const group = el.closest('dl > div');
  if (group && root.contains(group)) return group;
  const line = el.closest(LINE);
  if (line && root.contains(line)) return line;
  let e = el;
  while (INLINE.has(e.tagName) && e !== root && e.parentElement) e = e.parentElement;
  return e;
}

/**
 * The text the screen shows, one line per row, item, paragraph, heading or block, each starting
 * with "·": what the person sees and may ask about. Fields and buttons are left to the list after it.
 */
export function pageText(root: HTMLElement): string[] {
  const lines: string[] = [];
  let chars = 0;
  let current: Element | null = null;
  let parts: { cell: Element | null; text: string }[] = [];
  const shown = new Map<Element, boolean>();
  const flush = () => {
    let line = '';
    let last: Element | null = null;
    for (const p of parts) {
      if (line) line += p.cell && last && p.cell !== last ? (last.matches('dt') && p.cell.matches('dd') ? ': ' : ' | ') : ' ';
      line += p.text;
      last = p.cell;
    }
    parts = [];
    line = cut(line.replace(/\s+/g, ' ').trim(), MAX_LINE);
    if (!line || lines.at(-1) === '· ' + line) return;
    lines.push('· ' + line);
    chars += line.length + 3;
  };
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
    const parent = n.parentElement;
    if (!text || !parent || parent.closest(NOT_TEXT)) continue;
    const line = lineOf(parent, root);
    let ok = shown.get(line);
    if (ok === undefined) { ok = visible(line as HTMLElement); shown.set(line, ok); }
    if (!ok) continue;
    if (line !== current) {
      flush();
      if (lines.length >= MAX_TEXT_LINES || chars >= MAX_TEXT_CHARS) return lines;
      current = line;
    }
    const cell = parent.closest(CELL);
    parts.push({ cell: cell && line.contains(cell) ? cell : null, text });
  }
  flush();
  return lines.slice(0, MAX_TEXT_LINES);
}

/**
 * Reads the screen: the text it shows, then each field and button, marked with an id and described
 * one per line. Ids are only valid until the next read.
 */
export function readScreen(doc: Document = document): string {
  doc.querySelectorAll(`[${ID_ATTR}]`).forEach(e => e.removeAttribute(ID_ATTR));
  const root = screenRoot(doc);
  if (!root) return 'Screen: nothing open';
  const title = root.getAttribute('aria-label') || (root.matches('[role="dialog"]') ? labelOf(root) : '') || doc.title;
  const header = root.matches('[role="dialog"]') ? `Screen: dialog ${quote(title)}` : `Screen: page ${quote(title)}`;
  const items: Item[] = [];
  let f = 0, b = 0;
  const candidates = root.querySelectorAll<HTMLElement>(
    'input, textarea, select, [contenteditable="true"], [role="switch"], [role="checkbox"], button, [role="tab"], a[href]');
  for (const el of candidates) {
    if (items.length >= MAX_ITEMS) break;
    if (!visible(el) || el.closest(NOT_SCREEN)) continue;
    const line = describe(el, () => `f${++f}`, () => `b${++b}`);
    if (!line) continue;
    el.setAttribute(ID_ATTR, line.id);
    items.push({ id: line.id, el, line: line.text });
  }
  return [header, ...pageText(root), ...items.map(i => i.line)].join('\n');
}

const lockMark = (locked: boolean, state: string): string => (locked && !state.includes('[locked]') ? ' [locked]' + state : state);

function describe(el: HTMLElement, field: () => string, button: () => string): { id: string; text: string } | null {
  const label = labelOf(el) || '(no label)';
  const disabled = (el as HTMLInputElement).disabled || el.getAttribute('aria-disabled') === 'true' ? ' (disabled)' : clinical(el) ? ' [locked]' : '';
  if (el instanceof HTMLInputElement) {
    const type = el.type;
    if (['hidden', 'file', 'image', 'reset'].includes(type)) return null;
    if (type === 'submit' || type === 'button') {
      const id = button();
      return { id, text: `${id} button ${quote(el.value || label)}${lockMark(commits(el.value || label, submits(el)), disabled)}` };
    }
    const id = field();
    if (type === 'checkbox' || type === 'radio') {
      return { id, text: `${id} ${type} ${quote(label)} = ${el.checked}${disabled}` };
    }
    const kind = type === 'date' ? 'date (YYYY-MM-DD)' : type === 'month' ? 'month (YYYY-MM)' : type === 'number' ? 'number' : type === 'email' ? 'email' : type === 'tel' ? 'phone' : 'text';
    const secret = type === 'password' ? ' (secret: never filled)' : '';
    return { id, text: `${id} ${kind} ${quote(label)} = ${type === 'password' ? '""' : quote(el.value)}${secret}${el.required ? ' (required)' : ''}${disabled}` };
  }
  if (el instanceof HTMLTextAreaElement) {
    const id = field();
    return { id, text: `${id} text ${quote(label)} = ${quote(el.value)}${el.required ? ' (required)' : ''}${disabled}` };
  }
  if (el instanceof HTMLSelectElement) {
    const id = field();
    const options = [...el.options].slice(0, MAX_OPTIONS).map(o => cut(o.text.trim(), 60));
    const more = el.options.length > MAX_OPTIONS ? `, …${el.options.length - MAX_OPTIONS} more` : '';
    const current = el.selectedIndex >= 0 ? el.options[el.selectedIndex].text.trim() : '';
    return { id, text: `${id} choice ${quote(label)} = ${quote(current)} options: ${JSON.stringify(options)}${more}${disabled}` };
  }
  if (el.isContentEditable) {
    const id = field();
    return { id, text: `${id} text ${quote(label)} = ${quote(el.textContent ?? '')}${disabled}` };
  }
  const role = el.getAttribute('role');
  if (role === 'switch' || role === 'checkbox') {
    const id = field();
    return { id, text: `${id} switch ${quote(label)} = ${el.getAttribute('aria-checked') === 'true'}${disabled}` };
  }
  if (role === 'tab') {
    const id = button();
    return { id, text: `${id} tab ${quote(label)}${el.getAttribute('aria-selected') === 'true' ? ' (selected)' : ''}${disabled}` };
  }
  if (el instanceof HTMLButtonElement) {
    if (!label.trim() || label === '(no label)') return null;
    const id = button();
    return { id, text: `${id} button ${quote(label)}${lockMark(commits(label, submits(el)), disabled)}` };
  }
  if (el instanceof HTMLAnchorElement) {
    const t = textOf(el) || label;
    if (!t || t === '(no label)') return null;
    const id = button();
    return { id, text: `${id} link ${quote(t)}${opensHere(el) ? '' : ' [locked]'}` };
  }
  return null;
}

/** Writes a value the way typing would, so Angular forms see it. */
function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.dispatchEvent(new Event('blur'));
}

const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Stops what would save while the assistant works the screen (see ScreenGuard). */
export interface Guard {
  blocked: number;
  arm(ms: number): void;
}

/** After the last step, for screens that save a moment after a change. */
const GUARD_TAIL_MS = 1500;

/**
 * Carries out the actions in order on the screen last read, then reads it again. An action that
 * cannot be done (unknown id, locked button, secret field, no such option) is refused and the rest go on.
 */
export async function act(actions: ScreenAction[], guard: Guard, doc: Document = document, settleMs = 350): Promise<ScreenResult> {
  const done: string[] = [];
  const refused: string[] = [];
  for (const a of actions.slice(0, 40)) {
    const el = [...doc.querySelectorAll<HTMLElement>(`[${ID_ATTR}]`)].find(e => e.getAttribute(ID_ATTR) === String(a.id ?? ''));
    const what = `${a.do} ${a.id}`;
    if (!el) { refused.push(`${what}: no such item on the screen (read it again)`); continue; }
    if ((el as HTMLInputElement).disabled || el.getAttribute('aria-disabled') === 'true') { refused.push(`${what}: disabled`); continue; }
    const before = guard.blocked;
    guard.arm(GUARD_TAIL_MS + settleMs);
    let outcome: string | null;
    try {
      outcome = apply(el, a);
    } catch {
      outcome = 'failed';
    }
    // A press may open a form or add a line: let the page draw it before the next step.
    await pause(a.do === 'press' ? settleMs : Math.min(settleMs, 30));
    if (!outcome && guard.blocked > before) outcome = 'locked: it would have saved, so the person does this one';
    if (outcome) refused.push(`${what}: ${outcome}`); else done.push(what);
  }
  await pause(Math.min(settleMs, 200));
  return { done, refused, screen: readScreen(doc) };
}

/** A link to a page of the app, in this tab. */
const opensHere = (el: HTMLAnchorElement): boolean =>
  !el.hasAttribute('download') && !['_blank', '_top'].includes(el.target) && el.origin === el.ownerDocument.location.origin;

/** Does one action; returns why not, or null when done. */
function apply(el: HTMLElement, a: ScreenAction): string | null {
  const value = a.value == null ? '' : String(a.value);
  if (clinical(el) && el.getAttribute('role') !== 'tab') return 'locked: the clinician records this themselves';
  switch (a.do) {
    case 'fill': {
      if (el instanceof HTMLInputElement) {
        if (el.type === 'password') return 'secret fields are never filled';
        if (el.type === 'checkbox' || el.type === 'radio') return 'use check for this';
        setValue(el, value);
        return null;
      }
      if (el instanceof HTMLTextAreaElement) { setValue(el, value); return null; }
      if (el.isContentEditable) { el.textContent = value; el.dispatchEvent(new Event('input', { bubbles: true })); return null; }
      if (el instanceof HTMLSelectElement) return choose(el, value);
      return 'not a field';
    }
    case 'choose':
      return el instanceof HTMLSelectElement ? choose(el, value) : 'not a choice';
    case 'check': {
      const want = a.value === true || value === 'true' || value === 'on' || value === '1';
      const isOn = el instanceof HTMLInputElement ? el.checked : el.getAttribute('aria-checked') === 'true';
      if (el instanceof HTMLInputElement && el.type !== 'checkbox' && el.type !== 'radio') return 'not a tick box';
      if (!(el instanceof HTMLInputElement) && !['switch', 'checkbox'].includes(el.getAttribute('role') ?? '')) return 'not a tick box';
      if (isOn !== want) el.click();
      return null;
    }
    case 'press': {
      const label = el instanceof HTMLInputElement ? el.value || labelOf(el) : labelOf(el);
      const navigates = el.getAttribute('role') === 'tab' || (el instanceof HTMLAnchorElement && opensHere(el));
      if (el instanceof HTMLAnchorElement && !navigates) return 'locked: the person opens this one';
      if (!(navigates || el instanceof HTMLButtonElement || (el instanceof HTMLInputElement && ['button', 'submit'].includes(el.type)))) return 'not a button';
      // Tabs and links only move around ("Payments" is a page, not a payment); buttons that commit stay locked.
      if (!navigates && commits(label, submits(el as HTMLButtonElement))) return 'locked: the person presses this one';
      el.click();
      return null;
    }
    default:
      return 'unknown action';
  }
}

/** Picks the option whose text or value matches, exactly first, then by its start, then anywhere. */
function choose(el: HTMLSelectElement, wanted: string): string | null {
  const w = strip(wanted);
  const options = [...el.options];
  const pick = options.find(o => strip(o.text) === w || strip(o.value) === w)
    ?? options.find(o => strip(o.text).startsWith(w))
    ?? options.find(o => w.length >= 3 && strip(o.text).includes(w));
  if (!pick) return `no option "${wanted}"`;
  el.value = pick.value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return null;
}
