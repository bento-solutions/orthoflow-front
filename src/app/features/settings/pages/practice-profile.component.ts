import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ApiErrors } from '../../../core/services/api-error.service';
import { PracticeProfileInput, PracticeProfileService } from '../../../core/services/practice-profile.service';
import { ToastService } from '../../../core/services/toast.service';
import { PermissionService } from '../../../core/services/permission.service';
import { formState } from '../../../core/utils/form-state';
import { missingForDocuments, profileFieldLabels } from '../../../core/utils/profile-fields';
import { IconComponent } from '../../../shared/ui/icon.component';
import { LoaderComponent } from '../../../shared/ui/loader.component';

type Form = {
  name: string; legalName: string; ice: string; taxId: string; patente: string; rc: string; cnssNumber: string; rib: string; inpe: string;
  address: string; city: string; phone: string; email: string; website: string; googleMapsUrl: string; currency: string; timezone: string; defaultLanguage: string;
  quoteValidityDays: string;
};

const TIMEZONES = ['Africa/Casablanca', 'Europe/Paris', 'Europe/Madrid', 'Africa/Algiers', 'Africa/Tunis', 'UTC'];
const CURRENCIES = ['MAD', 'EUR', 'USD'];

const fromProfile = (p: Partial<Record<keyof Form, string | number | undefined>> & Partial<Record<Exclude<keyof Form, 'quoteValidityDays'>, string>>): Form => ({
  name: p.name ?? '', legalName: p.legalName ?? '', ice: p.ice ?? '', taxId: p.taxId ?? '', patente: p.patente ?? '', rc: p.rc ?? '', cnssNumber: p.cnssNumber ?? '',
  rib: p.rib ?? '', inpe: p.inpe ?? '', address: p.address ?? '', city: p.city ?? '', phone: p.phone ?? '', email: p.email ?? '', website: p.website ?? '',
  googleMapsUrl: p.googleMapsUrl ?? '',
  currency: p.currency ?? 'MAD', timezone: p.timezone ?? 'Africa/Casablanca', defaultLanguage: p.defaultLanguage ?? 'fr',
  quoteValidityDays: p.quoteValidityDays != null ? String(p.quoteValidityDays) : '90',
});

/**
 * The clinic's identity: the header and legal footer of every printed document. Held on the server so every
 * station agrees. Invoices, fee notes, care forms and prescriptions are refused while it lacks what they must
 * carry, so the page says up front which fields each of them still needs.
 */
