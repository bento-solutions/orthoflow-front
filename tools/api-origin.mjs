// The API origin a build configuration calls, read from its environment file
// (angular.json fileReplacements), the same value the bundle has baked in.
import { readFileSync } from 'node:fs';

export function apiOrigin(configuration = 'production') {
  const angular = JSON.parse(readFileSync('angular.json', 'utf8'));
  const project = Object.values(angular.projects)[0];
  const replacements = project.architect.build.configurations[configuration]?.fileReplacements ?? [];
  const environmentFile = replacements.find(r => r.replace.endsWith('environment.ts'))?.with ?? 'src/environments/environment.ts';
  const apiUrl = readFileSync(environmentFile, 'utf8').match(/apiUrl:\s*'([^']+)'/)?.[1];
  if (!apiUrl) throw new Error(`No apiUrl in ${environmentFile}`);
  return new URL(apiUrl).origin;
}
