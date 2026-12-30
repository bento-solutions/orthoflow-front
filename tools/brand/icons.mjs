// Draws the tab, home-screen and link-preview images from the Vocaldent mark (public/vocaldent-loader.svg's bars).
//
//   (cd tools/a11y && npm ci) && node tools/brand/icons.mjs
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(pathToFileURL(process.env.PLAYWRIGHT_FROM ?? `${process.cwd()}/tools/a11y/package.json`))(process.env.PLAYWRIGHT_FROM ? 'playwright' : 'playwright-core');
const INK = '#151617';
const BARS = [[0, 8, 9], [5.2, 0, 28], [10.4, 2, 18], [15.6, 4.5, 13], [20.8, 2, 18], [26, 0, 28], [31.2, 8, 9]];
const n = v => +v.toFixed(3);
/** The mark, `width` wide, in the middle of a square tile. */
const icon = (size, width, corner, left = (size - width) / 2) => {
  const k = width / 33.8;
  const bars = BARS.map(([x, y, h]) => `<rect x="${n(left + x * k)}" y="${n((size - 28 * k) / 2 + y * k)}" width="${n(2.6 * k)}" height="${n(h * k)}" rx="${n(1.3 * k)}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" rx="${corner}" fill="${INK}"/><g fill="#fff">${bars}</g></svg>`;
};
// Drawn larger in its tile than elsewhere, so that at 32 px every bar and gap is exactly 2 px wide.
const tab = icon(32, 26, 8);
writeFileSync('public/favicon.svg', `${tab}\n`);

const browser = await chromium.launch({ channel: 'chromium' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
// The window keeps its size and each image is cut out of it: resizing it between shots tore one in two.
async function png(svg, px, path) {
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${px}px;height:${px}px}</style>${svg}`);
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: px, height: px }, ...(path && { path }) });
}
await png(icon(512, 317, 128), 192, 'public/icons/icon-192.png');
await png(icon(512, 317, 128), 512, 'public/icons/icon-512.png');
await png(icon(512, 286, 0), 512, 'public/icons/icon-maskable-512.png'); // inside the circle every launcher keeps
await png(icon(180, 111, 0), 180, 'public/apple-touch-icon.png'); // iOS rounds the corners itself

// At 16 px the bars are one pixel wide: thirteen pixels cannot stand in the middle of sixteen, and in
// between they blur into one grey patch, so this size starts on a whole pixel.
const sizes = [16, 24, 32, 48];
const images = [];
for (const px of sizes) images.push(await png(px === 16 ? icon(32, 26, 8, 2) : tab, px));
let offset = 6 + 16 * sizes.length;
const head = Buffer.alloc(offset);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
images.forEach((image, i) => {
  const at = 6 + 16 * i;
  head.set([sizes[i], sizes[i]], at);
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(image.length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += image.length;
});
writeFileSync('public/favicon.ico', Buffer.concat([head, ...images]));

// The link preview: the logo with its name, as on vocaldent's own page.
const font = weight => `@font-face{font-family:Urbanist;font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(`node_modules/@fontsource/urbanist/files/urbanist-latin-${weight}-normal.woff2`, 'base64')})}`;
const mark = `<svg viewBox="0 0 33.8 28" height="104" fill="#fff">${BARS.map(([x, y, h]) => `<rect x="${x}" y="${y}" width="2.6" height="${h}" rx="1.3"/>`).join('')}</svg>`;
await page.setContent(`<style>${font(500)}
  *{margin:0;box-sizing:border-box} body{width:1200px;height:630px;background:${INK};color:#fff;font:500 34px/1.3 Urbanist;padding:0 96px;display:flex;flex-direction:column;justify-content:center}
  .logo{display:flex;align-items:center;gap:36px;font-size:118px;letter-spacing:-.02em;line-height:1} p{margin-top:48px;color:#B9BEC6}
</style><div class="logo">${mark}<span>Vocaldent</span></div><p>The dental practice platform you can run by voice.</p>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: 'public/og-image.jpg', type: 'jpeg', quality: 88 });
await browser.close();
