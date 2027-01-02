import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATEGORY_KINDS, PAYMENT_METHODS, PLAN_FREQUENCIES, RECURRENCES } from './services/finance-api.service';
import { CONTROL_TYPES, ITEM_KINDS, ITEM_STATES } from './services/sterilization-api.service';
import { INCOME_GROUPS } from './services/analytics-api.service';
import { BOOKING_STATUSES } from './services/intake-api.service';
import { MESSAGE_CHANNELS, MESSAGE_PURPOSES, MESSAGE_STATUSES } from './services/messaging-api.service';
import { ASSIGNEE_ROLES, LAB_ITEM_TYPES, LAB_STATUSES, TASK_PRIORITIES } from './services/operations-api.service';
import { RECALL_KINDS } from '../features/patients/patient-directory-api.service';
import { APPOINTMENT_STATUSES } from './services/agenda-config.service';
import { INSURANCE_FORM_STATUSES, MISSING_FIELDS } from './services/insurance-forms-api.service';
import { PRESCRIPTION_CATEGORIES } from './services/prescriptions-api.service';
import { PHOTO_STAGES } from './services/clinical-photo-api.service';
import { VIEW_GROUPS } from '../features/patients/patient-photos/patient-photos.component';
import { DENTITION_VIEWS } from './services/dental-3d-view.service';
import { ADULT_TEETH, CHILD_TEETH } from './models/patient.model';
import { FINDING_KIND_ORDER, FINDING_OPTIONS } from './clinical/finding-options';
import { FINDING_GROUPS } from './clinical/finding-referential';
import { allFindingCodes } from './voice/clinical-lexicon';
import { SURFACE_ORDER } from './clinical/tooth-surfaces';
import { INPUT_LANGUAGES } from './voice/language-filter';
import { PERIO_REGIONS } from './models/clinical-record.model';
import { REFUSAL_KEYS } from './clinical/perio/perio-input';
import { FURCATION_SITES, PERIO_MODES, PROBING_SITES, TOOTH_STATUSES } from './clinical/perio/perio.model';
import { modeKey } from '../features/patients/perio-chart/perio-palette';
import { TREND_KEYS, TREND_METRICS } from '../features/patients/perio-chart/perio-progression';
import { STAGE_VIEWS } from './consultation/consultation-focus.service';
import { GOOGLE_LINK_PROBLEMS, GOOGLE_SYNC_ERRORS } from './services/google-calendar.service';
import { FEEDBACK_LEVELS } from './voice/voice-preferences.service';
import { DOCUMENT_KINDS } from './assistant/document-viewer.service';
import { PATIENT_FIELDS } from './consultation/consultation-draft';
import { AUTONOMY_LEVELS } from '../features/settings/pages/assistant-settings.component';
import { NAMED_KEYS } from '../shared/pipes/hotkey-label.pipe';
import type { HandsFreeProblem, HandsFreeState } from './hands-free/hands-free.service';
import { HOTKEY_ACTIONS, type HotkeyProblem } from './hands-free/hotkeys';
import type { LocalSpeech } from './hands-free/name-spotter';
import { ERROR_CODES } from '../layout/assistant-panel/assistant-panel.component';
import { HELP_GROUPS } from '../shared/components/consultation/cockpit/cockpit-help.component';

/**
 * Templates build some keys at run time (`'REC.KINDS.' + kind`), which the static scan in
 * `i18n.spec.ts` cannot see. Each family is listed here with the values it is built from, so a new
 * value on the server or in an enum without a translation fails the build instead of showing a
 * raw key to a patient's receptionist.
 */
const fr = JSON.parse(readFileSync(join(process.cwd(), 'public', 'i18n', 'fr.json'), 'utf-8')) as Record<string, unknown>;
const has = (key: string): boolean => {
  let node: unknown = fr;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null || !(part in node)) {
      return false;
    }
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string';
};

const IMPORT_KINDS = ['PATIENTS', 'APPOINTMENTS', 'TREATMENTS', 'STOCK', 'SUPPLIERS'];
const counts = (keys: readonly string[]): string[] => keys.flatMap(k => [`${k}_ONE`, `${k}_MANY`]);

