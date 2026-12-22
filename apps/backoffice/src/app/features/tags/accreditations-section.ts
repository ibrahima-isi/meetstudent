import { LanguageService } from '@services/language.service';
import { StaffAccess } from '@services/staff-access.service';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Accreditation } from '@models/accreditation';
import { AccreditationService } from '@services/accreditation.service';
import { Alert } from '@shared/components/alert/alert';
import { messageFrom } from '@shared/utils/http-errors';
import { AccreditationForm } from './accreditation-form';

const PAGE_SIZE = 10;

@Component({
  selector: 'app-accreditations-section',
  imports: [Alert, AccreditationForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      @if (creating() && access.has('CATALOGUE_CREATE')) {
        <app-accreditation-form (saved)="onSaved()" (cancelled)="creating.set(false)" />
      } @else {
        <div>
          @if (access.has('CATALOGUE_CREATE')) {
            <button
              type="button"
              data-new
              (click)="startCreate()"
              class="btn btn-primary"
            >
              {{ lang.t('Nouvelle accréditation', 'New accreditation') }}
            </button>
          }
        </div>
      }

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

      @if (items().length) {
        <div class="overflow-x-auto rounded-lg border border-border bg-card">
          <table class="w-full text-left text-sm">
            <thead class="border-b border-border bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th scope="col" class="px-4 py-2">{{ lang.t('Nom', 'Name') }}</th>
                <th scope="col" class="px-4 py-2">Code</th>
                <th scope="col" class="px-4 py-2">Description</th>
                <th scope="col" class="px-4 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border">
              @for (item of items(); track item.id) {
                @if (editingId() === item.id && access.has('CATALOGUE_EDIT')) {
                  <tr data-editing>
                    <td colspan="4" class="p-3">
                      <app-accreditation-form [accreditation]="item" (saved)="onSaved()" (cancelled)="editingId.set(null)" />
                    </td>
                  </tr>
                } @else {
                  <tr data-accreditation>
                    <td class="px-4 py-2 font-medium text-foreground">{{ item.name }}</td>
                    <td class="px-4 py-2 text-muted-foreground">{{ item.code }}</td>
                    <td class="px-4 py-2 text-muted-foreground">{{ item.description }}</td>
                    <td class="whitespace-nowrap px-4 py-2 text-right">
                      @if (access.has('CATALOGUE_DELETE') && pendingDeleteId() === item.id) {
                        <div class="flex flex-col items-end gap-1">
                          <span class="max-w-xs whitespace-normal text-xs text-foreground">
                            {{ lang.t("Supprimer cette accréditation ? Si elle est associée à des programmes, la suppression sera refusée : retirez-la d'abord de ces programmes.", 'Delete this accreditation? Unlink it from any programs that use it before deleting it.') }}
                          </span>
                          <span class="flex gap-1">
                            <button
                              type="button"
                              data-confirm-delete
                              [disabled]="deleting()"
                              (click)="confirmDelete(item)"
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
                            (click)="startEdit(item)"
                            class="btn btn-secondary h-8 px-3 text-xs"
                          >
                            {{ lang.t('Modifier', 'Edit') }}
                          </button>
                        }
                        @if (access.has('CATALOGUE_DELETE')) {
                          <button
                            type="button"
                            data-delete
                            (click)="pendingDeleteId.set(item.id)"
                            class="ml-1 btn btn-secondary border-destructive text-destructive hover:bg-destructive/10 h-8 px-3 text-xs"
                          >
                            {{ lang.t('Supprimer', 'Delete') }}
                          </button>
                        }
                      }
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
      } @else if (!loading() && !loadFailed()) {
        <p class="rounded-lg border border-dashed border-border-strong bg-card px-4 py-8 text-center text-sm text-muted-foreground">
          {{ lang.t('Aucune accréditation pour le moment.', 'No accreditations yet.') }}
        </p>
      }

      <nav class="flex items-center justify-between text-sm text-muted-foreground" aria-label="Pagination">
        <span>Page {{ (page() + 1).toLocaleString(lang.locale()) }} / {{ (totalPages() || 1).toLocaleString(lang.locale()) }} · {{ total().toLocaleString(lang.locale()) }} {{ lang.t('accréditation(s)', total() === 1 ? 'accreditation' : 'accreditations') }}</span>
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
  `,
})
export class AccreditationsSection {
  readonly lang = inject(LanguageService);
  protected readonly access = inject(StaffAccess);
  private readonly service = inject(AccreditationService);

  readonly items = signal<Accreditation[]>([]);
  readonly page = signal(0);
  readonly totalPages = signal(0);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly loadFailed = signal(false);
  readonly error = this.lang.message();
  readonly notice = this.lang.message();
  readonly creating = signal(false);
  readonly editingId = signal<number | null>(null);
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
    this.service.list(page, PAGE_SIZE).subscribe({
      next: (res) => {
        if (seq !== this.requestSeq) return;
        this.items.set(res.content);
        this.page.set(res.number);
        this.totalPages.set(res.totalPages);
        this.total.set(res.totalElements);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        if (seq !== this.requestSeq) return;
        this.loading.set(false);
        this.loadFailed.set(true);
        this.error.set(() => messageFrom(err, this.lang.t('Impossible de charger les accréditations.', 'Could not load accreditations.'), this.lang));
      },
    });
  }

  goTo(page: number) {
    this.notice.set('');
    this.load(page);
  }

  startCreate() {
    this.editingId.set(null);
    this.creating.set(true);
  }

  startEdit(item: Accreditation) {
    this.creating.set(false);
    this.editingId.set(item.id);
  }

  onSaved() {
    this.creating.set(false);
    this.editingId.set(null);
    this.notice.set('Accréditation enregistrée.', 'Accreditation saved.');
    this.load(this.page());
  }

  confirmDelete(item: Accreditation) {
    if (this.deleting()) return;
    this.deleting.set(true);
    this.error.set('');
    this.service.delete(item.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.notice.set('Accréditation supprimée.', 'Accreditation deleted.');
        // Deleting the only row of the last page would otherwise leave an empty page.
        this.load(this.items().length === 1 && this.page() > 0 ? this.page() - 1 : this.page());
      },
      error: (err: unknown) => {
        this.deleting.set(false);
        this.pendingDeleteId.set(null);
        const refused = err instanceof HttpErrorResponse && err.status === 409;
        this.error.set(() =>
          refused
            ? this.lang.t('Suppression impossible : cette accréditation est probablement encore associée à des programmes. Retirez-la de ces programmes puis réessayez.', 'Could not delete this accreditation. It may still be linked to programs. Unlink it and try again.')
            : messageFrom(err, this.lang.t('La suppression a échoué.', 'Could not delete this item.'), this.lang),
        );
      },
    });
  }
}
