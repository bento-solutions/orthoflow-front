// Prints the chart vocabulary the consultation reading is given (voice-vocabulary.ts, findingTermsExport).
// npm run export:finding-terms > ../backend/src/main/resources/clinical/finding-terms.fr.txt
import { findingTermsExport } from '../../src/app/core/voice/voice-vocabulary';

process.stdout.write(findingTermsExport('fr'));
