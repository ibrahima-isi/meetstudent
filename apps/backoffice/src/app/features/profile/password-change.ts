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
      class="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6">
      <div>
        <h2 id="password-title" class="text-lg font-semibold">Mot de passe</h2>
        <p id="password-help" class="mt-1 text-sm text-muted-foreground">
          Choisissez un mot de passe différent, de 8 caractères minimum et 72 octets maximum.
          Ce changement fermera toutes vos sessions.
        </p>
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        @for (field of fields; track field.name) {
          <div class="min-w-0 space-y-1" [class.sm:col-span-2]="$first">
            <label class="text-sm font-medium" [for]="field.name">{{ field.label }}</label>
            <input type="password" class="field-input" [id]="field.name" [formControlName]="field.name"
              required [readOnly]="saving()" [autocomplete]="$first ? 'current-password' : 'new-password'"
              aria-describedby="password-help password-error" />
          </div>
        }
      </div>
      <app-alert id="password-error" [message]="error()" />
      <button type="submit" class="btn btn-primary" [disabled]="saving()">
        {{ saving() ? 'Modification…' : 'Modifier le mot de passe' }}
      </button>
    </form>
  `,
})
export class PasswordChange {
  private readonly service = inject(ProfileService);
  readonly fields = [
    { name: 'currentPassword', label: 'Mot de passe actuel' },
    { name: 'newPassword', label: 'Nouveau mot de passe' },
    { name: 'confirmPassword', label: 'Confirmez le mot de passe' },
  ];
  readonly form = inject(FormBuilder).nonNullable.group({
    currentPassword: '', newPassword: '', confirmPassword: '',
  });
  readonly saving = signal(false);
  readonly error = signal('');

  save() {
    if (this.saving()) return;
    const body = this.form.getRawValue();
    const { currentPassword, newPassword, confirmPassword } = body;
    if (!currentPassword.trim()) return this.error.set('Saisissez votre mot de passe actuel.');
    if (!newPassword.trim() || !/^.{8,}$/u.test(newPassword)) {
      return this.error.set('Le nouveau mot de passe doit contenir au moins 8 caractères.');
    }
    if (tooLong(currentPassword) || tooLong(newPassword)) {
      return this.error.set('Un mot de passe ne doit pas dépasser 72 octets.');
    }
    if (currentPassword === newPassword) return this.error.set('Choisissez un mot de passe différent.');
    if (newPassword !== confirmPassword) return this.error.set('Les mots de passe ne correspondent pas.');

    this.saving.set(true);
    this.error.set('');
    this.form.reset();
    // Keep observing the result across navigation so a successful change always ends the session.
    this.service.changePassword(body).subscribe({
      error: err => {
        this.saving.set(false);
        this.error.set(credentialError(err));
      },
    });
  }
}
