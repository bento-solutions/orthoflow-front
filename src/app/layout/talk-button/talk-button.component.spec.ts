import '@angular/compiler';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssistantPanelService } from '../../core/assistant/assistant-panel.service';
import { AssistantService } from '../../core/assistant/assistant.service';
import { HandsFreePreferencesService } from '../../core/hands-free/hands-free-preferences.service';
import { HandsFreeService } from '../../core/hands-free/hands-free.service';
import { HelpPanelService } from '../../core/services/help-panel.service';
import { VoiceSessionService } from '../../core/voice/voice-session.service';
import { TalkButtonComponent } from './talk-button.component';

describe('TalkButtonComponent', () => {
  const state = signal('keys');
  const turnKind = signal<'held' | 'tapped' | null>(null);
  const heard = signal('');
  const panelOpen = signal(false);
  let service: Record<string, any>;
  let el: HTMLElement;
  let fixture: ReturnType<typeof TestBed.createComponent<TalkButtonComponent>>;

  const button = () => el.querySelector<HTMLButtonElement>('[data-testid="talk-button"]');
  const finger = (type: string, y = 700) => {
    button()!.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 200, clientY: y, button: 0 }), { isPrimary: true, pointerId: 1 }));
    fixture.detectChanges();
  };

  beforeEach(() => {
    localStorage.clear();
    state.set('keys');
    turnKind.set(null);
    heard.set('');
    panelOpen.set(false);
    service = {
      state, turnKind, heard, reply: signal(null), problem: signal(null), level: signal(0), button: signal(false),
      press: vi.fn(async () => { turnKind.set('held'); state.set('listening'); }), release: vi.fn(() => turnKind.set(null)), drop: vi.fn(() => turnKind.set(null)), interrupted: vi.fn(), act: vi.fn(),
    };
    TestBed.configureTestingModule({
      imports: [TalkButtonComponent, TranslateModule.forRoot()],
      providers: [
        { provide: HandsFreeService, useValue: service },
        { provide: HandsFreePreferencesService, useValue: { preferences: signal({ name: 'Calypso' }) } },
        { provide: AssistantPanelService, useValue: { open: panelOpen, show: vi.fn() } },
        { provide: AssistantService, useValue: { log: signal([]), busy: signal(false) } },
        { provide: HelpPanelService, useValue: { open: signal(false) } },
        { provide: VoiceSessionService, useValue: { isActive: signal(false) } },
      ],
    });
    fixture = TestBed.createComponent(TalkButtonComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });
  afterEach(() => { fixture.destroy(); document.querySelectorAll('body > input').forEach(i => i.remove()); });

  it('listens while held and sends at the release', () => {
    finger('pointerdown');
    expect(service['press']).toHaveBeenCalledTimes(1);
    expect(el.querySelector('#talk-status')!.textContent).toContain('TALK.LET_GO_SEND');
    finger('pointermove', 680);
    finger('pointerup', 680);
    expect(service['release']).toHaveBeenCalledTimes(1);
    // The click the browser adds after a touch is not a second press.
    button()!.click();
    expect(service['press']).toHaveBeenCalledTimes(1);
  });

  it('cancels when the finger slides away, and not when it comes back', () => {
    finger('pointerdown');
    finger('pointermove', 600);
    expect(el.querySelector('#talk-status')!.textContent).toContain('TALK.LET_GO_CANCEL');
    finger('pointermove', 690);
    expect(el.querySelector('#talk-status')!.textContent).toContain('TALK.LET_GO_SEND');
    finger('pointermove', 600);
    finger('pointerup', 600);
    expect([service['drop'].mock.calls.length, service['release'].mock.calls.length]).toEqual([1, 0]);
  });

  it('works with a screen reader’s click, and stops a request under way', () => {
    button()!.click();
    expect([service['press'].mock.calls.length, service['release'].mock.calls.length]).toEqual([1, 1]);
    turnKind.set(null);
    state.set('thinking');
    fixture.detectChanges();
    finger('pointerdown');
    finger('pointerup');
    expect(service['act']).toHaveBeenCalledWith('cancel');
    expect(service['press']).toHaveBeenCalledTimes(1);
  });

  it('gets out of the way of the keyboard, the panel and a consultation', () => {
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();
    fixture.detectChanges();
    expect(button()).toBeNull();
    field.blur();
    return Promise.resolve().then(() => {
      fixture.detectChanges();
      expect(button()).not.toBeNull();
      panelOpen.set(true);
      fixture.detectChanges();
      expect(button()).toBeNull();
      panelOpen.set(false);
      state.set('standby');
      fixture.detectChanges();
      expect(button()).toBeNull();
    });
  });

  it('explains itself until it has been used once', () => {
    expect(el.textContent).toContain('TALK.TIP_TITLE');
    heard.set('Qui vient demain');
    fixture.detectChanges();
    expect(el.textContent).not.toContain('TALK.TIP_TITLE');
    expect(localStorage.getItem('vocaldent_talk_tip')).toBe('1');
  });
});
