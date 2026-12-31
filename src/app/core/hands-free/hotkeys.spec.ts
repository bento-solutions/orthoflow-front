import { describe, expect, it } from 'vitest';
import { DEFAULT_HOTKEYS, HOTKEY_ACTIONS, LoneModifierPress, comboOf, hotkeyOf, hotkeyProblem, sanitizeHotkeys, writesHere } from './hotkeys';

const press = (code: string, key: string, mods: Partial<KeyboardEvent> = {}) =>
  ({ code, key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods }) as KeyboardEvent;
const problem = (e: KeyboardEvent) => hotkeyProblem(e, 'talk', DEFAULT_HOTKEYS);

describe('hotkeys', () => {
  it('are the physical keys, shown as they are printed', () => {
    expect(hotkeyOf(press('KeyQ', 'A', { ctrlKey: true, altKey: true }))).toEqual({ combo: 'Ctrl+Alt+KeyQ', label: 'A' });
    expect(comboOf(press('ShiftLeft', 'Shift', { shiftKey: true }))).toBeNull();
  });

  it('may be one plain key for talking only, unless the app or the browser uses it', () => {
    expect(problem(press('KeyG', 'g'))).toBeNull();
    expect(hotkeyProblem(press('KeyG', 'g'), 'confirm', DEFAULT_HOTKEYS)).toBe('NO_MODIFIER');
    for (const [code, key] of [['Space', ' '], ['Enter', 'Enter'], ['ArrowUp', 'ArrowUp'], ['Digit4', "'"], ['Numpad4', '4'], ['KeyB', 'b'], ['KeyR', 'r']]) {
      expect(problem(press(code, key)), code).toBe('RESERVED');
    }
    expect(hotkeyOf(press('Backquote', '²'))).toEqual({ combo: 'Backquote', label: '²' });
  });

  it('may be Ctrl, Alt or Shift alone: pressed and released with nothing else', () => {
    const lone = new LoneModifierPress();
    const down = (code: string, key: string, mods: Partial<KeyboardEvent>, timeStamp = 0) => lone.down({ ...press(code, key, mods), timeStamp, repeat: false });
    const up = (code: string, timeStamp = 100) => lone.up({ code, timeStamp });

    down('ControlRight', 'Control', { ctrlKey: true });
    expect(up('ControlRight')).toBe('ControlRight');
    expect(up('ControlRight')).toBeNull();
    // Ctrl+C
    down('ControlLeft', 'Control', { ctrlKey: true });
    down('KeyC', 'c', { ctrlKey: true });
    expect([up('KeyC'), up('ControlLeft')]).toEqual([null, null]);
    // AltGr on Windows
    down('ControlLeft', 'Control', { ctrlKey: true });
    down('AltRight', 'AltGraph', { ctrlKey: true, altKey: true });
    expect([up('ControlLeft'), up('AltRight')]).toEqual([null, null]);
    // Ctrl+click, then a key held too long
    down('ControlLeft', 'Control', { ctrlKey: true });
    lone.cancel();
    expect(up('ControlLeft')).toBeNull();
    down('ControlLeft', 'Control', { ctrlKey: true });
    expect(up('ControlLeft', 5000)).toBeNull();
    expect(sanitizeHotkeys({ talk: { combo: 'ControlRight', label: 'ControlRight' } }).talk.combo).toBe('ControlRight');
  });

  it('give way to writing when they are one plain key', () => {
    document.body.innerHTML = '<textarea></textarea><input type="checkbox"><div role="listbox"><i></i></div><button></button>';
    const at = (selector: string, combo = 'KeyG') => writesHere(combo, document.querySelector(selector));
    expect([at('textarea'), at('i'), at('[type=checkbox]'), at('button')]).toEqual([true, true, false, false]);
    expect([at('textarea', 'F13'), at('textarea', 'Ctrl+Shift+Space')]).toEqual([false, false]);
    document.body.innerHTML = '';
  });

  it('need a modifier otherwise, except the spare function keys a pedal sends', () => {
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
