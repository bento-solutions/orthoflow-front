import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClinicClock, clinicDate, clinicIso, clinicNow, fromClinicInput, setClinicClock, toClinicInput } from './clinic-clock';
import { formatDate, isoDate, periodFor } from './format';

/** Morocco: an hour ahead of UTC until it went back to GMT for good. */
const MOROCCO: ClinicClock = {
  timeZone: 'Africa/Casablanca',
  offsets: [{ from: null as never, minutes: 60 }, { from: '2026-09-20T02:00:00Z', minutes: 0 }],
};
const PARIS: ClinicClock = {
  timeZone: 'Europe/Paris',
  offsets: [
    { from: null as never, minutes: 60 },
    { from: '2027-03-28T01:00:00Z', minutes: 120 },
    { from: '2027-10-31T01:00:00Z', minutes: 60 },
  ],
};
/** No computer that runs these tests is likely to be here: 5 h 45 ahead of UTC. */
const KATHMANDU: ClinicClock = { timeZone: 'Asia/Kathmandu', offsets: [{ from: null as never, minutes: 345 }] };

describe('the clinic clock', () => {
  afterEach(() => { setClinicClock(null); vi.useRealTimers(); });

  it('reads a typed time on the clinic\'s clock, on either side of a change', () => {
    setClinicClock(MOROCCO);
    expect(fromClinicInput('2026-09-10T10:00')).toBe('2026-09-10T09:00:00.000Z');
    expect(fromClinicInput('2027-01-12T10:00')).toBe('2027-01-12T10:00:00.000Z');
  });

  it('reads the hour a change repeats or skips the way the server does', () => {
    setClinicClock(PARIS);
    // 02:30 happens twice on 31 October: the first one. 02:30 never happens on 28 March: 03:30.
    expect(fromClinicInput('2027-10-31T02:30')).toBe('2027-10-31T00:30:00.000Z');
    expect(fromClinicInput('2027-10-31T03:30')).toBe('2027-10-31T02:30:00.000Z');
    expect(fromClinicInput('2027-03-28T02:30')).toBe('2027-03-28T01:30:00.000Z');
    expect(fromClinicInput('2027-03-28T01:30')).toBe('2027-03-28T00:30:00.000Z');
    expect(fromClinicInput('2027-07-01T10:00')).toBe('2027-07-01T08:00:00.000Z');
  });

  it('gives a date that reads what the clinic\'s clock shows, and takes it back', () => {
    setClinicClock(KATHMANDU);
    const date = clinicDate('2027-01-12T20:30:00Z');
    expect([isoDate(date), date.getHours(), date.getMinutes()]).toEqual(['2027-01-13', 2, 15]);
    expect(clinicIso(date)).toBe('2027-01-12T20:30:00.000Z');
    expect(toClinicInput(date)).toBe('2027-01-13T02:15');
    expect(fromClinicInput('2027-01-13T02:15')).toBe('2027-01-12T20:30:00.000Z');
  });

  it('leaves an unreadable moment unreadable instead of throwing', () => {
    setClinicClock(KATHMANDU);
    expect(toClinicInput(clinicDate('garbage'))).toBe('');
    expect(formatDate('garbage', 'datetime', 'fr')).toBe('—');
  });

  it('knows which day it is at the clinic', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-01-31T19:00:00Z') });
    setClinicClock(KATHMANDU);
    expect(isoDate(clinicNow())).toBe('2027-02-01');
    expect(periodFor('month')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
  });

  it('writes a moment on the clinic\'s clock, and a day or a time with no offset as it stands', () => {
    setClinicClock(KATHMANDU);
    expect(formatDate('2027-01-12T04:15:00Z', 'time', 'fr')).toBe('10:00');
    expect(formatDate('2027-01-12T05:15:00+01:00', 'time', 'fr')).toBe('10:00');
    expect(formatDate(Date.parse('2027-01-12T20:30:00Z'), 'datetime', 'en')).toBe('13 Jan 2027, 02:15');
    expect(formatDate('2027-01-12', 'date', 'en')).toBe('12 Jan 2027');
    expect(formatDate('2027-01-12T10:00:00', 'time', 'fr')).toBe('10:00');
    expect(formatDate(new Date(2027, 0, 12, 10, 0), 'time', 'fr')).toBe('10:00');
  });

  it('is kept on the computer for the next visit, and forgotten when asked', () => {
    setClinicClock(KATHMANDU);
    expect(JSON.parse(localStorage.getItem('orthoflow_clinic_clock')!)).toEqual(KATHMANDU);
    setClinicClock(null);
    expect(localStorage.getItem('orthoflow_clinic_clock')).toBeNull();
  });

  it('starts from the kept clock before the server has answered', async () => {
    localStorage.setItem('orthoflow_clinic_clock', JSON.stringify(KATHMANDU));
    vi.resetModules();
    const fresh = await import('./clinic-clock');
    expect(fresh.fromClinicInput('2027-01-12T10:00')).toBe('2027-01-12T04:15:00.000Z');
  });

  it('goes by the computer while no server has sent a clock', () => {
    expect(fromClinicInput('2027-01-12T10:00')).toBe(new Date('2027-01-12T10:00').toISOString());
    expect(clinicDate('2027-01-12T10:00:00Z')).toEqual(new Date('2027-01-12T10:00:00Z'));
  });
});
