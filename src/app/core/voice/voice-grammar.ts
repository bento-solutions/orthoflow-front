import {
  describeFdi,
  findToothMentions,
  findUnplacedTeeth,
  normalizeUtterance,
  resolveTooth,
  ToothMention,
  ToothResolution,
} from './tooth-lexicon';
import { affirmedFindings, extractEveryFinding, extractFindings, ExtractedFinding } from './clinical-lexicon';
import { clauseAround, containsNegation, firstNegationIndex, isNegatedAt, startsNegated } from './voice-negation';
import { WORD_END } from './voice-regex';
import { UI_RULES } from './voice-ui-grammar';
import { INTAKE_RULES } from './voice-intake-grammar';
import {
  FindingEntity,
  VoiceContextSnapshot,
  VoiceIntent,
  VoiceResolution,
} from './voice-intent.model';

/** Asked when one utterance names several teeth the grammar cannot safely split. */
export const SEVERAL_TEETH_QUESTION = 'I heard more than one tooth. Please give them one at a time.';

/** Asked when a number was said as a tooth that no tooth has — "dent 58". */
export const NO_SUCH_TOOTH_QUESTION = 'That tooth number does not exist. Which tooth did you mean?';
export const WHICH_TOOTH_QUESTION = 'Which tooth is that for?';

/**
 * What to ask when a number was said as a tooth and names none ("la 8", "dent 410"), null when there
 * is no such number or the rest of the words place it ("la 6 en bas à gauche"). Without it the finding
 * would go to whichever tooth is selected, which is the one tooth the dentist did not say.
 */
function unplacedToothQuestion(raw: string, dentition: VoiceContextSnapshot['dentition']): string | null {
  const [unplaced] = findUnplacedTeeth(raw);
  if (!unplaced || resolveTooth(raw, dentition).kind !== 'none') return null;
  return unplaced.missingQuadrant ? WHICH_TOOTH_QUESTION : NO_SUCH_TOOTH_QUESTION;
}

/**
 * The deterministic first stage of the pipeline.
 *
 * Audit XII.4 §6 argues for a constrained grammar before open-ended NLU, and
 * the reasons hold up in practice: a dictated examination is a small, closed
 * set of sentence shapes, the grammar resolves them in under a millisecond,
 * it works with no network and no API key, and it cannot invent an action
 * that was not written here. The natural-language fallback exists for the
 * long tail, not for the main path.
 *
 * Rules are ordered and the first match wins, so ordering encodes precedence.
 * The one that matters most: patient-level narrative ("patient reports pain
 * on the right side") is matched *before* the tooth rule, because that
 * sentence contains both a finding word and a side word and would otherwise
 * be mistaken for an under-specified tooth finding.
 */

export interface GrammarRule {
  id: string;
  /** Returns null to decline, so the next rule can try. */
  match: (raw: string, normalized: string, context: VoiceContextSnapshot) => VoiceResolution | null;
}

const CONFIDENCE_EXACT = 0.95;
const CONFIDENCE_STRONG = 0.9;
const CONFIDENCE_MODERATE = 0.75;

function makeIntent(
  id: string,
  entities: Record<string, unknown>,
  confidence: number,
  transcript: string,
): VoiceIntent {
  return { intent: id, entities, confidence, resolver: 'grammar', transcript };
}

function intent(
  id: string,
  entities: Record<string, unknown>,
  confidence: number,
  transcript: string,
): VoiceResolution {
  return { kind: 'intent', intent: makeIntent(id, entities, confidence, transcript) };
}

function ask(
  question: string,
  transcript: string,
  options: Array<{ value: string; label: string }> = [],
  pending?: { intent: string; entities: Record<string, unknown>; awaiting: string },
): VoiceResolution {
  return {
    kind: 'clarification',
    clarification: {
      question,
      options,
      transcript,
      pendingIntent: pending?.intent,
      pendingEntities: pending?.entities,
      awaiting: pending?.awaiting,
    },
  };
}

function toEntities(findings: ExtractedFinding[]): FindingEntity[] {
  return findings.map(f => ({
    code: f.code,
    label: f.label,
    kind: f.kind,
    surface: f.surface,
    severity: f.severity,
    ...(f.note ? { note: f.note } : {}),
    ...(f.certainty ? { certainty: f.certainty } : {}),
  }));
}

/**
 * What is left of the clause after a colon once every recognised finding has
 * been removed from it. Returns undefined when nothing substantive remains,
 * so a tidy "16: caries" does not acquire an empty note.
 */
function residualNote(raw: string, findings: ExtractedFinding[]): string | undefined {
  const match = raw.match(/[:–—]\s*(.+)$/);
  if (!match) return undefined;

  let remainder = match[1];
  for (const finding of findings) {
    remainder = remainder.replace(finding.matchedText, ' ');
  }
  remainder = remainder.replace(/[,;.\s]+/g, ' ').trim();
  // A single leftover word is nearly always a fragment of a phrase a finding
  // already claimed ("recurrent caries underneath" leaves "underneath"), not a
  // clinical note worth attaching to every finding on the tooth.
  return remainder.split(' ').filter(Boolean).length >= 2 ? remainder : undefined;
}

/**
 * A negated statement kept as the dentist's own words. Never a finding: "pas
 * de carie" recorded as caries is the opposite of what was said. As a note it
 * is a true record, and it is read back aloud so the dentist hears it.
 */
function noteIntent(
  content: string,
  category: string,
  fdi: string | null,
  confidence: number,
  transcript: string,
): VoiceIntent {
  const entities: Record<string, unknown> = { category, content: content.replace(/[.!\s]+$/u, '').trim() };
  if (fdi) entities['fdi'] = fdi;
  return makeIntent('clinical.addNote', entities, confidence, transcript);
}

function uniqueByCode(findings: ExtractedFinding[]): ExtractedFinding[] {
  const seen = new Set<string>();
  return findings.filter(f => (seen.has(f.code) ? false : (seen.add(f.code), true)));
}

/** The clauses of the utterance a negation governed, without repeats. */
function negatedClauses(findings: ExtractedFinding[]): string[] {
  return [...new Set(findings.filter(f => f.negated).map(f => f.clause).filter(Boolean))];
}

/**
 * What one tooth's findings become: the affirmed ones as findings, and any
 * clause a negation governed as the tooth's note. When nothing was affirmed
 * the whole thing is a note.
 */
function recordOnTooth(
  raw: string,
  findings: ExtractedFinding[],
  fdi: string,
  confidence: number,
  withResidualNote: boolean,
): VoiceIntent {
  const affirmed = uniqueByCode(affirmedFindings(findings));
  const denied = negatedClauses(findings);

  const deniedCodes = [...new Set(findings.filter(f => f.negated && !f.hypothetical).map(f => f.code))];
  if (affirmed.length === 0) {
    const note = noteIntent(denied.join('; '), 'OBSERVATION', fdi, Math.min(confidence, CONFIDENCE_STRONG), raw);
    if (deniedCodes.length) note.entities['denied'] = deniedCodes;
    return note;
  }
  const note = [withResidualNote ? residualNote(raw, affirmed) : undefined, ...denied]
    .filter((part): part is string => !!part)
    .join('; ') || undefined;
  // What was denied, by code: "45, c'est pas couronne, amalgame" denies the crown
  // staged a moment ago, and the pipeline turns that into a correction of it.
  return makeIntent('chart.addToothFindings', {
    fdi, findings: toEntities(affirmed), note, ...(deniedCodes.length ? { denied: deniedCodes } : {}),
  }, confidence, raw);
}

/**
 * One utterance naming several teeth. The single-tooth path reads the first
 * and puts every finding on it, so "dent 16 carie et dent 17 couronne" used
 * to record both on 16 and never mention 17. Split it when the split is
 * unambiguous; otherwise ask, because a finding on the wrong tooth reads as an
 * ordinary, correctly spelled record.
 */
interface ToothFindingsPlan {
  fdi: string;
  findings: ExtractedFinding[];
}

/**
 * Which findings belong to which of the several teeth named, or null when the
 * split is not unambiguous. One plan serves adding findings and removing them:
 * "carie sur la 16 et la 17" means the same two teeth either way.
 */
