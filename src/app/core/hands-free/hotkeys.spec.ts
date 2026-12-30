import { describe, expect, it } from 'vitest';
import { DEFAULT_HOTKEYS, HOTKEY_ACTIONS, comboOf, hotkeyOf, hotkeyProblem, sanitizeHotkeys } from './hotkeys';

const press = (code: string, key: string, mods: Partial<KeyboardEvent> = {}) =>
  ({ code, key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods }) as KeyboardEvent;
const problem = (e: KeyboardEvent) => hotkeyProblem(e, 'talk', DEFAULT_HOTKEYS);

describe('hotkeys', () => {
  it('are the physical keys, shown as they are printed', () => {
    expect(hotkeyOf(press('KeyQ', 'A', { ctrlKey: true, altKey: true }))).toEqual({ combo: 'Ctrl+Alt+KeyQ', label: 'A' });
    expect(comboOf(press('ShiftLeft', 'Shift', { shiftKey: true }))).toBeNull();
  });

  it('need a modifier, except the spare function keys a pedal sends', () => {
    expect(problem(press('KeyG', 'g'))).toBe('NO_MODIFIER');
    expect(problem(press('KeyG', 'G', { shiftKey: true }))).toBe('NO_MODIFIER');
    expect(problem(press('F13', 'F13'))).toBeNull();
    expect(problem(press('KeyG', 'G', { ctrlKey: true, shiftKey: true }))).toBeNull();
  });

  it('leave the browser’s and the app’s keys alone, by what is printed on them', () => {
    expect(problem(press('KeyZ', 'w', { ctrlKey: true }))).toBe('RESERVED');
    expect(problem(press('KeyK', 'k', { metaKey: true }))).toBe('RESERVED');
    expect(problem(press('KeyV', 'V', { ctrlKey: true, shiftKey: true }))).toBe('RESERVED');
    expect(problem(press('F5', 'F5'))).toBe('RESERVED');
  });

  it('do one thing each', () => {
    expect(problem(press('KeyL', 'L', { ctrlKey: true, shiftKey: true }))).toBe('TAKEN');
    expect(sanitizeHotkeys({ talk: DEFAULT_HOTKEYS.confirm })).toEqual(DEFAULT_HOTKEYS);
    expect(sanitizeHotkeys({ talk: { combo: 'F13', label: 'F13' }, listen: { combo: '<b>', label: 'x' } })).toEqual({ ...DEFAULT_HOTKEYS, talk: { combo: 'F13', label: 'F13' } });
  });

  it('come with defaults that are allowed', () => {
    for (const a of HOTKEY_ACTIONS) {
      const { combo, label } = DEFAULT_HOTKEYS[a];
      const code = combo.split('+').at(-1)!;
      expect(hotkeyProblem(press(code, label === 'Space' ? ' ' : label, { ctrlKey: true, shiftKey: true }), a, DEFAULT_HOTKEYS)).toBeNull();
    }
  });
});
