import { Pipe, PipeTransform, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { Hotkey, hotkeyLabel, isMac, loneModifier } from '../../core/hands-free/hotkeys';

/** The keys whose names are words, under `HANDS_FREE.KEYS`. */
export const NAMED_KEYS = ['CTRL', 'SHIFT', 'SPACE', 'ENTER', 'BACKSPACE', 'LEFT', 'RIGHT'] as const;

/** A hotkey as it is read on this computer: "Ctrl + Maj + Espace", "⌃ + ⇧ + Espace", "Ctrl de droite". */
@Pipe({ name: 'hotkeyLabel', standalone: true, pure: false })
export class HotkeyLabelPipe implements PipeTransform {
  private readonly translate = inject(TranslateService);
  private readonly mac = isMac();

  transform(hotkey: Hotkey): string {
    const lone = loneModifier(hotkey.combo);
    if (lone) {
      const key = this.mac ? { Control: 'Control', Alt: 'Option', Shift: '', Meta: 'Cmd' }[lone.key] : { Control: 'Ctrl', Alt: 'Alt', Shift: '', Meta: 'Win' }[lone.key];
      return this.translate.instant(`HANDS_FREE.KEYS.${lone.side.toUpperCase()}`, { key: key || this.word('Shift') }) as string;
    }
    return hotkeyLabel(hotkey, this.mac, key => this.word(key)).join(' + ');
  }

  private word(key: string): string {
    const name = key.toUpperCase();
    return (NAMED_KEYS as readonly string[]).includes(name) ? this.translate.instant(`HANDS_FREE.KEYS.${name}`) as string : key;
  }
}
