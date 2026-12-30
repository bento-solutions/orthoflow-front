// The Vocaldent logo animation as a looping SVG, from the same timing as the film version
// (tutoriels-video/studio/src/logo/VocaldentLogo.tsx): a dot opens into seven, they speak as a
// soundwave from the middle outwards, settle into the logo, then close back into the dot.
//
//   node tools/brand/loader.mjs
//
// Writes the keyframes into src/index.html (between the loader:start and loader:end marks, where the
// boot screen and <app-loader> both read them) and the stand-alone public/vocaldent-loader.svg.
import { readFileSync, writeFileSync } from 'node:fs';

const BAR = 2.6;
const BARS = [[0, 8, 9], [5.2, 0, 28], [10.4, 2, 18], [15.6, 4.5, 13], [20.8, 2, 18], [26, 0, 28], [31.2, 8, 9]];
const VOICE = [26, 22, 16, 9]; // how far each bar speaks, from the centre outwards
const START = 0.3; // where the loop joins the film: the dot is there and starts to open
const HOLD = 2.6; // the logo has stood still for a moment
const END = 3.3; // back to the dot
const LOOP = END - START;

const smooth = x => x * x * x * (x * (x * 6 - 15) + 10);
const between = (t, from, to) => smooth(Math.min(1, Math.max(0, (t - from) / (to - from))));

const spread = t => between(t, 0.3, 0.95) * (1 - between(t, HOLD + 0.2, END));

/** Top and height of a bar at `t`; `away` counts from the middle one. */
function bar(away, t) {
  const [, top, full] = BARS[3 + away];
  const speak = between(t, 0.6 + away * 0.05, 1.15 + away * 0.05);
  const phase = 2 * Math.PI * 1.55 * (t - 0.6) - away * 0.95;
  const wave = 0.55 - 0.33 * Math.cos(phase) - 0.12 * Math.cos(phase * 1.7 + 0.6);
  const settle = between(t, 1.4 + away * 0.05, 2.15 + away * 0.05);
  const close = between(t, HOLD + (3 - away) * 0.04, HOLD + 0.45 + (3 - away) * 0.04);
  const spoken = BAR + VOICE[away] * speak * wave;
  const h = (spoken + (full - spoken) * settle) * (1 - close) + BAR * close;
  const middle = 14 + (top + full / 2 - 14) * settle * (1 - close);
  return [middle - h / 2, h];
}

/** The fewest straight steps that stay within `tolerance` of the curve. */
function simplify(f, tolerance, steps = 300) {
  const points = Array.from({ length: steps + 1 }, (_, i) => [i / steps, f(START + (LOOP * i) / steps)]);
  const keep = new Set([0, steps]);
  const split = (a, b) => {
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const k = (i - a) / (b - a);
      const off = Math.max(...points[i][1].map((v, n) => Math.abs(v - (points[a][1][n] + (points[b][1][n] - points[a][1][n]) * k))));
      if (off > worst) { worst = off; at = i; }
    }
    if (worst > tolerance) { keep.add(at); split(a, at); split(at, b); }
  };
  split(0, steps);
  return [...keep].sort((a, b) => a - b).map(i => points[i]);
}

const n = (v, d = 2) => String(+v.toFixed(d)).replace(/^(-?)0\./, '$1.');
const frames = (name, f, tolerance, write) =>
  `@keyframes ${name}{${simplify(f, tolerance).map(([at, v]) => `${n(at * 100, 1)}%{${write(v)}}`).join('')}}`;

const css = [
  // Without the animation (reduced motion, or before it starts) the bars simply are the logo.
  `.vd-loader rect{animation:vd-open ${LOOP}s linear infinite,var(--v) ${LOOP}s linear infinite}`,
  frames('vd-open', t => [spread(t)], 0.006, ([s]) => (s > 0.9995 ? 'transform:none' : `transform:translateX(calc(var(--x)*${n(1 - s, 3)}))`)),
  ...[0, 1, 2, 3].map(away => frames(`vd-${away}`, t => bar(away, t), 0.12, ([y, h]) => `y:${n(y)}px;height:${n(h)}px`)),
  '@media (prefers-reduced-motion:reduce){.vd-loader rect{animation:none}}',
];

const rects = BARS.map(([x, y, h], i) =>
  `<rect x="${x}" y="${y}" width="${BAR}" height="${h}" rx="1.3" style="--x:${n(17 - x - BAR / 2, 1)}px;--v:vd-${Math.abs(i - 3)}"/>`).join('');

const index = readFileSync('src/index.html', 'utf8');
const styles = /(\/\* loader:start[^*]*\*\/\n)[\s\S]*?( *\/\* loader:end \*\/)/;
const boot = /(<svg class="vd-loader"[^>]*>)[\s\S]*?(<\/svg>)/;
if (!styles.test(index) || !boot.test(index)) throw new Error('src/index.html has lost its loader marks');
writeFileSync('src/index.html', index
  .replace(styles, (_, a, b) => `${a}${css.map(line => `    ${line}\n`).join('')}${b}`)
  .replace(boot, (_, a, b) => `${a}${rects}${b}`));
writeFileSync('public/vocaldent-loader.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 34 28" class="vd-loader" fill="#151617"><style>${css.join('')}</style>${rects}</svg>\n`);
console.log(`loader: ${css.join('').length} bytes of styles, ${LOOP} s loop`);
console.log(rects.replaceAll('/><', '/>\n<'));
