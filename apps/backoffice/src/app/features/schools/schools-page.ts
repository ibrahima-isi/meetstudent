import { LanguageService } from '@services/language.service';
import { StaffAccess } from '@services/staff-access.service';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { School } from '@models/school';
import { MediaService } from '@services/media.service';
import { SchoolService } from '@services/school.service';
import { Alert } from '@shared/components/alert/alert';
import { messageFrom } from '@shared/utils/http-errors';
import { SchoolForm } from './school-form';

const PAGE_SIZE = 10;

@Component({
  selector: 'app-schools-page',
  imports: [ReactiveFormsModule, Alert, SchoolForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (access.has(editing()?.school ? 'CATALOGUE_EDIT' : 'CATALOGUE_CREATE') && editing(); as target) {
      <app-school-form [school]="target.school" (saved)="onSaved()" (cancelled)="editing.set(null)" />
    } @else {
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-2xl font-semibold text-foreground">{{ lang.t('Écoles', 'Schools') }}</h1>
        @if (access.has('CATALOGUE_CREATE')) {
          <button
            type="button"
            data-new
            (click)="editing.set({ school: null })"
            class="btn btn-primary"
          >
            {{ lang.t('Nouvelle école', 'New school') }}
          </button>
        }
      </div>

      <form data-search (submit)="$event.preventDefault(); applySearch()" class="mb-4 flex flex-wrap gap-2" role="search">
        <label for="search" class="sr-only">{{ lang.t('Rechercher une école par nom', 'Search for a school by name') }}</label>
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

        @if (schools().length) {
          <div class="overflow-x-auto rounded-lg border border-border bg-card">
            <table class="w-full text-left text-sm">
              <thead class="border-b border-border bg-muted text-xs uppercase text-muted-foreground">
                <tr>
                  <th scope="col" class="px-4 py-2"><span class="sr-only">Logo</span></th>
                  <th scope="col" class="px-4 py-2">{{ lang.t('Nom', 'Name') }}</th>
                  <th scope="col" class="px-4 py-2">Code</th>
                  <th scope="col" class="px-4 py-2">{{ lang.t('Ville / pays', 'City / country') }}</th>
                  <th scope="col" class="px-4 py-2">Tags</th>
                  <th scope="col" class="px-4 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                @for (school of schools(); track school.id) {
                  <tr data-school>
                    <td class="px-4 py-2">
                      @if (logoUrl(school); as src) {
                        <img [src]="src" alt="" class="size-10 rounded bg-muted object-contain" />
                      } @else {
                        <div class="size-10 rounded bg-muted"></div>
                      }
                    </td>
                    <td class="px-4 py-2 font-medium text-foreground">{{ school.name }}</td>
                    <td class="px-4 py-2 text-muted-foreground">{{ school.code }}</td>
                    <td class="px-4 py-2 text-muted-foreground">{{ place(school) }}</td>
                    <td class="px-4 py-2">
                      <div class="flex flex-wrap gap-1">
                        @for (tag of school.tags ?? []; track tag.id) {
                          <span class="rounded-full bg-muted px-2 py-0.5 text-xs text-foreground">{{ tag.name }}</span>
                        }
                      </div>
                    </td>
                    <td class="whitespace-nowrap px-4 py-2 text-right">
                      @if (access.has('CATALOGUE_DELETE') && pendingDeleteId() === school.id) {
                        <div class="flex flex-col items-end gap-1">
                          <span class="text-xs text-foreground">{{ lang.t('Supprimer cette école ?', 'Delete this school?') }}</span>
                          <span class="flex gap-1">
                            <button
                              type="button"
                              data-confirm-delete
                              [disabled]="deleting()"
                              (click)="confirmDelete(school)"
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
                            (click)="editing.set({ school })"
                            class="btn btn-secondary h-8 px-3 text-xs"
                          >
                            {{ lang.t('Modifier', 'Edit') }}
                          </button>
                        }
                        @if (access.has('CATALOGUE_DELETE')) {
                          <button
                            type="button"
                            data-delete
                            (click)="askDelete(school)"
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
            {{ query() ? lang.t('Aucun résultat pour « ' + query() + ' ».', 'No results for “' + query() + '”.') : lang.t('Aucune école pour le moment.', 'No schools yet.') }}
          </p>
        }

        <nav class="flex items-center justify-between text-sm text-muted-foreground" aria-label="Pagination">
          <span>Page {{ (page() + 1).toLocaleString(lang.locale()) }} / {{ (totalPages() || 1).toLocaleString(lang.locale()) }} · {{ total().toLocaleString(lang.locale()) }} {{ lang.t('école(s)', total() === 1 ? 'school' : 'schools') }}</span>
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
export class SchoolsPage {
  readonly lang = inject(LanguageService);
  protected readonly access = inject(StaffAccess);
  private readonly service = inject(SchoolService);
  private readonly media = inject(MediaService);

  readonly search = new FormControl('', { nonNullable: true });
  /** The search term currently applied to the list. */
  readonly query = signal('');
  readonly schools = signal<School[]>([]);
  readonly page = signal(0);
  readonly totalPages = signal(0);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly loadFailed = signal(false);
  readonly error = this.lang.message();
  readonly notice = this.lang.message();
  /** `{ school: null }` is the create form; null shows the list. */
  readonly editing = signal<{ school: School | null } | null>(null);
  readonly pendingDeleteId = signal<number | null>(null);
  readonly deleting = signal(false);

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
        this.schools.set(res.content);
        this.page.set(res.number);
        this.totalPages.set(res.totalPages);
        this.total.set(res.totalElements);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        if (seq !== this.requestSeq) return;
        this.loading.set(false);
        this.loadFailed.set(true);
        this.error.set(() => messageFrom(err, this.lang.t('Impossible de charger les écoles.', 'Could not load schools.'), this.lang));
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
    this.notice.set('École enregistrée.', 'School saved.');
    this.load(this.page());
  }

  askDelete(school: School) {
    this.pendingDeleteId.set(school.id);
  }

  confirmDelete(school: School) {
    if (this.deleting()) return;
    this.deleting.set(true);
    this.error.set('');
    this.service.delete(school.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.notice.set('École supprimée.', 'School deleted.');
        // Deleting the only school of the last page would otherwise leave an empty page.
        this.load(this.schools().length === 1 && this.page() > 0 ? this.page() - 1 : this.page());
      },
      error: (err: unknown) => {
        this.deleting.set(false);
        this.pendingDeleteId.set(null);
        this.error.set(() => messageFrom(err, this.lang.t('La suppression a échoué.', 'Could not delete this item.'), this.lang));
      },
    });
  }

  logoUrl(school: School): string | null {
    return this.media.publicUrl(school.logo);
  }

  place(school: School): string {
    return [school.address?.city, school.address?.country].filter(Boolean).join(', ');
  }
}
