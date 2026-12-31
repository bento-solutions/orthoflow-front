import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * On a phone a `table-cards` table loses its headings and each row becomes a card (styles.css). A
 * cell that does not say what it is would then be a bare value nobody can read.
 */
const root = join(process.cwd(), 'src', 'app');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [path] : [];
  });
}

const tables = sources(root).flatMap(path => {
  const text = readFileSync(path, 'utf-8');
  return [...text.matchAll(/<table\b[^>]*\btable-cards\b[\s\S]*?<\/table>/g)].map(m => ({ path: relative(root, path), html: m[0] }));
});

describe('tables that become cards on a phone', () => {
  it('are found', () => expect(tables.length).toBeGreaterThan(25));

  it('name every cell, or say it is the title or the buttons', () => {
    const bare = tables.flatMap(({ path, html }) => [...html.matchAll(/<tr\b[\s\S]*?<\/tr>/g)]
      .flatMap(([row]) => {
        const cells = [...row.matchAll(/<t[dh]\b([^>]*(?:"[^"]*"[^>]*)*)>/g)].map(m => m[0]);
        // The headings themselves, and the one-cell lines ("nothing here", the loader).
        if (/<th scope="col"/.test(row) || cells.length < 2) return [];
        const titled = /cell-title/.test(row);
        return cells.filter((cell, i) => !/data-label|cell-title|cell-lead|cell-actions|colspan/.test(cell) && (i > 0 || titled));
      })
      .map(cell => `${path}: ${cell.slice(0, 110)}`));
    expect(bare).toEqual([]);
  });
});
