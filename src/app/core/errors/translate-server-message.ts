import { SERVER_FIELDS, SERVER_INTERNAL, SERVER_MESSAGES, SERVER_RECORDS } from './server-messages';

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let compiled: { rx: RegExp; fr: string; ar: string; fixed: number }[] | null = null;

/** The longest fixed wording first, so "{} is {}" never answers for a sentence of its own. */
function patterns() {
  return compiled ??= SERVER_MESSAGES.map(([pattern, fr, ar]) => ({
    rx: new RegExp('^' + pattern.split('{}').map(part => escape(part)).join('([\\s\\S]*?)') + '\\.?$'),
    fr, ar, fixed: pattern.replaceAll('{}', '').length,
  })).sort((a, b) => b.fixed - a.fixed);
}

/** "{}" takes the values in order; "{2}" takes the third one. */
function fill(text: string, values: string[]): string {
  let next = 0;
  return text.replace(/\{(\d*)\}/g, (_, index: string) => values[index ? Number(index) : next++] ?? '').replace(/\.\.$/, '.');
}

function field(text: string, lang: 'fr' | 'ar'): string | null {
  const parts = text.split('; ');
  const names = parts.map(part => /^([a-zA-Z][\w.[\]]*): \S/.exec(part)?.[1]);
  if (names.some(name => !name)) return null;
  const known = [...new Set(names.map(name => SERVER_FIELDS[name!.split('.').pop()!]?.[lang === 'fr' ? 0 : 1]).filter((n): n is string => !!n))];
  const intro = lang === 'fr' ? 'Certaines informations manquent ou ne sont pas valides' : 'بعض المعلومات ناقصة أو غير صالحة';
  return known.length ? `${intro}${lang === 'fr' ? ' : ' : ': '}${known.join(lang === 'fr' ? ', ' : '، ')}.` : `${intro}.`;
}

/**
 * The server's sentence in the person's language. `null` when there is nothing worth showing: the
 * screen then falls back on its own message, which is always translated. A sentence that is already
 * in another language than English is given back as it is.
 */
export function translateServerMessage(text: string, lang: string): string | null {
  if (lang !== 'fr' && lang !== 'ar') return text;
  const at = lang === 'fr' ? 0 : 1;
  const wanted = text.trim();
  for (const p of patterns()) {
    const m = p.rx.exec(wanted);
    if (m) return fill(lang === 'fr' ? p.fr : p.ar, m.slice(1));
  }
  const missing = /^(.+?) not found( on parent order)?(:.*)?\.?$/s.exec(wanted);
  if (missing) {
    const name = missing[1].toLowerCase();
    const record = SERVER_RECORDS[name] ?? (name.startsWith('voice') ? SERVER_RECORDS['voice'] : undefined);
    return record ? record[at] : null;
  }
  if (SERVER_INTERNAL.some(rx => rx.test(wanted))) return null;
  const fields = field(wanted, lang);
  if (fields) return fields;
  const english = /\b(the|is|are|was|not|must|cannot|be|this|an|of|to|has|have|only|already|needs?)\b/i.test(wanted) && !/[éèàùçêîôœ\u0600-\u06ff]/i.test(wanted);
  return english ? null : text;
}
