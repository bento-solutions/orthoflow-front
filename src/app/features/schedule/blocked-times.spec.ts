import { afterEach, describe, expect, it } from 'vitest';
import { setClinicClock } from '../../core/utils/clinic-clock';
import type { ClinicEvent } from '../front-desk/front-desk-api.service';
import { blockedOn } from './blocked-times';

const event = (startsAt: string, endsAt: string): ClinicEvent => ({ id: 'e', title: 'Banque', startsAt, endsAt, practitionerId: 'p', fromGoogle: true, mine: true }) as ClinicEvent;
const day = new Date(2027, 0, 12);

describe('time taken by events, one day at a time', () => {
  afterEach(() => setClinicClock(null));

  it('places an event on the clinic\'s clock, whatever the computer\'s', () => {
    setClinicClock({ offsets: [{ from: '2020-01-01T00:00:00Z', minutes: 180 }] } as never);
    expect(blockedOn([event('2027-01-12T07:00:00Z', '2027-01-12T08:30:00Z')], day, 8, 19)).toMatchObject([{ from: 120, to: 210, allDay: false }]);
  });

  it('cuts an event to the hours on screen, and says when it fills the day', () => {
    setClinicClock({ offsets: [{ from: '2020-01-01T00:00:00Z', minutes: 0 }] } as never);
    expect(blockedOn([event('2027-01-12T06:00:00Z', '2027-01-12T09:00:00Z')], day, 8, 19)).toMatchObject([{ from: 0, to: 60, allDay: false }]);
    expect(blockedOn([event('2027-01-11T00:00:00Z', '2027-01-14T00:00:00Z')], day, 8, 19)).toMatchObject([{ from: 0, to: 660, allDay: true }]);
  });

  it('leaves out other days and hours that are not on screen', () => {
    setClinicClock({ offsets: [{ from: '2020-01-01T00:00:00Z', minutes: 0 }] } as never);
    expect(blockedOn([event('2027-01-12T20:00:00Z', '2027-01-12T21:00:00Z'), event('2027-01-13T09:00:00Z', '2027-01-13T10:00:00Z')], day, 8, 19)).toEqual([]);
  });
});
