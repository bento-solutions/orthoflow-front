/**
 * The states a visit is drawn in. Six come from the steel design (in chair, in lobby, booked,
 * unconfirmed, no-show, open slot); finished and cancelled are the muted and struck forms of the same.
 * An offer is an open slot proposed to the waiting list.
 */
export type VisitState = 'chair' | 'lobby' | 'booked' | 'unconfirmed' | 'noshow' | 'open' | 'offer' | 'checkout' | 'finished' | 'cancelled';

/** The server's appointment status, as a visit state. LATE is a booked visit that is at risk. */
const BY_STATUS: Readonly<Record<string, VisitState>> = {
  SCHEDULED: 'unconfirmed',
  CONFIRMED: 'booked',
  LATE: 'unconfirmed',
  ARRIVED: 'lobby',
  IN_CHAIR: 'chair',
  IN_PROGRESS: 'chair',
  COMPLETED: 'finished',
  CANCELLED: 'cancelled',
  NO_SHOW: 'noshow',
};

export function visitState(status: string | null | undefined): VisitState {
  return BY_STATUS[(status ?? '').toUpperCase()] ?? 'booked';
}

/** Translation key of a state's name. */
export const VISIT_STATE_KEY: Readonly<Record<VisitState, string>> = {
  chair: 'VISIT.IN_CHAIR',
  lobby: 'VISIT.IN_LOBBY',
  booked: 'VISIT.BOOKED',
  unconfirmed: 'VISIT.UNCONFIRMED',
  noshow: 'VISIT.NO_SHOW',
  open: 'VISIT.OPEN_SLOT',
  offer: 'VISIT.OFFER',
  checkout: 'VISIT.CHECKOUT',
  finished: 'VISIT.FINISHED',
  cancelled: 'VISIT.CANCELLED',
};

/** The pill class of a state: the same styles drive the timeline chips and the table pills. */
export const VISIT_PILL: Readonly<Record<VisitState, string>> = {
  chair: 'pill-ink',
  lobby: 'pill-active',
  booked: 'pill-booked',
  unconfirmed: 'pill-attention',
  noshow: 'pill-noshow',
  open: 'pill-idle',
  offer: 'pill-booked',
  checkout: 'pill-idle',
  finished: 'pill-done',
  cancelled: 'pill-cancelled',
};
