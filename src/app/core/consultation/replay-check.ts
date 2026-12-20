import { normalizeKeyText } from './consultation-draft';
import { affirmedFindings, extractEveryFinding, findingKind, mostSpecificCodes, relatedFindingCodes } from '../voice/clinical-lexicon';

/**
 * Why a finding the replay staged is to be checked: the reading of the same sentence named other
 * states (`different`), filed the sentence as an act still to do (`plan`), or found no finding in
 * it (`unread`). `number`: another hearing of the same sentence has another tooth number
 * (recording-reading.ts). Nothing is replaced: the doctor sees the reason, and for `different` and
 * `number` can take the other one in one tap.
 */
export interface ReplayCheck {
  reason: 'different' | 'plan' | 'unread' | 'number';
  /** The teeth the other hearing named, for `number`. */
  teeth?: string[];
  /** The states the reading named on this tooth, for `different`; the entry's own, for `number`. */
  codes?: string[];
  /** The plan line the reading made of the sentence, for `plan`. */
  label?: string;
  /** The reading's words for it: what its own staged entry, if any, was staged from. */
  quote?: string;
}

/** What the comparison needs of a staged entry. */
export interface StagedForCheck {
  auditId: string;
  intent: string;
  entities: Record<string, unknown>;
  transcript: string;
  /** Staged by the end-of-consultation replay: only those are checked. */
  deferred?: boolean;
}

export interface ReadingForCheck {
  /** `finding` is the reading's own words for it: what the dentist concluded, in its terms. */
  chartMentions: { teeth: string | null; finding?: string; codes?: string[]; quote: string }[];
  plan: { label: string; quote: string | null }[];
}

/**
 * Words every chart sentence shares and that say nothing of which one it is: the tooth number
 * spelt out, articles, "dent". Two sentences about the same tooth must not match on those alone.
 */
const SHARED_WORDS = new Set([
  'zero', 'une', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze',
  'treize', 'quatorze', 'quinze', 'seize', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'cent',
  'cents', 'mille', 'les', 'des', 'sur', 'dans', 'aux', 'est', 'sont', 'avec', 'pour', 'pas', 'plus', 'donc',
  'alors', 'bon', 'oui', 'non', 'elle', 'vous', 'nous', 'qui', 'que', 'dent', 'dents',
  'one', 'two', 'three', 'four', 'five', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'thirty', 'forty', 'fifty',
  'sixty', 'seventy', 'eighty', 'ninety', 'hundred', 'thousand', 'the', 'and', 'with', 'for', 'tooth', 'teeth',
]);

function telling(text: string): Set<string> {
  return new Set(text.split(' ').filter(word => word.length >= 3 && !/^\d+$/.test(word) && !SHARED_WORDS.has(word)));
}

/**
 * Two quotes of the same sentence: one inside the other, or most of the shorter one's telling
 * words shared — each counted once, numbers and articles left out ("la vingt-sept carry distale"
 * and "la vingt-sept un composite… selon la profondeur" share only the tooth).
 */
export function sameSentence(a: string, b: string): boolean {
  const x = normalizeKeyText(a);
  const y = normalizeKeyText(b);
  if (!x || !y) return false;
  if (x.includes(y) || y.includes(x)) return true;
  const xs = telling(x);
  const ys = telling(y);
  const shorter = Math.min(xs.size, ys.size);
  return shorter >= 3 && [...ys].filter(word => xs.has(word)).length >= 0.6 * shorter;
}

function codesOf(entities: Record<string, unknown>): string[] {
  const findings = entities['findings'];
  return Array.isArray(findings) ? findings.map(finding => String((finding as Record<string, unknown>)['code'])) : [];
}

/**
 * The deferred replay's findings set against the model's reading of the same conversation
 * (AUDIT-CONSULTATION-VOCABULARY-2026-12-13, phase 2). The replay reads one sentence at a time with
 * the chart's grammar; the reading has the whole conversation, and told « ça finira en abcès » or
 * « on refait le composite » apart from a finding where the grammar did not. Only an entry the
 * replay staged and the doctor has not decided is checked, and only against a reading that
 * succeeded: without one there is nothing to compare.
 */
export function checkReplay(
  entries: readonly StagedForCheck[],
  reading: ReadingForCheck,
  decided: ReadonlySet<string> = new Set(),
): Record<string, ReplayCheck> {
  const out: Record<string, ReplayCheck> = {};
  for (const entry of entries) {
    if (!entry.deferred || entry.intent !== 'clinical.addFindings' || decided.has(entry.auditId)) continue;
    const fdi = String(entry.entities['fdi'] ?? '');
    const staged = codesOf(entry.entities);
    if (!fdi || staged.length === 0) continue;
    const onTooth = reading.chartMentions.filter(mention =>
      (mention.teeth ?? '').split(',').map(t => t.trim()).includes(fdi) && sameSentence(mention.quote, entry.transcript));
    if (onTooth.length > 0) {
      const read = mostSpecificCodes(onTooth.flatMap(mention => mention.codes ?? []));
      // A reading without codes (an older server, or none fit) cannot disagree on states.
      if (read.length === 0) continue;
      // What the reading holds for the sentence: its codes, and what its own words for it name
      // (codes can leave out what the words keep: « obturation composite débordante » coded overhang only).
      const worded = onTooth.flatMap(mention => affirmedFindings(extractEveryFinding(mention.finding ?? '')).map(f => f.code));
      const held = [...read, ...worded];
      // Every state the replay put there must be one the reading holds, the same or of its family:
      // « carie distale. Non, en fait, couronne à remplacer » staged both, the reading only the crown.
      if (!staged.every(code => held.some(other => relatedFindingCodes(code, other)))) {
        out[entry.auditId] = { reason: 'different', codes: read, quote: onTooth[0].quote };
      }
      continue;
    }
    const planned = reading.plan.find(item => !!item.quote && sameSentence(item.quote, entry.transcript));
    if (planned) {
      // A need staged from a sentence the reading made an act to do agrees with it: « on refait le
      // composite » is `filling_required` on the chart and a composite in the plan.
      if (staged.every(code => findingKind(code) === 'TREATMENT_REQUIRED')) continue;
      out[entry.auditId] = { reason: 'plan', label: planned.label, quote: planned.quote ?? undefined };
      continue;
    }
    out[entry.auditId] = { reason: 'unread' };
  }
  return out;
}
