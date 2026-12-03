# OrthoFlow redesign: Phase 0 plan

Branch `new-design` (not pushed; `main` is untouched). Status: **awaiting approval**. No feature code has been written.

**Priority set by the owner on 1 Dec 2026: the ERP must look like the React reference.** Where the reference and the ERP's accessibility rules disagree, the reference wins. Consequence: the acceptance criterion "text contrast meets WCAG AA" will not be met for muted text, ember text and the next-up card, and the contrast tables in section 2 describe the earlier AA-first values, not what will ship.

Sources read:

- `orthoflow-front` at `d3afe06` plus 13 uncommitted files (see Decision 1).
- `orthoflow-backend` at `70c55fe`, 74 controllers, latest migration V87.
- React reference at `C:\Users\ASUSTUF16\Desktop\dental-crm` (7 routes, mock data) and the 8 design screenshots.

## Decisions needed before Phase 1

These are the points where the brief, the reference and the ERP disagree. Each has a recommendation; the plan below assumes the recommendation.

| # | Question | Recommendation |
|---|---|---|
| 1 | **Uncommitted work on `main`.** 13 modified files and one new file (`settings/pages/appearance.component.ts`) were in the working tree. They add a six-palette switcher (`data-palette`, one of them called `nordic-steel`), JetBrains Mono, and change `environment.ts` to port 8082. They now sit uncommitted on `redesign/steel`; I have not committed or changed them. | You commit or stash them first. `environment.ts` says "do not commit that change". |
| 2 | **Palette switcher.** The reference has one palette. | Steel becomes the only palette; `/settings/appearance` stays as light / dark / system and the five alternative `data-palette` blocks go. Still needs your yes, since it removes options. |
| 3 | **Text sizes.** The reference sets most labels at 8.5 to 11.5px; `design-language.spec.ts` fails text under 12px. | **Decided 1 Dec: match the reference.** The spec's floor is lowered to the reference's smallest size (8.5px) deliberately. |
| 4 | **Muted text.** Reference grey (ink at 45 to 50%) measures 2.9 to 3.4:1. | **Decided: match the reference.** Fails WCAG AA; recorded as an accepted exception. |
| 5 | **Ember as text.** 3.74:1 on Surface. | **Decided: match the reference.** Ember #D4561F is used for risk text. Fails AA for small text. |
| 6 | **Next-up card text.** White on the gradient is 1.81 to 3.55:1. | **Decided: match the reference.** White text. Fails AA. |
| 7 | **Green.** The reference has none. | **Decided: match the reference.** Done is muted grey, paid is periwinkle, success toasts use ink. No green anywhere. |
| 8 | **Two risk levels in one hue.** | **Decided: match the reference.** Attention = white with ember outline, critical = ember hatching, butter only for pending money. |
| 9 | **Navigation.** 22 sidebar entries do not fit a pill bar. | Pills for the user's pinned modules (the sidebar already has pinning), everything else in a grouped "More" menu. See section 4. |
| 10 | **Icons.** The reference uses lucide; the ERP has its own `app-icon` set and a spec that forbids anything else. | Keep `app-icon`, set its stroke to 1.5px. No new dependency. |
| 11 | **Widgets with no data.** "No redos", "Conversion", KPI targets, the chair target, "Send payment links" and the "3 suggestions" chip have no source. | Drop or replace as listed in section 5. Three additive backend endpoints cover the rest. |

Facts in the brief that differ from the repos, for the record: the route table has 88 routed components, not about 75; the sidebar has 22 entries, not about 25; the dark theme is switched by `data-theme="dark"` on `<html>` (the `dark` class is also set, and `dark:` variants are forbidden by spec); the backend has 74 controllers.

## 1. Parity inventory

The inventory was extracted by script from every routed component and the feature, layout and shared components it imports: click and submit handlers, `ngModel` and `formControlName` fields, `<th>` columns, `app-modal` and dialog usage, confirm prompts, export and print calls, `can()` and `*appCan` checks, and the HTTP calls behind each injected API service.

