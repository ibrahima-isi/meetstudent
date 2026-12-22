import { LanguageSwitch } from '@shared/components/language-switch';
import { LanguageService } from '@services/language.service';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService, NotAdminError } from '@services/auth.service';
import { TokenService } from '@services/token.service';
import { WEB_URL } from '@services/api-config';
import { Alert } from '@shared/components/alert/alert';

const NOT_ADMIN_MESSAGE = ['Accès réservé aux administrateurs.', 'Administrator access only.'] as const;

@Component({
  selector: 'app-login-page',
  imports: [LanguageSwitch, ReactiveFormsModule, Alert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="flex min-h-screen items-center justify-center bg-muted px-4">
      <form
        [formGroup]="form"
        (ngSubmit)="submit()"
        class="w-full max-w-sm space-y-4 rounded-xl bg-card p-8 shadow"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 class="text-xl font-semibold text-foreground">MeetStudent</h1>
            <p class="text-sm text-muted-foreground">{{ lang.t('Espace d’administration', 'Administration') }}</p>
          </div>
          <app-language-switch />
        </div>

        @if (passwordChanged && !error()) {
          <p role="status" class="rounded-lg bg-brand-soft p-3 text-sm text-brand-soft-foreground">
            {{ lang.t('Mot de passe modifié. Toutes vos sessions sont fermées. Reconnectez-vous avec votre nouveau mot de passe.', 'Password changed. You have been signed out on all devices. Sign in with your new password.') }}
          </p>
        }
        <app-alert [message]="error()" />

        <div class="space-y-1">
          <label for="email" class="text-sm font-medium text-foreground">{{ lang.t('Adresse e-mail', 'Email address') }}</label>
          <input
            id="email"
            type="email"
            formControlName="email"
            autocomplete="username"
            class="field-input "
          />
        </div>
        <div class="space-y-1">
          <label for="password" class="text-sm font-medium text-foreground">{{ lang.t('Mot de passe', 'Password') }}</label>
          <input
            id="password"
            type="password"
            formControlName="password"
            autocomplete="current-password"
            class="field-input "
          />
        </div>

        <a
          [href]="webUrl + '/' + lang.locale() + '/forgot-password'"
          class="inline-flex min-h-11 items-center rounded text-sm font-medium text-brand hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >{{ lang.t('Mot de passe oublié ?', 'Forgot password?') }}</a>

        <button
          type="submit"
          [disabled]="loading()"
          class="btn btn-primary w-full"
        >
          {{ loading() ? lang.t('Connexion…', 'Signing in…') : lang.t('Se connecter', 'Sign in') }}
        </button>
      </form>
    </main>
  `,
})
export class LoginPage {
  readonly lang = inject(LanguageService);
  readonly webUrl = inject(WEB_URL);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;

  readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });
  readonly loading = signal(false);
  readonly error = this.lang.message();

  private readonly tokens = inject(TokenService);
  readonly passwordChanged = this.tokens.passwordChanged();

  constructor() {
    this.tokens.passwordChanged.set(false);
    const reason = this.query.get('reason');
    if (reason === 'expired') {
      this.error.set('Votre session a expiré. Reconnectez-vous pour continuer.', 'Your session has expired. Sign in again to continue.');
    } else if (reason === 'forbidden') {
      this.error.set(...NOT_ADMIN_MESSAGE);
    }
  }

  submit() {
    if (this.form.invalid || this.loading()) {
      this.form.markAllAsTouched();
      return;
    }
    const { email, password } = this.form.getRawValue();
    this.loading.set(true);
    this.error.set('');

    this.auth.login(email, password).subscribe({
      next: () => this.router.navigateByUrl(this.returnUrl()),
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(...this.messageFor(err));
      },
    });
  }

  /** Only same-app paths: `//host` and absolute URLs would be an open redirect. */
  private returnUrl(): string {
    const url = this.query.get('returnUrl');
    return url && url.startsWith('/') && !url.startsWith('//') ? url : '/';
  }

  private messageFor(err: unknown): readonly [string, string] {
    if (err instanceof NotAdminError) return NOT_ADMIN_MESSAGE;
    if (err instanceof HttpErrorResponse && (err.status === 401 || err.status === 403)) {
      return ['Identifiants incorrects.', 'Incorrect email or password.'];
    }
    return ['Impossible de joindre le serveur. Réessayez plus tard.', 'Unable to reach the server. Try again later.'];
  }
}