function planTeeth(
  raw: string,
  findings: ExtractedFinding[],
  mentions: ToothMention[],
): ToothFindingsPlan[] | null {
  const teeth = [...new Set(mentions.map(m => m.fdi))];

  const firstStart = mentions[0].start;
  const lastEnd = mentions[mentions.length - 1].end;
  const leading = findings.filter(f => f.at < firstStart);
  const trailing = findings.filter(f => f.at >= lastEnd);
  const between = findings.filter(f => f.at >= firstStart && f.at < lastEnd);

  // "Dent 16, 17 et 18 : carie" / "carie sur la 16 et la 17" — the teeth are
  // listed together and the findings sit wholly on one side of the list.
  if (between.length === 0 && (leading.length === 0 || trailing.length === 0)) {
    return teeth.map(fdi => ({ fdi, findings }));
  }

  // "Dent 16 carie et dent 17 couronne" — each tooth followed by its own
  // findings. Anything said before the first tooth belongs to no tooth.
  if (leading.length === 0) {
    const byTooth = new Map<string, ExtractedFinding[]>();
    mentions.forEach((mention, index) => {
      const next = mentions[index + 1]?.start ?? raw.length;
      const segment = raw.slice(mention.start, next);
      // A negation's clause is clipped to this tooth's own words, so the note
      // on tooth 16 does not carry what was said about tooth 17.
      const own = findings
        .filter(f => f.at >= mention.start && f.at < next)
        .map(f => (f.negated
          ? { ...f, clause: clauseAround(segment, f.at - mention.start).replace(/\s+(?:et|and|puis|then|mais|but)$/iu, '') }
          : f));
      byTooth.set(mention.fdi, [...(byTooth.get(mention.fdi) ?? []), ...own]);
    });
    if ([...byTooth.values()].every(own => own.length > 0)) {
      return [...byTooth].map(([fdi, own]) => ({ fdi, findings: own }));
    }
  }

  // "Carie sur la 16 et fracture sur la 17" — the finding comes first and the
  // tooth closes it. Each tooth takes what was said since the previous one.
  if (trailing.length === 0 && leading.length > 0) {
    const byTooth = new Map<string, ExtractedFinding[]>();
    let linked = true;
    mentions.forEach((mention, index) => {
      const from = index === 0 ? 0 : mentions[index - 1].end;
      const own = findings.filter(f => f.at >= from && f.at < mention.end);
      // Only when the tooth is tied to its finding by a word that does the
      // tying — "carie SUR la 16". "Carie, dent 16 couronne, dent 17" is
      // nothing of the kind, and pairing it this way hands each tooth the
      // finding said about the other.
      const last = own[own.length - 1];
      const between = last ? raw.slice(last.at + last.matchedText.length, mention.start) : '';
      if (!last || !/\b(?:sur|de|du|des|on|at|in|of|pour|dans)\b/iu.test(between) || /[,;.]/.test(between)) linked = false;
      byTooth.set(mention.fdi, [...(byTooth.get(mention.fdi) ?? []), ...own]);
    });
    if (linked && [...byTooth.values()].every(own => own.length > 0)) {
      return [...byTooth].map(([fdi, own]) => ({ fdi, findings: own }));
    }
  }

  return planGroups(raw, findings, mentions);
}

/** The words that tie a finding to the tooth it is about: "carie SUR la 16". */
const TIES_FINDING_TO_TOOTH = /\b(?:sur|de|du|des|on|at|in|of|pour|dans|for|[àa]|au|aux)\b/iu;

/** What may stand between two teeth that are listed together: "la 14 et la 15", "14, 15 et 16". */
const LISTED_TOGETHER = /^[\s,;]*(?:(?:et|and|puis|then|ainsi\s+que|ou|or)[\s,;]*)?$/iu;

/**
 * Teeth listed together share the finding beside them, and each list has its own
 * — "la 14 et la 15 amalgame et la 16 carie", or the other way round, "amalgame
 * sur la 14 et la 15 et une carie sur la 16". The single-tooth rules above do not
 * see a list; this does, and only when it can say which finding goes with which
 * list without guessing:
 *
 * - **findings first**: every list is preceded by its finding(s) and nothing
 *   follows the last list; or
 * - **teeth first**: every list is followed by its finding(s) and nothing comes
 *   before the first.
 *
 * At most one of the two can hold. Anything negated is left to the caller's
 * question: the note a denial leaves has to be clipped to its own tooth.
 */
function planGroups(
  raw: string,
  findings: ExtractedFinding[],
  mentions: ToothMention[],
): ToothFindingsPlan[] | null {
  if (findings.length === 0 || findings.some(finding => finding.negated)) return null;

  // Mentions are grouped while nothing but a conjunction separates them.
  const groups: ToothMention[][] = [];
  for (const mention of mentions) {
    const group = groups[groups.length - 1];
    const gap = group ? raw.slice(group[group.length - 1].end, mention.start) : null;
    const apart = group && gap !== null && (!LISTED_TOGETHER.test(gap)
      || findings.some(finding => finding.at >= group[group.length - 1].end && finding.at < mention.start));
    if (group && !apart) group.push(mention);
    else groups.push([mention]);
  }
  if (groups.length < 2) return null;

  // Which gap each finding falls in: 0 before the first list, groups.length after the last.
  const slotOf = (finding: ExtractedFinding) =>
    groups.filter(group => group[group.length - 1].end <= finding.at).length;
  const bySlot = Array.from({ length: groups.length + 1 }, () => [] as ExtractedFinding[]);
  for (const finding of findings) bySlot[slotOf(finding)].push(finding);

  // A finding that comes first has to be tied to its list by a word that does the
  // tying — "carie SUR la 16" — and not by a comma: "carie, dent 16 couronne,
  // dent 17" is three things said in a row, and pairing them by position hands
  // each tooth the finding that was said about the other.
  const tied = (index: number) => {
    const last = bySlot[index][bySlot[index].length - 1];
    const between = last ? raw.slice(last.at + last.matchedText.length, groups[index][0].start) : '';
    return !!last && TIES_FINDING_TO_TOOTH.test(between) && !/[,;.]/u.test(between);
  };
  const findingsFirst = bySlot[groups.length].length === 0
    && groups.every((_, index) => bySlot[index].length > 0 && tied(index));
  const teethFirst = bySlot[0].length === 0 && groups.every((_, index) => bySlot[index + 1].length > 0);
  if (!findingsFirst && !teethFirst) return null;

  const plan: ToothFindingsPlan[] = [];
  groups.forEach((group, index) => {
    const own = bySlot[findingsFirst ? index : index + 1];
    for (const fdi of new Set(group.map(mention => mention.fdi))) plan.push({ fdi, findings: own });
  });
  return plan;
}

function severalTeeth(
  raw: string,
  findings: ExtractedFinding[],
  mentions: ToothMention[],
  context: VoiceContextSnapshot,
): VoiceResolution {
  const teeth = [...new Set(mentions.map(m => m.fdi))];

  // Each has to be a tooth this patient's chart has.
  for (const fdi of teeth) {
    const tooth = resolveTooth(`dent ${fdi}`, context.dentition);
    if (tooth.kind === 'ambiguous') return ask(tooth.question, raw);
  }

  const plan = planTeeth(raw, findings, mentions);
  if (!plan) return ask(SEVERAL_TEETH_QUESTION, raw);
  return {
    kind: 'sequence',
    intents: plan.map(({ fdi, findings: own }) => recordOnTooth(raw, own, fdi, CONFIDENCE_STRONG, false)),
  };
}

/**
 * Several teeth named by description — "molaire supérieure droite carie et
 * canine inférieure gauche fracture" — where there are no tooth numbers for
 * {@link planTeeth} to split on. Read as one utterance the resolver takes the
 * first description and every finding lands on it.
 *
 * Split at the conjunctions; a piece that names a tooth opens a group, and a
 * piece that names only findings carries on the group before it ("…première
 * molaire carie, fracture"). Fewer than two groups is an ordinary single-tooth
 * utterance and is left to the normal rule.
 */
function describedTeeth(raw: string, context: VoiceContextSnapshot): VoiceResolution | null {
  const segments = raw.split(/\s*(?:,|;|\bet\b|\band\b|\bpuis\b|\bthen\b)\s*/iu).filter(Boolean);
  if (segments.length < 2) return null;

  const groups: ToothFindingsPlan[] = [];
  for (const segment of segments) {
    const tooth = resolveTooth(segment, context.dentition);
    const own = extractFindings(segment);
    if (tooth.kind === 'resolved') {
      groups.push({ fdi: tooth.fdi, findings: own });
    } else if (tooth.kind === 'ambiguous' && /\b(?:sup[ée]rieur\w*|inf[ée]rieur\w*|upper|lower|droite?|gauche|right|left)\b/iu.test(segment)) {
      // A description that stops short of one tooth: ask about it, do not drop it.
      return ask(tooth.question, raw);
    } else if (own.length > 0 && groups.length > 0) {
      groups[groups.length - 1].findings.push(...own);
    } else if (own.length > 0) {
      // Findings before any tooth was named belong to no tooth.
      return null;
    }
  }

  if (groups.length < 2) return null;
  if (groups.some(group => group.findings.length === 0)) return ask(SEVERAL_TEETH_QUESTION, raw);
  if (new Set(groups.map(group => group.fdi)).size < 2) return null;
  return {
    kind: 'sequence',
    intents: groups.map(({ fdi, findings }) => recordOnTooth(raw, findings, fdi, CONFIDENCE_STRONG, false)),
  };
}

const ANAPHORA = /\b(?:that|this|the\s+same|it|same)\s+(?:tooth|one)\b|\bcette\s+dent\b|\bla\s+m[êe]me\s+dent\b/iu;

// ── Rules ───────────────────────────────────────────────────────────────

