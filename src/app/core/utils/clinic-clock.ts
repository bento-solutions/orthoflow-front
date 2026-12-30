import { signal } from '@angular/core';
import type { Wire } from '../api/wire';

/**
 * The clinic's clock. Every time a staff screen reads, writes or shows goes through here, never
 * through the computer's own time zone: its rules may be out of date (Morocco went back to GMT for
 * good on 2026-09-20, and an older computer still adds an hour) or belong to another country.
 *
 * Two kinds of value, not to be mixed:
 * - a moment, as the server sends it: an ISO string with its offset, or epoch milliseconds;
 * - a date on the clinic's clock: a `Date` whose `getHours()`, `getDate()`, `toDateString()`… read
 *   what the clinic's wall clock shows. `clinicDate` and `clinicNow` make one, `clinicIso` turns
 *   one back into a moment. Its `toISOString()` and `getTime()` mean nothing to the server.
 */
export type ClinicClock = Wire<'ClinicClock'>;

interface Change { from: number; minutes: number; }

const DAY = 86_400_000;

const STORE = 'orthoflow_clinic_clock';

function read(clock: ClinicClock | null | undefined): readonly Change[] | null {
  const offsets = clock?.offsets ?? [];
  return offsets.length ? offsets.map(o => ({ from: o.from ? Date.parse(o.from) : -Infinity, minutes: o.minutes })) : null;
}

/** The last clock the server sent, kept on this computer: right from the first screen, and when `/me` fails. */
function stored(): readonly Change[] | null {
  try {
    return read(JSON.parse(localStorage.getItem(STORE) ?? 'null'));
  } catch {
    return null;
  }
}

/** A signal, so what was worked out before the server answered is worked out again after. */
const changes = signal<readonly Change[] | null>(stored());

/** Takes the offsets the server sent with `/me`; null goes back to the computer's own clock. */
export function setClinicClock(clock: ClinicClock | null): void {
  changes.set(read(clock));
  try {
    if (clock) localStorage.setItem(STORE, JSON.stringify(clock));
    else localStorage.removeItem(STORE);
  } catch { /* storage is full or off: the clock still holds until the page closes */ }
}

/** How far the clinic is ahead of UTC at a moment, in milliseconds. */
function offsetAt(moment: number, list: readonly Change[]): number {
  let minutes = list[0].minutes;
  for (const change of list) {
    if (change.from > moment) break;
    minutes = change.minutes;
  }
  return minutes * 60_000;
}

/** The figures a date shows, written as if they were UTC: a number no time zone can change. */
const figures = (d: Date): number =>
  Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());

/** What the clinic's clock shows at a moment, in the same form as `figures`. */
export function clinicFigures(moment: number): number {
  const list = changes();
  return list ? moment + offsetAt(moment, list) : figures(new Date(moment));
}

/** The date on the clinic's clock at a moment. */
export function clinicDate(moment: string | number): Date {
  const at = typeof moment === 'number' ? moment : Date.parse(moment);
  if (!changes() || Number.isNaN(at)) return new Date(at);
  const f = new Date(clinicFigures(at));
  return new Date(f.getUTCFullYear(), f.getUTCMonth(), f.getUTCDate(), f.getUTCHours(), f.getUTCMinutes(), f.getUTCSeconds(), f.getUTCMilliseconds());
}

/** Now, on the clinic's clock. */
export const clinicNow = (): Date => clinicDate(Date.now());

/**
 * The moment the clinic's clock shows these figures. As the server does it: an hour that happens
 * twice is the first one, and an hour the clock skips moves on by the length of the skip.
 */
function momentOf(shown: number, list: readonly Change[]): number {
  const before = offsetAt(shown - DAY, list);
  const after = offsetAt(shown + DAY, list);
  if (offsetAt(shown - before, list) === before) return shown - before;
  return offsetAt(shown - after, list) === after ? shown - after : shown - before;
}

/** A date on the clinic's clock, as the moment the server takes. */
export function clinicIso(date: Date): string {
  const list = changes();
  return (list ? new Date(momentOf(figures(date), list)) : date).toISOString();
}

/** What was typed in a `datetime-local` input (`yyyy-MM-ddTHH:mm`), as the moment the server takes. */
export function fromClinicInput(typed: string): string {
  const list = changes();
  return new Date(list ? momentOf(Date.parse(`${typed}Z`), list) : typed).toISOString();
}

/** A date on the clinic's clock as a `datetime-local` input wants it. */
export function toClinicInput(date: Date): string {
  return Number.isNaN(date.getTime()) ? '' : new Date(figures(date)).toISOString().slice(0, 16);
}
