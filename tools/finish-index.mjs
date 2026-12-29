// Completes dist's index.html after `ng build`, so the browser asks at once for everything the
// first screen needs instead of discovering it one round trip at a time:
//
//   - a modulepreload for every script the main bundle imports. Angular lists ten of them, and
//     not the largest: the two biggest were only found once main.js had been read;
//   - a preconnect to the API, whose first call otherwise starts with a DNS, TCP and TLS exchange.
//
//   node tools/finish-index.mjs <configuration>
import { readFileSync, writeFileSync } from 'node:fs';
import { apiOrigin } from './api-origin.mjs';

const dir = 'dist/orthoflow-front/browser';
const html = readFileSync(`${dir}/index.html`, 'utf8');
const main = html.match(/<script src="(main-[A-Z0-9]+\.js)"/)?.[1];
if (!main) throw new Error('No main bundle in index.html');

// Static imports only: `import{a}from"./chunk-X.js"` or `import"./chunk-X.js"`, never `import("...")`.
const found = new Set();
const visit = file => {
  for (const [, next] of readFileSync(`${dir}/${file}`, 'utf8').matchAll(/(?:\bfrom|\bimport)\s*"\.\/(chunk-[A-Z0-9]+\.js)"/g)) {
    if (!found.has(next)) { found.add(next); visit(next); }
  }
};
visit(main);
if (!found.size) throw new Error(`${main} imports nothing: has the bundler's output changed?`);

const links = [
  `<link rel="preconnect" href="${apiOrigin(process.argv[2])}" crossorigin>`,
  ...[main, ...found].map(file => `<link rel="modulepreload" href="${file}">`),
].join('');
const out = html.replace(/<link rel="modulepreload"[^>]*>/g, '').replace('</head>', `${links}</head>`);
writeFileSync(`${dir}/index.html`, out);
console.log(`index.html: ${found.size + 1} scripts preloaded`);
