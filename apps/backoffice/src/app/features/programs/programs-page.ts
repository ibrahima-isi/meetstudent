import { LanguageService } from '@services/language.service';
import { StaffAccess } from '@services/staff-access.service';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Program } from '@models/program';
import { MediaService } from '@services/media.service';
import { ProgramService } from '@services/program.service';
import { injectSchoolChoices } from './school-choices';
import { Alert } from '@shared/components/alert/alert';
import { messageFrom } from '@shared/utils/http-errors';
import { ProgramCourses } from './program-courses';
import { ProgramForm } from './program-form';

const PAGE_SIZE = 10;

@Component({
  selector: 'app-programs-page',
  imports: [ReactiveFormsModule, Alert, ProgramForm, ProgramCourses],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (access.has(editing()?.program ? 'CATALOGUE_EDIT' : 'CATALOGUE_CREATE') && editing(); as target) {
      @if (schoolChoices.state() === 'failed') {
        <p class="text-sm text-destructive" role="alert">
          {{ lang.t('Impossible de charger les écoles.', 'Could not load schools.') }}
          <button type="button" class="underline" (click)="schoolChoices.retry()">{{ lang.t('Réessayer', 'Retry') }}</button>
        </p>
      }
      <app-program-form [program]="target.program" [schools]="schoolChoices.items()"
        [schoolState]="schoolChoices.state()" (saved)="onSaved()" (cancelled)="editing.set(null)" />
    } @else if (coursesProgram(); as target) {
      <app-program-courses [program]="target" (back)="coursesProgramId.set(null)" (changed)="load(page())" />
    } @else {
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-2xl font-semibold text-foreground">{{ lang.t('Filières', 'Programs') }}</h1>
        @if (access.has('CATALOGUE_CREATE')) {
          <button
            type="button"
            data-new
            (click)="editing.set({ program: null })"
            class="btn btn-primary"
          >
            {{ lang.t('Nouvelle filière', 'New program') }}
          </button>
        }
      </div>

      <form data-search (submit)="$event.preventDefault(); applySearch()" class="mb-4 flex flex-wrap gap-2" role="search">
        <label for="search" class="sr-only">{{ lang.t('Rechercher une filière par nom', 'Search for a program by name') }}</label>
        <input
          id="search"
          type="search"
          [formControl]="search"
          [placeholder]="lang.t('Rechercher par nom', 'Search by name')"
          class="field-input field-search max-w-xs"
        />
        <button type="submit" class="btn btn-secondary">
          {{ lang.t('Rechercher', 'Search') }}
        </button>
        @if (query()) {
          <button
            type="button"
            data-clear-search
            (click)="clearSearch()"
            class="btn btn-ghost"
          >
            {{ lang.t('Effacer', 'Clear') }}
          </button>
        }
      </form>

      <div class="space-y-3">
        <app-alert [message]="error()" />
        @if (loadFailed()) {
          <button
            type="button"
            data-retry
            (click)="load(page())"
            class="btn btn-secondary h-9 px-3"
          >
            {{ lang.t('Réessayer', 'Retry') }}
          </button>
        }
        @if (notice()) {
          <div role="status" data-notice class="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
            {{ notice() }}
          </div>
        }

        @if (loading()) {
          <p class="text-sm text-muted-foreground">{{ lang.t('Chargement…', 'Loading…') }}</p>
        }

        @if (programs().length) {
          <div class="overflow-x-auto rounded-lg border border-border bg-card">
            <table class="w-full text-left text-sm">
              <thead class="border-b border-border bg-muted text-xs uppercase text-muted-foreground">
                <tr>
                  <th scope="col" class="px-4 py-2"><span class="sr-only">Photo</span></th>
                  <th scope="col" class="px-4 py-2">{{ lang.t('Nom', 'Name') }}</th>
                  <th scope="col" class="px-4 py-2">Code</th>
                  <th scope="col" class="px-4 py-2">{{ lang.t('École', 'School') }}</th>
                  <th scope="col" class="px-4 py-2">{{ lang.t('Durée', 'Duration') }}</th>
                  <th scope="col" class="px-4 py-2">{{ lang.t('Cours', 'Courses') }}</th>
                  <th scope="col" class="px-4 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                @for (program of programs(); track program.id) {
                  <tr data-program>
                    <td class="px-4 py-2">
                      @if (photoUrl(program); as src) {
                        <img [src]="src" alt="" class="size-10 rounded bg-muted object-cover" />
                      } @else {
                        <div class="size-10 rounded bg-muted"></div>
                      }
                    </td>
                    <td class="px-4 py-2 font-medium text-foreground">{{ program.name }}</td>
                    <td class="px-4 py-2 text-muted-foreground">{{ program.code }}</td>
                    <td class="px-4 py-2 text-muted-foreground">{{ schoolName(program) }}</td>
                    <td class="px-4 py-2 text-muted-foreground">{{ years(program) }}</td>
                    <td class="px-4 py-2">
                      <button
                        type="button"
                        data-courses
                        (click)="coursesProgramId.set(program.id)"
                        class="btn btn-secondary h-8 px-3 text-xs"
                      >
                        {{ lang.t('Cours', 'Courses') }} ({{ courseCount(program).toLocaleString(lang.locale()) }})
                      </button>
                    </td>
                    <td class="whitespace-nowrap px-4 py-2 text-right">
                      @if (access.has('CATALOGUE_DELETE') && pendingDeleteId() === program.id) {
                        <div class="flex flex-col items-end gap-1">
                          <span class="text-xs text-foreground">{{ deletePrompt(program) }}</span>
                          <span class="flex gap-1">
                            <button
                              type="button"
                              data-confirm-delete
                              [disabled]="deleting()"
                              (click)="confirmDelete(program)"
                              class="btn bg-destructive text-destructive-foreground hover:opacity-90 h-8 px-3 text-xs"
                            >
                              {{ lang.t('Confirmer', 'Confirm') }}
                            </button>
                            <button
                              type="button"
                              data-cancel-delete
                              (click)="pendingDeleteId.set(null)"
                              class="btn btn-secondary h-8 px-3 text-xs"
                            >
                              {{ lang.t('Annuler', 'Cancel') }}
                            </button>
                          </span>
                        </div>
                      } @else {
                        @if (access.has('CATALOGUE_EDIT')) {
                          <button
                            type="button"
                            data-edit
                            (click)="editing.set({ program })"
                            class="btn btn-secondary h-8 px-3 text-xs"
                          >
                            {{ lang.t('Modifier', 'Edit') }}
                          </button>
                        }
                        @if (access.has('CATALOGUE_DELETE')) {
                          <button
                            type="button"
                            data-delete
                            (click)="pendingDeleteId.set(program.id)"
                            class="ml-1 btn btn-secondary border-destructive text-destructive hover:bg-destructive/10 h-8 px-3 text-xs"
                          >
                            {{ lang.t('Supprimer', 'Delete') }}
                          </button>
                        }
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else if (!loading() && !loadFailed()) {
          <p class="rounded-lg border border-dashed border-border-strong bg-card px-4 py-8 text-center text-sm text-muted-foreground">
            {{ query() ? lang.t('Aucun résultat pour « ' + query() + ' ».', 'No results for “' + query() + '”.') : lang.t('Aucune filière pour le moment.', 'No programs yet.') }}
          </p>
        }

        <nav class="flex items-center justify-between text-sm text-muted-foreground" aria-label="Pagination">
          <span>Page {{ (page() + 1).toLocaleString(lang.locale()) }} / {{ (totalPages() || 1).toLocaleString(lang.locale()) }} · {{ total().toLocaleString(lang.locale()) }} {{ lang.t('filière(s)', total() === 1 ? 'program' : 'programs') }}</span>
          <span class="flex gap-2">
            <button
              type="button"
              data-prev
              [disabled]="loading() || page() <= 0"
              (click)="goTo(page() - 1)"
              class="btn btn-secondary h-9 px-3 disabled:opacity-50"
            >
              {{ lang.t('Précédent', 'Previous') }}
            </button>
            <button
              type="button"
              data-next
              [disabled]="loading() || page() + 1 >= totalPages()"
              (click)="goTo(page() + 1)"
              class="btn btn-secondary h-9 px-3 disabled:opacity-50"
            >
              {{ lang.t('Suivant', 'Next') }}
            </button>
          </span>
        </nav>
      </div>
    }
  `,
})
export class ProgramsPage {
  readonly lang = inject(LanguageService);
  protected readonly access = inject(StaffAccess);
  private readonly service = inject(ProgramService);
  protected readonly schoolChoices = injectSchoolChoices();
  private readonly media = inject(MediaService);

  readonly search = new FormControl('', { nonNullable: true });
  /** The search term currently applied to the list. */
  readonly query = signal('');
  readonly programs = signal<Program[]>([]);
  readonly page = signal(0);
  readonly totalPages = signal(0);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly loadFailed = signal(false);
  readonly error = this.lang.message();
  readonly notice = this.lang.message();
  /** `{ program: null }` is the create form; null shows the list. */
  readonly editing = signal<{ program: Program | null } | null>(null);
  /** The program whose courses are shown, if any. */
  readonly coursesProgramId = signal<number | null>(null);
  readonly coursesProgram = computed(() => this.programs().find((p) => p.id === this.coursesProgramId()) ?? null);
  readonly pendingDeleteId = signal<number | null>(null);
  readonly deleting = signal(false);

  private readonly schoolNames = computed(() => new Map(this.schoolChoices.items().map((s) => [s.id, s.name])));

  /** Guards against a slow response overwriting a newer one. */
  private requestSeq = 0;

  constructor() {
    this.load(0);
  }

  load(page: number) {
    const seq = ++this.requestSeq;
    this.loading.set(true);
    this.loadFailed.set(false);
    this.error.set('');
    this.pendingDeleteId.set(null);
    this.service.list(page, PAGE_SIZE, this.query()).subscribe({
      next: (res) => {
        if (seq !== this.requestSeq) return;
        this.programs.set(res.content);
        this.page.set(res.number);
        this.totalPages.set(res.totalPages);
        this.total.set(res.totalElements);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        if (seq !== this.requestSeq) return;
        this.loading.set(false);
        this.loadFailed.set(true);
        this.error.set(() => messageFrom(err, this.lang.t('Impossible de charger les filières.', 'Could not load programs.'), this.lang));
      },
    });
  }

  goTo(page: number) {
    this.notice.set('');
    this.load(page);
  }

  applySearch() {
    this.notice.set('');
    this.query.set(this.search.value.trim());
    this.load(0);
  }

  clearSearch() {
    this.search.setValue('');
    this.applySearch();
  }

  onSaved() {
    this.editing.set(null);
    this.notice.set('Filière enregistrée.', 'Program saved.');
    this.load(this.page());
  }

  confirmDelete(program: Program) {
    if (this.deleting()) return;
    this.deleting.set(true);
    this.error.set('');
    this.service.delete(program.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.notice.set('Filière supprimée.', 'Program deleted.');
        // Deleting the only program of the last page would otherwise leave an empty page.
        this.load(this.programs().length === 1 && this.page() > 0 ? this.page() - 1 : this.page());
      },
      error: (err: unknown) => {
        this.deleting.set(false);
        this.pendingDeleteId.set(null);
        this.error.set(() => messageFrom(err, this.lang.t('La suppression a échoué.', 'Could not delete this item.'), this.lang));
      },
    });
  }

  photoUrl(program: Program): string | null {
    return this.media.publicUrl(program.photo);
  }

  schoolName(program: Program): string {
    const id = program.schoolId;
    return id ? (this.schoolNames().get(id) ?? this.lang.t(`École n° ${id}`, `School #${id}`)) : '';
  }

  years(program: Program): string {
    const n = program.duration;
    if (!n) return '';
    const unit = n > 1 ? this.lang.t('ans', 'years') : this.lang.t('an', 'year');
    return `${n.toLocaleString(this.lang.locale())} ${unit}`;
  }

  courseCount(program: Program): number {
    return program.courses?.length ?? 0;
  }

  /** Deleting a program deletes its courses with it (cascade), so the prompt says so. */
  deletePrompt(program: Program): string {
    const n = this.courseCount(program);
    if (!n) return this.lang.t('Supprimer cette filière ?', 'Delete this program?');
    const count = n.toLocaleString(this.lang.locale());
    return this.lang.t(
      `Supprimer cette filière et ses ${count} cours ?`,
      `Delete this program and its ${count} ${n === 1 ? 'course' : 'courses'}?`,
    );
  }
}
