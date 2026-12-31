import { clinicFigures } from '../../core/utils/clinic-clock';
import type { ClinicEvent } from '../front-desk/front-desk-api.service';

/** A clinic event as one day of the agenda shows it, cut to the hours on screen. */
export interface BlockedTime {
  /** One event over several days is drawn once a day. */
  key: string;
  event: ClinicEvent;
  /** Minutes from the first hour on screen. */
  from: number;
  to: number;
  /** Covers the whole working day: its hours are not worth printing. */
  allDay: boolean;
}

/** The events that take time on a day (on the clinic's clock), between two hours of it. */
export function blockedOn(events: readonly ClinicEvent[], day: Date, startHour: number, endHour: number): BlockedTime[] {
  const midnight = Date.UTC(day.getFullYear(), day.getMonth(), day.getDate());
  const length = (endHour - startHour) * 60;
  return events.flatMap(event => {
    const minutes = (iso: string): number => (clinicFigures(Date.parse(iso)) - midnight) / 60_000 - startHour * 60;
    const from = Math.max(0, minutes(event.startsAt));
    const to = Math.min(length, minutes(event.endsAt));
    return to > from ? [{ key: `${event.id}|${day.toDateString()}`, event, from, to, allDay: from === 0 && to === length }] : [];
  });
}
