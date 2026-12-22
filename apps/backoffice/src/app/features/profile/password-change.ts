import { LanguageService } from '@services/language.service';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ProfileService } from '@services/profile.service';
import { Alert } from '@shared/components/alert/alert';
import { credentialError, tooLong } from './credentials';

@Component({
  selector: 'app-password-change',
  host: { class: 'block' },
  imports: [Alert, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form id="password-form" aria-labelledby="password-title" [formGroup]="form" (ngSubmit)="save()" (input)="error.set('')"
      class="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6">
      <div>
        <h2 id="password-title" class="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
          <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-soft-foreground">
            <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3m-5 5v2"/></svg>
          </span>
          {{ lang.t('Mot de passe', 'Password') }}
        </h2>
        <p id="password-help" class="mt-3 text-sm leading-relaxed text-muted-foreground">
          {{ lang.t('Choisissez un mot de passe différent, de 8 caractères minimum et 72 octets maximum.', 'Choose a different password with at least 8 characters and no more than 72 bytes.') }}
          {{ lang.t('Ce changement fermera toutes vos sessions.', 'This will sign you out on all devices.') }}
        </p>
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        @for (field of fields; track field.name) {
          <div class="min-w-0 space-y-1" [class.sm:col-span-2]="$first">
            <label class="text-sm font-medium" [for]="field.name">{{ lang.t(field.label, field.english) }}</label>
            <input type="password" class="field-input" [id]="field.name" [formControlName]="field.name"
              required [readOnly]="saving()" [autocomplete]="$first ? 'current-password' : 'new-password'"
              aria-describedby="password-help password-error" />
          </div>
        }
      </div>
      <app-alert id="password-error" [message]="error()" />
      <button type="submit" class="btn btn-primary" [disabled]="saving()">
        {{ saving() ? lang.t('Modification…', 'Updating…') : lang.t('Modifier le mot de passe', 'Change password') }}
      </button>
    </form>
  `,
})
export class PasswordChange {
  readonly lang = inject(LanguageService);
  private readonly service = inject(ProfileService);
  readonly fields = [
    { name: 'currentPassword', label: 'Mot de passe actuel', english: 'Current password' },
    { name: 'newPassword', label: 'Nouveau mot de passe', english: 'New password' },
    { name: 'confirmPassword', label: 'Confirmez le mot de passe', english: 'Confirm password' },
  ];
  readonly form = inject(FormBuilder).nonNullable.group({
    currentPassword: '', newPassword: '', confirmPassword: '',
  });
  readonly saving = signal(false);
  readonly error = this.lang.message();

  save() {
    if (this.saving()) return;
    const body = this.form.getRawValue();
    const { currentPassword, newPassword, confirmPassword } = body;
    if (!currentPassword.trim()) return this.error.set('Saisissez votre mot de passe actuel.', 'Enter your current password.');
    if (!newPassword.trim() || !/^.{8,}$/u.test(newPassword)) {
      return this.error.set('Le nouveau mot de passe doit contenir au moins 8 caractères.', 'Your new password must contain at least 8 characters.');
    }
    if (tooLong(currentPassword) || tooLong(newPassword)) {
      return this.error.set('Un mot de passe ne doit pas dépasser 72 octets.', 'Passwords must not exceed 72 bytes.');
    }
    if (currentPassword === newPassword) return this.error.set('Choisissez un mot de passe différent.', 'Choose a different password.');
    if (newPassword !== confirmPassword) return this.error.set('Les mots de passe ne correspondent pas.', 'Passwords do not match.');

    this.saving.set(true);
    this.error.set('');
    this.form.reset();
    // Keep observing the result across navigation so a successful change always ends the session.
    this.service.changePassword(body).subscribe({
      error: err => {
        this.saving.set(false);
        this.error.set(...credentialError(err));
      },
    });
  }
}
