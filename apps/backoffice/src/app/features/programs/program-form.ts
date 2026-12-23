import { LanguageService } from '@services/language.service';
import { StaffAccess } from '@services/staff-access.service';
import { NamePicker } from '@shared/components/name-picker';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { AbstractControl, FormBuilder, FormControl, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Observable, catchError, map, of, switchMap, tap, throwError } from 'rxjs';
import { FEE_CURRENCIES, FeeCurrency, PROGRAM_LEVELS, Program, ProgramInput, ProgramLevel } from '@models/program';
import { School } from '@models/school';
import { MediaService } from '@services/media.service';
import { ProgramService } from '@services/program.service';
import { Alert } from '@shared/components/alert/alert';
import { ImageField } from '@shared/components/image-field/image-field';
import { applyFieldErrors, notBlank } from '@shared/utils/form-errors';
import { fieldErrorsFrom, messageFrom, validationMessage } from '@shared/utils/http-errors';
import { ProgramAccreditations } from './program-accreditations';

/** Empty, or a positive whole number of years. */
const optionalYears = (control: AbstractControl<string>): ValidationErrors | null =>
  /^([1-9]\d*)?$/.test(control.value.trim()) ? null : { years: true };

/** Empty, or a whole number of 0 or more (6 digits max, like the API bound). */
const optionalCount = (control: AbstractControl<string>): ValidationErrors | null =>
  /^(\d{1,6})?$/.test(control.value.trim()) ? null : { count: true };

/** Empty, or an amount of 0 or more with at most 2 decimals. */
const optionalAmount = (control: AbstractControl<string>): ValidationErrors | null =>
  /^(\d{1,8}([.,]\d{1,2})?)?$/.test(control.value.trim()) ? null : { amount: true };

/** An upload that failed, as opposed to the program save itself. */
class UploadFailed {
  constructor(readonly cause: unknown) {}
}

type FieldName =
  | 'name'
  | 'code'
  | 'duration'
  | 'schoolId'
  | 'description'
  | 'availableSeats'
  | 'annualFee'
  | 'annualFeeCurrency'
  | 'level';

