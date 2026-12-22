import { AccountAvatar } from '@shared/components/account-avatar';
import { StaffAccess } from '@services/staff-access.service';
import { LanguageService } from '@services/language.service';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Profile, ProfileService } from '@services/profile.service';
import { TokenService } from '@services/token.service';
import { Alert } from '@shared/components/alert/alert';
import { fieldErrorsFrom, messageFrom } from '@shared/utils/http-errors';
import { EmailChange } from './email-change';
import { PasswordChange } from './password-change';

@Component({
  selector: 'app-profile-page',
  imports: [AccountAvatar, Alert, ReactiveFormsModule, EmailChange, PasswordChange],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mx-auto max-w-3xl space-y-5 pb-4">
      <div class="flex flex-wrap items-center gap-4 py-1">
        <app-account-avatar [name]="displayName()" class="size-14 text-xl ring-4 ring-brand-soft" />
        <div class="min-w-0 flex-1">
          <h1 class="text-2xl font-semibold tracking-tight">{{ lang.t('Mon profil', 'My profile') }}</h1>
          @if (displayName()) {
            <p class="text-sm wrap-anywhere text-muted-foreground">{{ displayName() }}</p>
          }
        </div>
        <span class="rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand-soft-foreground">
          {{ full() ? lang.t('Accès complet', 'Full access') : lang.t('Accès limité', 'Limited access') }}
        </span>
      </div>
      @if (profile(); as user) {
        <form id="identity-form" aria-labelledby="identity-title" [formGroup]="form" (ngSubmit)="save()" (input)="resetFeedback()"
          class="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6">
          <h2 id="identity-title" class="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
            <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-soft-foreground">
              <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2"/></svg>
            </span>
            {{ lang.t('Identité', 'Personal details') }}
          </h2>
          <div class="grid gap-4 sm:grid-cols-2">
            @for (field of fields; track field.name) {
              <div class="min-w-0 space-y-1">
                <label [for]="field.name" class="text-sm font-medium">{{ lang.t(field.label, field.english) }}</label>
                <input [id]="field.name" [formControlName]="field.name" [autocomplete]="field.autocomplete"
                  required [maxlength]="field.max" [readOnly]="saving()" class="field-input"
                  [attr.aria-invalid]="invalid() === field.name"
                  [attr.aria-describedby]="invalid() === field.name ? 'identity-error' : null" />
              </div>
            }
          </div>
          <app-alert id="identity-error" [message]="error()" />
          <div class="flex flex-wrap items-center gap-3">
            <button class="btn btn-primary" type="submit" [disabled]="saving()">
              {{ saving() ? lang.t('Enregistrement…', 'Saving…') : lang.t('Enregistrer', 'Save changes') }}
            </button>
            @if (saved()) {
              <p role="status" class="text-sm text-brand-soft-foreground">{{ lang.t('Identité enregistrée.', 'Personal details saved.') }}</p>
            }
          </div>
        </form>
        <app-email-change [profile]="user" />
        <app-password-change />
      } @else if (error()) {
        <app-alert [message]="error()" />
        <button class="btn btn-secondary" type="button" (click)="load()">{{ lang.t('Réessayer', 'Retry') }}</button>
      } @else {
        <p role="status" class="text-sm text-muted-foreground">{{ lang.t('Chargement du profil…', 'Loading profile…') }}</p>
      }
    </div>
  `,
})
export class ProfilePage {
  readonly full = inject(StaffAccess).full;
  readonly lang = inject(LanguageService);
  private readonly service = inject(ProfileService);
  private readonly tokens = inject(TokenService);
  readonly displayName = this.tokens.displayName;
  private readonly destroyRef = inject(DestroyRef);
  readonly profile = signal<Profile | null>(null);
  readonly form = inject(FormBuilder).nonNullable.group({ firstname: '', lastname: '' });
  readonly fields = [
    { name: 'firstname', label: 'Prénom', english: 'First name', autocomplete: 'given-name', max: 100 },
    { name: 'lastname', label: 'Nom', english: 'Last name', autocomplete: 'family-name', max: 50 },
  ] as const;
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly error = this.lang.message();
  readonly invalid = signal('');

  constructor() {
    this.load();
  }

  load() {
    this.error.set('');
    this.service.get().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: profile => {
        if (profile.id !== this.tokens.user()?.id) {
          this.error.set('Impossible de vérifier votre identité. Reconnectez-vous.', 'Unable to verify your identity. Sign in again.');
          return;
        }
        this.tokens.updateName(profile);
        this.profile.set(profile);
        this.form.reset(profile);
      },
      error: err => this.error.set(() => messageFrom(err, this.lang.t('Impossible de charger votre profil.', 'Unable to load your profile.'), this.lang)),
    });
  }

  resetFeedback() {
    this.saved.set(false);
    this.invalid.set('');
    this.error.set('');
  }

  save() {
    if (this.saving()) return;
    this.resetFeedback();
    const { firstname, lastname } = this.form.getRawValue();
    const names = { firstname: firstname.trim(), lastname: lastname.trim() };
    for (const field of this.fields) {
      if (!names[field.name] || names[field.name].length > field.max) {
        this.invalid.set(field.name);
        this.error.set(`${field.label} obligatoire, ${field.max} caractères maximum.`,
          `${field.english} is required, up to ${field.max} characters.`);
        return;
      }
    }
    this.saving.set(true);
    this.service.updateName(names).subscribe({
      next: updated => {
        this.saving.set(false);
        this.form.reset(updated);
        this.saved.set(true);
      },
      error: err => {
        this.saving.set(false);
        const errors = fieldErrorsFrom(err);
        const field = this.fields.find(f => errors?.[f.name]);
        this.invalid.set(field?.name ?? '');
        if (field) {
          this.error.set(`${field.label} invalide. Vérifiez les caractères saisis.`, `Check the characters in your ${field.english.toLowerCase()}.`);
        } else {
          this.error.set(() => messageFrom(err, this.lang.t('Impossible d’enregistrer votre identité. Réessayez.', 'Unable to save your details. Try again.'), this.lang));
        }
      },
    });
  }
}
