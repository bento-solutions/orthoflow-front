/**
 * What the microphone and the recogniser say when something goes wrong, in the person's language.
 * These messages are written deep in plain functions and browser callbacks, where nothing can be
 * injected, so the language service hands its translator over once, at start. Without it (a unit
 * test), or for a text that has no translation, the English is said.
 */
let translator: ((key: string, params?: Record<string, unknown>) => string) | null = null;

export function setVoiceTranslator(translate: (key: string, params?: Record<string, unknown>) => string): void {
  translator = translate;
}

export const BLOCKED = 'Microphone access is blocked for this site. Allow it in the browser\'s site settings '
  + '(iPhone: aA › Website Settings › Microphone; Android: lock icon › Permissions), then try again.';

/** `key` is under `VOICE.MIC`. */
export function voiceText(key: string, english: string, params?: Record<string, unknown>): string {
  const full = `VOICE.MIC.${key}`;
  const said = translator?.(full, params);
  return said && said !== full ? said : english.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
}
