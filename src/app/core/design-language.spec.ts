import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The one design language of the 16 Nov 2026 UX audit (phase 5), held by the build: a screen that
 * writes money, dates, icons, type sizes or colours its own way fails here instead of drifting
 * back the way the audit found it (three money formats, sixteen date formats, two icon systems,
 * 58 text nodes under 12 px, 462 hex colours).
 */
const root = join(process.cwd(), 'src', 'app');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return (name.endsWith('.ts') || name.endsWith('.css')) && !name.endsWith('.spec.ts') ? [path] : [];
  });
}

const files = sources(root).map(path => ({ path: relative(root, path), text: readFileSync(path, 'utf-8') }));

/** Each line of every source matching `rx`, as `file:line: text`. */
function offending(rx: RegExp, skip: (path: string) => boolean = () => false): string[] {
  return files.filter(f => !skip(f.path)).flatMap(f => f.text.split('\n')
    .map((line, i) => ({ line, i }))
    .filter(({ line }) => rx.test(line) && !/^\s*(\*|\/\/|\/\*)/.test(line))
    .map(({ line, i }) => `${f.path}:${i + 1}: ${line.trim().slice(0, 120)}`));
}

/** Where a colour is data, not style: drawings, print, canvas and WebGL, chart series, colours people pick. */
const COLOUR_IS_DATA = /dental-chart-svg-data|perio-palette|consultation-documents|perio-print|agenda-config|theme\.service|dentition-engine|tooth-status\.ts|tooth-paint\.ts|perio-progression|perio-teeth|finance-dashboard|dashboard\.component|invoice-pdf|dental-chart\.component\.ts|dental-3d-chart\.component\.ts|treatment-chart\.component|team-settings|agenda-settings|absences|waiting-list|front-desk\.component|public-booking/;

