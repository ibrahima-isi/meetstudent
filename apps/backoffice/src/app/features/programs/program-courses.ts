import { LanguageService } from '@services/language.service';
import { StaffAccess } from '@services/staff-access.service';
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { Course } from '@models/course';
import { Program } from '@models/program';
import { CourseService } from '@services/course.service';
import { Alert } from '@shared/components/alert/alert';
import { messageFrom } from '@shared/utils/http-errors';
import { CourseForm } from './course-form';

/** The courses of one program (the API embeds them in the program), with create / edit / delete. */
@Component({
  selector: 'app-program-courses',
  imports: [Alert, CourseForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (access.has(editing()?.course ? 'CATALOGUE_EDIT' : 'CATALOGUE_CREATE') && editing(); as target) {
      <p class="mb-2 text-sm text-muted-foreground">
        {{ program().schoolName || (program().schoolId ? lang.t('École n° ', 'School #') + program().schoolId : lang.t('Sans école', 'No school')) }}
        · {{ program().name }}
      </p>
      <app-course-form [course]="target.course" [programId]="program().id" (saved)="onSaved()" (cancelled)="editing.set(null)" />
    } @else {
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <button type="button" data-back (click)="back.emit()" class="text-sm text-brand hover:underline">
            &larr; {{ lang.t('Filières', 'Programs') }}
          </button>
          <h2 class="text-2xl font-semibold text-foreground">{{ lang.t('Cours de « ' + program().name + ' »', 'Courses for “' + program().name + '”') }}</h2>
        </div>
        @if (access.has('CATALOGUE_CREATE')) {
          @if (program().schoolId) {
            <button type="button" data-new (click)="editing.set({ course: null })" class="btn btn-primary">
              {{ lang.t('Nouveau cours', 'New course') }}
            </button>
          } @else {
            <p class="text-sm text-muted-foreground">{{ lang.t('Rattachez la filière à une école avant d’ajouter un cours.', 'Link the program to a school before adding a course.') }}</p>
          }
        }
      </div>

      <div class="space-y-3">
        <app-alert [message]="error()" />
        @if (notice()) {
          <div role="status" data-notice class="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
            {{ notice() }}
          </div>
        }

        @if (courses().length) {
          <div class="overflow-x-auto rounded-lg border border-border bg-card">
            <table class="w-full text-left text-sm">
              <thead class="border-b border-border bg-muted text-xs uppercase text-muted-foreground">
                <tr>
                  <th scope="col" class="px-4 py-2">{{ lang.t('Nom', 'Name') }}</th>
                  <th scope="col" class="px-4 py-2">Code</th>
                  <th scope="col" class="px-4 py-2">{{ lang.t('Durée', 'Duration') }}</th>
                  <th scope="col" class="px-4 py-2">{{ lang.t('Semestre', 'Semester') }}</th>
                  <th scope="col" class="px-4 py-2">Photo</th>
                  <th scope="col" class="px-4 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border">
                @for (course of courses(); track course.id) {
                  <tr data-course>
                    <td class="px-4 py-2 font-medium text-foreground">{{ course.name }}</td>
                    <td class="px-4 py-2 text-muted-foreground">{{ course.code }}</td>
                    <td class="px-4 py-2 text-muted-foreground">{{ course.durationHours ? course.durationHours.toLocaleString(lang.locale()) + ' h' : '—' }}</td>
                    <td class="px-4 py-2 text-muted-foreground">{{ course.semester ? lang.t('Semestre ', 'Semester ') + course.semester : '—' }}</td>
                    <td class="px-4 py-2 text-muted-foreground">{{ course.photoMediaId ? lang.t('Oui', 'Yes') : '—' }}</td>
                    <td class="whitespace-nowrap px-4 py-2 text-right">
                      @if (access.has('CATALOGUE_DELETE') && pendingDeleteId() === course.id) {
                        <div class="flex flex-col items-end gap-1">
                          <span class="text-xs text-foreground">{{ lang.t('Supprimer ce cours ?', 'Delete this course?') }}</span>
                          <span class="flex gap-1">
                            <button
                              type="button"
                              data-confirm-delete
                              [disabled]="deleting()"
                              (click)="confirmDelete(course)"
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
                            (click)="editing.set({ course })"
                            class="btn btn-secondary h-8 px-3 text-xs"
                          >
                            {{ lang.t('Modifier', 'Edit') }}
                          </button>
                        }
                        @if (access.has('CATALOGUE_DELETE')) {
                          <button
                            type="button"
                            data-delete
                            (click)="pendingDeleteId.set(course.id)"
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
        } @else {
          <p class="rounded-lg border border-dashed border-border-strong bg-card px-4 py-8 text-center text-sm text-muted-foreground">
            {{ lang.t('Aucun cours pour cette filière.', 'No courses for this program.') }}
          </p>
        }
      </div>
    }
  `,
})
export class ProgramCourses {
  readonly lang = inject(LanguageService);
  protected readonly access = inject(StaffAccess);
  private readonly service = inject(CourseService);

  readonly program = input.required<Program>();
  /** The user wants the programs list back. */
  readonly back = output<void>();
  /** A course was saved or deleted: the page must reload the programs to refresh `program`. */
  readonly changed = output<void>();

  readonly courses = computed<Course[]>(() =>
    [...(this.program().courses ?? [])].sort((a, b) => a.name.localeCompare(b.name, this.lang.locale())),
  );

  readonly error = this.lang.message();
  readonly notice = this.lang.message();
  /** `{ course: null }` is the create form; null shows the list. */
  readonly editing = signal<{ course: Course | null } | null>(null);
  readonly pendingDeleteId = signal<number | null>(null);
  readonly deleting = signal(false);

  onSaved() {
    this.editing.set(null);
    this.notice.set('Cours enregistré.', 'Course saved.');
    this.changed.emit();
  }

  confirmDelete(course: Course) {
    if (this.deleting()) return;
    this.deleting.set(true);
    this.error.set('');
    this.notice.set('');
    this.service.delete(course.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.pendingDeleteId.set(null);
        this.notice.set('Cours supprimé.', 'Course deleted.');
        this.changed.emit();
      },
      error: (err: unknown) => {
        this.deleting.set(false);
        this.pendingDeleteId.set(null);
        this.error.set(() => messageFrom(err, this.lang.t('La suppression a échoué.', 'Could not delete this item.'), this.lang));
      },
    });
  }
}
