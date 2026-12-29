import { Injector } from '@angular/core';
import { VoiceApiService } from './voice-api.service';
import { VoiceOrchestratorService } from './voice-orchestrator.service';
import { VoiceCommandsService } from './register-voice-commands';
import { assertLexiconMatches } from './clinical-lexicon';

/**
 * Brings the voice engine up: every spoken command registered, the vocabulary checked. A third of
 * the app's code hangs from this file, so the app root imports it on demand, once someone is
 * signed in, instead of making the sign-in page and every first paint wait for it.
 */
export function startVoice(injector: Injector): VoiceOrchestratorService {
  const orchestrator = injector.get(VoiceOrchestratorService);
  injector.get(VoiceCommandsService).registerAll();
  verifyLexicon(injector.get(VoiceApiService));
  return orchestrator;
}

/**
 * The browser's spoken-finding vocabulary and the server's finding catalog
 * have to agree, or a doctor dictates a finding that fails validation
 * mid-examination. Checking at start turns that into a console warning a
 * developer sees, rather than a failure a clinician does.
 */
function verifyLexicon(api: VoiceApiService): void {
  api.lexicon().subscribe({
    next: response => {
      const result = assertLexiconMatches(response.codes ?? []);
      if (!result.ok) console.warn(result.message);
    },
    // Offline: not worth surfacing, the server still validates every code it is sent.
    error: () => undefined,
  });
}