describe('one design language', () => {
  it('writes money through the money pipe: no hand-written MAD or DH after an amount', () => {
    expect(offending(/\}\}\s*(MAD|DH)\b|\|\s*number[^}]*\}\}\s*(MAD|DH)|['`]\s*(MAD|DH)\s*['`]\s*\+|\$\{[^}]+\}\s*(MAD|DH)\b/)).toEqual([]);
  });

  it('writes dates through appDate, with the 24-hour clock', () => {
    // Kept on purpose: the seconds of a recording's clock, and the schedule's month names.
    expect(offending(/\|\s*date\s*(?:\}\}|\)|:\s*'(?!HH:mm:ss'|MMMM'))/)).toEqual([]);
    expect(offending(/hour12:\s*true/)).toEqual([]);
  });

  it('reads and writes the clinic\'s time through clinic-clock, never the computer\'s time zone', () => {
    // An older computer still puts Morocco an hour ahead: `new Date(typed).toISOString()` saved 10:00 as 09:00.
    // Skipped: the module itself, the moments a recording keeps (already epoch times), and the visitor's own pages.
    const skip = (path: string) => /clinic-clock\.ts|consultation\/consultation(-api)?\.service\.ts|features\/public\//.test(path);
    expect(offending(/getTimezoneOffset/, skip)).toEqual([]);
    expect(offending(/new Date\([^()]+(\(\))?[^()]*\)\.toISOString\(\)/, skip)).toEqual([]);
    expect(offending(/new Date\([^()]*\)\.(getHours|getMinutes|setHours|toDateString|toTimeString)\(/, skip)).toEqual([]);
    expect(offending(/(isoDate|isoDay|dayKey|signal)\(new Date\(/, skip)).toEqual([]);
    const typed = files.filter(f => f.text.includes('type="datetime-local"') && !f.text.includes('fromClinicInput(')).map(f => f.path);
    expect(typed).toEqual([]);
  });

  it('lets the tokens do dark mode: no Tailwind dark: variants (UI V2 audit M3)', () => {
    // The tokens already re-theme every colour; a dark: variant on top inverts it a second time.
    expect(offending(/(^|[\s"'`])dark:[a-z]/)).toEqual([]);
  });

  it('uses logical directions, so Arabic mirrors (UI V2 audit M4)', () => {
    // ms-/me-/ps-/pe-/start-/end-/text-start, margin-inline-start…, not left and right. Positions
    // computed in px for a canvas or a 3D label (left: 0 + transform) are not directions.
    const physicalClass = /class="[^"]*(?<![\w-])(-?(ml|mr|pl|pr)-|text-(left|right)(?![\w-])|rounded-[lr]-|border-[lr](?=[-\s"]))/;
    const physicalCss = /(margin|padding)-(left|right):|text-align:\s*(left|right)/;
    expect(offending(physicalClass)).toEqual([]);
    expect(offending(physicalCss, path => /svg-data/.test(path))).toEqual([]);
  });

  it('names the token ramps, not Tailwind palettes or ortho-* (UI V2 audit M4)', () => {
    const legacy = /(?<![\w-])(?:[a-z-]+:)*(?:bg|text|border|ring|from|to|via|divide|placeholder|outline|fill|stroke|shadow|accent)-(?:slate|gray|zinc|neutral|stone|green|emerald|lime|amber|yellow|orange|red|rose|pink|blue|sky|cyan|teal|indigo|violet|purple|ortho-[a-z]+)\b/;
    expect(offending(legacy)).toEqual([]);
  });

  it('draws icons with app-icon only', () => {
    expect(offending(/class="[^"]*\bmaterial-icons\b/)).toEqual([]);
  });

  it('sizes text and corners from the scale tokens (UI V2 audit L6)', () => {
    // --text-xs … --text-2xl and --radius-xs … --radius-full. Literal sizes stay for what is not
    // body text (icons and KPI figures, 1.5rem and up) and for the print windows, which have no tokens.
    const skip = (path: string) => /svg-data|perio-print|consultation-documents|invoice-pdf/.test(path);
    const literalText = /font-size:\s*(0?\.\d+|1(\.[0-4]\d*)?)rem(?![\w.])|font-size:\s*(1[2-9]|2[0-9])px/;
    const literalRadius = /border-radius:\s*(0?\.\d+|1(\.\d+)?)rem\s*[;}]|border-radius:\s*([4-9]|1\d|2\d|999|9999)px\s*[;}]/;
    expect(offending(literalText, skip)).toEqual([]);
    expect(offending(literalRadius, skip)).toEqual([]);
  });

  it('never sets text under 8.5 px', () => {
    // The steel design (new-design branch, 1 Dec 2026) sets its captions and eyebrows at 8.5 to 9.5 px,
    // as the reference front end does, so the floor moved from 12 px to that design's smallest size.
    // This is below what the 16 Nov audit asked for (P2-4); the owner chose the reference's look.
    const small = /font-size:\s*(0?\.(?:[0-4]\d*|5[0-2]\d*)rem|(?:[0-7](?:\.\d+)?|8(?:\.[0-4]\d*)?)px)\b|text-\[[0-8]px\]/;
    expect(offending(small, path => /svg-data|generated/.test(path))).toEqual([]);
  });

  it('sets the product in Urbanist: the retired face is named nowhere', () => {
    expect(offending(/Manrope/)).toEqual([]);
  });

  it('takes shadows and overlays from the tokens (UI V2 audit M7)', () => {
    // Elevation is --shadow-*; a ring (0 0 0 Npx) is an outline and may take a token colour.
    const literalShadow = /box-shadow:\s*(?!var\(--shadow|none)(?![^;]*\b0 0 0 )[^;]*rgba?\(\s*\d/;
    // The photo lightbox stays black behind the picture on purpose.
    const literalOverlay = /background(-color)?:\s*rgba?\(\s*(0[ ,]+0[ ,]+0|15[ ,]+23[ ,]+42)/;
    expect(offending(literalShadow)).toEqual([]);
    expect(offending(literalOverlay, path => /patient-photos|scan-viewer/.test(path))).toEqual([]);
  });

  it('only reads custom properties that are defined (UI V2 audit H2)', () => {
    // An undefined variable falls back silently, to an off-palette colour or to nothing at all.
    const all = [...files, { path: '../tokens.css', text: readFileSync(join(root, '..', 'tokens.css'), 'utf-8') },
      { path: '../styles.css', text: readFileSync(join(root, '..', 'styles.css'), 'utf-8') }];
    const defined = new Set(all.flatMap(f => [...f.text.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)].map(m => m[1])));
    const used = files.flatMap(f => [...f.text.matchAll(/var\((--[a-zA-Z0-9-]+)/g)]
      .filter(m => !defined.has(m[1])).map(m => `${f.path}: ${m[1]}`));
    expect(used).toEqual([]);
  });

  it('takes colours from the tokens, not hex, wherever a colour is style', () => {
    // A declaration (`color: #fff`) or a Tailwind value (`bg-[#fff]`); SVG attributes and JS strings are data.
    const hexInStyle = /(?:^|[;{\s])[a-z-]+\s*:\s*[^;'"`]*#[0-9a-fA-F]{3,6}\b|-\[#[0-9a-fA-F]{3,6}\]/;
    expect(offending(hexInStyle, path => COLOUR_IS_DATA.test(path))).toEqual([]);
  });
});
