import { LanguageService } from '@services/language.service';
import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable, catchError, map, of, switchMap, tap, throwError } from 'rxjs';
import { Course, CourseInput } from '@models/course';
import { CourseService } from '@services/course.service';
import { MediaService } from '@services/media.service';
import { Alert } from '@shared/components/alert/alert';
import { ImageField } from '@shared/components/image-field/image-field';
import { CourseProgramPicker } from './course-program-picker';
import { CourseAccreditations } from './course-accreditations';
import { applyFieldErrors, notBlank } from '@shared/utils/form-errors';
import { fieldErrorsFrom, messageFrom, validationMessage } from '@shared/utils/http-errors';

/** An upload that failed, as opposed to the course save itself. */
class UploadFailed {
  constructor(readonly cause: unknown) {}
}

@Component({
  selector: 'app-course-form',
  imports: [ReactiveFormsModule, Alert, ImageField, CourseAccreditations, CourseProgramPicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate class="max-w-2xl space-y-6">
      @if (programId() != null) {
        <h2 class="text-xl font-semibold text-foreground">{{ course() ? lang.t('Modifier le cours', 'Edit course') : lang.t('Nouveau cours', 'New course') }}</h2>
      } @else {
        <app-course-program-picker [control]="form.controls.programId" [error]="errorOf('programId')" [saving]="saving()" />
      }

      <app-alert [message]="error()" />

      <div class="grid gap-4 md:grid-cols-6">
        <div class="space-y-1 md:col-span-4">
          <label for="name" class="text-sm font-medium text-foreground">{{ lang.t('Nom *', 'Name *') }}</label>
          <input
            id="name"
            type="text"
            formControlName="name"
            [attr.aria-invalid]="errorOf('name') ? 'true' : null"
            class="field-input "
          />
          @if (errorOf('name'); as message) {
            <p class="text-xs text-destructive" data-error="name">{{ message }}</p>
          }
        </div>
        <div class="space-y-1 md:col-span-2">
          <label for="code" class="text-sm font-medium text-foreground">Code</label>
          <input
            id="code"
            type="text"
            formControlName="code"
            aria-describedby="code-help"
            [attr.aria-invalid]="errorOf('code') ? 'true' : null"
            class="field-input "
          />
          <p id="code-help" class="text-xs text-muted-foreground">{{ lang.t('Unique, 5 caractères max.', 'Unique, up to 5 characters.') }}</p>
          @if (errorOf('code'); as message) {
            <p class="text-xs text-destructive" data-error="code">{{ message }}</p>
          }
        </div>
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        @for (field of scheduleFields; track field.key) {
          <div class="space-y-1">
            <label [for]="field.key" class="text-sm font-medium text-foreground">
              {{ field.label() }}{{ required(field.key) ? ' *' : '' }}
            </label>
            <input
              [id]="field.key"
              type="text"
              inputmode="numeric"
              [formControlName]="field.key"
              [attr.aria-required]="required(field.key)"
              [attr.aria-invalid]="errorOf(field.key) ? 'true' : null"
              [attr.aria-describedby]="errorOf(field.key) ? field.key + '-error' : null"
              class="field-input"
            />
            @if (errorOf(field.key); as message) {
              <p class="text-xs text-destructive" [id]="field.key + '-error'" [attr.data-error]="field.key">{{ message }}</p>
            }
          </div>
        }
      </div>

      <div class="space-y-1">
        <label for="description" class="text-sm font-medium text-foreground">{{ lang.t('Description (1000 caractères max.)', 'Description (up to 1,000 characters)') }}</label>
        <textarea
          id="description"
          rows="5"
          formControlName="description"
          [attr.aria-invalid]="errorOf('description') ? 'true' : null"
          class="field-input"
        ></textarea>
        <p class="text-xs text-muted-foreground">{{ lang.t('Laisser vide efface la description.', 'Leave blank to clear the description.') }}</p>
        @if (errorOf('description'); as message) {
          <p class="text-xs text-destructive" data-error="description">{{ message }}</p>
        }
      </div>

      <app-image-field
        fieldId="photo"
        label="Photo"
        [existing]="!!course()?.photoMediaId"
        (fileChange)="onFile($event)"
      />

      @if (course(); as existing) {
        <app-course-accreditations [courseId]="existing.id" />
      }

      <div class="flex gap-3">
        <button
          type="submit"
          [disabled]="saving()"
          class="btn btn-primary"
        >
          {{ saving() ? lang.t('Enregistrement…', 'Saving…') : lang.t('Enregistrer', 'Save') }}
        </button>
        <button
          type="button"
          [disabled]="saving()"
          data-cancel
          (click)="cancelled.emit()"
          class="btn btn-secondary"
        >
          {{ lang.t('Annuler', 'Cancel') }}
        </button>
      </div>
    </form>
  `,
})
export class CourseForm implements OnInit {
  readonly lang = inject(LanguageService);
  private readonly courses = inject(CourseService);
  private readonly media = inject(MediaService);

  /** The course to edit; null to create one. */
  readonly course = input<Course | null>(null);
  readonly programId = input<number | null>(null);
  readonly saved = output<Course>();
  readonly cancelled = output<void>();

  readonly scheduleFields = [
    { key: 'durationHours', label: () => this.lang.t('Durée (heures)', 'Duration (hours)') },
    { key: 'semester', label: () => this.lang.t('Semestre', 'Semester') },
  ] as const;

  /** Limits mirror the columns of the `courses` table. */
  readonly form = inject(FormBuilder).nonNullable.group({
    programId: new FormControl<number | null>(null, Validators.required),
    name: ['', [notBlank, Validators.maxLength(255)]],
    code: ['', Validators.maxLength(5)],
    durationHours: ['', [Validators.pattern(/^[1-9]\d*$/), Validators.max(2147483647)]],
    semester: ['', [Validators.pattern(/^[1-9]\d*$/), Validators.max(2147483647)]],
    description: ['', Validators.maxLength(1000)],
  });

  readonly saving = signal(false);
  readonly error = this.lang.message();

  private photo: File | null = null;
  /** Set once the photo was uploaded, so a retry after a failed save does not upload it again. */
  private uploadedId: number | null = null;

  ngOnInit() {
    const course = this.course();
    this.form.controls.programId.setValue(this.programId());
    if (course) {
      this.form.patchValue({ name: course.name, code: course.code ?? '', description: course.description ?? '' });
    }
    for (const { key } of this.scheduleFields) {
      const control = this.form.controls[key];
      if (this.required(key)) control.addValidators(Validators.required);
      control.setValue(String(course?.[key] ?? ''));
    }
  }

  // The API keeps existing values on a partial update. Only legacy gaps may stay empty.
  required(key: 'durationHours' | 'semester'): boolean {
    return !this.course() || this.course()?.[key] != null;
  }

  onFile(file: File | null) {
    this.photo = file;
    this.uploadedId = null;
  }

  errorOf(name: keyof typeof this.form.controls): string {
    const control = this.form.controls[name];
    if (!control.touched || !control.errors) return '';
    const errors = control.errors;
    if (typeof errors['server'] === 'string') return validationMessage(name, errors['server'], this.lang);
    if (name === 'programId') return this.lang.t('Sélectionnez une école puis une filière.', 'Select a school, then a program.');
    if (errors['required']) return name === 'name' ? this.lang.t('Le nom est obligatoire.', 'Name is required.') : this.lang.t('Ce champ est obligatoire.', 'This field is required.');
    if (errors['pattern'] || errors['max']) return this.lang.t('Saisissez un nombre entier entre 1 et 2 147 483 647.', 'Enter a whole number between 1 and 2,147,483,647.');
    if (errors['maxlength']) {
      const max = errors['maxlength'].requiredLength;
      return this.lang.t(`${max} caractères maximum.`, `Up to ${max} characters.`);
    }
    return this.lang.t('Valeur invalide.', 'Invalid value.');
  }

  submit() {
    if (this.saving()) return;
    const programId = this.form.controls.programId.value;
    if (this.form.invalid || programId == null) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set('');

    const values = this.form.getRawValue();
    const code = values.code.trim();
    const description = values.description.trim();
    const input: CourseInput = {
      ...(code ? { code } : {}),
      name: values.name.trim(),
      ...(description || this.course() ? { description } : {}),
      programId,
      ...(values.durationHours ? { durationHours: Number(values.durationHours) } : {}),
      ...(values.semester ? { semester: Number(values.semester) } : {}),
    };
    this.attach()
      .pipe(
        catchError((err: unknown) => throwError(() => new UploadFailed(err))),
        switchMap((photoId) => {
          if (photoId !== null) input.photoMediaId = photoId;
          const course = this.course();
          return course ? this.courses.update(course.id, input) : this.courses.create(input);
        }),
      )
      .subscribe({
        next: (course) => {
          this.saving.set(false);
          this.saved.emit(course);
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.showError(err);
        },
      });
  }

  /** Uploads the pending photo (once) and yields its media id, or null to keep the current one. */
  private attach(): Observable<number | null> {
    if (this.uploadedId !== null) return of(this.uploadedId);
    if (!this.photo) return of(null);
    return this.media.upload(this.photo, 'COURSE_PHOTO').pipe(
      tap((m) => (this.uploadedId = m.id)),
      map((m) => m.id),
    );
  }

  private showError(err: unknown) {
    if (err instanceof UploadFailed) {
      this.error.set(() => messageFrom(err.cause, this.lang.t("L'envoi de l'image a échoué.", 'Could not upload the image.'), this.lang));
      return;
    }
    const fields = fieldErrorsFrom(err);
    if (fields?.['programId']) {
      this.error.set('Cette filière est indisponible. Vérifiez son rattachement à une école et actualisez la liste.', 'This program is unavailable. Check that it is linked to a school and refresh the list.');
      return;
    }
    if (fields) {
      if (applyFieldErrors(this.form, fields)) {
        this.error.set('Une valeur est invalide.', 'A value is invalid.');
      }
      return;
    }
    this.error.set(() =>
      err instanceof HttpErrorResponse && err.status === 409
          ? this.lang.t('Enregistrement impossible : ce code existe déjà.', 'Could not save. This code is already in use.')
          : messageFrom(err, this.lang.t("L'enregistrement a échoué.", 'Could not save changes.'), this.lang),
    );
  }
}
