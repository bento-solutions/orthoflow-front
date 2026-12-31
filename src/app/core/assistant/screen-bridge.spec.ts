import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Guard, act, commits, readScreen } from './screen-bridge';

const guard = (): Guard => ({ blocked: 0, arm: vi.fn() });
const idOf = (screen: string, words: string): string => screen.split('\n').find(l => l.includes(words))!.split(' ')[0];
const page = (html: string) => { document.body.innerHTML = `<main>${html}</main>`; };

describe('the screen the assistant reads', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('gives the text, then each field with its label, value and choices', () => {
    page(`<h1>Agenda</h1><table><tr><td>09:00</td><td>Salma Bennani</td></tr></table>
      <label class="field"><span class="label">Téléphone</span><input value="0611"><span class="hint">Avec l'indicatif</span></label>
      <label for="g">Sexe</label><select id="g"><option>Femme</option><option>Homme</option></select>`);
    const screen = readScreen();
    expect(screen).toContain('· Agenda');
    expect(screen).toContain('09:00 | Salma Bennani');
    expect(screen).toContain('f1 text "Téléphone" = "0611"');
    expect(screen).toContain('f2 choice "Sexe" = "Femme" options: ["Femme","Homme"]');
  });

  it('reads the dialog in front, and never the assistant itself', () => {
    page('<p>Derrière</p>');
    document.body.insertAdjacentHTML('beforeend', `<div role="dialog" aria-modal="true" aria-label="Nouveau patient"><input aria-label="Nom"></div>
      <app-command-palette><div role="dialog" aria-modal="true" aria-label="Palette"><input aria-label="Chercher"></div></app-command-palette>`);
    const screen = readScreen();
    expect(screen).toContain('dialog "Nouveau patient"');
    expect(screen).not.toContain('Derrière');
    expect(screen).not.toContain('Chercher');
  });
});

describe('what it may press', () => {
  it('leaves saving, sending, deleting, paying and starting to the person, in every language', () => {
    for (const label of ['Enregistrer', 'Envoyer', 'Supprimer', 'Encaisser', 'Valider', 'Émettre la facture', 'Démarrer la consultation', 'Terminer', 'Marquer arrivé',
      'Annuler le rendez-vous', 'Save', 'Delete', 'Start', 'Book', 'Check in', 'Cancel appointment', 'حفظ', 'إرسال', 'تأكيد', 'إلغاء الموعد']) {
      expect(commits(label), label).toBe(true);
    }
    for (const label of ['Nouveau rendez-vous', 'Annuler', 'Fermer', 'Suivant', 'Agenda', 'New patient', 'Cancel', 'Calendar', 'إلغاء']) {
      expect(commits(label), label).toBe(false);
    }
  });

  it('fills and chooses, and refuses a locked button', async () => {
    page(`<form><input aria-label="Nom"><select aria-label="Sexe"><option value="F">Femme</option><option value="M">Homme</option></select><button>OK</button></form>
      <button type="button">Enregistrer</button>`);
    const form = document.querySelector('form')!;
    const saved = vi.fn((e: Event) => e.preventDefault());
    form.addEventListener('submit', saved);
    const screen = readScreen();
    const result = await act([
      { do: 'fill', id: idOf(screen, '"Nom"'), value: 'Alaoui' }, { do: 'choose', id: idOf(screen, '"Sexe"'), value: 'homme' },
      { do: 'press', id: idOf(screen, '"OK"') }, { do: 'press', id: idOf(screen, '"Enregistrer"') },
    ], guard(), document, 0);
    expect(document.querySelector('input')!.value).toBe('Alaoui');
    expect(document.querySelector('select')!.value).toBe('M');
    expect(result.done).toHaveLength(2);
    expect(result.refused).toHaveLength(2);
    expect(saved).not.toHaveBeenCalled();
  });

  it('never touches the clinical charts', async () => {
    page('<app-treatment-chart><button type="button">Carie</button></app-treatment-chart>');
    const pressed = vi.fn();
    document.querySelector('button')!.addEventListener('click', pressed);
    const screen = readScreen();
    expect(screen).toContain('button "Carie" [locked]');
    const result = await act([{ do: 'press', id: idOf(screen, '"Carie"') }], guard(), document, 0);
    expect(result.refused[0]).toContain('clinician');
    expect(pressed).not.toHaveBeenCalled();
  });

  it('reports a press that tried to save as refused', async () => {
    page('<button type="button">Suivant</button>');
    const g = guard();
    document.querySelector('button')!.addEventListener('click', () => { g.blocked++; });
    const result = await act([{ do: 'press', id: idOf(readScreen(), '"Suivant"') }], g, document, 0);
    expect(result.done).toEqual([]);
    expect(result.refused[0]).toContain('would have saved');
  });

  it('follows links inside the app only', async () => {
    page('<a href="https://example.org/x">Dehors</a>');
    const result = await act([{ do: 'press', id: idOf(readScreen(), '"Dehors"') }], guard(), document, 0);
    expect(result.refused[0]).toContain('locked');
  });

  it('may put a dialog away, and reads a document shown over the page', () => {
    expect(['Close', 'Fermer', 'إغلاق'].map(l => commits(l))).toEqual([false, false, false]);
    expect(commits('Close the till')).toBe(true);
    document.body.innerHTML = '<main><button>Nouveau</button></main><app-document-viewer><section role="dialog" aria-label="Devis"><button>Fermer</button></section></app-document-viewer>';
    expect(readScreen()).toContain('b1 button "Fermer"');
    expect(readScreen()).not.toContain('Nouveau');
  });
});
