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
  imports: [Alert, ReactiveFormsModule, EmailChange, PasswordChange],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="max-w-3xl space-y-5">
      <h1 class="text-2xl font-semibold">Mon profil</h1>
      @if (profile(); as user) {
        <form id="identity-form" aria-labelledby="identity-title" [formGroup]="form" (ngSubmit)="save()" (input)="resetFeedback()"
          class="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6">
          <h2 id="identity-title" class="text-lg font-semibold">Identité</h2>
          <div class="grid gap-4 sm:grid-cols-2">
            @for (field of fields; track field.name) {
              <div class="min-w-0 space-y-1">
                <label [for]="field.name" class="text-sm font-medium">{{ field.label }}</label>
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
              {{ saving() ? 'Enregistrement…' : 'Enregistrer' }}
            </button>
            @if (saved()) {
              <p role="status" class="text-sm text-brand-soft-foreground">Identité enregistrée.</p>
            }
          </div>
        </form>
        <app-email-change [profile]="user" />
        <app-password-change />
      } @else if (error()) {
        <app-alert [message]="error()" />
        <button class="btn btn-secondary" type="button" (click)="load()">Réessayer</button>
      } @else {
        <p role="status" class="text-sm text-muted-foreground">Chargement du profil…</p>
      }
    </div>
  `,
})
export class ProfilePage {
  private readonly service = inject(ProfileService);
  private readonly tokens = inject(TokenService);
  private readonly destroyRef = inject(DestroyRef);
  readonly profile = signal<Profile | null>(null);
  readonly form = inject(FormBuilder).nonNullable.group({ firstname: '', lastname: '' });
  readonly fields = [
    { name: 'firstname', label: 'Prénom', autocomplete: 'given-name', max: 100 },
    { name: 'lastname', label: 'Nom', autocomplete: 'family-name', max: 50 },
  ] as const;
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly error = signal('');
  readonly invalid = signal('');

  constructor() {
    this.load();
  }

  load() {
    this.error.set('');
    this.service.get().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: profile => {
        if (profile.id !== this.tokens.user()?.id) {
          this.error.set('Impossible de vérifier votre identité. Reconnectez-vous.');
          return;
        }
        this.tokens.updateName(profile);
        this.profile.set(profile);
        this.form.reset(profile);
      },
      error: err => this.error.set(messageFrom(err, 'Impossible de charger votre profil.')),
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
        this.error.set(`${field.label} obligatoire, ${field.max} caractères maximum.`);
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
        this.error.set(field ? `${field.label} invalide. Vérifiez les caractères saisis.`
          : messageFrom(err, 'Impossible d’enregistrer votre identité. Réessayez.'));
      },
    });
  }
}
