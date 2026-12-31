import { describe, expect, it } from 'vitest';
import { answerOf, calledWith, forAssistant, mentions, nameProblem, opensAsAnswer, sound } from './wake-name';

describe('being called by name', () => {
  it.each([
    ['Calypso, envoie le devis à Salma.', 'envoie le devis à Salma.'],
    ['Bonjour Calypso, envoie le devis', 'envoie le devis'],
    ['Hé, Calypso ! Rappelle Karim. Et note la tâche.', 'Rappelle Karim. Et note la tâche.'],
    ['On verra demain. Kalipso, quel est mon prochain patient ?', 'quel est mon prochain patient ?'],
    ['Caly pso ouvre l’agenda', 'ouvre l’agenda'],
    ['Calypso,envoie', 'envoie'],
    ['كاليبسو، أرسل الفاتورة', 'أرسل الفاتورة'],
    ['Calypso.', ''],
  ])('%s', (said, asked) => expect(calledWith(said, 'Calypso')).toBe(asked));

  it.each(['Envoie le devis à Salma', 'J’ai demandé à Calypso de le faire', 'Le calcul est fait', 'La capsule est là', ''])(
    'not: %s', said => expect(calledWith(said, 'Calypso')).toBeNull());

  it('works with a name of one’s own', () => {
    expect(calledWith('Dis Jasmine, qui vient demain ?', 'Jasmine')).toBe('qui vient demain ?');
    expect(calledWith('Yasmina arrive', 'Jasmine')).toBeNull();
    expect(nameProblem('Jasmine')).toBeNull();
    expect(nameProblem('Léo')).toBe('SHORT');
    expect(nameProblem('Aaaa')).toBe('SHORT');
    expect(nameProblem('Ma Belle')).toBe('ONE_WORD');
  });

  it('is found in the middle of what the browser hears, which has no sentences', () => {
    expect(mentions('oui madame à demain calypso envoie le devis', 'Calypso')).toBe(true);
    expect(mentions('oui madame à demain', 'Calypso')).toBe(false);
  });

  it('sounds the same however it is spelled', () => {
    expect(new Set(['Calypso', 'kalipso', 'Callypso', 'calypsos', 'Calypseau', 'كاليبسو'].map(sound)).size).toBe(1);
  });
});

describe('short answers', () => {
  it.each([
    ['Oui.', 'yes'], ['Oui, vas-y', 'yes'], ['ok d’accord', 'yes'], ['Je confirme, s’il te plaît', 'yes'], ['Oui merci', 'yes'], ['نعم', 'yes'], ['واخا', 'yes'],
    ['Non', 'no'], ['Non merci', 'no'], ['Annule !', 'no'], ['لا', 'no'], ['Stop', 'stop'], ['Arrête', 'stop'], ['Merci beaucoup', 'thanks'],
    ['Oui mais à 15 heures', null], ['Annule le rendez-vous de Salma', null], ['Envoie le devis', null], ['Ouistreham', null], ['Le patient a dit oui', null], ['', null],
  ])('%s → %s', (said, answer) => expect(answerOf(said)).toBe(answer));

  it.each([
    ['واخا، ديرها', 'yes'], ['أه، صافي', 'yes'], ['صافي ديرها', 'yes'], ['موافقة', 'yes'], ['متّفق', 'yes'], ['wakha safi', 'yes'], ['mzyan', 'yes'],
    ['لا لا، خليها من بعد', 'no'], ['بلاش', 'no'], ['machi daba', 'no'], ['سكتي', 'stop'], ['باراكا', 'stop'], ['شكرا بزاف', 'thanks'], ['صافي', 'thanks'],
    // Said to patients all day, or the start of something else: never a yes.
    ['يالله', null], ['sir', null], ['إوا', null], ['لا، دير ليا مع الثلاثة', null], ['واخا ولكن غدا', null], ['حل ليا الدوسي ديال سلمى', null],
  ])('in Darija, %s → %s', (said, answer) => expect(answerOf(said)).toBe(answer));

  it('is called in Darija', () => {
    expect(calledWith('أ كاليبسو، حل ليا الدوسي ديال سلمى بناني', 'Calypso')).toBe('حل ليا الدوسي ديال سلمى بناني');
    expect(calledWith('عافاك كاليبسو وريني الدوفي', 'Calypso')).toBe('وريني الدوفي');
    expect(opensAsAnswer('لا، ديرها مع الثلاثة')).toBe(true);
  });

  it('takes a spelling near its name only where this computer heard the name itself', () => {
    const said = 'كليم سو حل لي الدوسي ديال سلمى بناني';
    expect(calledWith(said, 'Calypso')).toBeNull();
    expect(calledWith(said, 'Calypso', true)).toBe('حل لي الدوسي ديال سلمى بناني');
    for (const room of ['la salle est prête', 'Vous pouvez vous asseoir', 'خليها حتى لغدا', 'كلشي مزيان', 'Calculez le total', 'the patient is here']) expect(calledWith(room, 'Calypso', true), room).toBeNull();
  });

  it('tells a corrected answer from talk in the room', () => {
    expect(opensAsAnswer('Non, plutôt à 15 heures')).toBe(true);
    expect(opensAsAnswer('Vous pouvez vous asseoir')).toBe(false);
  });

  it('knows what is for the assistant during a consultation', () => {
    expect(forAssistant('assistant, envoie le devis')).toBe('envoie le devis');
    expect(forAssistant('Assistante envoie la facture')).toBe('envoie la facture');
    expect(forAssistant('assistant')).toBe('');
    expect(forAssistant('dent 16 carie')).toBeNull();
    expect(forAssistant('assistantes dentaires')).toBeNull();
  });
});
