import { ApplicationConfig, Injector, LOCALE_ID, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { TitleStrategy, provideRouter, withNavigationErrorHandler, withPreloading } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TranslateService, provideTranslateParser, provideTranslateService } from '@ngx-translate/core';
import { firstValueFrom, timeout } from 'rxjs';
import { provideTranslateHttpLoader } from '@ngx-translate/http-loader';
import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import localeAr from '@angular/common/locales/ar';

import { routes } from './app.routes';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { serverLanguageInterceptor } from './core/interceptors/server-language.interceptor';
import { screenGuardInterceptor } from './core/assistant/screen-guard';
import { uploadProgressInterceptor } from './core/uploads/upload-progress';
import { PluralParser } from './core/i18n-plural';
import { TranslatedTitleStrategy } from './core/services/page-title.strategy';
import { IdlePreloadStrategy } from './core/services/idle-preload.strategy';
import { openMissingPage } from './core/services/missing-page.service';
import { LanguageService } from './core/services/language.service';
import { environment } from '../environments/environment';

registerLocaleData(localeFr);
registerLocaleData(localeAr);

// LOCALE_ID drives DatePipe/DecimalPipe/CurrencyPipe formatting (thousands
// separators, date order, etc.) and previously stayed at Angular's default
// en-US regardless of the language the user picked — French and Arabic
// users saw "1,500.00" instead of "1 500,00" (audit XI.3). Read the
// persisted choice at bootstrap since LOCALE_ID is a one-time DI token;
// switching language at runtime still requires a reload to reformat pipes,
// same limitation the app already has for direction (dir/RTL) on first paint.
function resolveLocaleId(): string {
  const saved = localStorage.getItem('orthoflow_lang');
  return saved === 'ar' || saved === 'en' ? saved : 'fr';
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Development builds only: drives the voice pipeline without a microphone.
    // The condition is a build-time constant, so a production bundle drops it.
    // Imported on demand: a static import kept the whole voice engine in the first download.
    ...(environment.production ? [] : [provideAppInitializer(() => {
      const injector = inject(Injector);
      return import('./core/voice/testing/voice-test-hook').then(m => { m.installVoiceTestHook(injector); });
    })]),
    // The app starts once the chosen language's file has arrived. ngx-translate sets the current
    // language before its file is loaded, so anything translated with instant() during the first
    // render got the raw key (the dashboard greeting showed DASH.GREETING_EVENING), and the later
    // onLangChange carried the same language, so signals keyed on it never ran again.
    // Capped so a slow or failed request never keeps the app from starting.
    provideAppInitializer(() => {
      const lang = inject(LanguageService).currentLang();
      return firstValueFrom(inject(TranslateService).use(lang).pipe(timeout(6000))).then(() => undefined, () => undefined);
    }),
    provideRouter(routes, withPreloading(IdlePreloadStrategy), withNavigationErrorHandler(openMissingPage)),
    { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
    provideHttpClient(withInterceptors([screenGuardInterceptor, serverLanguageInterceptor, authInterceptor, uploadProgressInterceptor])),
    { provide: LOCALE_ID, useValue: resolveLocaleId() },
    provideTranslateService({
      defaultLanguage: 'fr',
      // "1 patient", "3 patients" from one text: see i18n-plural.ts.
      parser: provideTranslateParser(PluralParser),
    }),
    ...provideTranslateHttpLoader({
      prefix: './i18n/',
      suffix: '.json'
    })
  ]
};