const FAMILIES: Record<string, readonly string[]> = {
  'IMPORT.KINDS': IMPORT_KINDS.flatMap(k => [`${k}.NAME`, `${k}.LIST`]),
  'IMPORT.GO': counts(IMPORT_KINDS),
  'IMPORT.ADDED': counts(IMPORT_KINDS),
  'IMPORT': counts(['UPDATED']),
  'IMPORT.CHECK': [...counts(['ADD_PATIENTS', 'LEFT_OUT', 'REMOVED']), 'NONE_READY', 'NONE_EXISTS', 'NONE_PROBLEM', 'NONE_REMOVED'],
  'IMPORT.DONE': [...counts(['EXISTING', 'LEFT_OUT']), ...IMPORT_KINDS.map(k => `SEE_${k}`)],
  'IMPORT.UNDO': counts(['REMOVED', 'KEPT']),
  'IMPORT.WHERE': ['SOFTWARE', 'EXCEL', 'PHONE', 'CALENDAR', 'PAPER'].flatMap(w => [`${w}_Q`, `${w}_A`]),
  'IMPORT.VISIT': ['SCHEDULED', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'],
  'IMPORT.SEX': ['M', 'F'],
  'IMPORT.SUPPLIER': ['SUPPLIER', 'LAB'],
  'SET.USERS.ROLES': ['ADMIN', 'DOCTOR', 'ASSISTANT'],
  'STOCK.MOVEMENT_TYPES': ['IN', 'OUT', 'ADJUSTMENT', 'RETURN', 'WRITE_OFF'],
  'STOCK.CATEGORIES': ['ANESTHESIA', 'CONSUMABLES', 'ORTHODONTIC_PARTS', 'HYGIENE', 'INSTRUMENTS', 'MEDICATION'],
  'PATIENTS.DOSSIER.VISITS.KIND': ['all', 'appointment', 'consultation', 'note', 'work'],
  'ALERTS.KIND': ['ALLERGY', 'CONDITION', 'MEDICATION'],
  'PATIENTS.DOSSIER.TAB': ['SUMMARY', 'CHART', 'VISITS', 'IMAGING', 'BILLING', 'DOCUMENTS'],
  'PATIENTS.DOSSIER.UI.NOTE_CAT': ['GENERAL', 'CHIEF_COMPLAINT', 'OBSERVATION', 'DENTAL_HISTORY', 'MEDICAL_HISTORY', 'DIAGNOSIS', 'FOLLOW_UP', 'TREATMENT_PLAN'],
  'DENTAL_3D.VIEW_NAME': DENTITION_VIEWS,
  'DENTAL_3D.VIEW_HINT': DENTITION_VIEWS,
  'DENTAL_3D.GROUP': ['CONDITION', 'PLANNED', 'EXISTING', 'ABSENT', 'SUSPECTED'],
  'DENTAL_3D.LEGEND': ['EXISTING', 'CONDITION', 'PLANNED', 'ABSENT', 'LESION', 'RING_COMPLETED', 'RING_ACTIVE', 'RING_PLANNED', 'INFLAMED', 'PERIO', 'RECESSION', 'CALCULUS', 'PLAQUE', 'SUSPECTED'],
  'TOOTH_NAME': [...ADULT_TEETH, ...CHILD_TEETH],
  'TREATMENT_CHART.GROUP': ['DONE', 'CONDITION', 'PLANNED', 'WATCH', 'ABSENT'],
  'INSURANCE.STATUS': INSURANCE_FORM_STATUSES,
  'INSURANCE.EMPTY': INSURANCE_FORM_STATUSES,
  'INSURANCE.PURPOSE': ['EXECUTION', 'PRIOR_AGREEMENT'],
  'INSURANCE.MISSING': MISSING_FIELDS,
  'RX.CAT': PRESCRIPTION_CATEGORIES,
  'TASK.OPEN_DOC': ['INSURANCE_FORM', 'PRESCRIPTION'],
  'TREATMENT_LOG.OUTCOME': ['IN_PLACE', 'TREATED', 'COMPLETED', 'REQUIRED', 'PLANNED', 'IN_PROGRESS', 'SUSPECTED'],
  'VOICE.LANG': INPUT_LANGUAGES,
  'VOICE.MIC': ['ENABLE_FIRST', 'OPEN_FAILED', 'LISTEN_FAILED', 'NO_RECOGNISER', 'IN_OTHER_TAB', 'PAUSED_SILENCE', 'NOT_SECURE', 'NO_CAPTURE', 'LOST', 'NONE', 'BUSY', 'SETTINGS', 'NETWORK', 'LANGUAGE', 'BLOCKED', 'FAILED', 'TOO_LATE'],
  'FIN.INV.STATES': ['paid', 'pending', 'overdue', 'draft', 'cancelled'],
  'COCKPIT.VIEW': STAGE_VIEWS.map(v => v.toUpperCase()),
  'COCKPIT.LEVEL': FEEDBACK_LEVELS.map(l => l.toUpperCase()),
  'COCKPIT.LEVEL_HINT': FEEDBACK_LEVELS.map(l => l.toUpperCase()),
  'COCKPIT.VERDICT': ['ACTED', 'PROPOSED', 'HEARD', 'UNSURE', 'QUESTION', 'CONTROL', 'OTHER_LANGUAGE'],
  'COCKPIT.LINE': ['DICTATED', 'PROPOSED', 'VALIDATED', 'TO_CONFIRM', 'SET'],
  'COCKPIT.STATUS': ['PROPOSED', 'TO_CONFIRM', 'REMOVED', 'NOT_UNDERSTOOD'],
  'COCKPIT.FIELD': PATIENT_FIELDS.map(f => f.toUpperCase()),
  'COCKPIT.HELP_GROUP': HELP_GROUPS,
  'COCKPIT.HELP_SAY': HELP_GROUPS,
  'GUMS.REGION': PERIO_REGIONS,
  'PERIO.LABEL': PERIO_MODES.map(modeKey),
  'PERIO.SITE': [...PROBING_SITES, ...FURCATION_SITES].map(s => s.toUpperCase()),
  'PERIO.STATUS': TOOTH_STATUSES.map(s => s.toUpperCase()),
  'PERIO.VALIDATION': REFUSAL_KEYS,
  'PERIO.RANGE': ['pocketDepth', 'recession', 'mobility', 'furcation'].map(m => modeKey(m as never)),
  'PERIO.HINT': ['pocketDepth', 'recession', 'mobility', 'furcation'].map(m => modeKey(m as never)),
  'PERIO.PROGRESSION': [...TREND_KEYS.flatMap(k => [`${k}_TITLE`, `${k}_DESC`]), ...TREND_METRICS.map(m => `METRIC_${m}`)],
  'PERIO.TOUR': ['PICK', 'TYPE', 'TEETH', 'SAVE'].flatMap(step => [`${step}_TITLE`, `${step}_TEXT`]),
  'GUMS.CONDITION': ['HEALTHY', 'GINGIVITIS', 'PERIODONTITIS'],
  // Every state the lexicon can record, whether or not the panel lists it: a voice finding is shown by its name too.
  'FINDING': [...new Set([...FINDING_OPTIONS.map(o => o.code), ...allFindingCodes()])].map(code => code.toUpperCase()),
  'TOOTH_DETAIL.GROUP': FINDING_GROUPS.map(g => g.toUpperCase()),
  'SURFACE': SURFACE_ORDER.map(s => s.toUpperCase()),
  'TOOTH_DETAIL.KIND': FINDING_KIND_ORDER,
  'REC.KINDS': RECALL_KINDS,
  'REC.KIND_HINTS': RECALL_KINDS,
  'REC.SORTS': ['last', 'remaining', 'name'],
  'PAT.DUP.REASONS': ['CIN', 'PHONE', 'NAME'],
  'ACC.FORM': ['AUTO', 'CHOOSE', 'ADVANCE'],
  'ACC.PLAN.FREQUENCIES': PLAN_FREQUENCIES,
  'BILLING.METHODS': PAYMENT_METHODS,
  'FIN.EXP.RECURRENCES': RECURRENCES,
  'FIN.EXP.KINDS': CATEGORY_KINDS,
  'FIN.TAX.KINDS': ['FEE_NOTE', 'CARE_FORM'],
  'FIN.TAX.LANGS': ['fr', 'en', 'ar'],
  'FIN.DEBT.SORTS': ['balance', 'name', 'lastPayment'],
  'INT.BOOK.STATUSES': BOOKING_STATUSES,
  'INT.BOOK.TOLD_BY': ['WHATSAPP', 'EMAIL'],
  'SET.AGENDA.GROUPS': ['ANY', 'ORTHODONTICS', 'GENERAL'],
  // The status pill translates STATUS.<status> for whatever an appointment is in.
  'STATUS': APPOINTMENT_STATUSES,
  'SCHEDULE.REPLY': ['CONFIRMED_ON_TIME', 'CONFIRMED_LATE', 'CANNOT_COME'],
  'STER.STATES': ITEM_STATES,
  'STER.KINDS': ITEM_KINDS,
  'STER.RESULTS': ['PENDING', 'PASSED', 'FAILED'],
  'STER.CONTROL_TYPES': CONTROL_TYPES,
  'STER.ACTION_NAMES': ['REGISTERED', 'USED', 'DIRTY', 'PROCESSED', 'RELEASED', 'RECALLED', 'LUBRICATED', 'RETIRED'],
  'STER.ACTIONS': ['USE', 'CLEAN', 'LUBRICATE', 'ADD_TO_CYCLE'],
  'STER.ENDO.WEARS': ['OK', 'NEAR', 'LIMIT'],
  'RETRO.LINE.KINDS': ['ITEM', 'LAB', 'FIXED', 'ADJUSTMENT'],
  'RETRO.RULES.BASES': ['COLLECTED', 'PRODUCED'],
  'RETRO.RULES.BASIS_HINT': ['COLLECTED', 'PRODUCED'],
  'RETRO.ST.STATUSES': ['UNPAID', 'PARTIAL', 'PAID', 'VOID'],
  'ANA.PROC.STATUSES': ['FINALIZED', 'DRAFT', 'CANCELLED', 'REFUNDED'],
  'ANA.TAX.PROBLEM': ['EMPTY', 'ORDER', 'RATE'],
  'ANA.INC.GROUPS': INCOME_GROUPS,
  'ANA.TIME.ISSUES': ['missingEnd', 'missingStart', 'tooShort', 'tooLong', 'invalidOrder', 'completedWithoutTimes'],
  'PUB.SURVEY.LEVELS': ['1', '2', '3', '4', '5'],
  'COM.CHANNELS': MESSAGE_CHANNELS,
  'COM.STATUSES': MESSAGE_STATUSES,
  'COM.PURPOSES': MESSAGE_PURPOSES,
  'COM.TPL.LANGS': ['fr', 'en', 'ar'],
  'COM.SET.STATE': ['off', 'good', 'bad', 'wait'],
  'LAB.STATUSES': LAB_STATUSES,
  'LAB.MOVE': LAB_STATUSES,
  'LAB.ITEMS': LAB_ITEM_TYPES,
  'LAB.WARNINGS': ['OVERDUE', 'FITTING_BEFORE_DUE', 'NOT_RECEIVED_BEFORE_FITTING'],
  'TASK.GROUPS': ['overdue', 'today', 'upcoming', 'doneToday'],
  'TASK.STATUSES': ['OPEN', 'DONE', 'CANCELLED'],
  'TASK.PRIORITIES': TASK_PRIORITIES,
  'TASK.ROLES': ASSIGNEE_ROLES,
  'PATIENTS.PHOTOS.VIEWS': VIEW_GROUPS.flatMap(g => g.slots.map(s => s.view)),
  'PATIENTS.PHOTOS.GROUPS': VIEW_GROUPS.map(g => g.key),
  'PATIENTS.PHOTOS.STAGES': PHOTO_STAGES,
  // The assistant's tools (backend ToolCatalogue), and the fields and choices its changes are shown with.
  'ASSISTANT.TOOL': ['ABSENCES_LIST', 'ABSENCE_CREATE', 'ACTIVITY_CHAIRS', 'ACTIVITY_CLINICAL_KPIS', 'ACTIVITY_DOCTOR_TIME', 'ACTIVITY_PROCEDURES', 'APPOINTMENTS_CREATE', 'APPOINTMENTS_LIST', 'APPOINTMENTS_UPDATE', 'APPOINTMENT_REMIND', 'APPOINTMENT_TYPES_LIST', 'BOOKING_REQUESTS_CONFIRM', 'BOOKING_REQUESTS_DECLINE', 'BOOKING_REQUESTS_LIST', 'CALENDAR_EVENTS_LIST', 'CALENDAR_EVENT_CREATE', 'CASH_CLOSING', 'CHAIRS_LIST', 'CHEQUES_CASH', 'CHEQUES_DEPOSIT', 'CHEQUES_LIST', 'CONSULTATIONS_LIST', 'CONSULTATION_START', 'CREDIT_APPLY', 'DEBTS_LIST', 'DOCUMENT_SHOW', 'EXPENSES_CREATE', 'EXPENSES_LIST', 'EXPENSES_PAY', 'EXPENSE_CATEGORIES', 'EXPENSE_RECEIPT_ATTACH', 'FILES_READ', 'FINANCE_COLLECTIONS', 'FINANCE_DASHBOARD', 'FRONT_DESK_BACK_TO_WAITING', 'FRONT_DESK_BOARD', 'FRONT_DESK_CHECK_IN', 'FRONT_DESK_FINISH', 'FRONT_DESK_SEAT', 'FRONT_DESK_WALK_IN', 'GOALS', 'HELP_NOTES', 'INCOME_STATEMENT', 'INSTALMENTS_DUE', 'INSTALMENTS_PAY', 'INSURANCE_FORMS_CREATE', 'INSURANCE_FORMS_HANDED_OVER', 'INSURANCE_FORMS_LIST', 'INSURANCE_FORMS_PRINTED', 'INSURANCE_FORMS_SEND', 'INSURERS_LIST', 'INVOICES_CREATE', 'INVOICES_GET', 'INVOICES_ISSUE', 'INVOICES_LIST', 'INVOICE_REMIND', 'INVOICE_SEND_WHATSAPP', 'LABS_LIST', 'LAB_ORDERS_CREATE', 'LAB_ORDERS_LIST', 'LAB_ORDERS_STATUS', 'MESSAGES_INBOX', 'MESSAGES_INBOX_HANDLED', 'MESSAGES_SENT', 'NGAP_SEARCH', 'OPENING_HOURS', 'OPEN_PAGE', 'PATIENTS_COUNTS', 'PATIENTS_CREATE', 'PATIENTS_GET', 'PATIENTS_SEARCH', 'PATIENTS_SOUNDING_LIKE', 'PATIENTS_UPDATE', 'PATIENT_ACCOUNT', 'PATIENT_ALLERGY_ADD', 'PATIENT_CLINICAL_RECORD', 'PATIENT_CONSENT', 'PATIENT_CONSENT_SET', 'PATIENT_DENTAL_CHART', 'PATIENT_DOCUMENTS', 'PATIENT_DOCUMENT_ATTACH', 'PATIENT_HISTORY_ADD', 'PATIENT_MESSAGE_SEND', 'PATIENT_NOTE_ADD', 'PATIENT_PAYMENT_PLANS', 'PATIENT_PRESCRIPTIONS', 'PATIENT_TREATMENTS', 'PRACTICE_PROFILE', 'PRACTITIONERS_LIST', 'QUOTES_ACCEPT', 'QUOTES_CREATE', 'QUOTES_HAND_OVER', 'QUOTES_INVOICE', 'QUOTES_LIST', 'QUOTES_REFUSE', 'QUOTES_UPDATE', 'QUOTE_SEND_WHATSAPP', 'RECALLS_LIST', 'RECALL_REMINDERS_SEND', 'RECEIPTS_RECORD', 'REGISTRATIONS_APPROVE', 'REGISTRATIONS_LIST', 'REGISTRATIONS_REJECT', 'SCREEN_ACT', 'STAFF_MESSAGE_REPLY', 'STAFF_MESSAGE_SEND', 'STAFF_PEOPLE', 'STAFF_THREADS', 'STAFF_THREAD_GET', 'STERILIZATION_DASHBOARD', 'STOCK_ADJUST', 'STOCK_EXPIRING', 'STOCK_ITEMS', 'STOCK_LOW', 'SUPPLIERS_LIST', 'TASKS_ALL', 'TASKS_CREATE', 'TASKS_DONE', 'TASKS_MINE', 'TASKS_REOPEN', 'TREATMENTS_CATALOGUE', 'WAITING_LIST', 'WAITING_LIST_ADD', 'WHATSAPP_STATUS'],
  'ASSISTANT.FIELD': ['ACT_CODE', 'ADDRESS', 'AGREEMENT_NUMBER', 'ALLOCATIONS', 'AMOUNT', 'APPOINTMENT_ID', 'APPOINTMENT_TYPE_ID', 'ASSIGNEE_ID', 'ASSIGNEE_ROLE', 'AUTO_ALLOCATE', 'BANK', 'BODY', 'CARE_DATE', 'CATEGORY', 'CATEGORY_ID', 'CHAIR_ID', 'CHANNEL', 'CHEQUE', 'CIN', 'CODE', 'CONTENT', 'COST', 'COTATION', 'CREATE_TREATMENTS', 'CURRENCY', 'DATE', 'DATE_OF_BIRTH', 'DATE_TIME', 'DESCRIPTION', 'DETAIL', 'DISCOUNT_PCT', 'DRAWER_NAME', 'DUE_DATE', 'DUE_DATES', 'DURATION_MINUTES', 'EMAIL', 'ENDS_AT', 'EXPENSE_DATE', 'FDI', 'FILE_ID', 'FIRST_DUE_DATE', 'FIRST_NAME', 'FREQUENCY', 'GENDER', 'GLOBAL_DISCOUNT_PCT', 'GUARDIAN_NAME', 'GUARDIAN_PHONE', 'ID', 'IGNORE_BLOCKS', 'INSTALMENT_COUNT', 'INSTALMENT_ID', 'INSURANCE_AFFILIATION_NUMBER', 'INSURANCE_NUMBER', 'INSURANCE_PROVIDER', 'INSURED_CIN', 'INSURED_NAME', 'INSURED_RELATION', 'INSURER_ID', 'INVOICE', 'INVOICE_ID', 'ITEM_TYPE', 'LABEL', 'LAB_ID', 'LANG', 'LAST_NAME', 'LINES', 'LINE_IDS', 'MERGE_INTO_PATIENT_ID', 'MESSAGE', 'METHOD', 'MODE', 'NOTES', 'NUMBER', 'OCCUPATION', 'OPTED_IN', 'PAID_DATE', 'PATIENT_CODE', 'PATIENT_ID', 'PATIENT_IDS', 'PATIENT_TREATMENT_ID', 'PAYEE', 'PAYMENT', 'PHONE', 'PHONES', 'PRACTITIONER_ID', 'PREFERRED_FROM', 'PREFERRED_LANGUAGE', 'PREFERRED_TO', 'PREFERRED_WEEKDAYS', 'PRIMARY_PRACTITIONER_ID', 'PRIORITY', 'PURPOSE', 'QUANTITY', 'QUOTE_LINE_IDS', 'REACTION', 'REASON', 'RECEIPT_DATE', 'RECIPIENT_IDS', 'RECURRENCE', 'REFERENCE', 'REFERRAL_SOURCE', 'SEND', 'SENT_DATE', 'SEVERITY', 'STARTS_AT', 'STATUS', 'SUBJECT', 'SUBSTANCE', 'TEETH', 'TEXT', 'TITLE', 'TREATMENT_ID', 'TREATMENT_PLAN_ID', 'UNIT_PRICE', 'URGENCY', 'URGENT', 'VALID_UNTIL', 'WAITING_ROOM_ID'],
  'ASSISTANT.VALUE': ['ADMIN', 'ALIGNER', 'ARRIVED', 'ASSISTANT', 'BANK_TRANSFER', 'BIWEEKLY', 'BRIDGE', 'CANCELLED', 'CARD', 'CASH', 'CHEQUE', 'CHIEF_COMPLAINT', 'COMPLETED', 'CONDITION', 'CONFERENCE', 'CONFIRMED', 'CROWN', 'DENTAL_HISTORY', 'DENTURE', 'DIAGNOSIS', 'DOCTOR', 'EMAIL', 'EXECUTION', 'EXPANDER', 'FAMILY', 'FITTED', 'FOLLOW_UP', 'GENERAL', 'HIGH', 'IMAGE', 'IMMEDIATE', 'INSTALMENTS', 'INSURANCE', 'INTRAORAL_3D', 'IN_CHAIR', 'IN_PROGRESS', 'LATE', 'LEAVE', 'LIFESTYLE', 'LOW', 'MEDICAL_HISTORY', 'MEDICATION', 'MILD', 'MODEL', 'MODERATE', 'MONTHLY', 'NIGHTGUARD', 'NONE', 'NORMAL', 'NO_SHOW', 'OBSERVATION', 'OTHER', 'PRIOR_AGREEMENT', 'QUARTERLY', 'RECEIVED', 'REMAKE', 'RETAINER', 'SCHEDULED', 'SENT', 'SEVERE', 'SICK', 'SURGERY', 'TRAINING', 'TREATMENT_PLAN', 'URGENT', 'WEEKLY', 'WHATSAPP', 'XRAY', 'YEARLY'],
  'DOC_VIEWER.KIND': DOCUMENT_KINDS,
  'ASSISTANT.ERROR': ERROR_CODES,
  'SET.ASSISTANT.LEVEL': AUTONOMY_LEVELS,
  'SET.ASSISTANT.LEVEL_HINT': AUTONOMY_LEVELS,
  'HANDS_FREE.STATE': ['OFF', 'KEYS', 'STANDBY', 'ELSEWHERE', 'WAITING', 'LISTENING', 'THINKING', 'SPEAKING'] satisfies Uppercase<HandsFreeState>[],
  'HANDS_FREE.PROBLEM': ['MIC', 'NO_LOCAL', 'NOT_HEARD', 'TAP', 'CONSULTATION'] satisfies HandsFreeProblem[],
  'HANDS_FREE.KEY': HOTKEY_ACTIONS.map(a => a.toUpperCase()),
  'HANDS_FREE.KEYS': NAMED_KEYS,
  'HANDS_FREE.KEY_ERROR': ['NO_MODIFIER', 'RESERVED', 'TAKEN'] satisfies HotkeyProblem[],
  'HANDS_FREE.NAME_ERROR': ['SHORT', 'ONE_WORD'],
  'HANDS_FREE.LOCAL': ['READY', 'DOWNLOADABLE', 'DOWNLOADING', 'UNAVAILABLE'] satisfies Uppercase<LocalSpeech>[],
  'GCAL.PROBLEM': GOOGLE_LINK_PROBLEMS,
  'GCAL.SYNC_ERROR': GOOGLE_SYNC_ERRORS,
  'PAT.DUP.MERGE.FIELDS': [
    'email', 'phone', 'cin', 'address', 'dateOfBirth', 'gender', 'guardianName', 'guardianPhone', 'insuranceProvider', 'insuranceNumber',
    'occupation', 'referralSource', 'insurerId', 'primaryPractitionerId', 'photoFileId',
  ],
};

describe('translation keys built at run time', () => {
  for (const [prefix, values] of Object.entries(FAMILIES)) {
    it(`${prefix}.* exists for every value`, () => {
      expect(values.filter(v => !has(`${prefix}.${v}`)).map(v => `${prefix}.${v}`)).toEqual([]);
    });
  }
});
