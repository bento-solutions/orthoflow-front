// Writes the nginx config for one build configuration to stdout.
//
// The Content-Security-Policy's connect-src has to name the API origin the
// bundle calls, and that origin is baked into the bundle from the
// configuration's environment file (angular.json fileReplacements). Reading it
// from there means the two cannot drift apart: an enforced policy naming the
// wrong origin blocks every API call, which is what a hard-coded production
// origin would have done to the parity build.
//
//   node tools/render-nginx-conf.mjs <configuration> > default.conf
import { readFileSync } from 'node:fs';
import { apiOrigin } from './api-origin.mjs';

process.stdout.write(readFileSync('nginx.conf', 'utf8').replaceAll('__API_ORIGIN__', apiOrigin(process.argv[2])));