Limits: it is machine-extracted, so it can miss an action bound in an unusual way, it counts handlers rather than buttons, and it does not follow calls made through a wrapper service (the Dashboard row shows one API call but also loads today's appointments through `ScheduleService`). Each row is re-read by hand when its folder is reached in Phase 2, and corrected before anything is ticked. Layout shells (`/settings`, `/finance` and similar) show zeros because their content is in the child rows.

Totals: 89 rows (88 routes that render a component, counting the shell once), 82 distinct components, 359 source files, 4,387 translation keys per language.

The route table is below; the per-route checklists are in Appendix A at the end of this file.

Guards: "signed in" means `onboardingGuard` then `authGuard`. Rows that show a `perm(...)` guard run those two first as well. A dash means the page is public.

| # | Route | Component | Guards | Files | Actions | Fields | Columns | Dialogs | Exports | API calls |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `/login` | LoginPageComponent | — | 2 | 1 | 2 | 0 | 0 | 0 | 0 |
| 2 | `/forgot-password` | ForgotPasswordPageComponent | — | 2 | 1 | 1 | 0 | 0 | 0 | 1 |
| 3 | `/reset-password` | ResetPasswordPageComponent | — | 2 | 1 | 2 | 0 | 0 | 0 | 1 |
| 4 | `/landing` | LandingPageComponent | — | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5 | `/onboarding` | OnboardingComponent | onboardingGuard | 1 | 7 | 6 | 0 | 0 | 0 | 1 |
| 6 | `/book` | PublicBookingComponent | — | 3 | 10 | 6 | 0 | 0 | 0 | 6 |
| 7 | `/public/book/:token` | PublicBookingComponent | — | 3 | 10 | 6 | 0 | 0 | 0 | 6 |
| 8 | `/public/register/:token` | PublicRegistrationComponent | — | 3 | 4 | 17 | 0 | 0 | 0 | 2 |
| 9 | `/public/survey/:token` | PublicSurveyComponent | — | 3 | 5 | 3 | 0 | 0 | 0 | 2 |
| 10 | `/public/document/:token` | PublicDocumentComponent | — | 3 | 3 | 0 | 0 | 0 | 0 | 1 |
| 11 | `/chart-window/:id` | PatientChartWindowComponent | signed in | 9 | 47 | 13 | 0 | 3 | 3 | 11 |
| 12 | `/` | MainLayoutComponent | signed in | 7 | 21 | 1 | 0 | 2 | 0 | 6 |
| 13 | `/` | DashboardComponent | signed in | 1 | 1 | 0 | 0 | 0 | 0 | 1 |
| 14 | `/patients` | PatientListComponent | signed in | 1 | 9 | 9 | 4 | 0 | 0 | 4 |
| 15 | `/patients/register` | PatientRegistrationComponent | signed in | 1 | 1 | 18 | 0 | 1 | 0 | 3 |
| 16 | `/patients/duplicates` | PatientDuplicatesComponent | perm('PATIENT_MERGE') | 1 | 5 | 1 | 3 | 1 | 0 | 4 |
| 17 | `/patients/registrations` | RegistrationsComponent | perm('BOOKING_REVIEW') | 1 | 2 | 0 | 0 | 1 | 0 | 3 |
| 18 | `/patients/:id` | PatientDossierComponent | signed in | 56 | 230 | 113 | 30 | 33 | 14 | 58 |
| 19 | `/patients/:id/edit` | PatientRegistrationComponent | signed in | 1 | 1 | 18 | 0 | 1 | 0 | 3 |
| 20 | `/patients/:id/session/:sessionId/review` | SessionReviewComponent | signed in | 1 | 9 | 1 | 0 | 1 | 0 | 3 |
| 21 | `/recalls` | RecallsComponent | perm('AGENDA_VIEW') | 1 | 4 | 5 | 7 | 0 | 1 | 2 |
| 22 | `/front-desk` | FrontDeskComponent | perm('AGENDA_VIEW', 'WAITING_ROOM_MANAGE') | 6 | 43 | 27 | 12 | 8 | 0 | 22 |
| 23 | `/schedule` | ScheduleComponent | signed in | 1 | 11 | 8 | 0 | 2 | 0 | 1 |
| 24 | `/settings` | SettingsLayoutComponent | perm('SETTINGS_MANAGE', 'USERS_MANAGE') | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 25 | `/settings/practice` | PracticeProfileComponent | perm('SETTINGS_MANAGE', 'USERS_MANAGE'), perm('SETTINGS_MANAGE') | 1 | 2 | 19 | 0 | 0 | 0 | 3 |
| 26 | `/settings/appearance` | AppearanceComponent | perm('SETTINGS_MANAGE', 'USERS_MANAGE'), perm('SETTINGS_MANAGE') | 1 | 2 | 0 | 0 | 0 | 0 | 0 |
| 27 | `/settings/hours` | OpeningHoursComponent | perm('SETTINGS_MANAGE', 'USERS_MANAGE'), perm('SETTINGS_MANAGE') | 1 | 2 | 0 | 6 | 0 | 0 | 2 |
| 28 | `/settings/team` | TeamSettingsComponent | perm('SETTINGS_MANAGE', 'USERS_MANAGE'), perm('SETTINGS_MANAGE') | 1 | 6 | 7 | 9 | 1 | 0 | 7 |
| 29 | `/settings/users` | UsersSettingsComponent | perm('SETTINGS_MANAGE', 'USERS_MANAGE'), perm('USERS_MANAGE') | 1 | 10 | 5 | 8 | 3 | 0 | 8 |
| 30 | `/settings/agenda` | AgendaSettingsComponent | perm('SETTINGS_MANAGE', 'USERS_MANAGE'), perm('SETTINGS_MANAGE') | 1 | 8 | 13 | 6 | 2 | 0 | 10 |
| 31 | `/settings/booking` | BookingSettingsComponent | perm('SETTINGS_MANAGE', 'USERS_MANAGE'), perm('SETTINGS_MANAGE') | 1 | 3 | 5 | 0 | 1 | 0 | 4 |
| 32 | `/settings/help-notes` | HelpNotesSettingsComponent | perm('SETTINGS_MANAGE', 'USERS_MANAGE'), perm('SETTINGS_MANAGE') | 1 | 5 | 2 | 0 | 1 | 0 | 3 |
| 33 | `/settings/insurers` | InsurersSettingsComponent | perm('SETTINGS_MANAGE', 'USERS_MANAGE'), perm('SETTINGS_MANAGE') | 1 | 4 | 5 | 0 | 1 | 0 | 4 |
| 34 | `/insurance-forms` | InsuranceFormsComponent | perm('BILLING_READ') | 1 | 3 | 0 | 0 | 1 | 0 | 2 |
| 35 | `/prescription-templates` | PrescriptionTemplatesComponent | perm('CLINICAL_WRITE') | 2 | 12 | 11 | 0 | 3 | 0 | 9 |
| 36 | `/account` | AccountComponent | signed in | 2 | 8 | 3 | 5 | 0 | 0 | 4 |
| 37 | `/lab-orders` | LabOrdersComponent | perm('LAB_ORDERS_MANAGE') | 1 | 11 | 20 | 7 | 2 | 1 | 7 |
| 38 | `/tasks` | TasksComponent | perm('TASKS_MANAGE') | 1 | 8 | 7 | 0 | 2 | 0 | 7 |
| 39 | `/messages` | MessagesComponent | signed in | 1 | 6 | 3 | 0 | 1 | 0 | 5 |
| 40 | `/communication` | CommunicationLayoutComponent | perm('MESSAGING_VIEW') | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 41 | `/communication/logs` | MessageLogsComponent | perm('MESSAGING_VIEW') | 1 | 3 | 2 | 6 | 0 | 0 | 3 |
| 42 | `/communication/inbox` | WhatsappInboxComponent | perm('MESSAGING_VIEW') | 1 | 1 | 3 | 0 | 0 | 0 | 2 |
| 43 | `/communication/templates` | TemplatesComponent | perm('MESSAGING_VIEW') | 1 | 5 | 6 | 5 | 2 | 0 | 4 |
| 44 | `/communication/settings` | MessagingSettingsComponent | perm('MESSAGING_VIEW') | 1 | 2 | 9 | 0 | 0 | 0 | 4 |
| 45 | `/booking` | IntakeLayoutComponent | perm('BOOKING_REVIEW') | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 46 | `/booking/requests` | BookingRequestsComponent | perm('BOOKING_REVIEW') | 1 | 8 | 5 | 0 | 2 | 0 | 4 |
| 47 | `/booking/registrations` | RegistrationsComponent | perm('BOOKING_REVIEW') | 1 | 2 | 0 | 0 | 1 | 0 | 3 |
| 48 | `/surveys` | SurveysComponent | perm('SURVEYS_VIEW') | 1 | 1 | 3 | 0 | 0 | 0 | 2 |
| 49 | `/retrocessions` | RetrocessionsLayoutComponent | perm('RETROCESSION_VIEW') | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 50 | `/retrocessions/simulation` | RetroSimulationComponent | perm('RETROCESSION_VIEW') | 1 | 5 | 2 | 6 | 1 | 2 | 2 |
| 51 | `/retrocessions/statements` | RetroStatementsComponent | perm('RETROCESSION_VIEW') | 1 | 7 | 7 | 8 | 2 | 0 | 4 |
| 52 | `/retrocessions/rules` | RetroRulesComponent | perm('RETROCESSION_VIEW') | 1 | 7 | 10 | 7 | 2 | 0 | 4 |
| 53 | `/retrocessions/advances` | RetroAdvancesComponent | perm('RETROCESSION_VIEW') | 1 | 4 | 5 | 6 | 2 | 0 | 3 |
| 54 | `/analytics` | AnalyticsLayoutComponent | perm('ANALYTICS_VIEW', 'FINANCE_VIEW') | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 55 | `/analytics/procedures` | ProceduresComponent | perm('ANALYTICS_VIEW', 'FINANCE_VIEW'), perm('ANALYTICS_VIEW') | 1 | 1 | 2 | 7 | 0 | 2 | 1 |
| 56 | `/analytics/time` | DoctorTimeComponent | perm('ANALYTICS_VIEW', 'FINANCE_VIEW'), perm('ANALYTICS_VIEW') | 1 | 0 | 3 | 6 | 0 | 0 | 1 |
| 57 | `/analytics/income` | IncomeStatementComponent | perm('ANALYTICS_VIEW', 'FINANCE_VIEW'), perm('FINANCE_VIEW') | 1 | 0 | 3 | 2 | 0 | 2 | 1 |
| 58 | `/analytics/goals` | GoalsComponent | perm('ANALYTICS_VIEW', 'FINANCE_VIEW'), perm('FINANCE_VIEW') | 1 | 2 | 5 | 7 | 0 | 0 | 4 |
| 59 | `/analytics/tax` | TaxSimulationComponent | perm('ANALYTICS_VIEW', 'FINANCE_VIEW'), perm('FINANCE_VIEW') | 1 | 6 | 8 | 4 | 0 | 0 | 4 |
| 60 | `/analytics/leakage` | LeakageReportComponent | perm('ANALYTICS_VIEW', 'FINANCE_VIEW'), perm('ANALYTICS_VIEW') | 1 | 1 | 0 | 9 | 0 | 0 | 1 |
| 61 | `/analytics/forecast` | OrderForecastComponent | perm('ANALYTICS_VIEW', 'FINANCE_VIEW'), perm('ANALYTICS_VIEW') | 1 | 0 | 1 | 8 | 0 | 0 | 1 |
| 62 | `/sterilization` | SterilizationLayoutComponent | perm('STERILIZATION_MANAGE') | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 63 | `/sterilization/dashboard` | SterilizationDashboardComponent | perm('STERILIZATION_MANAGE') | 2 | 6 | 3 | 0 | 2 | 0 | 5 |
| 64 | `/sterilization/scan` | ScanComponent | perm('STERILIZATION_MANAGE') | 2 | 10 | 4 | 0 | 2 | 0 | 5 |
| 65 | `/sterilization/items` | SterilizationItemsComponent | perm('STERILIZATION_MANAGE') | 2 | 18 | 14 | 7 | 5 | 1 | 9 |
| 66 | `/sterilization/cycles` | SterilizationCyclesComponent | perm('STERILIZATION_MANAGE') | 1 | 10 | 13 | 7 | 4 | 0 | 9 |
| 67 | `/sterilization/trace` | SterilizationTraceComponent | perm('STERILIZATION_MANAGE') | 1 | 1 | 1 | 0 | 0 | 0 | 3 |
| 68 | `/sterilization/endo` | SterilizationEndoComponent | perm('STERILIZATION_MANAGE') | 2 | 15 | 11 | 8 | 6 | 0 | 10 |
| 69 | `/finance` | FinanceLayoutComponent | perm('FINANCE_VIEW', 'BILLING_READ') | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 70 | `/finance/dashboard` | FinanceDashboardComponent | perm('FINANCE_VIEW', 'BILLING_READ'), perm('FINANCE_VIEW') | 1 | 0 | 0 | 0 | 0 | 1 | 1 |
| 71 | `/finance/collections` | CollectionsComponent | perm('FINANCE_VIEW', 'BILLING_READ'), perm('FINANCE_VIEW') | 1 | 0 | 2 | 6 | 0 | 0 | 1 |
| 72 | `/finance/cash` | CashClosingComponent | perm('FINANCE_VIEW', 'BILLING_READ'), perm('FINANCE_VIEW') | 1 | 3 | 3 | 5 | 1 | 0 | 2 |
| 73 | `/finance/debts` | DebtsComponent | perm('FINANCE_VIEW', 'BILLING_READ'), perm('BILLING_READ') | 1 | 1 | 3 | 8 | 0 | 2 | 1 |
| 74 | `/finance/instalments` | InstalmentsComponent | perm('FINANCE_VIEW', 'BILLING_READ'), perm('BILLING_READ') | 1 | 3 | 3 | 5 | 1 | 0 | 2 |
| 75 | `/finance/cheques` | ChequesComponent | perm('FINANCE_VIEW', 'BILLING_READ'), perm('BILLING_READ') | 1 | 9 | 9 | 7 | 3 | 0 | 4 |
| 76 | `/finance/expenses` | ExpensesComponent | perm('FINANCE_VIEW', 'BILLING_READ'), perm('FINANCE_VIEW') | 1 | 14 | 19 | 9 | 4 | 2 | 9 |
| 77 | `/finance/tax-documents` | TaxDocumentsComponent | perm('FINANCE_VIEW', 'BILLING_READ'), perm('BILLING_READ') | 1 | 7 | 8 | 8 | 2 | 2 | 5 |
| 78 | `/billing/invoices` | InvoiceListComponent | signed in | 1 | 2 | 2 | 6 | 0 | 1 | 1 |
| 79 | `/billing/invoices/create` | InvoiceCreateComponent | signed in | 1 | 4 | 13 | 0 | 0 | 0 | 7 |
| 80 | `/billing/quotes` | QuoteListComponent | signed in | 1 | 1 | 0 | 7 | 0 | 0 | 1 |
| 81 | `/billing/invoices/:id` | InvoiceDetailComponent | signed in | 1 | 5 | 3 | 8 | 0 | 1 | 3 |
| 82 | `/stock` | StockDashboardComponent | signed in | 2 | 20 | 25 | 32 | 2 | 0 | 15 |
| 83 | `/stock/procurement` | PurchaseOrdersComponent | signed in | 2 | 16 | 16 | 0 | 2 | 0 | 12 |
| 84 | `/stock/direct-sales` | SalesOrdersComponent | signed in | 2 | 10 | 3 | 0 | 2 | 0 | 6 |
| 85 | `/stock/treatment-sessions` | TreatmentSessionsComponent | signed in | 2 | 16 | 8 | 0 | 2 | 0 | 11 |
| 86 | `/stock` | StockInsightsLayoutComponent | perm('ANALYTICS_VIEW') | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 87 | `/stock/leakage` | LeakageReportComponent | perm('ANALYTICS_VIEW') | 1 | 1 | 0 | 9 | 0 | 0 | 1 |
| 88 | `/stock/forecast` | OrderForecastComponent | perm('ANALYTICS_VIEW') | 1 | 0 | 1 | 8 | 0 | 0 | 1 |
| 89 | `/treatments` | TreatmentsListComponent | signed in | 1 | 11 | 9 | 0 | 2 | 0 | 5 |

Shell features that every authenticated page carries (row 12), all kept: skip link, sidebar pinning and collapse, mobile drawer, breadcrumbs, command palette trigger, theme toggle, help panel, tasks shortcut, notification bell, user menu and logout, urgent WhatsApp banner, first-run dialog, session-expiry dialog, emergency button, voice session dock, toasts, live region, upload progress.

## 2. Token mapping

The ERP's model stays: structure is `ink`, action is `petrol`, status is semantic. Only values change, plus four new tokens for things the ERP never had. Components keep naming the same ramps, so most of the re-skin is in `tokens.css` and the class layer in `styles.css` (`.btn` is used 634 times, `.card` 276, `.input` 312).

### Light theme

| ERP token | Now | Becomes | Reference role |
|---|---|---|---|
| `ink-50` | #F4F7F6 | #F4F5F6 | Surface: cards |
| `ink-100` | #EBF0EE | #ECEEF1 | sunken, table header |
| `ink-200` | #D9E2DF | #E1E5EA | hairlines |
| `ink-300` | #BDCAC6 | #C9CFD7 | strong border, empty progress |
| `ink-400` | #8A9995 | #7C8691 | icons, placeholders |
| `ink-500` | #586662 | #5F6871 | muted text |
| `ink-600` | #3F4B48 | #4C545C | muted text on tints |
| `ink-700` | #2B3533 | #34393F | secondary text on the frame |
| `ink-800` | #1A2224 | #212427 | |
| `ink-900` | #111827 | #151617 | Ink: text, active pill, primary button |
| `ink-950` | #090D16 | #0C0D0E | backdrop behind the frame |
| `petrol-50` | #F0FDFA | #EEF3FD | active tint |
| `petrol-100` | #CCFBF1 | #DCE6FB | |
| `petrol-200` | #99F6E4 | #B8CBF7 | Periwinkle: assistant, in lobby, progress |
| `petrol-300` | #5EEAD4 | #96AEEE | |
| `petrol-400` | #2DD4BF | #7A94E2 | chart dots |
| `petrol-500` | #009488 | #5874CC | focus ring, active dot |
| `petrol-600` | #0F766E | #3E54A0 | |
| `petrol-700` | #115E59 | #2F438C | link and active-status text |
| `petrol-800/900/950` | teal darks | #24346E / #1A2550 / #111936 | |
| `caution-50` | #FFF8EA | #FFF9E0 | |
| `caution-200` | #FFDB92 | #FFE58A | Butter: pending money |
| `caution-500` | #CF7008 | #B0860A | dot |
| `caution-700` | #8C4708 | #6B4F06 | text on butter tint |
| `critical-50` | #FEF2F2 | #FDF1EC | |
| `critical-500` | #E64545 | #D4561F | Ember: now marker, outlines, dots |
| `critical-600` | #D02B2B | #B84818 | risk text, destructive button |
| `critical-700` | #AF2020 | #963A14 | text on ember tint |
| `positive-*` | green ramp | unchanged values | success toasts and validation only (Decision 7) |

Intermediate steps not listed are interpolated between their neighbours.

Semantic aliases that change meaning:

| Alias | Now | Becomes |
|---|---|---|
| `--action`, `--action-hover`, `--action-active` | petrol 600 / 700 / 800 | ink 900 / 700 / 600 (primary buttons are ink) |
| `--action-text` | petrol-700 | unchanged name, new periwinkle-indigo value |
| `--surface` | white | `ink-50` (cards are Surface, not white) |
| `--surface-raised` (new) | | white: selected row, inputs, nav pills, booked visit |
| `--app-bg` | ink-50 | gradient `--steel` to `--steel-pale`, on an `ink-950` backdrop |
| `--status-done*` | positive | ink-400 / ink-100 / ink-600 (finished) |
| `--focus-ring` | petrol-500 | petrol-500 on cards, ink-900 on the frame |
| `--surface-inverse` | petrol-900 | ink-900 (voice bar, active pill) |

New tokens: `--steel` #97ABBF, `--steel-pale` #E6EAEF, `--nextup-top/mid/bottom` #6E84D4 / #98A3DD / #E0B5C5, `--surface-raised`, plus `--radius-card` 28px, `--radius-frame` 40px, `--radius-tab` 22px.

Shape and type:

| Token | Now | Becomes |
|---|---|---|
| `--radius-lg` (cards) | 12px | 28px |
| `--radius-xl` (modals) | 16px | 28px |
| `--radius-md`, `--radius-sm` (buttons, inputs) | 8px, 6px | full pill |
| `--radius-xs` | 4px | 12px (visit chips, dense rows) |
| `--font-sans` | Manrope | Urbanist, then IBM Plex Sans Arabic |
| `--text-2xl` (page title) | 28px / 700 | 50px / 300, tight tracking |
| `--text-3xl` (KPI figure) | 36px | 44px / 400 |
| `--text-xs` to `--text-lg` | 12 to 18px | unchanged (Decision 3) |
| shadows | ink-tinted, 4 to 56px | softer: card shadow at 3 to 4% |

Inter (perio chart) and JetBrains Mono stay. `@fontsource/manrope` is no longer imported; removing the package from `package.json` is a dependency change I will ask about in Phase 1.

### Dark theme (derived; the reference has none)

| Role | Value |
|---|---|
| backdrop | #0B0C0D |
| frame gradient | #2A3644 to #14181D |
| card (`--surface`) | #1D2126 |
| raised (`--surface-raised`) | #2A2F36 |
| tint / sunken | #252A30 |
| text | #F1F3F5 |
| muted text | #A9B2BC, on tints #C3CAD2 |
| border / strong border | #3A414A / #6E7884 |
| icons | #7E8893 |
| primary button | light pill #F1F3F5 with ink label |
| periwinkle fill | #B8CBF7 with ink label; tint #232C45 with text #C9D6FA |
| butter fill | #FFE58A with ink label; tint #3A3212 with text #FFE9A0 |
| ember | #F07F4A outline and marker; tint #3D1E12 with text #FFB392 |

### WCAG contrast (measured)

Light theme:

| Pair | Ratio | Needs | Result |
|---|---|---|---|
| Body text, ink-900 on card #F4F5F6 | 16.60 | 4.5 | pass |
| Body text on white | 18.12 | 4.5 | pass |
| Body text on frame top (steel) | 7.67 | 4.5 | pass |
| Body text on frame bottom | 15.00 | 4.5 | pass |
| Muted text, ink-500 on card | 5.19 | 4.5 | pass |
| Muted text on white | 5.67 | 4.5 | pass |
| Muted text on frame bottom | 4.69 | 4.5 | pass |
| Muted text, ink-600 on ink-100 tint | 6.62 | 4.5 | pass |
| Secondary text on frame top, ink-700 on steel | 4.93 | 4.5 | pass |
| ink-600 on steel | 3.26 | 4.5 | **fail**: not used; the frame takes ink-700 or ink-900 only |
| Icons, ink-400 on card | 3.39 | 3 | pass |
| Button label, white on ink-900 | 18.12 | 4.5 | pass |
| Text on periwinkle | 11.15 | 4.5 | pass |
| Text on butter | 14.52 | 4.5 | pass |
| Link text, petrol-700 on card | 8.36 | 4.5 | pass |
| Active pill text on its tint | 8.20 | 4.5 | pass |
| Focus ring, petrol-500 on card | 4.02 | 3 | pass |
| Focus ring, petrol-500 on steel | 1.86 | 3 | **fail**: the frame uses an ink ring (7.67) |
| Risk text, critical-600 on card | 4.84 | 4.5 | pass |
| Risk text, critical-700 on ember tint | 6.51 | 4.5 | pass |
| Ember outline or dot on card | 3.74 | 3 | pass |
| Ember #D4561F as text on card | 3.74 | 4.5 | **fail**: Decision 5 |
| White on ember-500 | 4.08 | 4.5 | **fail**: solid ember buttons use critical-600 (5.28) |
| Ember now-marker on steel | 1.73 | 3 | **fail**: the marker pill and line sit inside the card, never on the frame |
| Pending text on butter tint | 7.24 | 4.5 | pass |
| Butter dot on card | 3.07 | 3 | pass |
| Next-up, white on gradient | 1.81 to 3.55 | 4.5 | **fail**: Decision 6 |
| Next-up, ink on gradient | 5.10 to 10.00 | 4.5 | pass |
| Page-title accent, ink at 40% on steel (reference) | 2.17 | 3 (large text) | **fail** |
| Page-title accent, ink at 62% on steel | 3.53 | 3 | pass: used instead |

Dark theme:

| Pair | Ratio | Needs | Result |
|---|---|---|---|
| Body on card / raised / frame top / frame bottom | 14.55 / 12.11 / 11.04 / 16.02 | 4.5 | pass |
| Muted on card / raised / frame top | 7.54 / 6.28 / 5.72 | 4.5 | pass |
| Muted on tint | 8.74 | 4.5 | pass |
| Primary button label | 16.29 | 4.5 | pass |
| Text on periwinkle / butter | 11.15 / 14.52 | 4.5 | pass |
| Active text on periwinkle tint | 9.54 | 4.5 | pass |
| Risk text on card / ember tint | 9.34 / 8.70 | 4.5 | pass |
| Ember outline on card | 6.04 | 3 | pass |
| Pending text on butter tint | 10.59 | 4.5 | pass |
| Focus ring on card | 9.96 | 3 | pass |
| Icons on card | 4.49 | 3 | pass |
| Strong border on card | 3.61 | 3 | pass |

Not measured yet: status colours inside ApexCharts series, and the voice, suspected-finding and anatomy colours, which are data colours and stay as they are.

## 3. Component mapping

| React reference | Angular target | How |
|---|---|---|
| `AppShell` | `layout/main-layout` | restyle: ink backdrop, rounded steel frame |
| `TopBar` | `layout/header` + `layout/sidebar` | header becomes the pill bar; sidebar's nav data, pinning and badges move into it; sidebar stays as the mobile drawer |
| `PageHeader` | `shared/ui/page-header` (used 30 times) | restyle; add optional accent text, info chips and a range slot |
| `Card`, `CardHeader`, `IconCircle` | `.card`, `.card-head` classes + new `shared/ui/card-header` | restyle classes; small new component for icon circle, title, subtitle, actions |
| `FolderCard` (folder tabs) | new `shared/ui/folder-tabs`; replaces `.tabs` / `.tab` in the 8 layout components | new; route-aware so section layouts keep their child routes |
| `Segmented` | `.seg` / `.seg-item` classes (45 uses) | restyle; add count slot |
| `Button`, `Pill` | `.btn*` classes, `shared/ui/button`, `shared/ui/badge` | restyle |
| `StatusPill`, `VisitChip` | `shared/ui/status-pill` + `.pill-*` classes; new `shared/ui/visit-chip` | status-pill gains the visit states; chip is new |
| `AssistantPill` | new `shared/ui/assistant-pill` | new |
| `NextUpCard` | new `shared/ui/next-up-card` | new |
| `BarcodeStrip` | new `shared/ui/barcode-strip` (SVG) | new |
| `SegmentedProgress` | new `shared/ui/segmented-progress` | new; replaces the progress bar in the patient list |
| `Lollipop`, `Radar` | new `shared/charts/lollipop-chart`, `radar-chart` (SVG) | new |
| `Timeline` | new `features/schedule/day-timeline` | new, used on Dashboard and Front desk; `schedule.component` keeps its own grid, restyled |
| `DataTable`, `TwoLine` | `.data-table`, `.table-wrap`, `.row-clickable` classes (47 tables) | restyle classes; no new component |
| `Drawer`, `Field`, inputs | `shared/ui/modal` (66 uses), `.field`, `.input`, `.select`, `.textarea` | restyle; modals stay modals, no drawer conversion |
| `MoneyBar` | new `shared/ui/money-bar`; `shared/ui/breakdown` restyled beside it | new |
| `Avatar`, `AvatarStack` | new `shared/ui/avatar` (patient photo when there is one, initials otherwise) | new |
| `VoiceBar` | `shared/components/voice/voice-session-dock` | restyle into the floating ink pill; all voice logic untouched |
| `ToothChart` (mini) | new `features/patients/mini-tooth-chart`, fed by the dental chart API | new; the full 2D and 3D charts are untouched |
| search pill, ⌘K | header trigger for `shared/components/command-palette` | restyle; existing palette opens |
| `Stepper`, `InvoiceDrawer`, `BookingDrawer` | none | reference-only; the ERP's own forms cover these |

Kept and restyled with no reference counterpart: `empty-state`, `export-menu`, `period-picker`, `patient-picker`, `qr-scanner`, `icon`, `dialog.directive`, toast, confirm dialog, help panel, notification bell, breadcrumbs.

## 4. Navigation mapping

Top bar, start to end: logo circle (home), nav pills, "More" pill, search pill (opens the command palette, ⌘K), then circles for tasks, help, theme, notifications, and the user menu. Breadcrumbs move to a line under the page title, shown only at depth 2 or more.

Pills show icon and label; below 1280px they collapse to icons; below 1024px the bar collapses to the existing menu button and drawer. Badge counts (tasks, messages, inbox, intake) show on the pill, or on "More" when the module is inside it.

Default pills, filtered by permission as today: Overview, Front desk, Patients, Schedule, Billing, Finance. A user's pinned modules replace this default, capped at seven.

"More" menu, grouped as the sidebar is now:

| Group | Entries |
|---|---|
| Clinical | Recalls, Treatments, Lab orders, Sterilization, Tasks, Prescription templates |
| Practice | Insurance forms, Retrocessions, Stock, Analytics |
| Communication | Messages, Communication, Booking, Surveys |
| System | Settings, Account |

Sub-sections become folder tabs on the page's main card, keeping their child routes and per-tab permissions:

| Module | Folder tabs |
|---|---|
| Finance | Dashboard, Collections, Cash, Debts, Instalments, Cheques, Expenses, Tax documents |
| Analytics | Procedures, Time, Income, Goals, Tax, Leakage, Forecast |
| Settings | Practice, Appearance, Hours, Team, Users, Agenda, Booking, Help notes, Insurers |
| Sterilization | Dashboard, Scan, Items, Cycles, Trace, Endo |
| Communication | Logs, Inbox, Templates, Settings |
| Retrocessions | Simulation, Statements, Rules, Advances |
| Booking | Requests, Registrations |
| Stock | Dashboard, Procurement, Direct sales, Treatment sessions, Leakage, Forecast |
| Billing | Invoices, Quotes |
| Patients | All patients, Recalls, Registrations, Duplicates (links to the existing routes) |

With eight or nine tabs the row scrolls horizontally on narrow screens; the active tab stays joined to the card.

## 5. Data gaps

| Reference widget | Source | Status |
|---|---|---|
| Timeline visits and states | `GET /appointments`, `GET /front-desk` | existing endpoint |
| Next-up card | `GET /front-desk` (`waiting`, sorted by priority and wait) | existing endpoint |
| Seat action | `POST /front-desk/{id}/seat` | existing endpoint; it requires a chair, so "Seat" opens the existing chair choice |
| Chairs busy, next free | `GET /front-desk` (`kpis.chairsOccupied`, `chairs`) | existing endpoint; "next free" is derived from today's appointments |
| Doctors on shift | `GET /practitioners` + `GET /scheduling/absences` | existing endpoint |
| Waitlist, Recalls, No-shows counts | `GET /scheduling/waiting-list`, `GET /recalls/{kind}`, appointment status | existing endpoint |
| Open slots on the timeline | opening hours + appointments, computed in the browser | existing endpoint |
| Production vs goal (percentage) | `GET /finance/dashboard` (`production`) + `GET /analytics/goals/{year}` (`monthlyTarget`) | existing endpoint, month level only; card is hidden without `FINANCE_VIEW` |
| Production lollipop by hour / day | finance dashboard trend is monthly only | done 3 Dec 2026: `GET /finance/production-series?from&to&bucket=HOUR\|DAY\|WEEK\|MONTH` (backend `new-design` 679f017); today by hour, week by day, month shows the year by month |
| Daily production target | goals are monthly | no real source: show the month target and month-to-date, or derive a day target as month target over working days. Propose the first. |
| Chair utilization per chair | chairs and appointments exist, no aggregate | done 3 Dec 2026: `GET /analytics/chair-utilization?from&to` (backend `new-design` 679f017); needs `ANALYTICS_VIEW`, otherwise the card shows live occupancy as before |
| Chair utilization target (75%) | none | no real source, propose dropping the target line |
| KPI radar: Acceptance | quotes have accept and refuse | done 3 Dec 2026: `GET /analytics/clinical-kpis?from&to` (backend `new-design` 679f017); acceptance, confirmation, attendance, completion; needs `ANALYTICS_VIEW`, otherwise the radar counts the loaded schedule as before |
| KPI radar: Recall | recalls and appointments | same endpoint |
| KPI radar: Completed | treatment status | same endpoint |
| KPI radar: Conversion | no definition in the ERP | no real source, propose replacing with confirmation rate (confirmed over scheduled) |
| KPI radar: No redos | redo is not recorded | no real source, propose replacing with no-show rate (inverted) |
| KPI radar targets (dashed line) | none | no real source, propose dropping the target outline until goals for these exist |
| Financial snapshot: collected, patient balance | `GET /finance/dashboard`, `GET /finance/debts` | existing endpoint |
| Financial snapshot: pending vs overdue split | `DebtSummary` has totals and last-invoice dates, no due-date split | partly existing: instalments carry due dates, plain invoices do not. Propose "collected / owed" in two segments, with overdue instalments as the hatched third. |
| Average ticket, collection rate | derived from the same two calls | existing endpoint |
| Patients table: plan progress, balance, next and last visit | `GET /patients/list` (`progress`, `balanceDue`, `nextAppointment`, `lastVisit`) | existing endpoint; `progress` is a percentage, so the bar shows a fixed number of segments, not "7/12" |
| Patient panel tooth chart | `GET /patients/{id}/dental-chart` | existing endpoint |
| Assistant pill: recall patients | `POST /recalls/send-reminders` | existing endpoint |
| Assistant pill: offer slot to waitlist | `POST /scheduling/waiting-list/{id}/schedule` exists; no "who fits this slot" logic | pill links to the waiting list with the slot preselected; no new logic |
| Assistant pill: send payment links | no payment-link feature | no real source, propose replacing with "Review n debts" linking to Finance, Debts |
| Assistant pill: book next adjustment | no suggested date | no real source, propose "Book next visit" opening the schedule for the patient |
| Voice bar transcript and state | existing voice services | existing |
| Voice bar "3 suggestions" chip | none | no real source, propose showing the staged-items count from the session buffer, hidden at zero |
| Analytics target cards (screenshot 8) | marketing targets, not data | no real source, propose dropping |

Backend work if approved: three additive read endpoints, no schema change expected, so no migration. Each gets tests, then `npm run generate:api-types`. The `new-design` branch in the backend repo is created when that work starts.

## 6. ERP screens with no reference counterpart

| Screens | Reference pattern they follow |
|---|---|
| Login, forgot and reset password, onboarding | steel frame, one centred Surface card, pill inputs, ink primary button |
| Landing | steel gradient hero, display type, Surface cards |
| Public booking, registration, survey, document | steel frame without the top bar, one card, segmented steps; these stay light on fonts and assets |
| Schedule (week and month grid) | Patients Today card: hour gridlines, visit chips in the six states, ember now line |
| Patient dossier (56 component files) | Patients right-hand panel scaled up: next-up card, stat row, folder tabs for the dossier sections |
| Patient registration and edit, session review | card sections with pill inputs; sticky ink action bar |
| Duplicates, registrations, recalls | Patients list card with segmented filters |
| 2D dental chart, 3D chart, chart window, perio chart, imaging viewer, photos | chrome only: toolbars become pills and circles. Drawings, canvas and print output are untouched |
| Billing: invoice list, create, detail, quotes | Finance reference: table card, payment detail panel, money bar |
| Finance: cash closing, debts, instalments, cheques, expenses, tax documents | Finance reference table card under folder tabs |
| Analytics: procedures, time, income, goals, tax | Analytics reference: large-number cards over restyled ApexCharts |
| Stock dashboard, procurement, direct sales, treatment sessions, leakage, forecast | Inventory reference: stock table, ember low-stock, consumption log panel |
| Treatments catalogue | Treatments reference: catalogue table with consumptions panel |
| Sterilization (6 tabs), lab orders | Inventory reference table card; scan screen as a single centred card |
| Tasks, messages, WhatsApp inbox | Front desk reference columns for tasks; list plus detail panel for threads |
| Communication logs, templates, messaging settings, surveys, booking requests | table card with segmented filters and status pills |
| Retrocessions (4 tabs), insurance forms, prescription templates | table card; simulation uses large-number cards |
| Settings (9 tabs), account | folder tabs over form cards |
| Modals (66), confirm dialog, toasts, help panel, command palette, notification list | Surface card at 28px radius, pill buttons, ink primary |

## Owner's direction, 1 Dec 2026

For front desk, treatments, inventory (stock) and finance, the ERP screen takes the **layout of the reference CRM's module**, not only its colours and components: the same tabs, panels and tables, fed with the ERP's real data. Where the reference shows something the ERP has no data or action for, it is listed with the folder's report rather than dropped silently. These three modules come next, before patients.

## Proposed Phase 2 order

One commit per folder, after build and tests are green and that folder's parity rows are ticked.

1. `front-desk`
2. `schedule`
3. `patients` (registration, duplicates, recalls, session review, dossier and its sub-folders)
4. `billing`
5. `finance`
6. `treatments`, then `stock` and `warehouse-insights`
7. `analytics`
8. `sterilization`, `lab`
9. `tasks`, `prescriptions`, `insurance`
10. `communication`, `messages`, `intake`
11. `retrocessions`
12. `settings`
13. `auth`, `onboarding`, `landing`, `public`
14. `dental-chart`, `dental-3d` (chrome only)

## Spec changes planned

`design-language.spec.ts` is updated, not skipped: it keeps every current rule, and gains rules for the new language (no radius utilities other than the tokens, ink-only focus on the frame, no `positive-*` outside toasts and validation, ember and butter usage). 20 other spec files assert on classes or markup; they change only where the asserted markup is replaced.

## Appendix A: per-route parity checklists

#### 1. `/login` — LoginPageComponent
`features/auth/login-page.component.ts` · 2 component files, 154 lines · guards: none

- [ ] Actions (1): `submit`
- [ ] Form fields (2): `email`, `password`

#### 2. `/forgot-password` — ForgotPasswordPageComponent
`features/auth/forgot-password-page.component.ts` · 2 component files, 139 lines · guards: none

- [ ] Actions (1): `submit`
- [ ] Form fields (1): `email`
- [ ] API calls (1): `POST /auth/forgot-password`

#### 3. `/reset-password` — ResetPasswordPageComponent
`features/auth/reset-password-page.component.ts` · 2 component files, 167 lines · guards: none

- [ ] Actions (1): `submit`
- [ ] Form fields (2): `newPassword`, `confirmPassword`
- [ ] API calls (1): `POST /auth/reset-password`

#### 4. `/landing` — LandingPageComponent
`features/landing/landing.component.ts` · 1 component files, 36 lines · guards: none


#### 5. `/onboarding` — OnboardingComponent
`features/onboarding/onboarding.component.ts` · 1 component files, 696 lines · guards: onboardingGuard

- [ ] Actions (7): `changeLang`, `goToLogin`, `nextStep`, `selectedRole`, `prevStep`, `validateAccountStep`, `removeLogo`
- [ ] Form fields (6): `accountFirstName`, `accountLastName`, `accountEmail`, `accountPassword`, `accountPasswordConfirm`, `cabinetName`
- [ ] API calls (1): `POST /auth/register`

#### 6. `/book` — PublicBookingComponent
`features/public/public-booking.component.ts` · 3 component files, 630 lines · guards: none

- [ ] Actions (10): `pickType`, `pickDoctor`, `step`, `pickTime`, `loadMore`, `backFromTime`, `submit`, `language.setLanguage`, `openPanel`, `closePanel`
- [ ] Form fields (6): `fullName`, `countryCode`, `phone`, `notes`, `website`, `consent`
- [ ] API calls (6): `GET /public/book/{token}`, `GET /public/booking/info`, `GET /public/book/{token}/availability`, `GET /public/booking/availability`, `POST /public/book/{token}/appointments`, `POST /public/booking/appointments`

#### 7. `/public/book/:token` — PublicBookingComponent
`features/public/public-booking.component.ts` · 3 component files, 630 lines · guards: none

- [ ] Same component as row 6: one re-skin, verified under both routes.

#### 8. `/public/register/:token` — PublicRegistrationComponent
`features/public/public-registration.component.ts` · 3 component files, 420 lines · guards: none

- [ ] Actions (4): `submit`, `language.setLanguage`, `openPanel`, `closePanel`
- [ ] Form fields (17): `f.value().firstName`, `f.value().lastName`, `f.value().dateOfBirth`, `f.value().gender`, `f.value().cin`, `f.value().occupation`, `f.value().phone`, `f.value().email`, `f.value().address`, `f.value().guardianName`, `f.value().guardianPhone`, `f.value().insuranceProvider`, `f.value().insuranceNumber`, `f.value().consent`, `f.value().consentWhatsapp`, `f.value().consentEmail`, `website`
- [ ] API calls (2): `GET /public/register/{token}`, `POST /public/register/{token}`

#### 9. `/public/survey/:token` — PublicSurveyComponent
`features/public/public-survey.component.ts` · 3 component files, 303 lines · guards: none

- [ ] Actions (5): `submit`, `rating`, `language.setLanguage`, `openPanel`, `closePanel`
- [ ] Form fields (3): `comment`, `callMe`, `website`
- [ ] API calls (2): `GET /public/survey/{token}`, `POST /public/survey/{token}`

#### 10. `/public/document/:token` — PublicDocumentComponent
`features/public/public-document.component.ts` · 3 component files, 284 lines · guards: none

- [ ] Actions (3): `language.setLanguage`, `openPanel`, `closePanel`
- [ ] API calls (1): `GET /public/documents/{token}`

#### 11. `/chart-window/:id` — PatientChartWindowComponent
`features/dental-3d/chart-window/patient-chart-window.component.ts` · 9 component files, 4255 lines · guards: onboardingGuard, authGuard

- [ ] Actions (47): `xrayBeside`, `print`, `close`, `pickTooth`, `saveAssign`, `assignOpen`, `openDocuments.emit`, `pick`, `index`, `openViewer`, `zoomBy`, `invert`, `rotate`, `resetImage`, `toggleCompare`, `openChart.emit`, `download`, `step`, `choose`, `setView`, `expanded`, `view.view`, `view.showGums`, `selected`, `turn`, `engine`, `reset`, `helpOpen`, `openFullScreen.emit`, `leaveCloseUp`, `select`, `toggleFace`, `closePanel`, `saveNote`, `assignTreatment.emit`, `confirm`, `setStatus`, `toggleRoot`, `certainty`, `origin`, `add`, `toggle`, `clear`, `copyStateString`, `onToothClick`, `selectStatus`, `showReport`
- [ ] Form fields (13): `assignTreatmentId`, `assignTeeth`, `assignStatus`, `assignStart`, `assignNotes`, `noteOf(fdi)`, `code`, `millimetres`, `grade`, `provider`, `performedOn`, `note`, `currentToothNote`
- [ ] Dialogs (2): `DENTAL_3D.ASSIGN`, `DENTAL_CHART.TOOTH_NUMBER`
- [ ] Confirm prompts in (1): `tooth-detail`
- [ ] Exports / print (3): `print`, `download`, `exportAsCompactString`
- [ ] Charts (1): `three.js`
- [ ] API calls (11): `GET /clinical/finding-catalog`, `GET /patients/{patientId}/clinical-record`, `GET /patients/{patientId}/clinical-record/periodontal`, `GET /patients/{patientId}/treatments`, `POST /patients/{patientId}/treatments`, `GET /stock/treatments`, `GET /files`, `GET /files/{fileId}`, `GET /patients/{patientId}/clinical-record/findings/history`, `POST /patients/{patientId}/clinical-record/teeth/{fdi}/findings`, `PATCH /patients/{patientId}/clinical-record/findings/{findingId}?status={status}`

#### 12. `/` — MainLayoutComponent
`layout/main-layout/main-layout.component.ts` · 7 component files, 1113 lines · guards: onboardingGuard, authGuard

- [ ] Actions (21): `skipToContent`, `closeMobileMenu`, `firstRun.never`, `firstRun.later`, `firstRun.accept`, `help.hide`, `startTour`, `ask`, `show`, `menuToggle.emit`, `commandRegistry.open`, `theme.toggle`, `help.toggle`, `logout`, `toggle`, `notifications.markAllRead`, `go`, `pickerOpen`, `toggleCollapse`, `toggleModule`, `resetDefaults`
- [ ] Form fields (1): `question`
- [ ] Dialogs (2): `FIRST_RUN.RESUME_TITLE`, `sidebar modal`
- [ ] Permission checks (2): `CLINICAL_WRITE`, `TASKS_MANAGE`
- [ ] API calls (6): `GET /help/notes`, `GET /help/notes/{pageKey}`, `POST /help/ask`, `POST /notifications/read-all`, `GET /notifications`, `POST /notifications/{id}/read`

#### 13. `/` — DashboardComponent
`features/dashboard/dashboard.component.ts` · 1 component files, 492 lines · guards: onboardingGuard, authGuard

- [ ] Actions (1): `granularity`
- [ ] Links out (1): `/patients`
- [ ] Charts (1): `ApexCharts`
- [ ] API calls (1): `GET /patients/kpis`

#### 14. `/patients` — PatientListComponent
`features/patients/patient-list/patient-list.component.ts` · 1 component files, 504 lines · guards: onboardingGuard, authGuard

- [ ] Actions (9): `quickOpen`, `quickAdd`, `setStatus`, `filtersOpen`, `toggleDir`, `clearFilters`, `sortBy`, `navigateToPatient`, `page`
- [ ] Form fields (9): `quickFirst`, `quickLast`, `searchInput`, `sort`, `practitionerId`, `insurerId`, `gender`, `debtOnly`, `landingPageOnly`
- [ ] Table columns (4): `COMMON.STATUS`, `PAT.PRACTITIONER`, `PATIENTS.CONTACT`, `COMMON.ACTIONS`
- [ ] Permission checks (3): `PATIENT_MERGE`, `BOOKING_REVIEW`, `BILLING_READ`
- [ ] API calls (4): `GET /patients/kpis`, `GET /reference/insurers`, `GET /patients/duplicates`, `GET /patients/list`

#### 15. `/patients/register` — PatientRegistrationComponent
`features/patients/patient-registration/patient-registration.component.ts` · 1 component files, 599 lines · guards: onboardingGuard, authGuard

- [ ] Actions (1): `onSubmit`
- [ ] Form fields (18): `firstName`, `lastName`, `dateOfBirth`, `gender`, `cin`, `guardianName`, `guardianPhone`, `status`, `email`, `phone`, `address`, `insurerId`, `insuranceNumber`, `insuranceAffiliationNumber`, `insuredRelation`, `insuredName`, `insuredCin`, `consentGiven`
- [ ] Confirm prompts in (1): `patient-registration`
- [ ] API calls (3): `POST /patients/{patientId}/compliance/consent`, `GET /reference/insurers`, `GET /patients/list`

#### 16. `/patients/duplicates` — PatientDuplicatesComponent
`features/patients/duplicates/patient-duplicates.component.ts` · 1 component files, 313 lines · guards: onboardingGuard, authGuard, permissionGuard('PATIENT_MERGE')

- [ ] Actions (5): `start`, `pick`, `chart`, `close`, `submit`
- [ ] Form fields (1): `confirmed`
- [ ] Table columns (3): `PAT.DUP.MERGE.FIELD`, `PAT.DUP.MERGE.KEPT_RECORD`, `PAT.DUP.MERGE.MERGED_RECORD`
- [ ] Dialogs (1): `PAT.DUP.MERGE.TITLE`
- [ ] Links out (1): `/patients`
- [ ] API calls (4): `GET /reference/insurers`, `GET /patients/duplicates`, `GET /patients/{targetId}/merge-preview`, `POST /patients/{targetId}/merge`

#### 17. `/patients/registrations` — RegistrationsComponent
`features/intake/registrations.component.ts` · 1 component files, 120 lines · guards: onboardingGuard, authGuard, permissionGuard('BOOKING_REVIEW')

- [ ] Actions (2): `approve`, `reject`
- [ ] Confirm prompts in (1): `registrations`
- [ ] Links out (1): `/patients`
- [ ] API calls (3): `GET /registrations/pending`, `POST /registrations/{id}/approve`, `POST /registrations/{id}/reject`

#### 18. `/patients/:id` — PatientDossierComponent
`features/patients/patient-dossier/patient-dossier.component.ts` · 56 component files, 17264 lines · guards: onboardingGuard, authGuard

- [ ] Actions (230): `goTo`, `filter`, `noteForm`, `book.emit`, `addNote`, `openLog.emit`, `removeNote`, `printReport`, `picked`, `openLog`, `download`, `deleteAudio`, `playFrom`, `exportScenario`, `load`, `openHistory.emit`, `openTab.emit`, `openDocuments.emit`, `pick`, `index`, `openViewer`, `zoomBy`, `invert`, `rotate`, `resetImage`, `toggleCompare`, `openChart.emit`, `close`, `step`, `choose`, `setView`, `expanded`, `view.view`, `view.showGums`, `selected`, `turn`, `engine`, `reset`, `helpOpen`, `openFullScreen.emit`, `leaveCloseUp`, `select`, `toggleFace`, `closePanel`, `saveNote`, `assignTreatment.emit`, `confirm`, `setStatus`, `toggleRoot`, `certainty`, `origin`, `add`, `toggle`, `clear`, `copyStateString`, `onToothClick`, `selectStatus`, `showReport`, `openVoice.emit`, `endSession.emit` … +170 more
- [ ] Form fields (113): `note.category`, `note.content`, `noteOf(fdi)`, `code`, `millimetres`, `grade`, `provider`, `performedOn`, `note`, `currentToothNote`, `allergy.substance`, `allergy.reaction`, `allergy.severity`, `entry.category`, `entry.label`, `entry.detail`, `draft.fdi`, `draft.findingCode`, `draft.severity`, `draft.note`, `form.treatmentId`, `form.teeth`, `form.doctorName`, `form.status`, `form.progress`, `form.startDate`, `form.endDate`, `form.notes`, `c.stockItem`, `c.quantityUsed`, `region`, `stage`, `assessedOn`, `open`, `chartDate`, `visitReason`, `clinicalNotes`, `consent`, `language`, `form.stage`, `form.takenOn`, `form.note`, `compareId`, `category`, `purpose`, `careDate`, `a.treatmentId`, `a.code`, `a.label`, `a.teeth`, `a.amount`, `send`, `sourceKey`, `line.drug`, `line.form`, `line.dci`, `line.posology`, `advice`, `acknowledged`, `addToPlan` … +53 more
- [ ] Table columns (30): `PATIENTS.DOSSIER.UI.TREATMENT_SETUP`, `PATIENTS.DOSSIER.UI.ASSIGNED_TEETH`, `PATIENTS.DOSSIER.PRICE`, `QUOTE.COL.NUMBER`, `QUOTE.COL.DATE`, `QUOTE.COL.VALID`, `COMMON.STATUS`, `QUOTE.COL.TOTAL`, `QUOTE.COL.INVOICED`, `COMMON.ACTIONS`, `QUOTE.COL.ACT`, `QUOTE.COL.CODE`, `QUOTE.COL.TEETH`, `QUOTE.COL.QTY`, `QUOTE.COL.PRICE`, `QUOTE.COL.DISCOUNT`, `ACC.COL.NUMBER`, `ACC.COL.DATE`, `ACC.COL.TOTAL`, `ACC.COL.PAID`, `ACC.COL.BALANCE`, `ACC.COL.METHOD`, `ACC.COL.REFERENCE`, `ACC.COL.AMOUNT`, `ACC.COL.USED`, `ACC.COL.AVAILABLE`, `ACC.PLAN.COL.SEQ`, `ACC.PLAN.COL.DUE`, `ACC.PLAN.COL.AMOUNT`, `ACC.PLAN.COL.PAID`
- [ ] Dialogs (18): `CONSULTATION.LOG.TITLE`, `DENTAL_CHART.TOOTH_NUMBER`, `PAT.INVITE.TITLE`, `PATIENTS.DOSSIER.MEDICAL_HISTORY`, `PATIENTS.DOSSIER.UI.EDIT_ASSIGNMENT`, `PERIO.TOOLBAR.RECENTLY_DELETED`, `PERIO.TOUR.TITLE`, `PERIO.HELP.TITLE`, `patient-photos dialog`, `INSURANCE.NEW`, `RX.NEW_TITLE`, `QUOTE.ACCEPT_TITLE`, `QUOTE.EDIT_TITLE`, `ACC.FORM.TITLE`, `ACC.VOID_TITLE`, `ACC.CREDIT_FORM.TITLE`, `ACC.PLAN.NEW`, `ACC.PLAN.PAY_TITLE`
- [ ] Confirm prompts in (15): `patient-dossier`, `visits-tab`, `consultation-records`, `tooth-detail`, `medical-history-panel`, `assigned-treatments`, `perio-chart`, `patient-photos`, `patient-files`, `patient-documents`, `patient-quotes`, `patient-account`, `consultation-panel`, `voice-session-panel`, `session-review`
- [ ] Exports / print (14): `print`, `printing`, `printReport`, `printPdf`, `download`, `exportScenario`, `exportAsCompactString`, `printDevis`, `printPlan`, `downloadPdf`, `downloadChartPdf`, `downloadJson`, `printInvoice`, `printAssistantSheet`
- [ ] Permission checks (8): `BILLING_READ`, `CLINICAL_READ`, `CLINICAL_WRITE`, `AGENDA_MANAGE`, `PATIENT_WRITE`, `PATIENT_DELETE`, `BILLING_WRITE`, `FINANCE_MANAGE`
- [ ] Links out (2): `/patients`, `/billing/invoices`
- [ ] Charts (2): `three.js`, `ApexCharts`
- [ ] API calls (58): `GET /invoices`, `GET /quotes`, `GET /consultations`, `GET /patients/{patientId}/clinical-record`, `GET /clinical/finding-catalog`, `GET /patients/{patientId}/treatments`, `POST /patients/{patientId}/clinical-record/notes`, `DELETE /patients/{patientId}/clinical-record/notes/{noteId}`, `GET /patients/{patientId}/clinical-record/passport`, `GET /consultations/{id}/audio`, `DELETE /consultations/{id}/audio`, `GET /consultations/{id}/log`, `GET /files`, `GET /files/{fileId}`, `GET /patients/{patientId}/clinical-record/periodontal`, `GET /patients/{patientId}/clinical-record/findings/history`, `POST /patients/{patientId}/clinical-record/teeth/{fdi}/findings`, `PATCH /patients/{patientId}/clinical-record/findings/{findingId}?status={status}`, `POST /patients/{patientId}/registration-invite`, `POST /patients/{patientId}/clinical-record/allergies`, `POST /patients/{patientId}/clinical-record/medical-history`, `DELETE /patients/{patientId}/clinical-record/allergies/{allergyId}`, `DELETE /patients/{patientId}/clinical-record/medical-history/{entryId}`, `PUT /patients/{patientId}/treatments/{id}`, `POST /patients/{patientId}/treatments`, `DELETE /patients/{patientId}/treatments/{id}`, `GET /stock/treatments`, `GET /stock/items`, `POST /patients/{patientId}/clinical-record/periodontal`, `GET this.url`, `POST this.url`, `PUT this.url`, `PUT /photo-series/{seriesId}`, `POST /patients/{patientId}/photo-series`, `DELETE /photo-series/{seriesId}`, `PUT /photo-series/{seriesId}/photos/{view}`, `DELETE /photo-series/{seriesId}/photos/{view}`, `GET /patients/{patientId}/photo-series`, `POST /files`, `DELETE /files/{fileId}`, `GET /prescriptions/templates`, `GET /prescriptions/library`, `POST /prescriptions/check`, `POST /prescriptions`, `POST /quotes/{id}/accept`, `POST /quotes/{id}/refuse`, `POST /quotes/{id}/cancel`, `DELETE /quotes/{id}`, `PUT /quotes/{id}`, `POST /quotes`, `GET /patients/{patientId}/account`, `GET /patients/{patientId}/payment-plans`, `POST /patients/{patientId}/receipts`, `POST /receipts/{id}/void`, `POST /patients/{patientId}/credit/apply`, `POST /patients/{patientId}/payment-plans`, `POST /payment-plans/{id}/cancel`, `POST /payment-plans/instalments/{instalmentId}/pay`

#### 19. `/patients/:id/edit` — PatientRegistrationComponent
`features/patients/patient-registration/patient-registration.component.ts` · 1 component files, 599 lines · guards: onboardingGuard, authGuard

- [ ] Same component as row 15: one re-skin, verified under both routes.

#### 20. `/patients/:id/session/:sessionId/review` — SessionReviewComponent
`features/patients/session-review/session-review.component.ts` · 1 component files, 691 lines · guards: onboardingGuard, authGuard

- [ ] Actions (9): `discardAll`, `save`, `dismissOutstanding`, `toggle`, `applyTooth`, `stopEditing`, `resetTooth`, `startEditing`, `regenerate`
- [ ] Form fields (1): `narrativeText`
- [ ] Confirm prompts in (1): `session-review`
- [ ] API calls (3): `GET /patients/{patientId}/treatments`, `GET /patients/{patientId}/clinical-record`, `GET /invoices`

#### 21. `/recalls` — RecallsComponent
`features/patients/recalls/recalls.component.ts` · 1 component files, 225 lines · guards: onboardingGuard, authGuard, permissionGuard('AGENDA_VIEW')

- [ ] Actions (4): `send`, `setKind`, `toggleAll`, `toggle`
- [ ] Form fields (5): `practitionerId`, `minProgress`, `maxProgress`, `sort`, `excludeNever`
- [ ] Table columns (7): `REC.SELECT_ALL`, `COMMON.PATIENT`, `COMMON.PRACTITIONER`, `REC.COLUMNS.LAST_VISIT`, `REC.COLUMNS.NEXT`, `REC.COLUMNS.PROGRESS`, `REC.COLUMNS.DUE`
- [ ] Exports / print (1): `export menu (recalls)`
- [ ] Permission checks (1): `MESSAGING_SEND`
- [ ] Links out (1): `/patients`
- [ ] API calls (2): `GET /recalls/{kind}`, `POST /recalls/send-reminders`

#### 22. `/front-desk` — FrontDeskComponent
`features/front-desk/front-desk.component.ts` · 6 component files, 1812 lines · guards: onboardingGuard, authGuard, permissionGuard('AGENDA_VIEW', 'WAITING_ROOM_MANAGE')

- [x] Actions (43): `reload`, `openWalkIn`, `tab`, `assignSeat`, `move`, `seat`, `backToWaiting`, `finish`, `checkIn`, `saveWalkIn`, `walkInOpen`, `zoomBy`, `resetView`, `startEditing`, `cancelEditing`, `save`, `pickKind`, `pickSeats`, `add`, `resize`, `nudge`, `rotate`, `duplicate`, `remove`, `clearAll`, `onSeatClick`, `placeHere`, `assigningFor`, `openAdd`, `openSchedule`, `saveAdd`, `toggleDay`, `adding`, `saveSchedule`, `scheduling`, `openAbsence`, `removeAbsence`, `openEvent`, `removeEvent`, `saveAbsence`, `absenceOpen`, `saveEvent`, `eventOpen`
- [x] Form fields (27): `chairChoice()[w.appointmentId]`, `walkIn.value().firstName`, `walkIn.value().lastName`, `walkIn.value().phone`, `walkIn.value().typeId`, `walkIn.value().practitionerId`, `walkIn.value().notes`, `form.value().typeId`, `form.value().practitionerId`, `form.value().duration`, `form.value().from`, `form.value().to`, `form.value().urgency`, `form.value().notes`, `slot.value().when`, `slot.value().practitionerId`, `slot.value().chairId`, `abs.value().practitionerId`, `abs.value().from`, `abs.value().to`, `abs.value().reason`, `abs.value().notes`, `evt.value().title`, `evt.value().from`, `evt.value().to`, `evt.value().color`, `evt.value().notes`
- [x] Table columns (12): `COMMON.TIME`, `COMMON.PATIENT`, `COMMON.TYPE`, `COMMON.PRACTITIONER`, `COMMON.STATUS`, `COMMON.ACTIONS`, `FD.LIST.URGENCY`, `FD.LIST.PREFERENCES`, `COMMON.FROM`, `COMMON.TO`, `COMMON.REASON`, `FD.EVENTS.NAME`
- [x] Dialogs (5): `FD.WALK_IN`, `FD.LIST.ADD`, `FD.LIST.SCHEDULE`, `FD.ABS.ADD`, `FD.EVENTS.ADD`
- [x] Confirm prompts in (3): `waiting-room-designer`, `waiting-list`, `absences`
- [x] Permission checks (2): `WAITING_ROOM_MANAGE`, `AGENDA_MANAGE`
- [x] API calls (22): `GET /front-desk`, `GET /appointments`, `POST /front-desk/{id}/seat`, `POST /front-desk/{id}/check-in`, `POST /front-desk/{id}/finish`, `POST /front-desk/{id}/back-to-waiting`, `PUT /front-desk/order`, `POST /front-desk/walk-in`, `GET /waiting-room/layout`, `PUT /waiting-room/layout`, `POST /waiting-room/seats`, `DELETE /waiting-room/seats/{appointmentId}`, `GET /scheduling/waiting-list`, `POST /scheduling/waiting-list`, `DELETE /scheduling/waiting-list/{id}`, `POST /scheduling/waiting-list/{id}/schedule`, `GET /scheduling/absences`, `GET /scheduling/events`, `POST /scheduling/absences`, `POST /scheduling/events`, `DELETE /scheduling/absences/{id}`, `DELETE /scheduling/events/{id}`
- Done 1 Dec 2026, re-read by hand. Kept: refresh, walk-in dialog and its six fields, check in, give or move a seat, move up and down, chair choice, seat, back to waiting, finish, the three tabs, the waiting-list and absences screens, the room designer. Changed: the expected table is now a column of visit chips (same time, patient, phone, type, practitioner, status and reply); a Finished column was added from data the screen already loaded.
- Added 1 Dec 2026 at the owner's request, to match the reference's front desk: a Week tab (one row per day, a practitioner switch, open gaps drawn as dashed slots, previous and next week), a Confirmations panel (today's unconfirmed visits, "Call · confirmed" sets the visit to CONFIRMED through the existing appointment update, the phone number is a call link), a Waiting-list panel ("Fill HH:mm" books the first gap left today that is long enough, through the existing schedule-from-waiting-list call), and a New booking button that opens the schedule. Not in the ERP: sending a reminder for one appointment, so that button is absent. Seen signed in: both tabs and both panels. Not clicked: confirm and fill, because they change data.

#### 23. `/schedule` — ScheduleComponent
`features/schedule/schedule.component.ts` · 1 component files, 1321 lines · guards: onboardingGuard, authGuard

- [x] Actions (11): `openAddModal`, `view`, `navigate`, `goToToday`, `practitionerFilter`, `openEditModal`, `openAddModalWithTime`, `closeModal`, `saveAppointment`, `onTypeChange`, `deleteAppointment`
- [x] Form fields (8): `dateTime`, `practitionerId`, `appointmentTypeId`, `status`, `chairId`, `durationMinutes`, `applianceStep`, `notes`
- [x] Dialogs (1): `schedule dialog`
- [x] Confirm prompts in (1): `schedule`
- [x] API calls (1): `GET /settings/practice`
- Done 1 Dec 2026. Styles only, plus a `data-status` attribute on each appointment chip so it is drawn by its visit state. No handler, field, dialog or call was touched. Seen signed in: month and week views. Not opened: day and year views, the booking and appointment dialogs, drag and drop.

#### 24. `/settings` — SettingsLayoutComponent
`features/settings/settings-layout.component.ts` · 1 component files, 42 lines · guards: onboardingGuard, authGuard, permissionGuard('SETTINGS_MANAGE', 'USERS_MANAGE')


#### 25. `/settings/practice` — PracticeProfileComponent
`features/settings/pages/practice-profile.component.ts` · 1 component files, 205 lines · guards: onboardingGuard, authGuard, permissionGuard('SETTINGS_MANAGE', 'USERS_MANAGE'), permissionGuard('SETTINGS_MANAGE')

- [ ] Actions (2): `save`, `logoChosen`
- [ ] Form fields (19): `f.value().name`, `f.value().legalName`, `f.value().address`, `f.value().city`, `f.value().phone`, `f.value().email`, `f.value().website`, `f.value().googleMapsUrl`, `f.value().ice`, `f.value().taxId`, `f.value().rc`, `f.value().patente`, `f.value().cnssNumber`, `f.value().inpe`, `f.value().rib`, `f.value().currency`, `f.value().timezone`, `f.value().defaultLanguage`, `f.value().quoteValidityDays`
- [ ] API calls (3): `GET /settings/practice/profile`, `PUT /settings/practice/profile`, `POST /settings/practice/logo`

#### 26. `/settings/appearance` — AppearanceComponent
`features/settings/pages/appearance.component.ts` · 1 component files, 121 lines · guards: onboardingGuard, authGuard, permissionGuard('SETTINGS_MANAGE', 'USERS_MANAGE'), permissionGuard('SETTINGS_MANAGE')

- [ ] Actions (2): `setMode`, `select`

#### 27. `/settings/hours` — OpeningHoursComponent
`features/settings/pages/opening-hours.component.ts` · 1 component files, 118 lines · guards: onboardingGuard, authGuard, permissionGuard('SETTINGS_MANAGE', 'USERS_MANAGE'), permissionGuard('SETTINGS_MANAGE')

- [ ] Actions (2): `patch`, `save`
- [ ] Table columns (6): `SET.HOURS.DAY`, `SET.HOURS.CLOSED`, `SET.HOURS.OPENS`, `SET.HOURS.CLOSES`, `SET.HOURS.BREAK_FROM`, `SET.HOURS.BREAK_TO`
- [ ] API calls (2): `GET /settings/practice/opening-hours`, `PUT /settings/practice/opening-hours`

#### 28. `/settings/team` — TeamSettingsComponent
`features/settings/pages/team-settings.component.ts` · 1 component files, 273 lines · guards: onboardingGuard, authGuard, permissionGuard('SETTINGS_MANAGE', 'USERS_MANAGE'), permissionGuard('SETTINGS_MANAGE')

- [ ] Actions (6): `openNew`, `move`, `openEdit`, `resolve`, `save`, `editing`
- [ ] Form fields (7): `choice()[u.doctorName]`, `form.value().displayName`, `form.value().specialty`, `form.value().color`, `form.value().inpe`, `form.value().userId`, `form.value().active`
- [ ] Table columns (9): `COMMON.ACTIONS`, `COMMON.NAME`, `SET.TEAM.SPECIALTY`, `INPE`, `SET.TEAM.LOGIN`, `COMMON.STATUS`, `SET.TEAM.UNMATCHED_NAME`, `SET.TEAM.UNMATCHED_ROWS`, `COMMON.PRACTITIONER`
- [ ] Dialogs (1): `SET.TEAM.ADD`
- [ ] Permission checks (1): `USERS_MANAGE`
- [ ] API calls (7): `GET /practitioners`, `GET /practitioners/unmatched-names`, `POST /practitioners`, `PUT /practitioners/{id}`, `PUT /practitioners/order`, `POST /practitioners/unmatched-names/resolve`, `GET /admin/users`

#### 29. `/settings/users` — UsersSettingsComponent
`features/settings/pages/users-settings.component.ts` · 1 component files, 316 lines · guards: onboardingGuard, authGuard, permissionGuard('SETTINGS_MANAGE', 'USERS_MANAGE'), permissionGuard('USERS_MANAGE')

- [ ] Actions (10): `openNew`, `openEdit`, `forceReset`, `toggle`, `resetRole`, `savePermissions`, `save`, `editing`, `copyLink`, `invite`
- [ ] Form fields (5): `form.value().firstName`, `form.value().lastName`, `form.value().email`, `form.value().role`, `form.value().active`
- [ ] Table columns (8): `COMMON.NAME`, `COMMON.EMAIL`, `SET.USERS.ROLE`, `SET.USERS.LAST_LOGIN`, `COMMON.STATUS`, `COMMON.ACTIONS`, `SET.PERMISSIONS.PERMISSION`, `SET.PERMISSIONS.CUSTOM`
- [ ] Dialogs (2): `SET.USERS.INVITE`, `SET.USERS.LINK_TITLE`
- [ ] Confirm prompts in (1): `users-settings`
- [ ] Permission checks (1): `USERS_MANAGE`
- [ ] API calls (8): `GET /admin/users`, `GET /admin/permissions`, `PUT /admin/permissions/{role}`, `DELETE /admin/permissions/{role}`, `POST /admin/users`, `PUT /admin/users/{id}`, `POST /admin/users/{id}/reset-password`, `GET /me`

#### 30. `/settings/agenda` — AgendaSettingsComponent
`features/settings/pages/agenda-settings.component.ts` · 1 component files, 298 lines · guards: onboardingGuard, authGuard, permissionGuard('SETTINGS_MANAGE', 'USERS_MANAGE'), permissionGuard('SETTINGS_MANAGE')

- [ ] Actions (8): `openType`, `openNamed`, `saveColors`, `setColor`, `saveType`, `editingType`, `saveNamed`, `editingNamed`
- [ ] Form fields (13): `type.value().nameFr`, `type.value().nameEn`, `type.value().nameAr`, `type.value().code`, `type.value().duration`, `type.value().color`, `type.value().specialtyGroup`, `type.value().displayOrder`, `type.value().bookableOnline`, `type.value().active`, `named.value().name`, `named.value().displayOrder`, `named.value().active`
- [ ] Table columns (6): `COMMON.NAME`, `SET.AGENDA.DURATION`, `SET.AGENDA.GROUP`, `SET.AGENDA.ONLINE`, `COMMON.STATUS`, `COMMON.ACTIONS`
- [ ] Dialogs (2): `SET.AGENDA.EDIT_TYPE`, `SET.AGENDA.CHAIR`
- [ ] API calls (10): `GET /scheduling/appointment-types`, `GET /scheduling/chairs/all`, `GET /scheduling/waiting-rooms`, `POST /scheduling/appointment-types`, `PUT /scheduling/appointment-types/{id}`, `POST /scheduling/chairs`, `PUT /scheduling/chairs/{id}`, `POST /scheduling/waiting-rooms`, `PUT /scheduling/waiting-rooms/{id}`, `PUT /settings/practice/status-colors`

#### 31. `/settings/booking` — BookingSettingsComponent
`features/settings/pages/booking-settings.component.ts` · 1 component files, 121 lines · guards: onboardingGuard, authGuard, permissionGuard('SETTINGS_MANAGE', 'USERS_MANAGE'), permissionGuard('SETTINGS_MANAGE')

- [ ] Actions (3): `save`, `copy`, `rotate`
- [ ] Form fields (5): `f.value().enabled`, `f.value().leadTimeHours`, `f.value().maxDaysAhead`, `f.value().slotStepMinutes`, `f.value().autoConfirm`
- [ ] Confirm prompts in (1): `booking-settings`
- [ ] API calls (4): `GET /booking/settings`, `GET /public-links/shared/{p}`, `PUT /booking/settings`, `POST /public-links/shared/{p}/rotate`

#### 32. `/settings/help-notes` — HelpNotesSettingsComponent
`features/settings/pages/help-notes-settings.component.ts` · 1 component files, 132 lines · guards: onboardingGuard, authGuard, permissionGuard('SETTINGS_MANAGE', 'USERS_MANAGE'), permissionGuard('SETTINGS_MANAGE')

- [ ] Actions (5): `setLang`, `open`, `save`, `restore`, `editing`
- [ ] Form fields (2): `form.value().title`, `form.value().body`
- [ ] Dialogs (1): `help-notes-settings modal`
- [ ] API calls (3): `GET /help/notes`, `PUT /help/notes/{pageKey}`, `DELETE /help/notes/{pageKey}`

#### 33. `/settings/insurers` — InsurersSettingsComponent
`features/settings/pages/insurers-settings.component.ts` · 1 component files, 150 lines · guards: onboardingGuard, authGuard, permissionGuard('SETTINGS_MANAGE', 'USERS_MANAGE'), permissionGuard('SETTINGS_MANAGE')

- [ ] Actions (4): `openNew`, `openEdit`, `save`, `form`
- [ ] Form fields (5): `f.code`, `f.name`, `f.kind`, `f.formCode`, `f.active`
- [ ] Dialogs (1): `SET.INSURERS.EDIT`
- [ ] API calls (4): `GET /reference/insurers`, `PUT /reference/insurers/{id}`, `POST /reference/insurers`, `GET /insurance-forms/layouts`

#### 34. `/insurance-forms` — InsuranceFormsComponent
`features/insurance/insurance-forms.component.ts` · 1 component files, 129 lines · guards: onboardingGuard, authGuard, permissionGuard('BILLING_READ')

- [ ] Actions (3): `status`, `open`, `act`
- [ ] Confirm prompts in (1): `insurance-forms`
- [ ] Permission checks (1): `BILLING_WRITE`
- [ ] Links out (1): `/patients`
- [ ] API calls (2): `GET /insurance-forms`, `POST /insurance-forms/{id}/{action}`

#### 35. `/prescription-templates` — PrescriptionTemplatesComponent
`features/prescriptions/prescription-templates.component.ts` · 2 component files, 545 lines · guards: onboardingGuard, authGuard, permissionGuard('CLINICAL_WRITE')

- [ ] Actions (12): `openNew`, `review`, `openEdit`, `remove`, `expanded`, `adopt`, `save`, `removeLine`, `addLine`, `form`, `close`, `issue`
- [ ] Form fields (11): `f.name`, `f.category`, `line.drug`, `line.form`, `line.dci`, `line.posology`, `f.advice`, `f.active`, `sourceKey`, `advice`, `acknowledged`
- [ ] Dialogs (2): `RX.EDIT_TEMPLATE`, `RX.NEW_TITLE`
- [ ] Confirm prompts in (1): `prescription-templates`
- [ ] API calls (9): `GET /prescriptions/templates`, `GET /prescriptions/library`, `PUT /prescriptions/templates/{id}`, `POST /prescriptions/templates`, `POST /prescriptions/templates/{id}/review`, `DELETE /prescriptions/templates/{id}`, `POST /prescriptions/library/{encodeURIComponent(code}/adopt`, `POST /prescriptions/check`, `POST /prescriptions`

#### 36. `/account` — AccountComponent
`features/settings/pages/account.component.ts` · 2 component files, 297 lines · guards: onboardingGuard, authGuard

- [ ] Actions (8): `setLanguage`, `theme`, `firstRun.replay`, `changePassword`, `endOthers`, `end`, `prefs`, `tryIt`
- [ ] Form fields (3): `pw.value().current`, `pw.value().next`, `pw.value().confirm`
- [ ] Table columns (5): `SET.ACCOUNT.DEVICE`, `IP`, `SET.ACCOUNT.SIGNED_IN`, `SET.ACCOUNT.LAST_SEEN`, `COMMON.ACTIONS`
- [ ] Permission checks (1): `CLINICAL_WRITE`
- [ ] API calls (4): `GET /me/sessions`, `POST /me/change-password`, `DELETE /me/sessions/{id}`, `POST /me/sessions/revoke-others`

#### 37. `/lab-orders` — LabOrdersComponent
`features/lab/lab-orders.component.ts` · 1 component files, 455 lines · guards: onboardingGuard, authGuard, permissionGuard('LAB_ORDERS_MANAGE')

- [ ] Actions (11): `openNew`, `toggleStatus`, `clear`, `openMove`, `openEdit`, `print`, `save`, `addLab`, `editing`, `move`, `moving`
- [ ] Form fields (20): `filter().urgentOnly`, `filter().overdueOnly`, `searchInput`, `filter().labId`, `filter().dueFrom`, `filter().dueTo`, `filter().updatedFrom`, `filter().updatedTo`, `form.value().labId`, `form.value().itemType`, `form.value().practitionerId`, `newLabName`, `form.value().sentDate`, `form.value().dueDate`, `form.value().cost`, `form.value().urgent`, `form.value().fittingAppointmentId`, `form.value().description`, `form.value().notes`, `moveDate`
- [ ] Table columns (7): `COMMON.PATIENT`, `LAB.ITEM`, `LAB.LAB`, `LAB.DUE`, `LAB.FITTING`, `COMMON.STATUS`, `COMMON.ACTIONS`
- [ ] Dialogs (2): `LAB.EDIT`, `LAB.MOVE_TITLE`
- [ ] Exports / print (1): `print`
- [ ] Permission checks (1): `STOCK_WRITE`
- [ ] Links out (1): `/patients`
- [ ] API calls (7): `GET /lab-orders`, `GET /lab-orders/labs`, `GET /appointments`, `POST /stock/suppliers`, `PUT /lab-orders/{id}`, `POST /lab-orders`, `POST /lab-orders/{id}/status`

#### 38. `/tasks` — TasksComponent
`features/tasks/tasks.component.ts` · 1 component files, 282 lines · guards: onboardingGuard, authGuard, permissionGuard('TASKS_MANAGE')

- [ ] Actions (8): `openNew`, `view`, `toggle`, `openDocument`, `openEdit`, `remove`, `save`, `editing`
- [ ] Form fields (7): `status`, `assigneeFilter`, `form.value().title`, `form.value().description`, `form.value().assignee`, `form.value().dueDate`, `form.value().priority`
- [ ] Dialogs (1): `TASK.EDIT`
- [ ] Confirm prompts in (1): `tasks`
- [ ] Permission checks (1): `TASKS_ADMIN`
- [ ] Links out (1): `/patients`
- [ ] API calls (7): `GET /staff-messages/recipients`, `GET /tasks/mine`, `GET /tasks`, `PUT /tasks/{id}`, `POST /tasks`, `POST /tasks/{id}/{action}`, `DELETE /tasks/{id}`

#### 39. `/messages` — MessagesComponent
`features/messages/messages.component.ts` · 1 component files, 205 lines · guards: onboardingGuard, authGuard

- [ ] Actions (6): `openNew`, `open`, `sendReply`, `create`, `toggleRecipient`, `composing`
- [ ] Form fields (3): `reply`, `subject`, `body`
- [ ] Dialogs (1): `MSG.NEW`
- [ ] API calls (5): `GET /staff-messages/recipients`, `GET /staff-messages/threads`, `GET /staff-messages/threads/{id}`, `POST /staff-messages/threads/{threadId}/messages`, `POST /staff-messages/threads`

#### 40. `/communication` — CommunicationLayoutComponent
`features/communication/communication-layout.component.ts` · 1 component files, 34 lines · guards: onboardingGuard, authGuard, permissionGuard('MESSAGING_VIEW')

- [ ] Permission checks (1): `MESSAGING_VIEW`

#### 41. `/communication/logs` — MessageLogsComponent
`features/communication/message-logs.component.ts` · 1 component files, 163 lines · guards: onboardingGuard, authGuard, permissionGuard('MESSAGING_VIEW')

- [ ] Actions (3): `reload`, `act`, `page`
- [ ] Form fields (2): `channel`, `status`
- [ ] Table columns (6): `COM.LOGS.WHEN`, `COM.LOGS.CHANNEL`, `COM.LOGS.PURPOSE`, `COM.LOGS.RECIPIENT`, `COMMON.STATUS`, `COMMON.ACTIONS`
- [ ] Permission checks (1): `MESSAGING_SEND`
- [ ] Links out (1): `/patients`
- [ ] API calls (3): `GET /messaging/logs`, `POST /messaging/logs/{id}/retry`, `POST /messaging/logs/{id}/cancel`

#### 42. `/communication/inbox` — WhatsappInboxComponent
`features/communication/whatsapp-inbox.component.ts` · 1 component files, 93 lines · guards: onboardingGuard, authGuard, permissionGuard('MESSAGING_VIEW')

- [ ] Actions (1): `handle`
- [ ] Form fields (3): `unhandledOnly`, `landingPageOnly`, `urgentOnly`
- [ ] Permission checks (1): `MESSAGING_SEND`
- [ ] Links out (1): `/patients`
- [ ] API calls (2): `GET /messaging/inbox`, `POST /messaging/inbox/{id}/handled`

#### 43. `/communication/templates` — TemplatesComponent
`features/communication/templates.component.ts` · 1 component files, 235 lines · guards: onboardingGuard, authGuard, permissionGuard('MESSAGING_VIEW')

- [ ] Actions (5): `open`, `save`, `insert`, `reset`, `editing`
- [ ] Form fields (6): `purpose`, `channel`, `language`, `subject`, `body`, `active`
- [ ] Table columns (5): `COM.TPL.PURPOSE`, `COM.LOGS.CHANNEL`, `COMMON.LANGUAGE`, `COM.TPL.TEXT`, `COMMON.ACTIONS`
- [ ] Dialogs (1): `COM.TPL.EDIT`
- [ ] Confirm prompts in (1): `templates`
- [ ] Permission checks (1): `SETTINGS_MANAGE`
- [ ] API calls (4): `GET /messaging/templates`, `POST /messaging/templates/preview`, `PUT /messaging/templates`, `DELETE /messaging/templates/{purpose}/{channel}/{language}`

#### 44. `/communication/settings` — MessagingSettingsComponent
`features/communication/messaging-settings.component.ts` · 1 component files, 180 lines · guards: onboardingGuard, authGuard, permissionGuard('MESSAGING_VIEW')

- [ ] Actions (2): `sendTest`, `save`
- [ ] Form fields (9): `testChannel`, `recipient`, `form.value().appointmentReminders`, `form.value().reminderSendHour`, `form.value().appointmentReminderDaysBefore`, `form.value().instalmentReminders`, `form.value().instalmentDaysBefore`, `form.value().surveyEnabled`, `form.value().surveyDelayHours`
- [ ] Permission checks (1): `SETTINGS_MANAGE`
- [ ] API calls (4): `GET /messaging/whatsapp/status`, `GET /settings/messaging`, `PUT /settings/messaging`, `POST /messaging/send-test`

#### 45. `/booking` — IntakeLayoutComponent
`features/intake/intake-layout.component.ts` · 1 component files, 27 lines · guards: onboardingGuard, authGuard, permissionGuard('BOOKING_REVIEW')


#### 46. `/booking/requests` — BookingRequestsComponent
`features/intake/booking-requests.component.ts` · 1 component files, 248 lines · guards: onboardingGuard, authGuard, permissionGuard('BOOKING_REVIEW')

- [ ] Actions (8): `status`, `openDecline`, `openConfirm`, `confirm`, `patientChoice`, `confirming`, `decline`, `declining`
- [ ] Form fields (5): `practitionerId`, `chairId`, `startsAt`, `ignoreBlocks`, `reason`
- [ ] Dialogs (2): `INT.BOOK.CONFIRM_TITLE`, `INT.BOOK.DECLINE_TITLE`
- [ ] Links out (1): `/patients`
- [ ] API calls (4): `GET /booking/requests`, `POST /booking/requests/{id}/confirm`, `POST /booking/requests/{id}/decline`, `GET /patients/list`

#### 47. `/booking/registrations` — RegistrationsComponent
`features/intake/registrations.component.ts` · 1 component files, 120 lines · guards: onboardingGuard, authGuard, permissionGuard('BOOKING_REVIEW')

- [ ] Same component as row 17: one re-skin, verified under both routes.

#### 48. `/surveys` — SurveysComponent
`features/intake/surveys.component.ts` · 1 component files, 132 lines · guards: onboardingGuard, authGuard, permissionGuard('SURVEYS_VIEW')

- [ ] Actions (1): `handled`
- [ ] Form fields (3): `maxRating`, `callMeOnly`, `unhandledOnly`
- [ ] Links out (1): `/patients`
- [ ] API calls (2): `GET /surveys`, `POST /surveys/{id}/handled`

#### 49. `/retrocessions` — RetrocessionsLayoutComponent
`features/retrocessions/retrocessions-layout.component.ts` · 1 component files, 26 lines · guards: onboardingGuard, authGuard, permissionGuard('RETROCESSION_VIEW')


#### 50. `/retrocessions/simulation` — RetroSimulationComponent
`features/retrocessions/retro-simulation.component.ts` · 1 component files, 200 lines · guards: onboardingGuard, authGuard, permissionGuard('RETROCESSION_VIEW')

- [ ] Actions (5): `methods`, `statuses`, `openValidate`, `validate`, `validating`
- [ ] Form fields (2): `practitionerId`, `notes`
- [ ] Table columns (6): `ACC.COL.DATE`, `RETRO.LINE.INVOICE`, `RETRO.LINE.LABEL`, `RETRO.LINE.BASE`, `%`, `ACC.COL.AMOUNT`
- [ ] Dialogs (1): `RETRO.SIM.VALIDATE_TITLE`
- [ ] Exports / print (2): `export menu (retro-simulation)`, `exportQuery`
- [ ] Permission checks (1): `RETROCESSION_MANAGE`
- [ ] Links out (1): `/billing/invoices`
- [ ] API calls (2): `GET /retrocessions/simulation`, `POST /retrocessions/statements`

#### 51. `/retrocessions/statements` — RetroStatementsComponent
`features/retrocessions/retro-statements.component.ts` · 1 component files, 237 lines · guards: onboardingGuard, authGuard, permissionGuard('RETROCESSION_VIEW')

- [ ] Actions (7): `open`, `pdf`, `payout`, `openVoid`, `detail`, `doVoid`, `voiding`
- [ ] Form fields (7): `practitionerId`, `includeVoided`, `pay.value().amount`, `pay.value().paidDate`, `pay.value().method`, `pay.value().reference`, `reason`
- [ ] Table columns (8): `ACC.COL.NUMBER`, `COMMON.PRACTITIONER`, `RETRO.ST.PERIOD`, `RETRO.GROSS`, `RETRO.ADVANCES_APPLIED`, `RETRO.NET`, `ACC.COL.PAID`, `COMMON.STATUS`
- [ ] Dialogs (2): `retro-statements modal`, `RETRO.ST.VOID_TITLE`
- [ ] Permission checks (1): `RETROCESSION_MANAGE`
- [ ] API calls (4): `GET /retrocessions/statements`, `GET /retrocessions/statements/{id}`, `POST /retrocessions/statements/{id}/payouts`, `POST /retrocessions/statements/{id}/void`

#### 52. `/retrocessions/rules` — RetroRulesComponent
`features/retrocessions/retro-rules.component.ts` · 1 component files, 226 lines · guards: onboardingGuard, authGuard, permissionGuard('RETROCESSION_VIEW')

- [ ] Actions (7): `openNew`, `openEdit`, `remove`, `save`, `removeOverride`, `addOverride`, `editing`
- [ ] Form fields (10): `form.value().practitionerId`, `form.value().basis`, `form.value().ratePercent`, `form.value().fixedMonthlyAmount`, `form.value().effectiveFrom`, `form.value().effectiveTo`, `form.value().deductLabFees`, `o.category`, `o.rate`, `form.value().notes`
- [ ] Table columns (7): `COMMON.PRACTITIONER`, `RETRO.RULES.BASIS`, `%`, `RETRO.RULES.OVERRIDES`, `RETRO.FIXED`, `RETRO.RULES.PERIOD`, `COMMON.ACTIONS`
- [ ] Dialogs (1): `RETRO.RULES.EDIT`
- [ ] Confirm prompts in (1): `retro-rules`
- [ ] Permission checks (1): `RETROCESSION_MANAGE`
- [ ] API calls (4): `GET /retrocessions/rules`, `PUT /retrocessions/rules/{id}`, `POST /retrocessions/rules`, `DELETE /retrocessions/rules/{id}`

#### 53. `/retrocessions/advances` — RetroAdvancesComponent
`features/retrocessions/retro-advances.component.ts` · 1 component files, 127 lines · guards: onboardingGuard, authGuard, permissionGuard('RETROCESSION_VIEW')

- [ ] Actions (4): `openNew`, `remove`, `save`, `adding`
- [ ] Form fields (5): `form.value().practitionerId`, `form.value().amount`, `form.value().advanceDate`, `form.value().method`, `form.value().notes`
- [ ] Table columns (6): `ACC.COL.DATE`, `COMMON.PRACTITIONER`, `ACC.COL.AMOUNT`, `RETRO.ADV.OUTSTANDING`, `ACC.COL.METHOD`, `COMMON.ACTIONS`
- [ ] Dialogs (1): `RETRO.ADV.NEW`
- [ ] Confirm prompts in (1): `retro-advances`
- [ ] Permission checks (1): `RETROCESSION_MANAGE`
- [ ] API calls (3): `GET /retrocessions/advances`, `POST /retrocessions/advances`, `DELETE /retrocessions/advances/{id}`

#### 54. `/analytics` — AnalyticsLayoutComponent
`features/analytics/analytics-layout.component.ts` · 1 component files, 24 lines · guards: onboardingGuard, authGuard, permissionGuard('ANALYTICS_VIEW', 'FINANCE_VIEW')


#### 55. `/analytics/procedures` — ProceduresComponent
`features/analytics/procedures.component.ts` · 1 component files, 114 lines · guards: onboardingGuard, authGuard, permissionGuard('ANALYTICS_VIEW', 'FINANCE_VIEW'), permissionGuard('ANALYTICS_VIEW')

- [ ] Actions (1): `toggle`
- [ ] Form fields (2): `practitionerId`, `category`
- [ ] Table columns (7): `ANA.PROC.TREATMENT`, `COMMON.PRACTITIONER`, `ANA.PROC.SESSIONS`, `ANA.PROC.REVENUE`, `ANA.PROC.COST`, `ANA.PROC.MARGIN`, `%`
- [ ] Exports / print (2): `export menu (procedures)`, `exportQuery`
- [ ] API calls (1): `GET /analytics/procedures`

#### 56. `/analytics/time` — DoctorTimeComponent
`features/analytics/doctor-time.component.ts` · 1 component files, 120 lines · guards: onboardingGuard, authGuard, permissionGuard('ANALYTICS_VIEW', 'FINANCE_VIEW'), permissionGuard('ANALYTICS_VIEW')

- [ ] Form fields (3): `practitionerId`, `minMinutes`, `maxMinutes`
- [ ] Table columns (6): `ANA.TIME.APPOINTMENTS`, `ANA.TIME.ACTIVE`, `ANA.TIME.AVERAGE`, `ANA.TIME.MEDIAN`, `ANA.TIME.PLANNED`, `ANA.TIME.WAIT`
- [ ] API calls (1): `GET /analytics/doctor-time`

#### 57. `/analytics/income` — IncomeStatementComponent
`features/analytics/income-statement.component.ts` · 1 component files, 101 lines · guards: onboardingGuard, authGuard, permissionGuard('ANALYTICS_VIEW', 'FINANCE_VIEW'), permissionGuard('FINANCE_VIEW')

- [ ] Form fields (3): `group`, `basis`, `retro`
- [ ] Table columns (2): `ANA.INC.LINE`, `COMMON.TOTAL`
- [ ] Exports / print (2): `export menu (income-statement)`, `exportQuery`
- [ ] API calls (1): `GET /analytics/income-statement`

#### 58. `/analytics/goals` — GoalsComponent
`features/analytics/goals.component.ts` · 1 component files, 191 lines · guards: onboardingGuard, authGuard, permissionGuard('ANALYTICS_VIEW', 'FINANCE_VIEW'), permissionGuard('FINANCE_VIEW')

- [ ] Actions (2): `useSuggestions`, `save`
- [ ] Form fields (5): `year`, `inputs.value().fixedCosts`, `inputs.value().personalNeeds`, `inputs.value().variableCostPercent`, `inputs.value().workingDaysPerMonth`
- [ ] Table columns (7): `ANA.GOALS.MONTH`, `ANA.GOALS.TARGET_COL`, `ANA.GOALS.ACTUAL`, `ANA.GOALS.PROGRESS`, `ANA.GOALS.VARIANCE`, `ANA.GOALS.PROJECTED`, `COMMON.TOTAL`
- [ ] Permission checks (1): `FINANCE_MANAGE`
- [ ] API calls (4): `GET /analytics/goals/suggestions`, `GET /analytics/goals/{year}`, `POST /analytics/goals/plan`, `PUT /analytics/goals/{year}`

#### 59. `/analytics/tax` — TaxSimulationComponent
`features/analytics/tax-simulation.component.ts` · 1 component files, 319 lines · guards: onboardingGuard, authGuard, permissionGuard('ANALYTICS_VIEW', 'FINANCE_VIEW'), permissionGuard('FINANCE_VIEW')

- [ ] Actions (6): `startEditing`, `save`, `removeBand`, `addBand`, `editing`, `startFromYearResult`
- [ ] Form fields (8): `year`, `source`, `row.upTo`, `row.ratePercent`, `deduction`, `maxDependents`, `income`, `dependents`
- [ ] Table columns (4): `ANA.TAX.BAND`, `ANA.TAX.RATE`, `ANA.TAX.IN_BAND`, `ANA.TAX.TAX`
- [ ] Permission checks (1): `FINANCE_MANAGE`
- [ ] API calls (4): `GET /analytics/tax-schedule/{year}`, `POST /analytics/tax-simulation`, `PUT /analytics/tax-schedule/{year}`, `GET /finance/dashboard`

#### 60. `/analytics/leakage` — LeakageReportComponent
`features/warehouse-insights/leakage-report.component.ts` · 1 component files, 201 lines · guards: onboardingGuard, authGuard, permissionGuard('ANALYTICS_VIEW', 'FINANCE_VIEW'), permissionGuard('ANALYTICS_VIEW')

- [ ] Actions (1): `toggle`
- [ ] Table columns (9): `WH.LEAK.ITEM`, `WH.LEAK.EXPECTED`, `WH.LEAK.TOLERATED`, `WH.LEAK.ACTUAL`, `WH.LEAK.EXPLAINED`, `WH.LEAK.UNEXPLAINED`, `WH.LEAK.COST`, `WH.LEAK.SOURCE`, `WH.LEAK.QUANTITY`
- [ ] API calls (1): `GET /stock/insights/leakage`

#### 61. `/analytics/forecast` — OrderForecastComponent
`features/warehouse-insights/order-forecast.component.ts` · 1 component files, 145 lines · guards: onboardingGuard, authGuard, permissionGuard('ANALYTICS_VIEW', 'FINANCE_VIEW'), permissionGuard('ANALYTICS_VIEW')

- [ ] Form fields (1): `month`
- [ ] Table columns (8): `WH.FC.ITEM`, `WH.FC.ON_HAND`, `WH.FC.DEMAND`, `WH.FC.SEASON`, `WH.FC.SAFETY`, `WH.FC.ORDER`, `WH.FC.COST`, `WH.FC.SUPPLIER`
- [ ] API calls (1): `GET /stock/insights/forecast`

#### 62. `/sterilization` — SterilizationLayoutComponent
`features/sterilization/sterilization-layout.component.ts` · 1 component files, 28 lines · guards: onboardingGuard, authGuard, permissionGuard('STERILIZATION_MANAGE')


#### 63. `/sterilization/dashboard` — SterilizationDashboardComponent
`features/sterilization/sterilization-dashboard.component.ts` · 2 component files, 253 lines · guards: onboardingGuard, authGuard, permissionGuard('STERILIZATION_MANAGE')

- [ ] Actions (6): `addToCycle.emit`, `run`, `use`, `using`, `lubricate`, `lubricating`
- [ ] Form fields (3): `appointmentId`, `note`, `product`
- [ ] Dialogs (2): `STER.USE.TITLE`, `STER.LUB.TITLE`
- [ ] API calls (5): `GET /sterilization/dashboard`, `POST /sterilization/items/{id}/clean`, `POST /sterilization/items/{id}/use`, `POST /sterilization/items/{id}/lubricate`, `GET /appointments`

#### 64. `/sterilization/scan` — ScanComponent
`features/sterilization/scan.component.ts` · 2 component files, 294 lines · guards: onboardingGuard, authGuard, permissionGuard('STERILIZATION_MANAGE')

- [ ] Actions (10): `submitCode`, `camera`, `startCycle`, `basket`, `addToCycle.emit`, `run`, `use`, `using`, `lubricate`, `lubricating`
- [ ] Form fields (4): `code`, `appointmentId`, `note`, `product`
- [ ] Dialogs (2): `STER.USE.TITLE`, `STER.LUB.TITLE`
- [ ] API calls (5): `GET /sterilization/scan`, `POST /sterilization/items/{id}/clean`, `POST /sterilization/items/{id}/use`, `POST /sterilization/items/{id}/lubricate`, `GET /appointments`

#### 65. `/sterilization/items` — SterilizationItemsComponent
`features/sterilization/sterilization-items.component.ts` · 2 component files, 464 lines · guards: onboardingGuard, authGuard, permissionGuard('STERILIZATION_MANAGE')

- [ ] Actions (18): `printLabels`, `openNew`, `toggleAll`, `toggle`, `openHistory`, `openEdit`, `openRetire`, `save`, `editing`, `retire`, `retiring`, `history`, `addToCycle.emit`, `run`, `use`, `using`, `lubricate`, `lubricating`
- [ ] Form fields (14): `searchInput`, `state`, `kind`, `includeRetired`, `form.value().code`, `form.value().name`, `form.value().kind`, `form.value().serialNumber`, `form.value().notes`, `form.value().markSterile`, `reason`, `appointmentId`, `note`, `product`
- [ ] Table columns (7): `REC.SELECT_ALL`, `STER.ITEMS.CODE`, `COMMON.NAME`, `STER.ITEMS.KIND`, `COMMON.STATUS`, `STER.ITEMS.LAST_USED`, `COMMON.ACTIONS`
- [ ] Dialogs (5): `STER.ITEMS.EDIT`, `STER.ITEMS.RETIRE`, `sterilization-items modal`, `STER.USE.TITLE`, `STER.LUB.TITLE`
- [ ] Exports / print (1): `printLabels`
- [ ] API calls (9): `GET /sterilization/items`, `PUT /sterilization/items/{id}`, `POST /sterilization/items`, `POST /sterilization/items/{id}/retire`, `GET /sterilization/traceability/items/{itemId}`, `POST /sterilization/items/{id}/clean`, `POST /sterilization/items/{id}/use`, `POST /sterilization/items/{id}/lubricate`, `GET /appointments`

#### 66. `/sterilization/cycles` — SterilizationCyclesComponent
`features/sterilization/sterilization-cycles.component.ts` · 1 component files, 381 lines · guards: onboardingGuard, authGuard, permissionGuard('STERILIZATION_MANAGE')

- [ ] Actions (10): `autoclavesOpen`, `openNew`, `open`, `record`, `detail`, `create`, `pick`, `creating`, `editAutoclave`, `saveAutoclave`
- [ ] Form fields (13): `autoclaveId`, `result`, `controlNote`, `form.value().autoclaveId`, `form.value().program`, `form.value().controlType`, `form.value().startedAt`, `form.value().finishedAt`, `form.value().notes`, `autoclave.value().name`, `autoclave.value().model`, `autoclave.value().serialNumber`, `autoclave.value().active`
- [ ] Table columns (7): `#`, `STER.CYCLES.AUTOCLAVE`, `STER.CYCLES.PROGRAM`, `STER.CYCLES.STARTED`, `STER.CYCLES.OPERATOR`, `STER.CYCLES.CONTROL`, `STER.CYCLES.ITEMS`
- [ ] Dialogs (3): `STER.CYCLES.CYCLE`, `STER.CYCLES.NEW`, `STER.CYCLES.AUTOCLAVES`
- [ ] Confirm prompts in (1): `sterilization-cycles`
- [ ] Links out (1): `/patients`
- [ ] API calls (9): `GET /sterilization/cycles`, `GET /sterilization/autoclaves`, `GET /sterilization/cycles/{id}`, `GET /sterilization/cycles/{id}/exposure`, `POST /sterilization/cycles/{id}/control`, `GET /sterilization/items`, `POST /sterilization/cycles`, `PUT /sterilization/autoclaves/{id}`, `POST /sterilization/autoclaves`

#### 67. `/sterilization/trace` — SterilizationTraceComponent
`features/sterilization/sterilization-trace.component.ts` · 1 component files, 112 lines · guards: onboardingGuard, authGuard, permissionGuard('STERILIZATION_MANAGE')

- [ ] Actions (1): `mode`
- [ ] Form fields (1): `itemId`
- [ ] Links out (1): `/patients`
- [ ] API calls (3): `GET /sterilization/items`, `GET /sterilization/traceability/patients/{patientId}`, `GET /sterilization/traceability/items/{itemId}`

#### 68. `/sterilization/endo` — SterilizationEndoComponent
`features/sterilization/sterilization-endo.component.ts` · 2 component files, 410 lines · guards: onboardingGuard, authGuard, permissionGuard('STERILIZATION_MANAGE')

- [ ] Actions (15): `modelsOpen`, `openAdd`, `openDiscard`, `addFiles`, `adding`, `discard`, `discarding`, `editModel`, `saveModel`, `addToCycle.emit`, `run`, `use`, `using`, `lubricate`, `lubricating`
- [ ] Form fields (11): `modelId`, `quantity`, `reason`, `model.value().name`, `model.value().brand`, `model.value().sizeTaper`, `model.value().maxUses`, `model.value().active`, `appointmentId`, `note`, `product`
- [ ] Table columns (8): `STER.ENDO.MODEL`, `STER.ENDO.USES`, `STER.ENDO.WEAR`, `COMMON.ACTIONS`, `COMMON.NAME`, `STER.ENDO.BRAND`, `STER.ENDO.SIZE_TAPER`, `STER.ENDO.MAX_USES`
- [ ] Dialogs (5): `STER.ENDO.ADD_FILES`, `STER.ENDO.DISCARD`, `STER.ENDO.MODELS`, `STER.USE.TITLE`, `STER.LUB.TITLE`
- [ ] Confirm prompts in (1): `sterilization-endo`
- [ ] API calls (10): `GET /endo/kits`, `GET /endo/models`, `POST /endo/kits/{kitItemId}/files`, `POST /endo/files/{fileId}/discard`, `PUT /endo/models/{id}`, `POST /endo/models`, `POST /sterilization/items/{id}/clean`, `POST /sterilization/items/{id}/use`, `POST /sterilization/items/{id}/lubricate`, `GET /appointments`

#### 69. `/finance` — FinanceLayoutComponent
`features/finance/finance-layout.component.ts` · 1 component files, 23 lines · guards: onboardingGuard, authGuard, permissionGuard('FINANCE_VIEW', 'BILLING_READ')
- [x] Done 1 Dec 2026 in the reference's Finance layout. New first tab and route `/finance/invoices` (needs BILLING_READ): title "Finance, X billed", folder tabs All / Paid / Pending / Overdue, the collected, pending and overdue money bar, the invoices table (patient and what for, number, issued, due, amount, status), and a payment panel for the selected invoice with "Mark as paid" (records a payment of the balance through the existing payment call, with a method choice) and "Open the invoice". "Issue invoice" opens the existing invoice form. Overdue means unpaid and past its due date; drafts and cancelled invoices appear only under All. The eight existing finance screens stay as the tabs after it, unchanged. `/finance` now opens on Invoices for anyone who may read billing; `finance-pages.spec.ts` was updated for that. The reference's "Send payment link" has no ERP equivalent. Seen signed in with 46 invoices. Not clicked: Mark as paid.

#### 70. `/finance/dashboard` — FinanceDashboardComponent
`features/finance/pages/finance-dashboard.component.ts` · 1 component files, 168 lines · guards: onboardingGuard, authGuard, permissionGuard('FINANCE_VIEW', 'BILLING_READ'), permissionGuard('FINANCE_VIEW')

- [ ] Exports / print (1): `export menu (finance-dashboard)`
- [ ] Charts (1): `ApexCharts`
- [ ] API calls (1): `GET /finance/dashboard`

#### 71. `/finance/collections` — CollectionsComponent
`features/finance/pages/collections.component.ts` · 1 component files, 108 lines · guards: onboardingGuard, authGuard, permissionGuard('FINANCE_VIEW', 'BILLING_READ'), permissionGuard('FINANCE_VIEW')

- [ ] Form fields (2): `method`, `practitionerId`
- [ ] Table columns (6): `ACC.COL.DATE`, `COMMON.PATIENT`, `ACC.COL.METHOD`, `COMMON.PRACTITIONER`, `ACC.COL.AMOUNT`, `ACC.COL.AVAILABLE`
- [ ] Links out (1): `/patients`
- [ ] API calls (1): `GET /finance/collections`

#### 72. `/finance/cash` — CashClosingComponent
`features/finance/pages/cash-closing.component.ts` · 1 component files, 189 lines · guards: onboardingGuard, authGuard, permissionGuard('FINANCE_VIEW', 'BILLING_READ'), permissionGuard('FINANCE_VIEW')

- [ ] Actions (3): `go`, `date`, `close`
- [ ] Form fields (3): `date`, `counts()[line.method]`, `notes`
- [ ] Table columns (5): `ACC.COL.METHOD`, `FIN.CASH.EXPECTED`, `FIN.CASH.COUNTED`, `FIN.CASH.DIFFERENCE`, `COMMON.TOTAL`
- [ ] Confirm prompts in (1): `cash-closing`
- [ ] Permission checks (1): `FINANCE_MANAGE`
- [ ] API calls (2): `GET /finance/cash-closing/{date}`, `POST /finance/cash-closing`

#### 73. `/finance/debts` — DebtsComponent
`features/finance/pages/debts.component.ts` · 1 component files, 121 lines · guards: onboardingGuard, authGuard, permissionGuard('FINANCE_VIEW', 'BILLING_READ'), permissionGuard('BILLING_READ')

- [ ] Actions (1): `period`
- [ ] Form fields (3): `searchInput`, `debtOnly`, `sort`
- [ ] Table columns (8): `COMMON.PATIENT`, `COMMON.PHONE`, `FIN.DEBT.FEES`, `FIN.DEBT.PAID`, `ACC.COL.BALANCE`, `FIN.DEBT.CREDIT`, `FIN.DEBT.LAST_INVOICE`, `FIN.DEBT.LAST_PAYMENT`
- [ ] Exports / print (2): `export menu (debts)`, `exportQuery`
- [ ] Links out (1): `/patients`
- [ ] API calls (1): `GET /finance/debts`

#### 74. `/finance/instalments` — InstalmentsComponent
`features/finance/pages/instalments.component.ts` · 1 component files, 118 lines · guards: onboardingGuard, authGuard, permissionGuard('FINANCE_VIEW', 'BILLING_READ'), permissionGuard('BILLING_READ')

- [ ] Actions (3): `open`, `submit`, `paying`
- [ ] Form fields (3): `until`, `form.value().amount`, `form.value().method`
- [ ] Table columns (5): `COMMON.PATIENT`, `ACC.PLAN.COL.SEQ`, `ACC.PLAN.COL.DUE`, `ACC.COL.BALANCE`, `COMMON.ACTIONS`
- [ ] Dialogs (1): `ACC.PLAN.PAY_TITLE`
- [ ] Permission checks (1): `BILLING_WRITE`
- [ ] Links out (1): `/patients`
- [ ] API calls (2): `GET /payment-plans/due`, `POST /payment-plans/instalments/{instalmentId}/pay`

#### 75. `/finance/cheques` — ChequesComponent
`features/finance/pages/cheques.component.ts` · 1 component files, 221 lines · guards: onboardingGuard, authGuard, permissionGuard('FINANCE_VIEW', 'BILLING_READ'), permissionGuard('BILLING_READ')

- [ ] Actions (9): `status`, `openNew`, `act`, `openReject`, `release`, `create`, `creating`, `reject`, `rejecting`
- [ ] Form fields (9): `guaranteeOnly`, `dueTo`, `form.value().number`, `form.value().bank`, `form.value().amount`, `form.value().dueDate`, `form.value().drawerName`, `form.value().notes`, `reason`
- [ ] Table columns (7): `FIN.CHQ.NUMBER`, `FIN.CHQ.DRAWER`, `ACC.COL.AMOUNT`, `ACC.PLAN.COL.DUE`, `COMMON.STATUS`, `COMMON.ACTIONS`, `COMMON.TOTAL`
- [ ] Dialogs (2): `FIN.CHQ.NEW`, `FIN.CHQ.REJECT_TITLE`
- [ ] Confirm prompts in (1): `cheques`
- [ ] Permission checks (1): `FINANCE_MANAGE`
- [ ] Links out (1): `/patients`
- [ ] API calls (4): `GET /cheques`, `POST /cheques`, `POST /cheques/{id}/{action}`, `DELETE /cheques/{id}`

#### 76. `/finance/expenses` — ExpensesComponent
`features/finance/pages/expenses.component.ts` · 1 component files, 394 lines · guards: onboardingGuard, authGuard, permissionGuard('FINANCE_VIEW', 'BILLING_READ'), permissionGuard('FINANCE_VIEW')

- [ ] Actions (14): `openCategories`, `openNew`, `viewReceipt`, `openPay`, `openEdit`, `attach`, `cancel`, `save`, `editing`, `pay`, `paying`, `editCategory`, `saveCategory`, `categoriesOpen`
- [ ] Form fields (19): `categoryId`, `status`, `search`, `form.value().expenseDate`, `form.value().categoryId`, `form.value().amount`, `form.value().payee`, `form.value().dueDate`, `form.value().recurrence`, `form.value().description`, `form.value().notes`, `payForm.value().paidDate`, `payForm.value().method`, `category.value().nameFr`, `category.value().nameEn`, `category.value().nameAr`, `category.value().kind`, `category.value().displayOrder`, `category.value().active`
- [ ] Table columns (9): `ACC.COL.DATE`, `FIN.EXP.CATEGORY`, `FIN.EXP.PAYEE`, `ACC.COL.AMOUNT`, `ACC.PLAN.COL.DUE`, `COMMON.STATUS`, `COMMON.ACTIONS`, `COMMON.NAME`, `FIN.EXP.KIND`
- [ ] Dialogs (3): `FIN.EXP.EDIT`, `FIN.EXP.MARK_PAID`, `FIN.EXP.CATEGORIES`
- [ ] Confirm prompts in (1): `expenses`
- [ ] Exports / print (2): `export menu (expenses)`, `exportQuery`
- [ ] Permission checks (1): `EXPENSES_MANAGE`
- [ ] API calls (9): `GET /finance/expenses`, `GET /finance/expenses/categories`, `PUT /finance/expenses/{id}`, `POST /finance/expenses`, `POST /finance/expenses/{id}/pay`, `POST /finance/expenses/{id}/cancel`, `POST /finance/expenses/{id}/receipt`, `PUT /finance/expenses/categories/{id}`, `POST /finance/expenses/categories`

#### 77. `/finance/tax-documents` — TaxDocumentsComponent
`features/finance/pages/tax-documents.component.ts` · 1 component files, 241 lines · guards: onboardingGuard, authGuard, permissionGuard('FINANCE_VIEW', 'BILLING_READ'), permissionGuard('BILLING_READ')

- [ ] Actions (7): `openIssue`, `view`, `act`, `duplicate`, `voidDoc`, `issue`, `issuing`
- [ ] Form fields (8): `kind`, `status`, `duplicatesOnly`, `invoiceId`, `newKind`, `practitionerId`, `lang`, `notes`
- [ ] Table columns (8): `ACC.COL.NUMBER`, `COMMON.TYPE`, `COMMON.PATIENT`, `ACC.COL.AMOUNT`, `FIN.TAX.ISSUED`, `FIN.TAX.DELIVERED`, `COMMON.STATUS`, `COMMON.ACTIONS`
- [ ] Dialogs (1): `FIN.TAX.ISSUE`
- [ ] Confirm prompts in (1): `tax-documents`
- [ ] Exports / print (2): `export menu (tax-documents)`, `exportQuery`
- [ ] Permission checks (2): `BILLING_WRITE`, `FINANCE_MANAGE`
- [ ] Links out (1): `/patients`
- [ ] API calls (5): `GET /tax-documents`, `GET /patients/{patientId}/account`, `POST /tax-documents`, `POST /tax-documents/{id}/{action}`, `POST /tax-documents/{id}/duplicate`

#### 78. `/billing/invoices` — InvoiceListComponent
`features/billing/pages/invoice-list/invoice-list.component.ts` · 1 component files, 296 lines · guards: onboardingGuard, authGuard

- [ ] Actions (2): `open`, `clearFilters`
- [ ] Form fields (2): `query`, `statusFilter`
- [ ] Table columns (6): `BILLING.INVOICE_NUMBER`, `PATIENTS.NAME`, `COMMON.STATUS`, `COMMON.DATE`, `COMMON.AMOUNT`, `COMMON.ACTIONS`
- [ ] Exports / print (1): `downloadPdf`
- [ ] API calls (1): `POST /invoices/{id}/issue`

#### 79. `/billing/invoices/create` — InvoiceCreateComponent
`features/billing/pages/invoice-create/invoice-create.component.ts` · 1 component files, 840 lines · guards: onboardingGuard, authGuard

- [ ] Actions (4): `addLine`, `removeLine`, `paymentChoice`, `saveInvoice`
- [ ] Form fields (13): `selectedTreatmentToAdd`, `line.treatmentId`, `line.actCode`, `line.label`, `line.quantity`, `line.unitPrice`, `line.discountPct`, `notes`, `singleDeadline`, `instalmentCount`, `frequency`, `firstDeadline`, `part.dueDate`
- [ ] API calls (7): `POST /invoices`, `GET /patients/{id}`, `GET /quotes/{id}`, `POST /quotes/{id}/invoice`, `GET /patients/{patientId}/treatments`, `POST /patients/{patientId}/treatments`, `GET /stock/treatments`

#### 80. `/billing/quotes` — QuoteListComponent
`features/billing/pages/quote-list/quote-list.component.ts` · 1 component files, 101 lines · guards: onboardingGuard, authGuard

- [ ] Actions (1): `filter`
- [ ] Table columns (7): `QUOTE.COL.NUMBER`, `QUOTE.COL.PATIENT`, `QUOTE.COL.DATE`, `QUOTE.COL.VALID`, `COMMON.STATUS`, `QUOTE.COL.TOTAL`, `QUOTE.COL.TO_INVOICE`
- [ ] Links out (1): `/patients`
- [ ] API calls (1): `GET /quotes`

#### 81. `/billing/invoices/:id` — InvoiceDetailComponent
`features/billing/pages/invoice-detail/invoice-detail.component.ts` · 1 component files, 654 lines · guards: onboardingGuard, authGuard

- [ ] Actions (5): `downloadPdf`, `send`, `issue`, `showPaymentForm`, `recordPayment`
- [ ] Form fields (3): `paymentAmount`, `paymentMethod`, `paymentRef`
- [ ] Table columns (8): `BILLING.FORM.DESCRIPTION`, `BILLING.FORM.QTY`, `BILLING.FORM.UNIT_PRICE`, `BILLING.FORM.DISCOUNT`, `COMMON.TOTAL`, `BILLING.PAYMENT_TERMS.DEADLINE`, `COMMON.AMOUNT`, `COMMON.STATUS`
- [ ] Exports / print (1): `downloadPdf`
- [ ] API calls (3): `POST /invoices/{id}/issue`, `GET /invoices/{id}`, `POST /invoices/{invoiceId}/payments`

#### 82. `/stock` — StockDashboardComponent
`features/stock/pages/stock-dashboard/stock-dashboard.component.ts` · 2 component files, 1362 lines · guards: onboardingGuard, authGuard

- [x] Actions (20): `openAddModal`, `activeTab`, `sortCatalog`, `openAdjustmentModal`, `openEditModal`, `deleteItem`, `sortMovements`, `openAddSupplierModal`, `openEditSupplierModal`, `deleteSupplier`, `cancelReconciliation`, `saveDraftCounts`, `postReconciliation`, `startCountSession`, `closeItemModal`, `saveItem`, `closeAdjustmentModal`, `saveAdjustment`, `closeSupplierModal`, `saveSupplier`
- [x] Form fields (25): `catalogSearchValue`, `catalogCategory`, `movSearchValue`, `movType`, `physicalCountsMap[line.stockItem.id].physicalQuantity`, `physicalCountsMap[line.stockItem.id].notes`, `reconciliationNotes`, `itemForm.name`, `itemForm.sku`, `itemForm.category`, `selectedSupplierId`, `itemForm.currentStock`, `itemForm.minimumStock`, `itemForm.purchasePrice`, `itemForm.unitSize`, `itemForm.unitOfMeasure`, `itemForm.usesPerUnit`, `itemForm.decimalSupported`, `adjustmentQty`, `adjustmentReason`, `supplierForm.name`, `supplierForm.contactName`, `supplierForm.email`, `supplierForm.phone`, `supplierForm.address`
- [x] Table columns (32): `STOCK.UI.SKU_CODE`, `STOCK.UI.ITEM_NAME`, `STOCK.UI.CATEGORY`, `STOCK.UI.AVAILABLE`, `STOCK.UI.UNIT_COST`, `STOCK.UI.USAGE_COST`, `STOCK.UI.SUPPLIER`, `COMMON.ACTIONS`, `STOCK.UI.TIMESTAMP`, `STOCK.UI.ITEM_AND_CODE`, `COMMON.TYPE`, `STOCK.UI.QTY_DELTA`, `STOCK.UI.BEFORE`, `STOCK.UI.AFTER`, `STOCK.UI.SOURCE_REF`, `COMMON.NOTES`, `STOCK.UI.COMPANY`, `STOCK.UI.CONTACT_PERSON`, `STOCK.UI.EMAIL`, `STOCK.UI.PHONE`, `STOCK.UI.ADDRESS`, `STOCK.UI.SKU`, `STOCK.UI.THEORETICAL`, `STOCK.UI.PHYSICAL`, `STOCK.UI.QTY_VARIANCE`, `STOCK.UI.UNIT_PRICE`, `STOCK.UI.COST_VARIANCE`, `STOCK.UI.REMARKS`, `STOCK.UI.COUNT_ID`, `COMMON.STATUS`, `STOCK.UI.FROZEN_DATE`, `STOCK.UI.VALIDATED_BY`
- [x] Dialogs (1): `stock-dashboard dialog`
- [x] Confirm prompts in (1): `stock-dashboard`
- [x] API calls (15): `GET /stock/suppliers`, `GET /stock/items`, `GET /stock/movements`, `GET /stock/count-sessions`, `POST /stock/count-sessions`, `PUT /stock/count-sessions/{id}/lines`, `POST /stock/count-sessions/{id}/validate`, `POST /stock/count-sessions/{id}/cancel`, `PUT /stock/items/{id}`, `POST /stock/items`, `DELETE /stock/items/{id}`, `POST /stock/items/{itemId}/adjustment`, `PUT /stock/suppliers/{id}`, `POST /stock/suppliers`, `DELETE /stock/suppliers/{id}`
- Done 1 Dec 2026 in the reference's Inventory layout: title "Stock, N materials", folder tabs (all materials, low stock, then the ERP's movements, suppliers and stock count), a stock table (material, on hand, reorder point, days of cover, supplier, status) with low stock in ember, a consumption-log panel from the movements that took stock out, and a "Reorder N low items" pill that opens procurement. Kept: add, edit, adjust and delete with their dialogs, search, category filter, every sort (the three without a column of their own are in a sort list), and the three other tabs unchanged inside. Days of cover is computed from the last 30 days of loaded movements and shows a dash when nothing left the shelf. Seen signed in with 29 items; the local data has no outgoing movements, so the log and days of cover were empty. Not opened: the movements, suppliers and stock-count tabs, and the dialogs.

#### 83. `/stock/procurement` — PurchaseOrdersComponent
`features/stock/pages/purchase-orders/purchase-orders.component.ts` · 2 component files, 877 lines · guards: onboardingGuard, authGuard

- [ ] Actions (16): `openCreatePOModal`, `activeTab`, `markAsSent`, `openReceiveModal`, `deletePO`, `onGrniSelectChange`, `registerVendorInvoice`, `closeCreatePOModal`, `onSupplierChange`, `addPOLine`, `onPOItemChange`, `calculatePOTotal`, `removePOLine`, `savePO`, `closeReceiveModal`, `confirmReceipt`
- [ ] Form fields (16): `selectedGrniId`, `vendorInvoiceNumber`, `vendorInvoiceDate`, `vendorInvoiceAmount`, `vendorInvoicePaymentTerms`, `vendorInvoiceNotes`, `newPOSupplierId`, `line.stockItem`, `line.quantityOrdered`, `line.unitPrice`, `dnNumber`, `receivedByClinician`, `line.quantityReceived`, `line.batchNumber`, `line.expiryDate`, `dnNotes`
- [ ] Dialogs (1): `purchase-orders dialog`
- [ ] Confirm prompts in (1): `purchase-orders`
- [ ] API calls (12): `GET /stock/purchase-orders`, `GET /stock/delivery-notes`, `GET /stock/suppliers`, `GET /stock/items`, `GET /stock/delivery-notes/open-grni`, `GET /stock/vendor-invoices`, `POST /stock/vendor-invoices`, `POST /stock/purchase-orders`, `PUT /stock/purchase-orders/{id}/status`, `DELETE /stock/purchase-orders/{id}`, `POST /stock/delivery-notes`, `POST /stock/delivery-notes/{id}/receive`

#### 84. `/stock/direct-sales` — SalesOrdersComponent
`features/stock/pages/sales-orders/sales-orders.component.ts` · 2 component files, 369 lines · guards: onboardingGuard, authGuard

- [ ] Actions (10): `openCreateSOModal`, `confirmSale`, `cancelSale`, `deleteSale`, `closeCreateSOModal`, `addSOLine`, `onItemChange`, `calculateSOTotal`, `removeSOLine`, `saveSO`
- [ ] Form fields (3): `line.stockItem`, `line.quantity`, `line.unitPrice`
- [ ] Dialogs (1): `sales-orders dialog`
- [ ] Confirm prompts in (1): `sales-orders`
- [ ] API calls (6): `GET /stock/sales-orders`, `GET /stock/items`, `POST /stock/sales-orders`, `POST /stock/sales-orders/{id}/confirm`, `POST /stock/sales-orders/{id}/cancel`, `DELETE /stock/sales-orders/{id}`

#### 85. `/stock/treatment-sessions` — TreatmentSessionsComponent
`features/stock/pages/treatment-sessions/treatment-sessions.component.ts` · 2 component files, 663 lines · guards: onboardingGuard, authGuard

- [ ] Actions (16): `openLogModal`, `openDraftEditModal`, `finalizeInvoice`, `cancelInvoice`, `deleteInvoice`, `closeLogModal`, `toggleFace`, `initializeDraft`, `addExtraConsumable`, `onConsumableItemChange`, `recalculateDraftTotals`, `removeDraftConsumable`, `addDiscountLine`, `removeDiscountLine`, `saveDraftSession`, `finalizeSessionFromModal`
- [ ] Form fields (8): `logPatientId`, `logTreatmentId`, `c.stockItem`, `c.actualQuantity`, `d.target`, `d.type`, `d.value`, `d.reason`
- [ ] Dialogs (1): `treatment-sessions dialog`
- [ ] Confirm prompts in (1): `treatment-sessions`
- [ ] API calls (11): `GET /stock/treatment-invoices`, `GET /stock/treatments`, `GET /stock/items`, `GET /stock/treatments/{treatmentId}/price`, `POST /stock/treatment-invoices/draft`, `POST /stock/treatment-invoices`, `PUT /stock/treatment-invoices/{id}`, `POST /stock/treatment-invoices/{id}/finalize`, `POST /stock/treatment-invoices/{id}/cancel`, `DELETE /stock/treatment-invoices/{id}`, `GET /patients`

#### 86. `/stock` — StockInsightsLayoutComponent
`features/warehouse-insights/stock-insights-layout.component.ts` · 1 component files, 49 lines · guards: onboardingGuard, authGuard, permissionGuard('ANALYTICS_VIEW')


#### 87. `/stock/leakage` — LeakageReportComponent
`features/warehouse-insights/leakage-report.component.ts` · 1 component files, 201 lines · guards: onboardingGuard, authGuard, permissionGuard('ANALYTICS_VIEW')

- [ ] Same component as row 60: one re-skin, verified under both routes.

#### 88. `/stock/forecast` — OrderForecastComponent
`features/warehouse-insights/order-forecast.component.ts` · 1 component files, 145 lines · guards: onboardingGuard, authGuard, permissionGuard('ANALYTICS_VIEW')

- [ ] Same component as row 61: one re-skin, verified under both routes.

#### 89. `/treatments` — TreatmentsListComponent
`features/treatments/pages/treatments-list/treatments-list.component.ts` · 1 component files, 487 lines · guards: onboardingGuard, authGuard

- [x] Actions (11): `openAddModal`, `openEditModal`, `deleteTreatment`, `toggleExpanded`, `closeModal`, `clearAct`, `pickAct`, `addConsumableLine`, `onItemChange`, `removeConsumableLine`, `saveTreatment`
- [x] Form fields (9): `form.code`, `form.basePrice`, `form.type`, `faceTariff[n]`, `form.name`, `ngapQuery`, `form.actCoefficient`, `c.stockItem`, `c.quantityUsed`
- [x] Dialogs (1): `treatments-list dialog`
- [x] Confirm prompts in (1): `treatments-list`
- [x] API calls (5): `GET /stock/treatments`, `GET /stock/items`, `PUT /stock/treatments/{id}`, `POST /stock/treatments`, `DELETE /stock/treatments/{id}`
- Done 1 Dec 2026 in the reference's Treatments layout: title "Treatments, N in catalog", folder tabs by type, a catalogue table (treatment, category, NGAP act, price, material cost, margin %), and a consumptions panel for the selected treatment (price, material cost, margin, cost share strip, quantity steppers with live cost and margin, Save quantities through the existing update call). Kept: add, edit and delete with their dialog and every field. The reference's Duration column has no ERP source; the NGAP act takes its place. Seen signed in with 13 treatments. Not clicked: steppers, save, edit, delete.
