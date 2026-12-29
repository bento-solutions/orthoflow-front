import { describe, expect, it } from 'vitest';
import { blocks } from './assistant-panel.component';

describe('the assistant’s answers', () => {
  it('keep their lines, and lists become lists', () => {
    expect(blocks('Deux rendez-vous :\n- 09:00 Bennani\n- 10:00 Alaoui\n\nRien d’autre.\nBonne journée')).toEqual([
      { kind: 'p', lines: ['Deux rendez-vous :'] }, { kind: 'ul', lines: ['09:00 Bennani', '10:00 Alaoui'] },
      { kind: 'p', lines: ['Rien d’autre.'] }, { kind: 'p', lines: ['Bonne journée'] },
    ]);
    expect(blocks('  ')).toEqual([]);
  });
});