// `text` has had its apostrophes replaced by spaces, so "l'examen" arrives
// as "l examen" — the article alternatives have to accept both spellings.
const startExamination: GrammarRule = {
  id: 'grammar.session.start',
  match: (raw, text) => {
    if (!/^(?:start|begin|commence[rz]?|d[ée]marre[rz]?|commencer)\s+(?:the\s+|l'|l\s+|le\s+|la\s+)?(?:exam\w*|consultation|dictation|session|dict[ée]e)/iu.test(text)) {
      return null;
    }
    return intent('voice.session.start', {}, CONFIDENCE_EXACT, raw);
  },
};

const endExamination: GrammarRule = {
  id: 'grammar.session.end',
  match: (raw, text) => {
    if (!/^(?:end|stop|finish|terminer?|arr[êe]te[rz]?|fin\s+de)\s+(?:the\s+|l'|l\s+|le\s+|la\s+)?(?:exam\w*|consultation|dictation|session|dict[ée]e)/iu.test(text)) {
      return null;
    }
    return intent('voice.session.end', {}, CONFIDENCE_EXACT, raw);
  },
};

const showFindings: GrammarRule = {
  id: 'grammar.session.summary',
  match: (raw, text) => {
    if (!new RegExp(`\\b(?:show|read|give|list|r[ée]capitule[rz]?|montre[rz]?)\\b.*(?:findings|summary|r[ée]sum[ée]|constatations|bilan)${WORD_END}`, 'iu').test(text)
      && !new RegExp(`^(?:summary|r[ée]sum[ée]|r[ée]capitule[rz]?(?:\\s+tout)?)${WORD_END}`, 'iu').test(text)) {
      return null;
    }
    return intent('voice.session.summary', {}, CONFIDENCE_EXACT, raw);
  },
};

const undoLast: GrammarRule = {
  id: 'grammar.correction.undo',
  match: (raw, text) => {
    if (!new RegExp(
      `^(?:undo|cancel\\s+that|scratch\\s+that|annule[rz]?|efface[rz]?(?:\\s+(?:ça|ca|cela|la\\s+derni[èe]re))?|revenir\\s+en\\s+arri[èe]re|retour\\s+arri[èe]re)${WORD_END}`,
      'iu',
    ).test(text)
      && !/\bundo\s+(?:that|the\s+last)\b/iu.test(text)) {
      return null;
    }
    return intent('voice.correction.undo', {}, CONFIDENCE_EXACT, raw);
  },
};

// ── Corrections that name what is wrong ─────────────────────────────────

/**
 * "It's not caries, it's inflammation." The leading words that make the next
 * thing an identity ("it is not X"), as opposed to an absence: "pas de carie"
 * and "no caries" say the tooth has none, and are findings' own negation, not a
 * correction. The bare "not" and "pas une" are identities; "pas de" and "no" are not.
 */
const NOT_THAT_HEAD =
  /^(?:(?:no|non|sorry|pardon|actually|en\s+fait)[,\s]+)*(?:(?:it|that|this)(?:['’]?s|\s+(?:is|was))\s+not|(?:is|was)\s+not|ce\s+n['’\s]?est\s+pas|c['’\s]?est\s+pas|[çc]a\s+n['’\s]?est\s+pas|not|pas\s+(?:une?|la|le|l['’])|non\s+pas|machi)\s+/iu;

/** Words that open the second half: "…, it's inflammation", "…, but inflammation", "…, plutôt une gingivite". */
const IT_IS_INSTEAD: RegExp[] = [
  /(?:[,;]\s*|\s+)(?:(?:but|rather|mais|plut[ôo]t|instead|more\s+like|walakin)\s+)?(?:(?:it|that|this)(?:['’]?s|\s+is)|c['’\s]?est|[çc]a\s+c['’\s]?est|hada|hadi|hiya|هذا|هذي|هادا|هادي)\s+/iu,
  /\s+(?:but|rather|mais|plut[ôo]t|instead|walakin)\s+/iu,
];
const BARE_COMMA = /[,;]\s*/u;

/**
 * "Not caries, it's inflammation." Replaces the named finding on the tooth
 * with the right one and leaves everything else the tooth carries alone — a
 * correction is not a new finding, and appending would leave both on the
 * record with the dentist believing one had been replaced.
 */
const reclassifyFinding: GrammarRule = {
  id: 'grammar.correction.reclassify',
  match: (raw, _text, context) => {
    // "Tooth 17 is not caries…": the tooth comes first, the correction after it.
    const lead = /^(?:(?:the\s+)?(?:tooth|dent|la|le)\s+(?:number\s+|n[°o]\s*)?)?\d{2}[\s,:;-]+/iu.exec(raw)?.[0].length ?? 0;
    const head = NOT_THAT_HEAD.exec(raw.slice(lead));
    if (!head) return null;
    const rest = raw.slice(lead + head[0].length);

    let wrong: string | null = null;
    let right: string | null = null;
    for (const connector of IT_IS_INSTEAD) {
      const found = connector.exec(rest);
      if (found) {
        wrong = rest.slice(0, found.index);
        right = rest.slice(found.index + found[0].length);
        break;
      }
    }
    // "Not caries, inflammation": a bare comma is enough only when the head
    // already said it was an identity (the pattern above only matches those).
    if (wrong === null) {
      const comma = BARE_COMMA.exec(rest);
      if (!comma) return null;
      wrong = rest.slice(0, comma.index);
      right = rest.slice(comma.index + comma[0].length);
    }

    const from = extractEveryFinding(wrong);
    const to = affirmedFindings(extractFindings(right ?? ''));
    if (from.length === 0 || to.length === 0) return null;

    const mentions = findToothMentions(raw);
    if (mentions.some(mention => !mention.valid)) return ask(NO_SUCH_TOOTH_QUESTION, raw);
    const named = new Set(mentions.map(mention => mention.fdi));
    if (named.size > 1) return ask(SEVERAL_TEETH_QUESTION, raw);
    const unplaced = named.size === 0 ? unplacedToothQuestion(raw, context.dentition) : null;
    if (unplaced) return ask(unplaced, raw);
    const fdi = [...named][0] ?? context.selectedFdi ?? context.lastWrite?.fdi ?? null;
    if (!fdi) return ask('Which tooth is that about?', raw);

    return intent(
      'chart.reclassifyFinding',
      { fdi, from: toEntities(from), findings: toEntities(to) },
      CONFIDENCE_STRONG,
      raw,
    );
  },
};

/** "Forget tooth 16, this is 17." / "Oublie la 16, c'est la 17." / "Not the 16, the 17." */
const WRONG_TOOTH_HEAD =
  /^(?:(?:no|non|sorry|pardon|oops|actually|en\s+fait)[,\s]+)*(?:forget|ignore|scratch|never\s+mind|disregard|oublie[rz]?|laisse[rz]?\s+tomber|annule[rz]?|(?:it|that|this)(?:['’]?s|\s+is)\s+not|ce\s+n['’\s]?est\s+pas|pas|not|wrong\s+tooth|mauvaise\s+dent|machi)\b/iu;
const TOOTH_SWAP_CONNECTOR =
  /(?:\b(?:this|that|it)(?:['’]?s|\s+is)|\bi\s+meant|\bi\s+mean|\bc['’\s]?est|\bje\s+voulais\s+dire|\bmais|\bbut|\bplut[ôo]t|\brather|\bin\s+fact|\ben\s+fait)/iu;

/**
 * The entry was recorded on the wrong tooth: it moves whole to the right one —
 * its findings, surfaces and severities included — instead of being dictated
 * again. Findings said after the new tooth redo the entry on it instead.
 */
const moveToAnotherTooth: GrammarRule = {
  id: 'grammar.correction.moveTooth',
  match: (raw, _text, _context) => {
    if (!WRONG_TOOTH_HEAD.test(raw)) return null;
    const mentions = findToothMentions(raw);
    if (mentions.length !== 2 || mentions.some(mention => !mention.valid)) return null;
    const [wrong, right] = mentions;
    if (wrong.fdi === right.fdi) return null;
    // Both teeth and a word saying "this is the other one" between them.
    const between = raw.slice(wrong.end, right.start);
    if (!TOOTH_SWAP_CONNECTOR.test(between) && !/^[\s,;]*$/u.test(between.replace(/\b(?:tooth|dent|la|le|number|num[ée]ro)\b/giu, ''))) {
      return null;
    }
    // The wrong tooth is named first: "forget 16, this is 17".
    const redo = affirmedFindings(extractFindings(raw.slice(right.end)));
    return intent(
      'chart.moveFindings',
      { fromFdi: wrong.fdi, fdi: right.fdi, ...(redo.length ? { findings: toEntities(redo) } : {}) },
      CONFIDENCE_STRONG,
      raw,
    );
  },
};

/**
 * "No, actually crown replacement." Attaches to the tooth of the last write
 * rather than starting a new record — the correction case in §11 of the
 * requirements, and the one that most obviously breaks if each utterance is
 * treated as independent.
 */
const correctLast: GrammarRule = {
  id: 'grammar.correction.replace',
  match: (raw, text, context) => {
    const isCorrection =
      /^(?:no|non)[,\s]+(?:actually|actual|in\s+fact|plut[ôo]t|en\s+fait)\b/iu.test(text)
      || /^(?:change|make|corrige[rz]?|remplace[rz]?)\s+(?:that|it|this|[çc]a|cela)\b/iu.test(text)
      || /^(?:actually|en\s+fait|plut[ôo]t)\b/iu.test(text);
    if (!isCorrection) return null;

    // A negated finding is not something to change it to.
    const findings = affirmedFindings(extractFindings(raw));
    if (findings.length === 0) {
      return ask(
        'What should I change it to?',
        raw,
        [],
        { intent: 'chart.replaceLastFinding', entities: {}, awaiting: 'findings' },
      );
    }
    if (!context.lastWrite) {
      return ask('I don\'t have a previous entry to correct. Which tooth and finding do you mean?', raw);
    }
    return intent(
      'chart.replaceLastFinding',
      { findings: toEntities(findings) },
      CONFIDENCE_STRONG,
      raw,
    );
  },
};

/** "Remove the sensitivity note from that tooth." */
const removeFinding: GrammarRule = {
  id: 'grammar.correction.remove',
  match: (raw, text, context) => {
    if (!/^(?:remove|delete|retire[rz]?|supprime[rz]?|enl[èe]ve[rz]?)\b/iu.test(text)) return null;

    const findings = extractFindings(raw);
    if (findings.length === 0) {
      return ask('Which finding should I remove?', raw);
    }

    // "Enlève la carie sur la 16 et la 17" names two teeth. Taking the first
    // and dropping the second leaves a finding on the record the dentist just
    // said to remove, and nothing says so.
    const mentions = findToothMentions(raw);
    if (mentions.some(mention => !mention.valid)) return ask(NO_SUCH_TOOTH_QUESTION, raw);
    if (new Set(mentions.map(mention => mention.fdi)).size > 1) {
      const plan = planTeeth(raw, extractEveryFinding(raw), mentions);
      if (!plan) return ask(SEVERAL_TEETH_QUESTION, raw);
      return {
        kind: 'sequence',
        intents: plan.map(({ fdi, findings: own }) =>
          makeIntent('chart.removeFinding', { fdi, findings: toEntities(own) }, CONFIDENCE_STRONG, raw)),
      };
    }

    const unplaced = mentions.length === 0 ? unplacedToothQuestion(raw, context.dentition) : null;
    if (unplaced) return ask(unplaced, raw);

    const tooth = resolveTooth(raw, context.dentition);
    // A tooth the resolver missed but the mention scan found — "sur la 58 et
    // la 17" — is still a named tooth, and must not fall to the selected one.
    const named = tooth.kind === 'none' && mentions.length === 1 ? mentions[0].fdi : null;
    const fdi = tooth.kind === 'resolved'
      ? tooth.fdi
      : named
        ? named
        : (ANAPHORA.test(raw) || tooth.kind === 'none')
          ? context.selectedFdi ?? context.lastWrite?.fdi ?? null
          : null;

    if (!fdi) {
      return ask('Which tooth should I remove that from?', raw);
    }
    return intent(
      'chart.removeFinding',
      { fdi, findings: toEntities(findings) },
      CONFIDENCE_STRONG,
      raw,
    );
  },
};

/**
 * Patient-level narrative. Ordered before the tooth rule on purpose: "patient
 * reports pain when chewing on the right side" carries a finding word and a
 * side word, and reading it as an under-specified tooth finding would make the
 * assistant ask "which tooth?" about a sentence that was never about one tooth.
 */
const patientNarrative: GrammarRule = {
  id: 'grammar.note.patient',
  match: (raw, text) => {
    const narrative = /^(?:the\s+)?patient\s+(?:reports?|complains?|says?|states?|has|had|is|mentions?)\b/iu.test(text)
      || /^le\s+patient\s+/iu.test(text)
      || /^(?:patient|il|elle)\s+(?:se\s+plaint|rapporte|pr[ée]sente)\b/iu.test(text);
    if (!narrative) return null;

    // "Patient is allergic to latex" is a structured allergy, not prose.
    if (/\ballerg\w+/iu.test(text)) return null;

    const isHistory = /\bhistory\b|\bant[ée]c[ée]dent/iu.test(text)
      || /\bpatient\s+had\b/iu.test(text)
      || /\b(?:years?|months?|ans?|mois)\s+ago\b/iu.test(text)
      || /\bil\s+y\s+a\s+\w+\s+(?:ans?|mois)\b/iu.test(text);

    if (!isHistory) {
      // A present-tense complaint is an observation about today's visit.
      return intent('clinical.addNote', { category: 'OBSERVATION', content: raw.trim() },
        CONFIDENCE_STRONG, raw);
    }

    const dental = /\b(?:dental|dentist|orthodont\w*|braces|root\s+canal|extraction|filling|crown|implant|veneer|denture|gum|periodont\w*|dentaire|orthodontie|couronne|obturation)\b/iu.test(text);
    const medical = /\b(?:diabet\w*|hypertens\w*|blood\s+pressure|tension\s+art[ée]rielle|asthma|asthme|cardiac|heart|cancer|pregnan\w*|enceinte|epilep\w*|hepatit\w*|hiv|anticoagul\w*|bisphosphonat\w*|surgery|chirurgie|thyroid\w*|kidney|renal|anemi\w*|stroke|avc)\b/iu.test(text);

    if (dental && !medical) {
      return intent('clinical.addMedicalHistory',
        { category: 'DENTAL_HISTORY', label: raw.trim() }, CONFIDENCE_STRONG, raw);
    }
    if (medical && !dental) {
      return intent('clinical.addMedicalHistory',
        { category: 'CONDITION', label: raw.trim() }, CONFIDENCE_STRONG, raw);
    }

    // Genuinely undetermined — requirement §4 says ask, not default.
    return ask(
      'Should I add this to the general medical history or the dental history?',
      raw,
      [
        { value: 'CONDITION', label: 'Medical history' },
        { value: 'DENTAL_HISTORY', label: 'Dental history' },
        { value: 'OBSERVATION', label: 'Just a clinical note' },
      ],
      { intent: 'clinical.addMedicalHistory', entities: { label: raw.trim() }, awaiting: 'category' },
    );
  },
};

/**
 * "Pas d'allergie", "le patient n'est pas allergique à la pénicilline",
 * "no known allergies". Matched before the allergy rule, which would read the
 * same words as an allergy to penicillin — or to "connue". A statement that
 * there is no allergy is worth keeping, as a note in the dentist's own words.
 */
const noAllergy: GrammarRule = {
  id: 'grammar.allergy.none',
  match: (raw) => {
    const allergy = /allerg\w*/iu.exec(raw);
    if (!allergy) return null;
    const denied = isNegatedAt(raw, allergy.index)
      || /allerg\w*\s*[:\-–]?\s*(?:aucune?s?|none|nil|n[ée]ant|non|no)(?![\p{L}\p{N}])/iu.test(raw);
    if (!denied) return null;
    return { kind: 'intent', intent: noteIntent(raw, 'MEDICAL_HISTORY', null, CONFIDENCE_STRONG, raw) };
  },
};

/** The part of a spoken label before any negation, and whether nothing is left. */
function beforeNegation(label: string): string {
  const cut = firstNegationIndex(label);
  const kept = cut > 0 ? label.slice(0, cut) : label;
  return kept.replace(/\s*(?:mais|but|et|and)?\s*$/iu, '').trim();
}

/**
 * Words that make what follows "allergie à" a sentence rather than a substance:
 * "vous avez une allergie à l'ananas, vous avez une allergie à la pénicilline"
 * once became an allergy called "l'ananas vous avez une allergie à la pénicilline".
 */
const NOT_A_SUBSTANCE = /(?:^|\s)(?:vous|je|j|il|elle|on|avez|avons|ont|est|sont|que|qui|you|he|she|is|are|has|have)(?=\s|$)/iu;

/** The article in front of a substance: "à la pénicilline", "au latex", "de l'iode". */
const SUBSTANCE_ARTICLE = /^(?:(?:[àa]\s+)?(?:de\s+)?l['’]\s*|(?:[àa]\s+)?(?:de\s+la|de\s+l|la|le|les|l|du|des|au|aux|une?)\s+|[àa]\s+|to\s+(?:the\s+)?|the\s+)/iu;

/** At most this many words to a substance; a longer "substance" is a sentence. */
const SUBSTANCE_MAX_WORDS = 4;

/**
 * Splits "la pénicilline, le latex et l'iode" into substances, each without its
 * article, or returns null when one of them is not a substance.
 */
function substancesOf(spoken: string): string[] | null {
  const parts = spoken
    .split(/\s*(?:,|;|\bet\b|\band\b)\s*/iu)
    .map(part => part.replace(/[.!]+$/u, '').trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const substances: string[] = [];
  for (const part of parts) {
    let substance = part;
    for (let i = 0; i < 2; i++) substance = substance.replace(SUBSTANCE_ARTICLE, '').trim();
    if (!substance || NOT_A_SUBSTANCE.test(` ${substance} `)) return null;
    if (substance.split(/\s+/).length > SUBSTANCE_MAX_WORDS) return null;
    if (!substances.some(known => known.toLowerCase() === substance.toLowerCase())) substances.push(substance);
  }
  return substances;
}

/**
 * "Allergie à la pénicilline", "le patient est allergique au latex et à l'iode",
 * "allergy to penicillin". The sentence has to *open* with the allergy: one that
 * merely contains the word is a conversation about it, which the reader takes
 * from the transcript instead.
 */
const ALLERGY_START = /^\s*(?:(?:ajoute[rz]?|note[rz]?|add|record)\s*:?\s+)?(?:(?:(?:le|la|the)\s+)?patiente?\s+(?:(?:est|is|a\s+une?|has\s+an?)\s+)?)?(?:une?\s+|an?\s+)?(?:allergies?|allergique|allergic|allergy)(?![\p{L}])\s*(?::|(?:aux|au|[àa]|to)(?![\p{L}]))?\s*(.*)$/isu;

const addAllergy: GrammarRule = {
  id: 'grammar.allergy.add',
  match: (raw) => {
    const start = ALLERGY_START.exec(raw);
    if (!start) return null;
    const rawSubstance = start[1].trim();
    // "Allergie à la pénicilline mais pas à l'amoxicilline": the second half is another statement.
    const kept = beforeNegation(rawSubstance);
    if (!kept) {
      if (startsNegated(rawSubstance)) {
        return { kind: 'intent', intent: noteIntent(raw, 'MEDICAL_HISTORY', null, CONFIDENCE_STRONG, raw) };
      }
      return ask('Allergic to what?', raw, [], { intent: 'clinical.addAllergy', entities: {}, awaiting: 'substance' });
    }
    const substances = substancesOf(kept);
    if (!substances) {
      return ask('Allergic to what?', raw, [], { intent: 'clinical.addAllergy', entities: {}, awaiting: 'substance' });
    }
    if (substances.length === 1) return intent('clinical.addAllergy', { substance: substances[0] }, CONFIDENCE_STRONG, raw);
    return {
      kind: 'sequence',
      intents: substances.map(substance => makeIntent('clinical.addAllergy', { substance }, CONFIDENCE_STRONG, raw)),
    };
  },
};

const addMedicalHistory: GrammarRule = {
  id: 'grammar.history.medical',
  match: (raw, text) => {
    // It has to open the sentence: "et pour les antécédents médicaux, est-ce que
    // vous avez…" is the doctor asking, and a label made of it is nonsense.
    const match = raw.match(/^\s*(?:(?:ajoute[rz]?|note[rz]?|add)\s+(?:aux?\s+|to\s+(?:the\s+)?)?)?(?:medical\s+history|ant[ée]c[ée]dents?\s+m[ée]dicaux?)\s*(?::|is|includes?)?\s*(.+)$/isu);
    if (!match) return null;
    // Up to the first clause break, and short: a history entry is a name, not a story.
    const clause = match[1].split(/[,;.!?]|\s(?:mais|but)\s/iu)[0];
    const label = beforeNegation(clause.trim());
    if (!label) return ask('What should I add to the medical history?', raw);
    if (label.split(/\s+/).length > 8 || NOT_A_SUBSTANCE.test(` ${label} `)) {
      return ask('What should I add to the medical history?', raw);
    }
    // "Antécédents médicaux : aucun" is a statement, not an entry called "aucun".
    if (startsNegated(label)) {
      return { kind: 'intent', intent: noteIntent(raw, 'MEDICAL_HISTORY', null, CONFIDENCE_STRONG, raw) };
    }
    return intent(
      'clinical.addMedicalHistory',
      { category: 'CONDITION', label },
      CONFIDENCE_STRONG,
      raw,
    );
  },
};

/**
 * "Le patient prend du paracétamol", "traitement en cours : metformine",
 * "médicaments : …". Only these openings: the bare word "traitement" and the
 * verb "prend" used to make "on va faire le traitement la semaine prochaine" a
 * medication called "la semaine prochaine", and "il prend le bus" one called
 * "le bus".
 */
const MEDICATION_START = /^\s*(?:(?:(?:le|la|the)\s+)?patiente?\s+(?:prend|est\s+sous|suit|takes?|is\s+on|is\s+taking)|traitements?\s+en\s+cours|current\s+(?:treatments?|medications?)|m[ée]dicaments?|m[ée]dications?|medications?)\s*:?\s+(.+)$/isu;
const MEDICATION_ARTICLE = /^(?:(?:de\s+)?l['’]\s*|d['’]\s*|(?:du|de\s+la|de\s+l|des|de|un|une|le|la|les|l|the|an?)\s+)/iu;

const addMedication: GrammarRule = {
  id: 'grammar.history.medication',
  match: (raw) => {
    const match = MEDICATION_START.exec(raw);
    if (!match) return null;
    const spoken = match[1].trim();
    // "Ne prend pas de médicaments" is the absence of one, not one called "pas de médicaments".
    if (startsNegated(spoken) || isNegatedAt(raw, match.index ?? 0)) {
      return { kind: 'intent', intent: noteIntent(raw, 'MEDICAL_HISTORY', null, CONFIDENCE_STRONG, raw) };
    }
    const labels = spoken
      .split(/\s*(?:,|;|\bet\b|\band\b)\s*/iu)
      .map(part => part.replace(/[.!?]+$/u, '').replace(MEDICATION_ARTICLE, '').trim())
      .filter(Boolean);
    if (labels.length === 0) return null;
    if (labels.some(label => label.split(/\s+/).length > 5 || NOT_A_SUBSTANCE.test(` ${label} `))) {
      return ask('Which medication?', raw);
    }
    const intents = labels.map(label =>
      makeIntent('clinical.addMedicalHistory', { category: 'MEDICATION', label }, CONFIDENCE_MODERATE, raw));
    return intents.length === 1 ? { kind: 'intent', intent: intents[0] } : { kind: 'sequence', intents };
  },
};

/**
 * "Patient diabétique", "hypertendu", "sous anticoagulants": what a dentist says
 * about the patient's health in passing. Filed as medical history, not left as
 * a note nobody will search, and — the point — never dropped: "diabétique sous
 * insuline" is two entries, not one with the medication lost.
 */
const MEDICAL_CONDITIONS: RegExp[] = [
  /\bdiab[ée]tiques?\b/iu, /\bdiab[èe]te\b/iu, /\bdiabetic\b/iu, /\bdiabetes\b/iu,
  /\bhypertendu(?:e|s|es)?\b/iu, /\bhypertension\b/iu, /\bhypertensive\b/iu,
  /\bcardiaques?\b/iu, /\bcardiopathe\b/iu, /\bcardiopathie\b/iu, /\bheart\s+(?:disease|condition|problems?)\b/iu,
  /\basthmatiques?\b/iu, /\basthme\b/iu, /\basthma\b/iu,
  /\b[ée]pileptiques?\b/iu, /\b[ée]pilepsie\b/iu, /\bepilep\w+/iu,
  /\benceinte\b/iu, /\bpregnan\w+/iu,
  /\bfumeu(?:r|rs|se|ses)\b/iu, /\bsmoker\b/iu,
  /\bh[ée]mophile\b/iu, /\bh[ée]mophilie\b/iu, /\bhaemophil\w+/iu, /\bhemophil\w+/iu,
];

/**
 * The entry a condition word makes, with what qualifies it: "diabétique de type
 * 1" is "Diabète de type 1", not "Diabétique" — the type is the part that matters.
 */
function conditionLabel(word: string, after: string): string {
  const lower = word.toLowerCase();
  const type = /^\s+(?:de\s+|of\s+)?type\s+(1|2|un|deux|i{1,2})(?![\p{L}\p{N}])/iu.exec(after)?.[1];
  const typeNumber = type ? ({ un: '1', deux: '2', i: '1', ii: '2' } as Record<string, string>)[type.toLowerCase()] ?? type : null;
  if (typeNumber && /^diab[ée]tiques?$|^diab[èe]te$/u.test(lower)) return `Diabète de type ${typeNumber}`;
  if (typeNumber && /^diabetic$|^diabetes$/u.test(lower)) return `Type ${typeNumber} diabetes`;
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/** "Sous anticoagulants", "traité par metformine" — said of the patient, not of a tooth. */
const MEDICATION_OF_PATIENT =
  /\b(?:patiente?\s+(?:est\s+)?sous|(?:il|elle)\s+est\s+sous|patient\s+(?:is\s+)?(?:on|under)|trait[ée]e?\s+par|sous\s+traitement\s+(?:de|par|d['’])?)\s*(.+)$/iu;

const MEDICATION_AFTER = /\bsous\s+(?!(?:la|le|les|l['’]|une?|des|du)\b)(.+)$/iu;

const medicalStatement: GrammarRule = {
  id: 'grammar.history.statement',
  match: (raw, text) => {
    // Said about the patient, never a question, never about a tooth.
    if (!/\bpatient\w*|\bsous\b|\btrait[ée]e?\s+par\b/iu.test(text)) return null;
    if (/\?\s*$/.test(raw) || /^(?:what|which|where|est-ce|qu)\b/iu.test(text)) return null;
    if (findToothMentions(raw).length > 0) return null;
    // A denial is kept as the words it was said in: "pas diabétique" is a note.
    if (containsNegation(raw)) return null;
    // A story — "a eu un infarctus il y a deux ans" — is the narrative rule's.
    if (/\bhistory\b|\bant[ée]c[ée]dent|\bago\b|\bil\s+y\s+a\b|\bdepuis\b|\bhad\b|\ba\s+eu\b/iu.test(text)) return null;

    const intents: VoiceIntent[] = [];
    const seen = new Set<string>();
    for (const pattern of MEDICAL_CONDITIONS) {
      const match = pattern.exec(raw);
      if (!match) continue;
      const label = conditionLabel(match[0], raw.slice((match.index ?? 0) + match[0].length));
      if (seen.has(label.toLowerCase())) continue;
      seen.add(label.toLowerCase());
      intents.push(makeIntent('clinical.addMedicalHistory', { category: 'CONDITION', label }, CONFIDENCE_MODERATE, raw));
    }

    // "Patient diabétique sous insuline": the drug follows the condition, so
    // "sous" on its own counts once the sentence is about the patient — but
    // not "sous la couronne", which is about a tooth.
    const medication = MEDICATION_OF_PATIENT.exec(raw)
      ?? (/\bpatient\w*/iu.test(text) ? MEDICATION_AFTER.exec(raw) : null);
    if (medication) {
      const drugs = medication[1]
        .replace(/[.,;]+$/, '')
        .split(/\s*(?:,|\bet\b|\band\b)\s*/iu)
        // Whatever follows the drug that is a condition already claimed above.
        .map(part => part.trim())
        .filter(part => part && !MEDICAL_CONDITIONS.some(condition => condition.test(part)) && !startsNegated(part));
      for (const drug of drugs) {
        if (seen.has(drug.toLowerCase())) continue;
        seen.add(drug.toLowerCase());
        intents.push(makeIntent('clinical.addMedicalHistory', { category: 'MEDICATION', label: drug }, CONFIDENCE_MODERATE, raw));
      }
    }

    if (intents.length === 0) return null;
    if (intents.length === 1) return { kind: 'intent', intent: intents[0] };
    return { kind: 'sequence', intents };
  },
};

/**
 * Dental history. When it names a tooth it is still history, not a finding on
 * the current chart — "previous root canal on the lower left molar" describes
 * what was done before, and filing it as a live finding would misstate the
 * record.
 */
const addDentalHistory: GrammarRule = {
  id: 'grammar.history.dental',
  match: (raw, text, context) => {
    const match = text.match(
      /\b(?:previous\s+(?:dental\s+)?(?:history|treatment|work)|dental\s+history|ant[ée]c[ée]dents?\s+dentaires?|historique\s+dentaire)\s*(?::|is|includes?)?\s*(.+)$/iu,
    );
    if (!match) return null;
    const detail = match[1].replace(/[.,;]+$/, '').trim();
    if (!detail) return ask('What should I add to the dental history?', raw);
    if (startsNegated(detail)) {
      return { kind: 'intent', intent: noteIntent(raw, 'DENTAL_HISTORY', null, CONFIDENCE_STRONG, raw) };
    }

    const tooth = resolveTooth(detail, context.dentition);
    return intent(
      'clinical.addMedicalHistory',
      {
        category: 'DENTAL_HISTORY',
        label: detail,
        fdi: tooth.kind === 'resolved' ? tooth.fdi : null,
      },
      CONFIDENCE_STRONG,
      raw,
    );
  },
};

const addNote: GrammarRule = {
  id: 'grammar.note.explicit',
  match: (raw, text, context) => {
    const match = text.match(/^(?:add\s+(?:a\s+)?note|note|ajoute[rz]?\s+(?:une\s+)?note|remarque)\s*(?::|that|-)?\s*(.+)$/iu);
    if (!match) return null;
    const content = match[1].replace(/[.,;]+$/, '').trim();
    if (!content) return ask('What should the note say?', raw, [], { intent: 'clinical.addNote', entities: {}, awaiting: 'content' });

    // A note dictated while a tooth is selected attaches to that tooth only if
    // the doctor said so; otherwise it stays patient-level. Guessing between
    // the two is exactly the ambiguity §4 of the requirements says to ask about.
    const tooth = resolveTooth(content, context.dentition);
    const explicitTooth = tooth.kind === 'resolved' || (ANAPHORA.test(content) && context.selectedFdi);
    return intent(
      'clinical.addNote',
      {
        category: 'GENERAL',
        content,
        fdi: tooth.kind === 'resolved' ? tooth.fdi : (explicitTooth ? context.selectedFdi : null),
      },
      CONFIDENCE_STRONG,
      raw,
    );
  },
};

/**
 * "Crée une tâche pour l'accueil : rappeler le patient demain" — a job for the team, said while
 * examining. Matched only on the word for a task, so it cannot be mistaken for a note or a recall
 * (the sentence it carries often has "rappeler" or "rendez-vous" in it). The task's words are kept
 * as the doctor said them, case included; who it is for and when are read off the front of it.
 */
const TASK_START = /^\s*(?:(?:cr[ée]e[rz]?|ajoute[rz]?|nouvelle|new|create|add|make)\s+)?(?:une?\s+|a\s+)?(?:t[âa]che|task|to-?do)(?![\p{L}\d])\s*(.*)$/isu;
const TASK_FOR = new RegExp(
  '^(?:pour|for|[àa]|to)\\s+(?:l[ae]\\s+|l[\'’]\\s*|le\\s+|the\\s+|mon\\s+|ma\\s+)?'
  + '(r[ée]ception|accueil|secr[ée]taire|assistante?|moi|me|docteur|dentiste|doctor|dentist|admin\\p{L}*|direction)(?![\\p{L}])\\s*', 'iu');
const TASK_DAY = /^(?:(?:pour|for|d['’]ici|by)\s+)?(demain|aujourd['’]hui|tomorrow|today)(?![\p{L}])\s*/iu;
const TASK_URGENT = /^(?:(?:c['’]est\s+|et\s+)?urgent(?:e)?|urgently|asap)(?![\p{L}])\s*/iu;
const TASK_ABOUT_PATIENT = /\b(?:le|ce|cette|la)\s+patient(?:e)?\b|\b(?:the|this)\s+patient\b/iu;

const TASK_ROLES: Array<[RegExp, 'ASSISTANT' | 'DOCTOR' | 'ADMIN' | null]> = [
  [/^(?:r[ée]ception|accueil|secr[ée]taire|assistante?)$/iu, 'ASSISTANT'],
  [/^(?:docteur|dentiste|doctor|dentist)$/iu, 'DOCTOR'],
  [/^(?:admin\p{L}*|direction)$/iu, 'ADMIN'],
  [/^(?:moi|me)$/iu, null],
];

const createTask: GrammarRule = {
  id: 'grammar.task.create',
  match: (raw, _text, context) => {
    const start = TASK_START.exec(raw);
    if (!start) return null;
    // "Pas de tâche à faire" is the opposite of a task.
    if (startsNegated(raw)) return null;

    let rest = start[1].trim();
    const entities: Record<string, unknown> = {};

    // The three little phrases may come in any order: "pour l'accueil, demain, urgent : …".
    for (let i = 0; i < 3; i++) {
      rest = rest.replace(/^[,\s]+/u, '');
      const who = TASK_FOR.exec(rest);
      if (who && entities['assigneeRole'] === undefined) {
        entities['assigneeRole'] = TASK_ROLES.find(([re]) => re.test(who[1]))?.[1] ?? null;
        rest = rest.slice(who[0].length);
        continue;
      }
      const day = TASK_DAY.exec(rest);
      if (day && entities['dueDay'] === undefined) {
        entities['dueDay'] = /^(?:demain|tomorrow)$/iu.test(day[1]) ? 'tomorrow' : 'today';
        rest = rest.slice(day[0].length);
        continue;
      }
      const urgent = TASK_URGENT.exec(rest);
      if (urgent && entities['priority'] === undefined) {
        entities['priority'] = 'URGENT';
        rest = rest.slice(urgent[0].length);
        continue;
      }
      break;
    }
    // "Pour moi" names no one: the task is the doctor's own.
    if (entities['assigneeRole'] === null) delete entities['assigneeRole'];

    const title = rest.replace(/^[\s:,\-–—]+/u, '').replace(/[.!\s]+$/u, '').trim();
    if (!title) {
      return ask('What should the task say?', raw, [], { intent: 'tasks.create', entities, awaiting: 'title' });
    }
    entities['title'] = title.charAt(0).toUpperCase() + title.slice(1);
    // Only a task about the patient in front of the doctor is filed against them; "commander des
    // gants" is not, even though a patient happens to be open.
    if (context.patientId && TASK_ABOUT_PATIENT.test(title)) entities['linkPatient'] = true;
    return intent('tasks.create', entities, CONFIDENCE_STRONG, raw);
  },
};

/** "Schedule a follow-up": an appointment word with a scheduling verb. */
const SCHEDULE_VERB = /\b(?:schedule|book|set\s+up|programme[rz]?|planifie[rz]?|fixe[rz]?)\b/iu;
const RECALL_NOUN = /\b(?:follow[- ]?up|appointment|recall|rendez[- ]?vous|contr[ôo]le|rdv|rappel)\b/iu;
/** "Revoir dans 15 jours": a recall verb with a delay, no scheduling verb needed. */
const RECALL_VERB = /\b(?:revoir|revoyez|revenir|reconvoquer|rappeler|recheck|review|see\s+(?:him|her|them|the\s+patient)\s+again)\b/iu;
const DELAY = new RegExp(
  '\\b(?:dans|in|after|apr[èe]s|d[\'’]ici)\\s+(?:\\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|quinze|vingt|trente|'
  + 'one|two|three|four|five|seven|eight|nine|ten|fifteen|twenty|thirty|a|an)\\s*'
  + '(?:jours?|semaines?|mois|ans?|days?|weeks?|months?|years?)\\b', 'iu');

const scheduleFollowUp: GrammarRule = {
  id: 'grammar.schedule.followUp',
  match: (raw, text, context) => {
    const asked = (SCHEDULE_VERB.test(text) && RECALL_NOUN.test(text))
      || ((RECALL_VERB.test(text) || RECALL_NOUN.test(text)) && DELAY.test(text));
    if (!asked) return null;
    // "Pas besoin de rendez-vous" would be filed as a follow-up to book.
    if (containsNegation(raw)) return null;

    // "Dent 16 carie, revoir dans 15 jours" is two things. The recall is taken
    // out and the rest resolved on its own, so neither swallows the other.
    const recall = followUpIntent(raw);
    const span = /\b(?:revoir|revoyez|revenir|reconvoquer|rappeler|recheck|review|contr[ôo]le|rappel|follow[- ]?up|recall)\b[^,;.]*?\b(?:jours?|semaines?|mois|ans?|days?|weeks?|months?|years?)\b/iu.exec(raw);
    if (!span) return { kind: 'intent', intent: recall };
    const rest = (raw.slice(0, span.index) + ' ' + raw.slice(span.index + span[0].length))
      .replace(/(?:^|\s)(?:et|puis|and|then)\s*$/iu, ' ')
      .replace(/[,;.\s]+$/u, '')
      .replace(/^[,;.\s]+/u, '')
      .trim();
    if (rest.split(/\s+/).filter(Boolean).length < 2) return { kind: 'intent', intent: recall };

    const other = resolveWithGrammar(rest, context);
    if (other.kind === 'intent') return { kind: 'sequence', intents: [other.intent, recall] };
    if (other.kind === 'sequence') return { kind: 'sequence', intents: [...other.intents, recall] };
    // The rest named nothing the grammar knows: the recall alone stands.
    return { kind: 'intent', intent: recall };
  },
};

function followUpIntent(raw: string): VoiceIntent {
  return makeIntent('schedule.followUp', { when: raw.trim() }, CONFIDENCE_MODERATE, raw);
}

// Navigation to another module or another patient is deliberately not in the
// grammar: dictation happens inside one patient's dossier. Within it, the
// consultation cockpit's views are (voice-ui-grammar.ts): since Nov 2026 the
// screen follows the doctor on their instruction, and "retour" undoes any view
// change in one word, which is what made a misheard "ouvre" costly before.

/**
 * "Montre la dent 16", "inspecte la 16", "je veux voir la 26", "gros plan sur
 * la 26": that tooth, alone, in close-up. "Sélectionne la 16" only marks it. A
 * sentence that also names a finding is dictation, not a request to look.
 */
const LOOK_AT_TOOTH = /^(?:montre(?:\s+moi)?|affiche|inspecte|examine|regarde|isole|focus\s+sur|gros\s+plan\s+sur|je\s+veux\s+voir|show(?:\s+me)?|inspect|isolate|focus\s+on|close\s?up\s+on|go\s+to)(?![\p{L}\p{N}])/iu;
const MARK_TOOTH = /^(?:select|highlight|s[ée]lectionne[rz]?|surligne)(?![\p{L}\p{N}])/iu;

const selectTooth: GrammarRule = {
  id: 'grammar.chart.selectTooth',
  match: (raw, text, context) => {
    const look = LOOK_AT_TOOTH.test(text);
    const mark = MARK_TOOTH.test(text);
    if (!look && !mark) return null;
    if (extractFindings(raw).length > 0) return null;
    const tooth = resolveTooth(raw, context.dentition);
    const mentions = findToothMentions(raw).filter(mention => mention.valid);
    const fdi = tooth.kind === 'resolved' ? tooth.fdi : mentions.length === 1 ? mentions[0].fdi : null;
    if (fdi) return intent(look ? 'chart.zoomTooth' : 'chart.selectTooth', { fdi }, CONFIDENCE_STRONG, raw);
    if (tooth.kind === 'ambiguous' && /\b(?:tooth|teeth|dent|molar|incisor|canine|premolar|molaire|incisive|pr[ée]molaire)\b/iu.test(text)) {
      return ask(tooth.question, raw, toothOptions(tooth));
    }
    return null;
  },
};

/**
 * The ways of saying how the 3D chart should be arranged. The whole sentence has to be the
 * request: "carie occlusale" is a finding, and a dictation must never move the view. The words
 * "vue" or "view" are required for the same reason, since a surface said alone is an answer
 * to something else.
 */
const VIEW_LEAD = '(?:(?:montre(?:\\s+moi)?|affiche|passe\\s+(?:en|a|à)|va\\s+(?:en|a|à)|reviens?\\s+(?:en|a|à)|retour\\s+(?:en|a|à)|show(?:\\s+me)?|switch\\s+to|go\\s+to|back\\s+to|change\\s+to)\\s+)?(?:(?:la|les|the)\\s+)?';

const CHART_VIEWS: ReadonlyArray<{ view: string; words: RegExp }> = [
  // The mouth: the natural arches with the gums and the palate, the chart's own view.
  { view: 'overview', words: /^(?:vue\s+d\s+ensemble|vue\s+g[ée]n[ée]rale|vue\s+normale|vue\s+vestibulaire|vue\s+de\s+face|vue\s+(?:de\s+la\s+)?bouche|vue\s+compl[èe]te|overview|full\s+chart|full\s+mouth\s+view|mouth\s+view|buccal\s+view|front\s+view)$/iu },
  // The arches unrolled like a panoramic radiograph: the old overview.
  { view: 'panoramic', words: /^(?:vue\s+panoramique|panoramique|vue\s+d[ée]roul[ée]e|panoramic(?:\s+view)?|unrolled(?:\s+view)?)$/iu },
  { view: 'occlusal', words: /^(?:vue\s+occlusale|vue\s+de\s+dessus|faces\s+occlusales|occlusal\s+(?:view|surfaces?)|biting\s+surfaces?|top\s+view)$/iu },
  { view: 'lingual', words: /^(?:vue\s+linguale|vue\s+palatine|faces\s+linguales|faces\s+palatines|lingual\s+(?:view|surfaces?)|palatal\s+(?:view|surfaces?)|inside\s+view)$/iu },
  { view: 'arch', words: /^(?:vue\s+(?:en\s+)?arcades?|vue\s+des\s+arcades|arcades|vue\s+en\s+bouche|arch(?:es)?(?:\s+view)?|natural\s+view)$/iu },
];

const setChartView: GrammarRule = {
  id: 'grammar.chart.setView',
  match: (raw, text) => {
    const words = text.replace(new RegExp(`^${VIEW_LEAD}`, 'iu'), '');
    const found = CHART_VIEWS.find(({ words: pattern }) => pattern.test(words));
    return found ? intent('chart.setView', { view: found.view }, CONFIDENCE_EXACT, raw) : null;
  },
};

const GUM_WORD = '(?:gencives?|gums?|gingiva|palais|palate)';
const GUM_OBJECT = `(?:(?:la|les|le|l|the)\\s+)?${GUM_WORD}(?:\\s+(?:et|and)\\s+(?:(?:la|les|le|l|the)\\s+)?${GUM_WORD})?`;
const SHOW_GUMS = new RegExp(`^(?:(?:(?:montre|affiche|ajoute|rajoute|remets?|mets|show|display|add)(?:\\s+moi)?|(?:vue\\s+)?(?:avec|with))\\s+)${GUM_OBJECT}$`, 'iu');
const HIDE_GUMS = new RegExp(`^(?:(?:(?:cache|masque|enl[èe]ve|retire|supprime|efface|hide|remove|take\\s+off|turn\\s+off)(?:\\s+moi)?|(?:vue\\s+)?(?:sans|without))\\s+)${GUM_OBJECT}$`, 'iu');

/**
 * "Cache les gencives", "avec le palais", "hide the gums": the mouth view with or without its gums and
 * palate. The whole sentence has to be the request, like the views, so a finding about the gum
 * ("gencive enflammée") is never read as one.
 */
const toggleGums: GrammarRule = {
  id: 'grammar.chart.gums',
  match: (raw, text) => {
    if (SHOW_GUMS.test(text)) return intent('chart.gums', { show: true }, CONFIDENCE_EXACT, raw);
    if (HIDE_GUMS.test(text)) return intent('chart.gums', { show: false }, CONFIDENCE_EXACT, raw);
    return null;
  },
};

const ZOOM_OUT = /^(?:d[ée]zoome[rz]?|d[ée]zoom|zoom\s+arri[èe]re|zoom\s+out|(?:(?:reviens?\s+(?:a|à)|retour\s+(?:a|à)|montre|back\s+to|show)\s+)?(?:toute\s+la\s+bouche|(?:the\s+)?whole\s+mouth|(?:the\s+)?full\s+mouth))$/iu;
const ZOOM_IN = /^(?:zoome[rz]?|zoom|gros\s+plan|agrandi[st]?|rapproche|close\s*up|magnify|enlarge)(?:\s|$)/iu;

const zoomChart: GrammarRule = {
  id: 'grammar.chart.zoom',
  match: (raw, text, context) => {
    if (ZOOM_OUT.test(text)) return intent('chart.zoomTooth', {}, CONFIDENCE_EXACT, raw);
    if (!ZOOM_IN.test(text)) return null;
    const tooth = resolveTooth(raw, context.dentition);
    if (tooth.kind === 'ambiguous') return ask(tooth.question, raw, toothOptions(tooth));
    const fdi = tooth.kind === 'resolved' ? tooth.fdi : context.selectedFdi;
    if (!fdi) {
      return ask('Which tooth is that for?', raw, [], { intent: 'chart.zoomTooth', entities: {}, awaiting: 'fdi' });
    }
    return intent('chart.zoomTooth', { fdi }, CONFIDENCE_STRONG, raw);
  },
};

const readBalance: GrammarRule = {
  id: 'grammar.query.balance',
  match: (raw, text, context) => {
    if (!context.patientId) return null;
    if (!new RegExp(`\\b(?:balance|outstanding|owed?|solde|reste\\s+[àa]\\s+payer|impay[ée])${WORD_END}`, 'iu').test(text)) return null;
    return intent('patients.readBalance', {}, CONFIDENCE_STRONG, raw);
  },
};

const readNextAppointment: GrammarRule = {
  id: 'grammar.query.nextAppointment',
  match: (raw, text, context) => {
    if (!context.patientId) return null;
    if (!/\bnext\s+appointment\b|\bprochain\s+rendez[- ]?vous\b|\bprochain\s+rdv\b/iu.test(text)) return null;
    // Asked, or asked to be read — never "notre prochain rendez-vous, ça sera
    // pour demain", which is the doctor telling the patient.
    const asked = /^(?:quand\s+est|c\s+est\s+quand|quel\s+est|quelle\s+est\s+la\s+date|lis|lire|relis|dis\s+moi|when\s+is|what\s+is|what\s+s|read|tell\s+me)\b/iu.test(text)
      || /^(?:(?:le|son|the|his|her)\s+)?(?:prochain\s+(?:rendez[\s-]?vous|rdv)|next\s+appointment)\s*\?\s*$/iu.test(raw.trim());
    if (!asked) return null;
    return intent('patients.readNextAppointment', {}, CONFIDENCE_STRONG, raw);
  },
};

const readToothFindings: GrammarRule = {
  id: 'grammar.query.toothFindings',
  match: (raw, text, context) => {
    if (!/^(?:what(?:'s|\s+s|\s+is|\s+are)|read|tell\s+me|lis|lire|qu\s*y\s+a\s+t\s+il|qu\s+est\s+ce\s+qu\s*il\s+y\s+a)\b/iu.test(text)) return null;
    if (!/\b(?:tooth|dent|molar|incisor|canine|premolar|molaire|incisive|pr[ée]molaire)\b/iu.test(text)) return null;
    const tooth = resolveTooth(raw, context.dentition);
    const fdi = tooth.kind === 'resolved' ? tooth.fdi : context.selectedFdi;
    if (!fdi) return null;
    return intent('chart.readTooth', { fdi }, CONFIDENCE_STRONG, raw);
  },
};

function toothOptions(resolution: ToothResolution): Array<{ value: string; label: string }> {
  if (resolution.kind !== 'ambiguous') return [];
  return resolution.candidates.slice(0, 6).map(fdi => ({ value: fdi, label: `${fdi} — ${describeFdi(fdi)}` }));
}

/**
 * The primary examination rule: a tooth reference plus one or more findings.
 * Last among the write rules, so anything with a more specific shape has
 * already claimed it.
 */
const toothFindings: GrammarRule = {
  id: 'grammar.chart.toothFindings',
  match: (raw, text, context) => {
    const findings = extractFindings(raw);
    if (findings.length === 0) return null;

    const mentions = findToothMentions(raw);

    // A number said as a tooth that does not exist ("dent 58") must not fall
    // through to whichever tooth happens to be selected.
    if (mentions.some(mention => !mention.valid)) {
      return ask(NO_SUCH_TOOTH_QUESTION, raw, [], pendingForTooth(findings, affirmedFindings(findings)));
    }

    // More than one tooth named: split the utterance or ask, never pick the first.
    if (new Set(mentions.map(mention => mention.fdi)).size > 1) {
      return severalTeeth(raw, extractEveryFinding(raw), mentions, context);
    }
    // No numbers, but several teeth described in words.
    if (mentions.length === 0) {
      const described = describedTeeth(raw, context);
      if (described) return described;
    }

    const unplaced = mentions.length === 0 ? unplacedToothQuestion(raw, context.dentition) : null;
    if (unplaced) return ask(unplaced, raw, [], pendingForTooth(findings, affirmedFindings(findings)));

    const tooth = resolveTooth(raw, context.dentition);
    const usesAnaphora = ANAPHORA.test(raw);
    const affirmed = affirmedFindings(findings);

    let fdi: string | null = null;
    if (tooth.kind === 'resolved') {
      fdi = tooth.fdi;
    } else if (tooth.kind === 'ambiguous') {
      // The doctor clearly meant a tooth but did not name one uniquely.
      // Offer the candidates rather than picking (audit XII.4 §5).
      return ask(tooth.question, raw, toothOptions(tooth), pendingForTooth(findings, affirmed));
    } else if (usesAnaphora || context.selectedFdi) {
      // "that tooth", or simply continuing on the tooth already selected.
      fdi = context.selectedFdi;
    }

    if (!fdi) {
      return ask(WHICH_TOOTH_QUESTION, raw, [], pendingForTooth(findings, affirmed));
    }

    // Whatever the doctor said beyond the recognised findings is kept as the
    // tooth's free-text note, so nuance the closed vocabulary cannot express
    // ("patient anxious about this one") is not silently dropped.
    const confidence = tooth.kind === 'resolved'
      ? Math.min(tooth.confidence, CONFIDENCE_STRONG)
      : CONFIDENCE_MODERATE;

    return { kind: 'intent', intent: recordOnTooth(raw, findings, fdi, confidence, true) };
  },
};

/**
 * What to finish once the doctor says which tooth. Findings that were
 * affirmed carry on as findings; if everything was negated, what waits is the
 * note that says so.
 */
function pendingForTooth(
  findings: ExtractedFinding[],
  affirmed: ExtractedFinding[],
): { intent: string; entities: Record<string, unknown>; awaiting: string } {
  if (affirmed.length === 0) {
    return {
      intent: 'clinical.addNote',
      entities: { category: 'OBSERVATION', content: negatedClauses(findings).join('; ') },
      awaiting: 'fdi',
    };
  }
  const denied = negatedClauses(findings).join('; ');
  return {
    intent: 'chart.addToothFindings',
    entities: { findings: toEntities(affirmed), ...(denied ? { note: denied } : {}) },
    awaiting: 'fdi',
  };
}

/**
 * Ordered. Session control and corrections first (they are short and
 * unmistakable), then structured clinical records, then reads, then the
 * general tooth rule.
 */
export const GRAMMAR_RULES: GrammarRule[] = [
  startExamination,
  endExamination,
  // Whole-sentence views, camera, reading aloud, help: before every free-text
  // rule, so "affiche les allergies du patient" is a view and never an allergy.
  ...UI_RULES,
  // A plan line, the next appointment, a patient detail (wake word only).
  ...INTAKE_RULES,
  createTask,
  showFindings,
  // Before the corrections: "enlève les gencives" is the view, not a finding to take back.
  toggleGums,
  undoLast,
  moveToAnotherTooth,
  reclassifyFinding,
  correctLast,
  removeFinding,
  noAllergy,
  addAllergy,
  addMedicalHistory,
  addDentalHistory,
  addMedication,
  medicalStatement,
  patientNarrative,
  addNote,
  scheduleFollowUp,
  setChartView,
  zoomChart,
  selectTooth,
  readToothFindings,
  readBalance,
  readNextAppointment,
  toothFindings,
];

/**
 * Runs the grammar. Returns `unrecognized` — not a guess — when no rule
 * claims the utterance; the orchestrator then decides whether to consult the
 * natural-language fallback or simply ask.
 */
export function resolveWithGrammar(
  transcript: string,
  context: VoiceContextSnapshot,
): VoiceResolution {
  const raw = transcript.trim();
  if (!raw) return { kind: 'unrecognized', transcript };
  const normalized = normalizeUtterance(raw);

  for (const rule of GRAMMAR_RULES) {
    const result = rule.match(raw, normalized, context);
    if (result) return result;
  }
  return { kind: 'unrecognized', transcript: raw };
}
