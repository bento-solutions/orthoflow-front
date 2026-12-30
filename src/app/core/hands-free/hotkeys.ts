/** What a hands-free hotkey does. */
export type HotkeyAction = 'talk' | 'listen' | 'confirm' | 'cancel';
export const HOTKEY_ACTIONS: readonly HotkeyAction[] = ['talk', 'listen', 'confirm', 'cancel'];

/** @property combo the physical keys ("Ctrl+Shift+KeyL"), the same on every keyboard layout
 *  @property label what is printed on the last key of the keyboard it was chosen on */
export interface Hotkey { combo: string; label: string }
export type Hotkeys = Record<HotkeyAction, Hotkey>;

export const DEFAULT_HOTKEYS: Hotkeys = {
  talk: { combo: 'Ctrl+Shift+Space', label: 'Space' },
  listen: { combo: 'Ctrl+Shift+KeyL', label: 'L' },
  confirm: { combo: 'Ctrl+Shift+Enter', label: 'Enter' },
  cancel: { combo: 'Ctrl+Shift+Backspace', label: 'Backspace' },
};

export type HotkeyProblem = 'NO_MODIFIER' | 'RESERVED' | 'TAKEN';

type Keys = Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;

const MODIFIER_KEYS = new Set(['Control', 'Alt', 'AltGraph', 'Shift', 'Meta', 'CapsLock', 'Fn', 'Dead']);
/** Foot pedals and spare keys send these; they type nothing, so they need no modifier. */
const FUNCTION_KEY = /^F([1-9]|1\d|2[0-4])$/;

/** By the character, not the key: the browser and the app act on what is printed on the key. */
const RESERVED_WITH_CTRL = new Set([...'acvxzypstnwqrlfdhjkou0+-=', 'tab']);
const RESERVED_WITH_CTRL_SHIFT = new Set([...'tnwqrijcpvbdmo', 'delete', 'tab']);
const RESERVED_ALONE = new Set(['F1', 'F3', 'F5', 'F6', 'F7', 'F10', 'F11', 'F12']);

/** The keys held down, as they are kept; null while only modifiers are. */
export function comboOf(e: Keys): string | null {
  if (!e.code || MODIFIER_KEYS.has(e.key)) return null;
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta', e.code].filter(Boolean).join('+');
}

export function hotkeyOf(e: Keys): Hotkey | null {
  const combo = comboOf(e);
  if (!combo) return null;
  const letter = e.code.match(/^(?:Key|Digit)(.)$/)?.[1];
  // With Alt or Shift held the key reports another character than the one printed on it.
  const label = letter ? (/^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : letter) : e.code;
  return { combo, label };
}

/** Why these keys cannot be used, or null when they can. */
export function hotkeyProblem(e: Keys, action: HotkeyAction, current: Hotkeys): HotkeyProblem | null {
  const combo = comboOf(e);
  if (!combo) return 'NO_MODIFIER';
  const ctrl = e.ctrlKey || e.metaKey;
  if (!ctrl && !e.altKey && !FUNCTION_KEY.test(e.code)) return 'NO_MODIFIER';
  const key = e.key.toLowerCase();
  if (FUNCTION_KEY.test(e.code) && RESERVED_ALONE.has(e.code)) return 'RESERVED';
  if (e.altKey && !ctrl && ['ArrowLeft', 'ArrowRight', 'F4', 'Tab', 'Home'].includes(e.code)) return 'RESERVED';
  if (ctrl && !e.altKey && (e.shiftKey ? RESERVED_WITH_CTRL_SHIFT : RESERVED_WITH_CTRL).has(key)) return 'RESERVED';
  if (HOTKEY_ACTIONS.some(a => a !== action && current[a].combo === combo)) return 'TAKEN';
  return null;
}

/** "Ctrl + Maj + L", with the platform's own names for the keys. */
export function hotkeyLabel(hotkey: Hotkey, mac: boolean, words: (key: string) => string): string[] {
  const parts = hotkey.combo.split('+');
  return parts.map((part, i) => {
    if (i === parts.length - 1) return words(hotkey.label);
    return mac ? { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' }[part] ?? part : part === 'Meta' ? 'Win' : words(part);
  });
}

export function sanitizeHotkeys(value: unknown): Hotkeys {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Record<HotkeyAction, Partial<Hotkey>>>;
  const out = { ...DEFAULT_HOTKEYS };
  for (const action of HOTKEY_ACTIONS) {
    const saved = raw[action];
    if (typeof saved?.combo === 'string' && /^(?:(?:Ctrl|Alt|Shift|Meta)\+)*[A-Za-z0-9]{1,24}$/.test(saved.combo)
      && typeof saved.label === 'string' && saved.label.length <= 24) {
      out[action] = { combo: saved.combo, label: saved.label };
    }
  }
  // Two actions on the same keys: which one ran would be chance.
  return new Set(HOTKEY_ACTIONS.map(a => out[a].combo)).size === HOTKEY_ACTIONS.length ? out : { ...DEFAULT_HOTKEYS };
}
