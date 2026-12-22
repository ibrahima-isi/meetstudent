import { LanguageService } from '@services/language.service';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, input, output, signal, WritableSignal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Observable, catchError, forkJoin, map, of, switchMap, tap, throwError } from 'rxjs';
import { Media } from '@models/entities';
import { School, SchoolInput, SchoolMediaCategory, Tag } from '@models/school';
import { MediaService, validateImage } from '@services/media.service';
import { SchoolService } from '@services/school.service';
import { TagService } from '@services/tag.service';
import { Alert } from '@shared/components/alert/alert';
import { fieldErrorsFrom, messageFrom, validationMessage } from '@shared/utils/http-errors';

type SlotName = 'logo' | 'cover';

interface ImageSlot {
  file: File | null;
  previewUrl: string | null;
  error: (() => string) | null;
  removalId: number | null;
  /** Set once the file was uploaded, so a retry after a failed save does not upload it again. */
  uploadedId: number | null;
}

const emptySlot = (): ImageSlot => ({ file: null, previewUrl: null, error: null, removalId: null, uploadedId: null });

const CATEGORY: Record<SlotName, SchoolMediaCategory> = { logo: 'SCHOOL_LOGO', cover: 'SCHOOL_COVER' };

/** API field paths (as the server reports them) that differ from the control names. */
const FIELD_ALIASES: Record<string, string> = {
  'address.location': 'location',
  'address.city': 'city',
  'address.country': 'country',
};

/** `Validators.required` lets whitespace through; the name must not be blank. */
const notBlank = (control: AbstractControl<string>): ValidationErrors | null =>
  control.value.trim() ? null : { required: true };

/** An upload that failed, as opposed to the school save itself. */
class UploadFailed {
  constructor(readonly cause: unknown) {}
}

interface Field {
  name: 'name' | 'code' | 'location' | 'city' | 'country';
  label: () => string;
  /** Tailwind column span on the md+ grid. */
  span: string;
}

type ControlName = Field['name'] | 'description';