@Component({
  selector: 'app-program-form',
  imports: [NamePicker, ReactiveFormsModule, Alert, ImageField, ProgramAccreditations],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate class="max-w-3xl space-y-6">
      <h2 class="text-xl font-semibold text-foreground">{{ program() ? lang.t('Modifier la filière', 'Edit program') : lang.t('Nouvelle filière', 'New program') }}</h2>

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
          <label for="code" class="text-sm font-medium text-foreground">{{ lang.t('Code (5 caractères max., unique)', 'Code (unique, up to 5 characters)') }}</label>
          <input
            id="code"
            type="text"
            formControlName="code"
            [attr.aria-invalid]="errorOf('code') ? 'true' : null"
            class="field-input "
          />
          @if (errorOf('code'); as message) {
            <p class="text-xs text-destructive" data-error="code">{{ message }}</p>
          }
        </div>
        <div class="space-y-1 md:col-span-2">
          <label for="duration" class="text-sm font-medium text-foreground">{{ lang.t('Durée (années)', 'Duration (years)') }}</label>
          <input
            id="duration"
            type="text"
            inputmode="numeric"
            formControlName="duration"
            [attr.aria-invalid]="errorOf('duration') ? 'true' : null"
            class="field-input "
          />
          @if (errorOf('duration'); as message) {
            <p class="text-xs text-destructive" data-error="duration">{{ message }}</p>
          }
        </div>
        <div class="space-y-1 md:col-span-4">
          <label for="schoolId" class="text-sm font-medium text-foreground">{{ lang.t('École', 'School') }}</label>
          @if (schoolState() === 'loading') {
            <p role="status" class="text-sm text-muted-foreground">{{ lang.t('Chargement des écoles…', 'Loading schools…') }}</p>
          } @else if (schoolState() === 'ready') {
            <app-name-picker fieldId="schoolId" formControlName="schoolId" [options]="knownSchools()"
              [placeholder]="lang.t('Aucune', 'None')" [noResults]="lang.t('Aucun résultat', 'No results')" [invalid]="errorOf('schoolId') ? true : null" />
          }
          @if (errorOf('schoolId'); as message) {
            <p class="text-xs text-destructive" data-error="schoolId">{{ message }}</p>
          }
        </div>
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        <div class="space-y-1 sm:col-span-2">
          <label for="description" class="text-sm font-medium text-foreground">{{ lang.t('Description (1000 caractères max.)', 'Description (up to 1,000 characters)') }}</label>
          <textarea
            id="description"
            rows="4"
            formControlName="description"
            [attr.aria-invalid]="errorOf('description') ? 'true' : null"
            class="field-input"
          ></textarea>
          <p class="text-xs text-muted-foreground" data-hint>{{ lang.t('Laisser vide efface la description.', 'Leave blank to clear the description.') }}</p>
          @if (errorOf('description'); as message) {
            <p class="text-xs text-destructive" data-error="description">{{ message }}</p>
          }
        </div>
        <div class="space-y-1">
          <label for="level" class="text-sm font-medium text-foreground">{{ lang.t('Niveau', 'Level') }}</label>
          <select id="level" formControlName="level" class="field-input">
            <option value="">{{ lang.t('Non précisé', 'Not specified') }}</option>
            @for (level of levels; track level) {
              <option [value]="level">{{ levelLabels()[level] }}</option>
            }
          </select>
          <p class="text-xs text-muted-foreground" data-hint>{{ lang.t('Laisser vide conserve la valeur actuelle.', 'Leave blank to keep the current value.') }}</p>
          @if (errorOf('level'); as message) {
            <p class="text-xs text-destructive" data-error="level">{{ message }}</p>
          }
        </div>
        <div class="space-y-1">
          <label for="availableSeats" class="text-sm font-medium text-foreground">{{ lang.t('Places disponibles', 'Available seats') }}</label>
          <input
            id="availableSeats"
            type="text"
            inputmode="numeric"
            formControlName="availableSeats"
            [attr.aria-invalid]="errorOf('availableSeats') ? 'true' : null"
            class="field-input"
          />
          <p class="text-xs text-muted-foreground" data-hint>{{ lang.t('Laisser vide conserve la valeur actuelle.', 'Leave blank to keep the current value.') }}</p>
          @if (errorOf('availableSeats'); as message) {
            <p class="text-xs text-destructive" data-error="availableSeats">{{ message }}</p>
          }
        </div>
        <div class="space-y-1">
          <label for="annualFee" class="text-sm font-medium text-foreground">{{ lang.t('Frais annuels', 'Annual fee') }}</label>
          <input
            id="annualFee"
            type="text"
            inputmode="decimal"
            formControlName="annualFee"
            [attr.aria-invalid]="errorOf('annualFee') ? 'true' : null"
            class="field-input"
          />
          <p class="text-xs text-muted-foreground" data-hint>{{ lang.t('Laisser vide conserve la valeur actuelle.', 'Leave blank to keep the current value.') }}</p>
          @if (errorOf('annualFee'); as message) {
            <p class="text-xs text-destructive" data-error="annualFee">{{ message }}</p>
          }
        </div>
        <div class="space-y-1">
          <label for="annualFeeCurrency" class="text-sm font-medium text-foreground">{{ lang.t('Devise', 'Currency') }}</label>
          <select
            id="annualFeeCurrency"
            formControlName="annualFeeCurrency"
            [attr.aria-invalid]="errorOf('annualFeeCurrency') ? 'true' : null"
            class="field-input"
          >
            @for (currency of currencies; track currency.code) {
              <option [value]="currency.code">{{ currency.label }}</option>
            }
          </select>
          @if (errorOf('annualFeeCurrency'); as message) {
            <p class="text-xs text-destructive" data-error="annualFeeCurrency">{{ message }}</p>
          }
        </div>
      </div>

      <app-image-field
        fieldId="photo"
        label="Photo"
        [current]="currentPhoto()"
        [existing]="!!program()?.photoMediaId"
        (fileChange)="onFile($event)"
      />

      @if (access.has('CATALOGUE_EDIT') && program(); as existing) {
        <app-program-accreditations [programId]="existing.id" />
      } @else if (access.has('CATALOGUE_EDIT')) {
        <p class="text-sm text-muted-foreground">{{ lang.t('Enregistrez la filière pour lui associer des accréditations.', 'Save the program to link accreditations.') }}</p>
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
export class ProgramForm implements OnInit {
  readonly lang = inject(LanguageService);
  protected readonly access = inject(StaffAccess);
  private readonly programs = inject(ProgramService);
  private readonly media = inject(MediaService);

  /** The program to edit; null to create one. */
  readonly program = input<Program | null>(null);
  readonly schools = input<School[]>([]);
  readonly schoolState = input<'loading' | 'failed' | 'ready'>('ready');
  readonly saved = output<Program>();
  readonly cancelled = output<void>();

  /** Limits mirror the columns of the `programs` table. */
  readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [notBlank, Validators.maxLength(255)]],
    code: ['', Validators.maxLength(5)],
    duration: ['', optionalYears],
    schoolId: [''],
    description: ['', Validators.maxLength(1000)],
    availableSeats: ['', optionalCount],
    annualFee: ['', optionalAmount],
    annualFeeCurrency: new FormControl<FeeCurrency>('XOF', { nonNullable: true }),
    level: [''],
  });

  readonly levels = PROGRAM_LEVELS;
  readonly currencies = FEE_CURRENCIES;
  readonly levelLabels = computed<Record<ProgramLevel, string>>(() => ({
    BTS_DUT: 'BTS/DUT',
    LICENCE: this.lang.t('Licence', 'Bachelor’s degree'),
    MASTER: this.lang.t('Master', 'Master’s degree'),
    DOCTORAT: this.lang.t('Doctorat', 'Doctorate'),
    AUTRE: this.lang.t('Autre', 'Other'),
  }));

  readonly saving = signal(false);
  readonly error = this.lang.message();

  /** The listed schools, plus the program's own so that the select never silently drops it. */
  readonly knownSchools = computed<Pick<School, 'id' | 'name'>[]>(() => {
    const known: Pick<School, 'id' | 'name'>[] = [...this.schools()];
    const id = this.program()?.schoolId;
    if (id && !known.some((s) => s.id === id)) known.push({ id, name: this.lang.t(`École n° ${id}`, `School #${id}`) });
    return known;
  });

  readonly currentPhoto = computed(() => this.media.publicUrl(this.program()?.photo));

  private photo: File | null = null;
  /** Set once the photo was uploaded, so a retry after a failed save does not upload it again. */
  private uploadedId: number | null = null;

  ngOnInit() {
    const program = this.program();
    if (program) {
      this.form.setValue({
        name: program.name ?? '',
        code: program.code ?? '',
        duration: program.duration ? String(program.duration) : '',
        schoolId: program.schoolId ? String(program.schoolId) : '',
        description: program.description ?? '',
        availableSeats: program.availableSeats != null ? String(program.availableSeats) : '',
        annualFee: program.annualFee != null ? String(program.annualFee) : '',
        annualFeeCurrency: program.annualFeeCurrency ?? 'XOF',
        level: program.level ?? '',
      });
    }
  }

  onFile(file: File | null) {
    this.photo = file;
    this.uploadedId = null;
  }

  errorOf(name: FieldName): string {
    const control = this.form.controls[name];
    if (!control.touched || !control.errors) return '';
    const errors = control.errors;
    if (typeof errors['server'] === 'string') return validationMessage(name, errors['server'], this.lang);
    if (errors['required']) return this.lang.t('Le nom est obligatoire.', 'Name is required.');
    if (errors['maxlength']) {
      const max = errors['maxlength'].requiredLength;
      return this.lang.t(`${max} caractères maximum.`, `Up to ${max} characters.`);
    }
    if (errors['count']) return this.lang.t('Indiquez un nombre entier (0 ou plus).', 'Enter a whole number of 0 or more.');
    if (errors['amount']) return this.lang.t('Indiquez un montant (0 ou plus, 2 décimales max.).', 'Enter an amount of 0 or more, with up to two decimal places.');
    if (errors['years']) return this.lang.t("Indiquez un nombre entier d'années (1 ou plus).", 'Enter a whole number of years, at least 1.');
    return this.lang.t('Valeur invalide.', 'Invalid value.');
  }

  submit() {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set('');

    this.attach()
      .pipe(
        catchError((err: unknown) => throwError(() => new UploadFailed(err))),
        switchMap((photoId) => this.persist(photoId)),
      )
      .subscribe({
        next: (program) => {
          this.saving.set(false);
          this.saved.emit(program);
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
    return this.media.upload(this.photo, 'PROGRAM_PHOTO').pipe(
      tap((m) => (this.uploadedId = m.id)),
      map((m) => m.id),
    );
  }

  private persist(photoId: number | null): Observable<Program> {
    const v = this.form.getRawValue();
    const code = v.code.trim();
    const duration = v.duration.trim();
    const description = v.description.trim();
    const seats = v.availableSeats.trim();
    const fee = v.annualFee.trim().replace(',', '.');
    const input: ProgramInput = {
      ...(code ? { code } : {}),
      name: v.name.trim(),
      ...(duration ? { duration: Number(duration) } : {}),
      // On edit an empty description is sent: the API reads '' as "clear" (null keeps).
      ...(description || this.program() ? { description } : {}),
      ...(seats ? { availableSeats: Number(seats) } : {}),
      ...(fee ? { annualFee: Number(fee) } : {}),
      ...(fee || this.form.controls.annualFeeCurrency.dirty ? { annualFeeCurrency: v.annualFeeCurrency } : {}),
      ...(v.level ? { level: v.level as ProgramLevel } : {}),
      ...(v.schoolId ? { schoolId: Number(v.schoolId) } : {}),
      ...(photoId !== null ? { photoMediaId: photoId } : {}),
    };
    const program = this.program();
    return program ? this.programs.update(program.id, input) : this.programs.create(input);
  }

  private showError(err: unknown) {
    if (err instanceof UploadFailed) {
      this.error.set(() => messageFrom(err.cause, this.lang.t("L'envoi de l'image a échoué.", 'Could not upload the image.'), this.lang));
      return;
    }
    const fields = fieldErrorsFrom(err);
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
