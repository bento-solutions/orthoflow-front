import { Pipe, PipeTransform, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { Hotkey, hotkeyLabel } from '../../core/hands-free/hotkeys';

/** The keys whose names are words, under `HANDS_FREE.KEYS`. */
export const NAMED_KEYS = ['CTRL', 'SHIFT', 'SPACE', 'ENTER', 'BACKSPACE'] as const;

/** A hotkey as it is read on this computer: "Ctrl + Maj + Espace", "⌃ + ⇧ + Espace". */
@Pipe({ name: 'hotkeyLabel', standalone: true, pure: false })
export class HotkeyLabelPipe implements PipeTransform {
  private readonly translate = inject(TranslateService);
  private readonly mac = /mac|iphone|ipad/i.test(navigator.platform);

  transform(hotkey: Hotkey): string {
    return hotkeyLabel(hotkey, this.mac, key => ((NAMED_KEYS as readonly string[]).includes(key.toUpperCase())
      ? this.translate.instant(`HANDS_FREE.KEYS.${key.toUpperCase()}`) as string : key)).join(' + ');
  }
}