@Component({
  selector: 'app-school-form',
  imports: [ReactiveFormsModule, Alert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate class="max-w-3xl space-y-6">
      <h2 class="text-xl font-semibold text-foreground">
        {{ school() ? lang.t("Modifier l'école", 'Edit school') : lang.t('Nouvelle école', 'New school') }}
      </h2>

      <app-alert [message]="error()" />

      <div class="grid gap-4 md:grid-cols-6">
        @for (f of fields; track f.name) {
          <div [class]="'space-y-1 ' + f.span">
            <label [for]="f.name" class="text-sm font-medium text-foreground">{{ f.label() }}</label>
            <input
              [id]="f.name"
              type="text"
              [formControlName]="f.name"
              [attr.aria-invalid]="errorOf(f.name) ? 'true' : null"
              class="field-input "
            />
            @if (errorOf(f.name); as message) {
              <p class="text-xs text-destructive" [attr.data-error]="f.name">{{ message }}</p>
            }
          </div>
        }
        <div class="space-y-1 md:col-span-6">
          <label for="description" class="text-sm font-medium text-foreground">Description</label>
          <textarea
            id="description"
            rows="5"
            formControlName="description"
            [attr.aria-invalid]="errorOf('description') ? 'true' : null"
            aria-describedby="description-hint"
            class="field-input"
          ></textarea>
          <p id="description-hint" class="flex justify-between gap-3 text-xs text-muted-foreground" data-hint>
            <span>{{ lang.t('Facultatif. Laisser vide efface la description.', 'Optional. Leave blank to clear the description.') }}</span>
            <span data-count="description">{{ form.controls.description.value.length }} / 2000</span>
          </p>
          @if (errorOf('description'); as message) {
            <p class="text-xs text-destructive" data-error="description">{{ message }}</p>
          }
        </div>
      </div>

      <fieldset class="space-y-2">
        <legend class="text-sm font-medium text-foreground">Tags</legend>
        @if (tagsLoading()) {
          <p class="text-sm text-muted-foreground">{{ lang.t('Chargement des tags…', 'Loading tags…') }}</p>
        } @else if (!knownTags().length) {
          <p class="text-sm text-muted-foreground">{{ lang.t('Aucun tag disponible.', 'No tags available.') }}</p>
        }
        <div class="flex flex-wrap gap-2">
          @for (tag of knownTags(); track tag.id) {
            <label class="flex cursor-pointer items-center gap-2 rounded-full border border-border-strong bg-card px-3 py-1 text-sm has-[:checked]:border-brand has-[:checked]:bg-brand-soft">
              <input type="checkbox" data-tag [checked]="isSelected(tag)" (change)="toggleTag(tag)" />
              {{ tag.name }}
            </label>
          }
        </div>
      </fieldset>

      <div class="grid gap-6 md:grid-cols-2">
        @for (slot of slotNames; track slot) {
          <div class="space-y-2">
            <label [for]="slot + '-file'" class="text-sm font-medium text-foreground">
              {{ slot === 'logo' ? 'Logo' : lang.t('Image de couverture', 'Cover image') }}
            </label>
            @if (preview(slot); as src) {
              <img
                [src]="src"
                [attr.data-preview]="slot"
                alt=""
                class="h-28 w-full rounded-md border border-border bg-muted object-contain"
              />
            }
            <input
              #fileInput
              [id]="slot + '-file'"
              [disabled]="saving()"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              (change)="onFile(slot, $event)"
              class="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:border-border-strong file:bg-card file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-accent"
            />
            <p class="text-xs text-muted-foreground">{{ lang.t('JPEG, PNG ou WebP, 10 Mo maximum.', 'JPEG, PNG or WebP, up to 10 MB.') }}</p>
            @if (canRemove(slot)) {
              <button
                type="button"
                [disabled]="saving()"
                (click)="removeImage(slot, fileInput)"
                class="btn btn-secondary h-8 px-3 text-xs"
              >
                {{ slot === 'logo' ? lang.t('Retirer le logo', 'Remove logo') : lang.t('Retirer la couverture', 'Remove cover image') }}
              </button>
            }
            @if (slots[slot]().error; as message) {
              <p class="text-xs text-destructive" [attr.data-error]="slot">{{ message() }}</p>
            }
          </div>
        }
      </div>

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
export class SchoolForm implements OnInit, OnDestroy {
  readonly lang = inject(LanguageService);
  private readonly schools = inject(SchoolService);
  private readonly tagService = inject(TagService);
  private readonly media = inject(MediaService);

  /** The school to edit; null to create one. */
  readonly school = input<School | null>(null);
  readonly saved = output<School>();
  readonly cancelled = output<void>();

  readonly fields: Field[] = [
    { name: 'name', label: () => this.lang.t('Nom *', 'Name *'), span: 'md:col-span-4' },
    { name: 'code', label: () => this.lang.t('Code (5 caractères max., unique)', 'Code (unique, up to 5 characters)'), span: 'md:col-span-2' },
    { name: 'location', label: () => this.lang.t('Adresse', 'Street address'), span: 'md:col-span-6' },
    { name: 'city', label: () => this.lang.t('Ville', 'City'), span: 'md:col-span-3' },
    { name: 'country', label: () => this.lang.t('Pays', 'Country'), span: 'md:col-span-3' },
  ];
  readonly slotNames: SlotName[] = ['logo', 'cover'];

  /** Limits mirror the columns of the `schools` table. */
  readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [notBlank, Validators.maxLength(255)]],
    code: ['', Validators.maxLength(5)],
    location: ['', Validators.maxLength(255)],
    city: ['', Validators.maxLength(255)],
    country: ['', Validators.maxLength(255)],
    description: ['', Validators.maxLength(2000)],
  });

  readonly saving = signal(false);
  readonly error = this.lang.message();
  readonly tagsLoading = signal(true);
  private readonly loadedTags = signal<Tag[]>([]);
  private readonly selectedTagIds = signal<number[]>([]);

  readonly slots: Record<SlotName, WritableSignal<ImageSlot>> = {
    logo: signal(emptySlot()),
    cover: signal(emptySlot()),
  };

  /** Loaded tags, plus the school's own so that saving never drops one the list failed to return. */
  readonly knownTags = computed(() => {
    const known = [...this.loadedTags()];
    for (const tag of this.school()?.tags ?? []) {
      if (!known.some((t) => t.id === tag.id)) known.push(tag);
    }
    return known;
  });

  ngOnInit() {
    const school = this.school();
    if (school) {
      this.form.setValue({
        name: school.name ?? '',
        code: school.code ?? '',
        location: school.address?.location ?? '',
        city: school.address?.city ?? '',
        country: school.address?.country ?? '',
        description: school.description ?? '',
      });
      this.selectedTagIds.set((school.tags ?? []).map((t) => t.id).filter((id): id is number => id !== undefined));
    }
    this.tagService.list().subscribe({
      next: (tags) => {
        this.loadedTags.set(tags);
        this.tagsLoading.set(false);
      },
      error: () => {
        this.tagsLoading.set(false);
        this.error.set('Impossible de charger la liste des tags.', 'Could not load tags.');
      },
    });
  }

  ngOnDestroy() {
    for (const name of this.slotNames) this.revoke(this.slots[name]().previewUrl);
  }

  preview(slot: SlotName): string | null {
    const { previewUrl, removalId } = this.slots[slot]();
    return previewUrl ?? (removalId !== null ? null : this.media.publicUrl(this.school()?.[slot]));
  }

  canRemove(slot: SlotName): boolean {
    const { file, removalId } = this.slots[slot]();
    return file !== null || (removalId === null && this.savedImageId(slot) !== null);
  }

  removeImage(slot: SlotName, input: HTMLInputElement) {
    this.revoke(this.slots[slot]().previewUrl);
    this.slots[slot].set({ ...emptySlot(), removalId: this.savedImageId(slot) });
    input.value = '';
    input.focus();
  }

  private savedImageId(slot: SlotName): number | null {
    const school = this.school();
    const id = slot === 'logo' ? school?.logoMediaId : school?.coverMediaId;
    return school?.[slot]?.id ?? id ?? null;
  }

  isSelected(tag: Tag): boolean {
    return tag.id !== undefined && this.selectedTagIds().includes(tag.id);
  }

  toggleTag(tag: Tag) {
    const id = tag.id;
    if (id === undefined) return;
    this.selectedTagIds.update((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));
  }

  onFile(slot: SlotName, event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    const { previewUrl, removalId } = this.slots[slot]();
    this.revoke(previewUrl);
    if (!file) {
      this.slots[slot].set({ ...emptySlot(), removalId });
      return;
    }
    const error = () => validateImage(file, this.lang);
    if (error()) {
      input.value = '';
      this.slots[slot].set({ ...emptySlot(), error });
      return;
    }
    this.slots[slot].set({ ...emptySlot(), file, previewUrl: URL.createObjectURL(file) });
  }

  errorOf(name: ControlName): string {
    const control = this.form.controls[name];
    if (!control.touched || !control.errors) return '';
    const errors = control.errors;
    if (typeof errors['server'] === 'string') return validationMessage(name, errors['server'], this.lang);
    if (errors['required']) return name === 'name' ? this.lang.t('Le nom est obligatoire.', 'Name is required.') : this.lang.t('Ce champ est obligatoire.', 'This field is required.');
    if (errors['maxlength']) {
      const max = errors['maxlength'].requiredLength;
      return this.lang.t(`${max} caractères maximum.`, `Up to ${max} characters.`);
    }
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

    forkJoin([this.attach('logo'), this.attach('cover')])
      .pipe(
        catchError((err: unknown) => throwError(() => new UploadFailed(err))),
        switchMap(([logoId, coverId]) => this.persist(logoId, coverId)),
      )
      .subscribe({
        next: (school) => {
          this.saving.set(false);
          this.saved.emit(school);
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.showError(err);
        },
      });
  }

  /** Uploads the slot's pending file once and yields the media id to attach, if any. */
  private attach(name: SlotName): Observable<number | null> {
    const slot = this.slots[name];
    const { file, uploadedId } = slot();
    if (uploadedId !== null) return of(uploadedId);
    if (!file) return of(null);
    return this.media.upload(file, CATEGORY[name]).pipe(
      tap((m: Media) => slot.update((s) => ({ ...s, uploadedId: m.id }))),
      map((m) => m.id),
    );
  }

  private persist(logoId: number | null, coverId: number | null): Observable<School> {
    const v = this.form.getRawValue();
    const code = v.code.trim();
    const selected = this.selectedTagIds();
    const expectedLogoMediaId = this.slots.logo().removalId;
    const expectedCoverMediaId = this.slots.cover().removalId;
    const input: SchoolInput = {
      ...(code ? { code } : {}),
      name: v.name.trim(),
      address: { location: v.location.trim(), city: v.city.trim(), country: v.country.trim() },
      // Always sent: an empty string clears a previous description.
      description: v.description.trim(),
      tags: this.knownTags()
        .filter((t) => t.id !== undefined && selected.includes(t.id))
        .map((t) => ({ id: t.id, name: t.name })),
      ...(logoId !== null ? { logoMediaId: logoId } : {}),
      ...(coverId !== null ? { coverMediaId: coverId } : {}),
      ...(expectedLogoMediaId !== null ? { removeLogo: true, expectedLogoMediaId } : {}),
      ...(expectedCoverMediaId !== null ? { removeCover: true, expectedCoverMediaId } : {}),
    };
    const school = this.school();
    return school ? this.schools.update(school.id, input) : this.schools.create(input);
  }

  private showError(err: unknown) {
    if (err instanceof UploadFailed) {
      this.error.set(() => messageFrom(err.cause, this.lang.t("L'envoi de l'image a échoué.", 'Could not upload the image.'), this.lang));
      return;
    }
    if (err instanceof HttpErrorResponse && err.status === 409 &&
        (this.slots.logo().removalId !== null || this.slots.cover().removalId !== null)) {
      this.error.set(
        'Conflit lors de l’enregistrement. Vérifiez le code de l’école ou rechargez la fiche pour vérifier les images.',
        'Could not save due to a conflict. Check the school code or reload the form to review the images.',
      );
      return;
    }
    const fields = fieldErrorsFrom(err);
    if (!fields) {
      this.error.set(() => messageFrom(err, this.lang.t("L'enregistrement a échoué.", 'Could not save changes.'), this.lang));
      return;
    }
    let unmapped = false;
    for (const [key, message] of Object.entries(fields)) {
      const control = this.form.get(FIELD_ALIASES[key] ?? key);
      if (control) {
        control.setErrors({ server: message });
        control.markAsTouched();
      } else {
        unmapped = true;
      }
    }
    if (unmapped) this.error.set('Une valeur est invalide.', 'A value is invalid.');
  }

  private revoke(url: string | null) {
    if (url) URL.revokeObjectURL(url);
  }
}
