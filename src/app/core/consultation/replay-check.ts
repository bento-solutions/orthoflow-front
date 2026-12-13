import { normalizeKeyText } from './consultation-draft';

/**
 * Why a finding the replay staged is to be checked: the reading of the same sentence named other
 * states (`different`), filed the sentence as an act still to do (`plan`), or found no finding in
 * it (`unread`). Nothing is replaced: the doctor sees the reason, and for `different` can take the
 * reading's states in one tap.
 */
export interface ReplayCheck {
  reason: 'different' | 'plan' | 'unread';
  /** The states the reading named on this tooth, for `different`. */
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
  chartMentions: { teeth: string | null; codes?: string[]; quote: string }[];
  plan: { label: string; quote: string | null }[];
}

/** Two quotes of the same sentence: one inside the other, or most of the shorter one's words shared. */
export function sameSentence(a: string, b: string): boolean {
  const x = normalizeKeyText(a);
  const y = normalizeKeyText(b);
  if (!x || !y) return false;
  if (x.includes(y) || y.includes(x)) return true;
  const xs = new Set(x.split(' '));
  const ys = y.split(' ');
  const shorter = Math.min(xs.size, ys.length);
  return shorter >= 4 && ys.filter(word => xs.has(word)).length >= 0.6 * shorter;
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
      const read = [...new Set(onTooth.flatMap(mention => mention.codes ?? []))];
      // A reading without codes (an older server, or none fit) cannot disagree on states.
      if (read.length > 0 && !staged.some(code => read.includes(code))) {
        out[entry.auditId] = { reason: 'different', codes: read, quote: onTooth[0].quote };
      }
      continue;
    }
    const planned = reading.plan.find(item => !!item.quote && sameSentence(item.quote, entry.transcript));
    out[entry.auditId] = planned ? { reason: 'plan', label: planned.label, quote: planned.quote ?? undefined } : { reason: 'unread' };
  }
  return out;
}
