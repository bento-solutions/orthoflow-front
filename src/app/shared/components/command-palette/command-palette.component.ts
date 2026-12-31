import { IconComponent } from '../../ui/icon.component';
import { Component, inject, signal, computed, effect, untracked, ElementRef, ViewChild, AfterViewChecked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { CommandRegistryService, Command } from '../../../core/services/command-registry.service';
import { LanguageService } from '../../../core/services/language.service';
import { PermissionService } from '../../../core/services/permission.service';
import { PhoneScreenService } from '../../../core/services/phone-screen.service';
import { PatientDirectoryApi } from '../../../features/patients/patient-directory-api.service';
import { DialogDirective } from '../../ui/dialog.directive';
import { LoaderComponent } from '../../ui/loader.component';

@Component({
  selector: 'app-command-palette',
  standalone: true,
  imports: [LoaderComponent, IconComponent, CommonModule, FormsModule, TranslateModule, DialogDirective],
  template: `
    @if (registry.isOpen()) {
      <div class="palette-backdrop" (click)="close()">
        <div
          class="palette-panel"
          appDialog
          (dialogClosed)="close()"
          [attr.aria-label]="'CMD.TITLE' | translate"
          (click)="$event.stopPropagation()"
        >
          <div class="palette-input-row">
            <app-icon class="mi search-icon" name="search" size="1em" />
            <input
              #inputEl
              type="text"
              class="palette-input"
              [placeholder]="'CMD.PLACEHOLDER' | translate"
              [ngModel]="query()"
              (ngModelChange)="onQueryChange($event)"
              (keydown)="onKeydown($event)"
              autocomplete="off"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded="true"
              aria-controls="palette-results"
              [attr.aria-activedescendant]="grouped().length ? 'palette-option-' + activeIndex() : null"
              [attr.aria-label]="'CMD.TITLE' | translate"
            />
            @if (phone()) {
              <!-- No Esc key to name: a button that closes. -->
              <button type="button" class="palette-close" (click)="close()" [attr.aria-label]="'COMMON.CLOSE' | translate"><app-icon name="close" [size]="18" /></button>
            } @else {
              <kbd class="palette-esc" aria-hidden="true">Esc</kbd>
            }
          </div>

          @if (grouped().length === 0) {
            @if (searching()) { <app-loader block /> } @else { <div class="palette-empty">{{ 'CMD.EMPTY' | translate }}</div> }
          } @else {
            <div class="palette-results" id="palette-results" role="listbox" [attr.aria-label]="'CMD.TITLE' | translate">
              @for (group of grouped(); track group.category) {
                <div role="group" [attr.aria-label]="categoryLabel(group.category)">
                <div class="palette-group-label" aria-hidden="true">{{ categoryLabel(group.category) }}</div>
                @for (cmd of group.commands; track cmd.id) {
                  <button
                    type="button"
                    class="palette-item"
                    role="option"
                    tabindex="-1"
                    [id]="'palette-option-' + flatIndex(cmd)"
                    [class.active]="flatIndex(cmd) === activeIndex()"
                    [attr.aria-selected]="flatIndex(cmd) === activeIndex()"
                    (mouseenter)="activeIndex.set(flatIndex(cmd))"
                    (click)="run(cmd)"
                  >
                    <app-icon class="mi item-icon" [name]="cmd.icon" size="1em" />
                    <span class="item-text">
                      <span class="item-label">{{ labelOf(cmd) }}</span>
                      @if (cmd.description) {
                        <span class="item-desc">{{ cmd.description }}</span>
                      }
                    </span>
                  </button>
                }
                </div>
              }
            </div>
          }

          @if (!phone()) {
            <div class="palette-footer" aria-hidden="true">
              <span><kbd>↑</kbd><kbd>↓</kbd> {{ 'CMD.NAVIGATE' | translate }}</span>
              <span><kbd>Enter</kbd> {{ 'CMD.SELECT' | translate }}</span>
              <span><kbd>Esc</kbd> {{ 'CMD.CLOSE' | translate }}</span>
            </div>
          }
        </div>
      </div>
    }
  `,
  styles: [`
    .palette-backdrop {
      position: fixed;
      inset: 0;
      background: var(--overlay);
      z-index: 3000;
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding: 10vh 1rem 1rem;
      animation: backdrop-in 0.12s ease-out;
    }
    .palette-panel {
      background: var(--surface);
      border-radius: var(--radius-xl);
      width: 100%;
      max-width: 34rem;
      box-shadow: var(--shadow-xl);
      overflow: hidden;
      animation: panel-in 0.15s ease-out;
      display: flex;
      flex-direction: column;
      max-height: 70vh;
    }
    .palette-input-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 1rem 1.25rem;
      border-bottom: 1px solid rgb(var(--ink-200));
    }
    .search-icon { color: rgb(var(--ink-400)); }
    .palette-input {
      flex: 1;
      min-width: 0;
      border: none;
      outline: none;
      font-size: var(--text-md);
      color: rgb(var(--ink-900));
      background: transparent;
    }
    .palette-esc {
      font-size: var(--text-xs);
      color: rgb(var(--ink-500));
      border: 1px solid rgb(var(--ink-200));
      border-radius: var(--radius-xs);
      padding: 0.1rem 0.4rem;
    }
    .palette-close {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 2.75rem;
      height: 2.75rem;
      margin: -0.5rem;
      border: 0;
      border-radius: var(--radius-full);
      background: transparent;
      color: rgb(var(--ink-500));
      cursor: pointer;
    }
    .palette-empty {
      padding: 2rem 1.25rem;
      text-align: center;
      color: rgb(var(--ink-500));
      font-size: var(--text-base);
    }
    .palette-results {
      overflow-y: auto;
      padding: 0.5rem;
    }
    .palette-group-label {
      font-size: var(--text-xs);
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: rgb(var(--ink-500));
      padding: 0.5rem 0.75rem 0.25rem;
    }
    .palette-item {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      width: 100%;
      text-align: start;
      padding: 0.6rem 0.75rem;
      border: none;
      background: transparent;
      border-radius: var(--radius-md);
      cursor: pointer;
      color: rgb(var(--ink-900));
    }
    .palette-item:hover,
    .palette-item.active {
      background: rgb(var(--petrol-50));
    }
    .item-icon { color: rgb(var(--petrol-800)); font-size: var(--text-lg); }
    .item-text { display: flex; flex-direction: column; min-width: 0; }
    .item-label { font-size: var(--text-base); font-weight: 600; }
    .item-desc { font-size: var(--text-xs); color: rgb(var(--ink-500)); }
    .palette-footer {
      display: flex;
      gap: 1rem;
      padding: 0.6rem 1.25rem;
      border-top: 1px solid rgb(var(--ink-200));
      font-size: var(--text-xs);
      color: rgb(var(--ink-500));
    }
    .palette-footer kbd {
      border: 1px solid rgb(var(--ink-200));
      border-radius: var(--radius-xs);
      padding: 0 0.3rem;
      margin-inline-end: 0.2rem;
    }
    @keyframes backdrop-in { from { opacity: 0; } to { opacity: 1; } }
    @keyframes panel-in { from { opacity: 0; transform: translateY(-8px); } to { opacity: 1; transform: translateY(0); } }
    @media (prefers-reduced-motion: reduce) {
      .palette-backdrop, .palette-panel { animation: none; }
    }
  `]
})
export class CommandPaletteComponent implements AfterViewChecked {
  registry = inject(CommandRegistryService);
  private router = inject(Router);
  private readonly translate = inject(TranslateService);
  private readonly language = inject(LanguageService);
  private readonly permissions = inject(PermissionService);
  private readonly patientsApi = inject(PatientDirectoryApi);
  /** A phone has no keys to hint at. A narrow window on a computer does. */
  protected readonly phone = inject(PhoneScreenService).phone;

  @ViewChild('inputEl') inputEl?: ElementRef<HTMLInputElement>;

  constructor() {
    let pause: ReturnType<typeof setTimeout> | undefined;
    effect(onCleanup => {
      const q = this.query().trim();
      const open = this.registry.isOpen();
      untracked(() => {
        if (!open || q.length < 2 || !this.permissions.can('PATIENT_READ')) {
          this.patientHits.set([]);
          this.searching.set(false);
          return;
        }
        this.searching.set(true);
        pause = setTimeout(() => void this.searchPatients(q), 250);
      });
      onCleanup(() => clearTimeout(pause));
    });
  }

  private async searchPatients(q: string): Promise<void> {
    try {
      const page = await this.patientsApi.list({ search: q, size: 5 });
      if (this.query().trim() === q) {
        this.patientHits.set(page.content.map(p => ({
          id: `patient.${p.id}`,
          label: `${p.firstName} ${p.lastName}`.trim(),
          description: [p.patientCode, p.phone].filter(Boolean).join(' · '),
          category: 'patient',
          icon: 'person',
          execute: () => void this.router.navigate(['/patients', p.id]),
        })));
      }
    } catch {
      this.patientHits.set([]);
    } finally {
      if (this.query().trim() === q) this.searching.set(false);
    }
  }

  query = signal('');
  activeIndex = signal(0);
  private focusedOnce = false;

  /** Patients whose name, phone or code matches what is typed, found on the server a moment after typing stops. */
  private readonly patientHits = signal<Command[]>([]);
  protected readonly searching = signal(false);

  /** A label in the language of the screen: a translation key is translated, a plain label is shown as written. */
  labelOf(cmd: Command): string {
    this.language.currentLang();
    return this.translate.instant(cmd.label);
  }

  filtered = computed<Command[]>(() => {
    // registry.isOpen() is read here purely so this recomputes fresh every
    // time the palette opens on a new route — Router.url is a plain getter,
    // not a signal, so without a signal read in this computed the list
    // could go stale if you open the palette on a different page without
    // ever touching the search box.
    this.registry.isOpen();
    this.language.currentLang();
    const path = this.router.url;
    const available = this.registry.availableFor(path);
    const q = this.query().trim().toLowerCase();
    if (!q) return available;
    const matching = available.filter(c => {
      const haystack = [this.translate.instant(c.label), c.description ?? '', ...(c.keywords ?? [])].join(' ').toLowerCase();
      return q.split(/\s+/).every(term => haystack.includes(term));
    });
    return [...this.patientHits(), ...matching];
  });

  grouped = computed(() => {
    const items = this.filtered();
    const order: Command['category'][] = ['patient', 'action', 'navigation', 'read'];
    return order
      .map(category => ({ category, commands: items.filter(c => c.category === category) }))
      .filter(g => g.commands.length > 0);
  });

  categoryLabel(category: Command['category']): string {
    this.language.currentLang();
    return this.translate.instant(`CMD.GROUPS.${category.toUpperCase()}`);
  }

  flatIndex(cmd: Command): number {
    return this.filtered().findIndex(c => c.id === cmd.id);
  }

  onQueryChange(value: string): void {
    this.query.set(value);
    this.activeIndex.set(0);
  }

  onKeydown(event: KeyboardEvent): void {
    const items = this.filtered();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.activeIndex.update(i => Math.min(i + 1, items.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.activeIndex.update(i => Math.max(i - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const cmd = items[this.activeIndex()];
      if (cmd) this.run(cmd);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
  }

  run(cmd: Command): void {
    this.close();
    cmd.execute();
  }

  close(): void {
    this.registry.close();
    this.query.set('');
    this.patientHits.set([]);
    this.activeIndex.set(0);
    this.focusedOnce = false;
  }

  ngAfterViewChecked(): void {
    if (this.registry.isOpen() && this.inputEl && !this.focusedOnce) {
      this.inputEl.nativeElement.focus();
      this.focusedOnce = true;
    }
  }
}
