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
/** Keys that already move, press, erase or enter a figure (dental and gum charts) when pressed alone. */
const BUSY_KEY = /^(?:Enter|Escape|Tab|Space|Backspace|Delete|Arrow\w+|Home|End|Page\w+|NumLock|ScrollLock|Digit\d|Numpad\w+)$/;
/** Bleeding, plaque and suppuration in the gum chart; rotate, invert and zoom in the X-ray viewer; the browser's quick find. */
const BUSY_CHARACTER = new Set([...`bpsri+-=/'`]);
const LONE_MODIFIER = /^(Control|Alt|Shift|Meta)(Left|Right)$/;
/** Held longer than this, a modifier was meant for something else. */
const LONE_MS = 1000;

export const isMac = (): boolean => /mac|iphone|ipad/i.test(navigator.platform);

/** The modifier key a hotkey is made of when it is pressed on its own, and its side of the keyboard. */
export function loneModifier(combo: string): { key: 'Control' | 'Alt' | 'Shift' | 'Meta'; side: 'Left' | 'Right' } | null {
  const [, key, side] = LONE_MODIFIER.exec(combo) ?? [];
  return key ? { key, side } as ReturnType<typeof loneModifier> : null;
}

/**
 * Notices a Ctrl, Alt, Shift or Cmd key pressed and released by itself. Only the release tells: until
 * then it may be the start of Ctrl+C, a Ctrl+click or a capital letter.
 */
export class LoneModifierPress {
  private code: string | null = null;
  private since = 0;

  down(e: Keys & Pick<KeyboardEvent, 'repeat' | 'timeStamp'>): void {
    if (e.repeat) return;
    const held = [e.ctrlKey, e.altKey, e.shiftKey, e.metaKey].filter(Boolean).length;
    // AltGr types characters, and Windows reports it as Ctrl and Alt.
    this.code = LONE_MODIFIER.test(e.code) && held === 1 && e.key !== 'AltGraph' ? e.code : null;
    this.since = e.timeStamp;
  }

  /** The key, when it was pressed alone. */
  up(e: Pick<KeyboardEvent, 'code' | 'timeStamp'>): string | null {
    const code = this.code;
    this.code = null;
    return code === e.code && e.timeStamp - this.since < LONE_MS ? code : null;
  }

  /** The mouse was used, or the window left, while it was down. */
  cancel(): void {
    this.code = null;
  }
}

/** Whether a key pressed here writes or picks from a list, so that a hotkey of one plain key gives way to it. */
export function writesHere(combo: string, target: EventTarget | null): boolean {
  if (combo.includes('+') || FUNCTION_KEY.test(combo) || !(target instanceof Element)) return false;
  return !!target.closest('input:not([type=button], [type=submit], [type=checkbox], [type=radio], [type=file], [type=range]), textarea, select,'
    + ' [contenteditable]:not([contenteditable=false]), [role=textbox], [role=combobox], [role=listbox], [role=menu]');
}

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
  const printed = !e.shiftKey && !e.altKey && e.key.trim().length === 1 ? e.key : e.code;
  const label = letter ? (/^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : letter) : printed;
  return { combo, label };
}

/** Why these keys cannot be used, or null when they can. Only talking may be a plain key: pressed by accident, it changes nothing. */
export function hotkeyProblem(e: Keys, action: HotkeyAction, current: Hotkeys): HotkeyProblem | null {
  const combo = comboOf(e);
  if (!combo) return 'NO_MODIFIER';
  const ctrl = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (!ctrl && !e.altKey && !FUNCTION_KEY.test(e.code)) {
    if (action !== 'talk' || e.shiftKey) return 'NO_MODIFIER';
    return BUSY_KEY.test(e.code) || BUSY_CHARACTER.has(key) ? 'RESERVED' : null;
  }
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
