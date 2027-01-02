import { Injectable } from '@angular/core';
import { InterpolateFunction, InterpolationParameters, TranslateDefaultParser } from '@ngx-translate/core';

const MARK = /\((s|x|es)\)/;
/** A placeholder, or an optional plural ending. */
const PIECE = /\{\{\s?([^{}\s]*)\s?\}\}|\((s|x|es)\)/g;

function asNumber(value: unknown): number | null {
  if (typeof value === 'number') return value;
  const digits = typeof value === 'string' ? value.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.') : '';
  return digits !== '' && !Number.isNaN(Number(digits)) ? Number(digits) : null;
}

/**
 * Writes "1 patient" and "3 patients" from one text, "{{count}} patient(s)": each optional ending
 * follows the last number before it, or `count` when the number is written outside the text. With no
 * number to go by, the text keeps its "(s)". In French zero is singular, in English it is plural;
 * Arabic texts carry no such ending and are left as they are.
 */
export function resolvePlurals(text: string, params: InterpolationParameters | undefined, french: boolean): string {
  if (!params || !MARK.test(text)) return text;
  let number = asNumber(params['count']);
  return text.replace(PIECE, (piece, name: string | undefined, ending: string | undefined) => {
    if (name !== undefined) {
      number = asNumber(params[name]) ?? number;
      return piece;
    }
    if (number === null) return piece;
    const one = french ? Math.abs(number) < 2 : Math.abs(number) === 1;
    return one ? '' : ending!;
  });
}

@Injectable()
export class PluralParser extends TranslateDefaultParser {
  override interpolate(expr: InterpolateFunction | string, params?: InterpolationParameters): string | undefined {
    const french = typeof document === 'undefined' || document.documentElement.lang !== 'en';
    return super.interpolate(typeof expr === 'string' ? resolvePlurals(expr, params, french) : expr, params);
  }
}
