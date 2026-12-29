import '@angular/compiler';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { Router } from '@angular/router';
import { App } from './app';
import { AuthService } from './core/services/auth.service';
import { VoiceCommandRegistryService } from './core/voice/voice-command-registry.service';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      // App's shell wires up language, routing and the command/voice
      // registries on construction, so the test bed needs their providers —
      // without them this spec failed on NG0201 for TranslateService.
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTranslateService({ defaultLanguage: 'fr' }),
      ],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  const commands = () => TestBed.inject(VoiceCommandRegistryService).get('voice.session.start');
  const open = async (signedIn: boolean) => {
    Object.defineProperty(TestBed.inject(AuthService), 'isAuthenticated', { value: () => signedIn });
    TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/');
  };

  it('brings the voice commands up once someone is signed in', async () => {
    await open(true);
    await vi.waitFor(() => expect(commands()).toBeTruthy());
  });

  it('leaves the voice engine out of the sign-in page', async () => {
    await open(false);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(commands()).toBeFalsy();
  });
});