@Component({
  selector: 'app-practice-profile',
  standalone: true,
  imports: [LoaderComponent, FormsModule, TranslateModule, IconComponent],
  template: `
    @if (loading()) { <div class="card card-pad"><app-loader block class="min-h-[24rem]" /></div> } @else {
    <form class="space-y-6" (ngSubmit)="save()">
      @if (documentGaps().length) {
        <div class="flex items-start gap-3 rounded-lg border border-caution-200 bg-caution-50 px-4 py-3 text-sm text-caution-800" role="status">
          <app-icon name="alert-triangle" [size]="18" class="mt-0.5 shrink-0" />
          <div>
            <p class="font-semibold">{{ 'SET.PROFILE.DOCS_TITLE' | translate }}</p>
            <ul class="mt-1 space-y-0.5">
              @for (gap of documentGaps(); track gap.key) {
                <li>{{ gap.key | translate: { fields: gap.fields } }}</li>
              }
            </ul>
            <p class="mt-1 text-caution-700">{{ 'SET.PROFILE.DOCS_HINT' | translate }}</p>
          </div>
        </div>
      }
      <section class="card card-pad">
        <h2 class="mb-1 text-lg font-bold text-ink-900">{{ 'SET.PROFILE.IDENTITY' | translate }}</h2>
        <p class="mb-4 text-sm text-ink-500">{{ 'SET.PROFILE.IDENTITY_HINT' | translate }}</p>
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="flex items-center gap-4 sm:col-span-2">
            <div class="grid h-20 w-28 shrink-0 place-items-center overflow-hidden rounded-md border border-ink-200 bg-white">
              @if (profile.logoUrl()) { <img [src]="profile.logoUrl()" alt="" class="max-h-full max-w-full object-contain" /> }
              @else { <span class="text-xs text-ink-500">{{ 'SET.PROFILE.NO_LOGO' | translate }}</span> }
            </div>
            <div>
              <label class="btn btn-secondary btn-sm cursor-pointer">
                {{ 'SET.PROFILE.CHOOSE_LOGO' | translate }}
                <input type="file" class="sr-only" accept="image/png,image/jpeg" (change)="logoChosen($event)" />
              </label>
              <p class="hint mt-1">{{ 'SET.PROFILE.LOGO_HINT' | translate }}</p>
            </div>
          </div>
          <label class="field"><span class="label label-required">{{ 'SET.PROFILE.NAME' | translate }}</span>
            <input class="input" name="name" required maxlength="200" [ngModel]="f.value().name" (ngModelChange)="f.set('name', $event)" /></label>
          <label class="field"><span class="label">{{ 'SET.PROFILE.LEGAL_NAME' | translate }}</span>
            <input class="input" name="legalName" maxlength="200" [ngModel]="f.value().legalName" (ngModelChange)="f.set('legalName', $event)" /></label>
          <label class="field sm:col-span-2"><span class="label">{{ 'SET.PROFILE.ADDRESS' | translate }}</span>
            <input class="input" name="address" maxlength="500" [ngModel]="f.value().address" (ngModelChange)="f.set('address', $event)" /></label>
          <label class="field"><span class="label">{{ 'SET.PROFILE.CITY' | translate }}</span>
            <input class="input" name="city" maxlength="100" [ngModel]="f.value().city" (ngModelChange)="f.set('city', $event)" /></label>
          <label class="field"><span class="label">{{ 'SET.PROFILE.PHONE' | translate }}</span>
            <input class="input" name="phone" maxlength="40" [ngModel]="f.value().phone" (ngModelChange)="f.set('phone', $event)" /></label>
          <label class="field"><span class="label">{{ 'COMMON.EMAIL' | translate }}</span>
            <input class="input" type="email" name="email" maxlength="255" [ngModel]="f.value().email" (ngModelChange)="f.set('email', $event)" /></label>
          <label class="field"><span class="label">{{ 'SET.PROFILE.WEBSITE' | translate }}</span>
            <input class="input" name="website" maxlength="255" [ngModel]="f.value().website" (ngModelChange)="f.set('website', $event)" /></label>
          <label class="field sm:col-span-2"><span class="label">{{ 'SET.PROFILE.GOOGLE_MAPS_URL' | translate }}</span>
            <input class="input" type="url" name="googleMapsUrl" maxlength="500" placeholder="https://maps.app.goo.gl/..." [ngModel]="f.value().googleMapsUrl" (ngModelChange)="f.set('googleMapsUrl', $event)" />
            <span class="hint">{{ 'SET.PROFILE.GOOGLE_MAPS_URL_HINT' | translate }}</span></label>
        </div>
      </section>

      <section class="card card-pad">
        <h2 class="mb-1 text-lg font-bold text-ink-900">{{ 'SET.PROFILE.LEGAL' | translate }}</h2>
        <p class="mb-4 text-sm text-ink-500">{{ 'SET.PROFILE.LEGAL_HINT' | translate }}</p>
        <div class="grid gap-4 sm:grid-cols-3">
          <label class="field"><span class="label">ICE</span><input class="input mono" name="ice" maxlength="30" [ngModel]="f.value().ice" (ngModelChange)="f.set('ice', $event)" /></label>
          <label class="field"><span class="label">IF</span><input class="input mono" name="taxId" maxlength="30" [ngModel]="f.value().taxId" (ngModelChange)="f.set('taxId', $event)" /></label>
          <label class="field"><span class="label">{{ 'SET.PROFILE.RC' | translate }}</span><input class="input mono" name="rc" maxlength="30" [ngModel]="f.value().rc" (ngModelChange)="f.set('rc', $event)" /></label>
          <label class="field"><span class="label">{{ 'SET.PROFILE.PATENTE' | translate }}</span><input class="input mono" name="patente" maxlength="30" [ngModel]="f.value().patente" (ngModelChange)="f.set('patente', $event)" /></label>
          <label class="field"><span class="label">CNSS</span><input class="input mono" name="cnssNumber" maxlength="30" [ngModel]="f.value().cnssNumber" (ngModelChange)="f.set('cnssNumber', $event)" /></label>
          <label class="field"><span class="label">INPE</span><input class="input mono" name="inpe" maxlength="20" [ngModel]="f.value().inpe" (ngModelChange)="f.set('inpe', $event)" /></label>
          <label class="field"><span class="label">RIB</span><input class="input mono" name="rib" maxlength="40" [ngModel]="f.value().rib" (ngModelChange)="f.set('rib', $event)" /></label>
        </div>
      </section>

      <section class="card card-pad">
        <h2 class="mb-4 text-lg font-bold text-ink-900">{{ 'SET.PROFILE.REGIONAL' | translate }}</h2>
        <div class="grid gap-4 sm:grid-cols-3">
          <label class="field"><span class="label">{{ 'SET.PROFILE.CURRENCY' | translate }}</span>
            <select class="select" name="currency" [ngModel]="f.value().currency" (ngModelChange)="f.set('currency', $event)">
              @for (c of currencies; track c) { <option [value]="c">{{ c }}</option> }
            </select></label>
          <label class="field"><span class="label">{{ 'SET.PROFILE.TIMEZONE' | translate }}</span>
            <select class="select" name="timezone" [ngModel]="f.value().timezone" (ngModelChange)="f.set('timezone', $event)">
              @for (t of timezones; track t) { <option [value]="t">{{ t }}</option> }
            </select></label>
          <label class="field"><span class="label">{{ 'SET.PROFILE.DEFAULT_LANGUAGE' | translate }}</span>
            <select class="select" name="defaultLanguage" [ngModel]="f.value().defaultLanguage" (ngModelChange)="f.set('defaultLanguage', $event)">
              <option value="fr" lang="fr">Français</option><option value="en" lang="en">English</option><option value="ar" lang="ar">العربية</option>
            </select>
            <span class="hint">{{ 'SET.PROFILE.DEFAULT_LANGUAGE_HINT' | translate }}</span></label>
          <label class="field"><span class="label">{{ 'SET.PROFILE.QUOTE_VALIDITY' | translate }}</span>
            <input class="input" type="number" min="1" max="730" step="1" name="quoteValidityDays" [ngModel]="f.value().quoteValidityDays" (ngModelChange)="f.set('quoteValidityDays', '' + ($event ?? ''))" />
            <span class="hint">{{ 'SET.PROFILE.QUOTE_VALIDITY_HINT' | translate }}</span></label>
        </div>
      </section>

      <div class="flex justify-end">
        <button type="submit" class="btn btn-primary" [disabled]="saving() || !f.value().name.trim()">{{ 'COMMON.SAVE' | translate }}</button>
      </div>
    </form>
    }
  `,
})
export class PracticeProfileComponent {
  private readonly translate = inject(TranslateService);
  protected readonly profile = inject(PracticeProfileService);
  private readonly errors = inject(ApiErrors);
  private readonly toast = inject(ToastService);
  private readonly permissions = inject(PermissionService);

