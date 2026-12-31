import { foldAccents, similarity } from '../voice/voice-fuzzy';

/**
 * The name the assistant is called by, and the few answers understood without the model. The name
 * is the person's choice, so it is compared by sound: recognisers write "Calypso" as "Calipso",
 * "Kalypso" or « كاليبسو » depending on the sentence.
 */
export const DEFAULT_NAME = 'Calypso';

const ARABIC: Record<string, string> = {
  ا: 'a', ى: 'a', ة: 'a', ب: 'b', ت: 't', ط: 't', ث: 't', ج: 'j', ح: 'h', ه: 'h', خ: 'k', د: 'd', ض: 'd', ذ: 'd', ر: 'r', ز: 'z', ظ: 'z',
  س: 's', ص: 's', ش: 's', غ: 'g', ڭ: 'g', ف: 'f', ڤ: 'v', ق: 'k', ك: 'k', ل: 'l', م: 'm', ن: 'n', و: 'o', ي: 'i',
};

/** Without accents or vowel marks, and with the spellings of one Arabic word made one: أ/ا, ة/ه, ى/ي. */
const plain = (text: string): string => foldAccents(text).replace(/[\u064b-\u0655\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا');
const answerPlain = (text: string): string => plain(text).replace(/ة/g, 'ه').replace(/ى/g, 'ي');

/** A word as it sounds, near enough: the spellings of one name come out the same. */
export function sound(word: string): string {
  return [...plain(word)].map(c => ARABIC[c] ?? c).join('').replace(/[^a-z]/g, '')
    .replace(/e?au/g, 'o').replace(/ou/g, 'o').replace(/ph/g, 'f').replace(/c(?=[eiy])/g, 's').replace(/qu?|ck?/g, 'k')
    .replace(/y/g, 'i').replace(/p/g, 'b').replace(/h/g, '').replace(/(.)\1+/g, '$1').replace(/(?<=.{3})s$/, '');
}

const FLOOR = 0.92;

function same(a: string, b: string): boolean {
  if (a === b) return true;
  return b.length >= 5 && Math.abs(a.length - b.length) <= 1 && similarity(a, b) >= FLOOR;
}

/** How many words the name takes at `i`: 1, 2 when the recogniser split it, or 0 when it is not there. */
function nameAt(words: readonly string[], i: number, name: string): number {
  if (i >= words.length) return 0;
  const first = sound(words[i]);
  if (first && same(first, name)) return 1;
  // Only a clean break: "calypso a" is the name and a word, not the name split in two.
  return i + 1 < words.length && first.length >= 2 && sound(words[i] + words[i + 1]) === name ? 2 : 0;
}

/** Why a word cannot be the name, or null. Short ones are heard everywhere; two words are often split. */
export function nameProblem(name: string): 'SHORT' | 'ONE_WORD' | null {
  const word = name.trim();
  if (/\s/.test(word)) return 'ONE_WORD';
  if (!/^[\p{L}'’-]{4,20}$/u.test(word) || sound(word).length < 4) return 'SHORT';
  return null;
}

/** Whether the name is anywhere in it: what the browser's recogniser hears has no sentences. */
export function mentions(text: string, name: string): boolean {
  const words = text.trim().split(/[\s,.;:!?؟،]+/);
  const key = sound(name);
  return words.some((_, i) => nameAt(words, i, key) > 0);
}

/** As far from the name as a transcription strays when the sentence is in another language: « كليم سو ». */
const LOOSE_FLOOR = 0.82;

/** Like {@link nameAt}, for a sentence this computer already heard the name in. */
function looseNameAt(words: readonly string[], i: number, name: string): number {
  const near = (heard: string): boolean => heard.length >= 3 && similarity(heard, name) >= LOOSE_FLOOR;
  const pair = i + 1 < words.length ? sound(words[i] + words[i + 1]) : '';
  if (near(pair) && similarity(pair, name) > similarity(sound(words[i]), name)) return 2;
  return near(sound(words[i] ?? '')) ? 1 : 0;
}

const LEADS = new Set(['he', 'hey', 'eh', 'ah', 'oh', 'ok', 'okay', 'dis', 'dites', 'bonjour', 'salut', 'allo', 'alors', 'bon', 'et', 'euh', 'donc',
  'merci', 'hi', 'hello', 'so', 'and', 'please', 'يا', 'السلام', 'عليكم', 'مرحبا', 'ا', 'اه', 'ايه', 'وا', 'ايوا', 'اوا', 'طيب', 'صافي', 'عافاك', 'سمع', 'اسمع', 'سمعي',
  'a', 'wa', 'ya', 'iwa', 'ewa', 'salam', 'afak', 'safi']);

/**
 * What was asked, when a sentence opens with the name: "Bonjour Calypso, envoie le devis" gives
 * "envoie le devis". Empty when only the name was said; null when nothing is addressed to it, which
 * includes a sentence that is merely about it.
 *
 * @param heardHere this computer's own recogniser caught the name in this sentence: a spelling only
 *   near it, at the start, is then the name
 */
export function calledWith(text: string, name: string, heardHere = false): string | null {
  const key = sound(name);
  const sentences = text.trim().replace(/([,،;:])(?=\S)/g, '$1 ').split(/(?<=[.!?؟…])\s+/u);
  for (let s = 0; s < sentences.length; s++) {
    const words = sentences[s].split(/\s+/);
    for (let i = 0; i <= 3; i++) {
      const taken = nameAt(words, i, key) || (heardHere && s === 0 ? looseNameAt(words, i, key) : 0);
      if (taken) {
        return [words.slice(i + taken).join(' '), ...sentences.slice(s + 1)].join(' ').replace(/^[\s,،.;:!?؟…–—-]+/u, '').trim();
      }
      if (!LEADS.has(plain(words[i] ?? '').replace(/[^\p{L}]/gu, ''))) break;
    }
  }
  return null;
}

// ── Answers ──

export type Answer = 'yes' | 'no' | 'stop' | 'thanks';

/**
 * A yes writes what is waiting, so words said to patients all day are left out: "yallah", "sir" (go), "iwa" (so).
 */
const PHRASES: Record<Answer, string[]> = {
  yes: ['oui', 'ouais', 'ok', 'okay', 'd accord', 'daccord', 'vas y', 'allez y', 'allez', 'confirme', 'confirmez', 'confirmer', 'je confirme', 'c est bon', 'c est ca', 'c est correct',
    'parfait', 'valide', 'validez', 'je valide', 'envoie', 'envoie le', 'envoie la', 'envoyez', 'fais le', 'faites le', 'exactement', 'tres bien', 'bien sur',
    'yes', 'yeah', 'yep', 'sure', 'go ahead', 'do it', 'send it', 'confirm', 'i confirm', 'that s right', 'correct',
    'نعم', 'اه', 'ايه', 'اييه', 'ايوا', 'ايوه', 'اجل', 'واخا', 'موافق', 'موافقه', 'متفق', 'متفقه', 'اكد', 'اكدي', 'اوكي', 'اوكاي', 'وي', 'ياه', 'صح', 'صحيح', 'مزيان', 'تمام',
    'ديرها', 'ديريها', 'صيفطها', 'صيفطيها', 'صيفطو', 'قبلها', 'قبلو', 'هادشي هو هداك', 'هو هداك', 'بالضبط',
    'wakha', 'wakhha', 'iyeh', 'ayeh', 'mzyan', 'mezyan', 'dirha', 'diriha', 'sifetha', 'sayfetha', 'naam', 'muwafeq', 'mwafeq'],
  no: ['non', 'annule', 'annulez', 'annuler', 'laisse tomber', 'laissez tomber', 'laisse', 'pas maintenant', 'surtout pas', 'no', 'nope', 'cancel', 'never mind', 'don t', 'not now',
    'لا', 'لالا', 'لا لا', 'الغ', 'الغي', 'الغيها', 'بلاش', 'ماشي دابا', 'من بعد', 'خليها', 'خليه', 'خليها من بعد', 'ما تديرهاش', 'ماديرهاش', 'ما ديرهاش', 'حيدها', 'نون',
    'lla', 'la la', 'lala', 'blach', 'machi daba', 'khelliha', 'khliha', 'men be3d', 'matdirhach', 'madirhach'],
  stop: ['stop', 'stoppe', 'arrete', 'arretez', 'tais toi', 'taisez vous', 'silence', 'ca suffit', 'be quiet', 'quiet', 'enough', 'توقف', 'توقفي', 'سكت', 'سكتي', 'اسكت', 'اسكتي', 'حبس', 'حبسي', 'وقف', 'وقفي', 'باراكا', 'بركا', 'ستوب', 'sket', 'skti', 'hbes', 'wqef', 'baraka'],
  thanks: ['merci', 'merci beaucoup', 'rien', 'c est tout', 'thanks', 'thank you', 'nothing', 'that s all', 'شكرا', 'شكرا جزيلا', 'شكرا بزاف', 'صافي', 'صافي شكرا', 'ميرسي', 'مرسي', 'بارك الله فيك', 'الله يعطيك الصحه', 'والو',
    'choukran', 'shukran', 'chokran', 'safi', 'walo', 'barak allah fik'],
};
const POLITE = ['s il te plait', 's il vous plait', 'please', 'merci', 'thanks', 'thank you', 'من فضلك', 'عافاك', 'عفاك', 'الله يخليك', 'شكرا', 'صافي', 'afak', '3afak', 'choukran', 'safi'];

const spaced = (text: string): string => ` ${answerPlain(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/** Takes phrases off the front of `text` until none is left; what remains was something else. */
function strip(text: string, phrases: readonly string[]): string {
  const longestFirst = [...phrases].sort((a, b) => b.length - a.length);
  for (let rest = text; ;) {
    const found = longestFirst.find(p => rest.startsWith(` ${p} `));
    if (!found) return rest;
    rest = rest.slice(found.length + 1);
  }
}

/** A sentence that is an answer and nothing more ("Oui, vas-y"), or null. */
export function answerOf(text: string): Answer | null {
  const whole = spaced(text);
  if (!whole.trim()) return null;
  // "Safi, dirha", "S'il te plaît, non"; politeness alone is not an answer of these kinds.
  const said = strip(whole, POLITE).trim() ? strip(whole, POLITE) : whole;
  for (const kind of ['yes', 'no', 'stop'] as const) {
    const rest = strip(said, PHRASES[kind]);
    if (rest !== said && !strip(rest, [...PHRASES[kind], ...POLITE]).trim()) return kind;
  }
  return strip(whole, PHRASES.thanks).trim() ? null : 'thanks';
}

/** Whether it opens as an answer does ("Non, plutôt à 15 h"): said to the assistant, not in the room. */
export function opensAsAnswer(text: string): boolean {
  const said = spaced(text);
  return strip(said, [...PHRASES.yes, ...PHRASES.no]) !== said;
}

/** "Assistant, envoie le devis": during a consultation the name alone speaks to the chart. */
export function forAssistant(text: string): string | null {
  return text.trim().match(/^(?:l['’]\s*|the\s+)?(?:assistante?|المساعد)(?![\p{L}\p{N}])[\s,،.:;!–—-]*(.*)$/isu)?.[1].trim() ?? null;
}