  protected readonly currencies = CURRENCIES;
  protected readonly timezones = TIMEZONES;
  protected readonly f = formState<Form>(fromProfile({}));
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  /** What each kind of legal document still needs, from what is typed now, before the server refuses one. */
  protected readonly documentGaps = computed(() => {
    const missing = missingForDocuments(this.f.value());
    return [
      { key: 'SET.PROFILE.DOCS_FINANCIAL', fields: missing.financial },
      { key: 'SET.PROFILE.DOCS_PRESCRIPTION', fields: missing.prescription },
    ].filter(g => g.fields.length).map(g => ({ key: g.key, fields: profileFieldLabels(g.fields, this.translate) }));
  });

  constructor() {
    void this.profile.refresh().then(() => {
      const p = this.profile.profile();
      if (p) {
        this.f.reset(fromProfile(p));
      }
    }).finally(() => this.loading.set(false));
  }

  protected async save(): Promise<void> {
    const v = this.f.value();
    const blank = (s: string) => (s.trim() === '' ? undefined : s.trim());
    const input: PracticeProfileInput = {
      name: v.name.trim(), legalName: blank(v.legalName), ice: blank(v.ice), taxId: blank(v.taxId), patente: blank(v.patente), rc: blank(v.rc),
      cnssNumber: blank(v.cnssNumber), rib: blank(v.rib), inpe: blank(v.inpe), address: blank(v.address), city: blank(v.city), phone: blank(v.phone),
      email: blank(v.email), website: blank(v.website), googleMapsUrl: blank(v.googleMapsUrl), currency: v.currency, timezone: v.timezone, defaultLanguage: v.defaultLanguage as 'fr' | 'en' | 'ar',
      logoFileId: this.profile.profile()?.logoFileId,
      quoteValidityDays: validity(v.quoteValidityDays),
    };
    this.saving.set(true);
    try {
      await this.profile.save(input);
      // The clinic may have moved to another time zone: `/me` carries its clock.
      await this.permissions.load();
      this.toast.success(this.translate.instant('COMMON.SAVED'));
    } catch (error) {
      this.errors.report(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async logoChosen(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    if (file.size > 500 * 1024) {
      this.toast.error(this.translate.instant('SET.LOGO_TOO_BIG'));
      return;
    }
    try {
      await this.profile.uploadLogo(file);
      this.toast.success(this.translate.instant('COMMON.SAVED'));
    } catch (error) {
      this.errors.report(error);
    }
  }
}

/** Days a new devis stays valid; anything out of range keeps the clinic's current setting. */
function validity(text: string): number | undefined {
  const n = Math.round(Number(text));
  return Number.isFinite(n) && n >= 1 && n <= 730 ? n : undefined;
}
