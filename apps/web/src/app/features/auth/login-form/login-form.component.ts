import { SocialAccessComponent } from '../social/social-access.component';
import { SocialAuthService } from '@services/social-auth.service';
import { ChangeDetectionStrategy, Component, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LucideAngularModule, Mail, Lock, AlertCircle, CheckCircle } from 'lucide-angular';
import { TranslocoDirective } from '@jsverse/transloco';
import { AuthService } from '../../../services/auth.service';
import { LocaleService } from '@services/locale.service';
import { isTooManyRequests, retryAfterMinutes } from '@shared/retry-after';

/** A translation key. */
interface Notice {
  key: string;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-login-form',
  imports: [SocialAccessComponent, CommonModule, ReactiveFormsModule, LucideAngularModule, TranslocoDirective, RouterLink],
  templateUrl: './login-form.component.html'
})
export class LoginFormComponent {
  protected readonly social = inject(SocialAuthService);
  private fb = inject(FormBuilder);
  private authService = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly locale = inject(LocaleService);
  private readonly route = inject(ActivatedRoute);

  loginForm: FormGroup;
  // Both hold translation keys, not sentences, so a language switch re-renders
  // them instead of leaving the language they were set in.
  error = signal('');
  /** Values for the error's translation (the wait of a lock-out). */
  errorParams = signal<Record<string, number>>({});
  success = signal<Notice | null>(null);
  isLoading = signal(false);

  readonly Mail = Mail;
  readonly Lock = Lock;
  readonly AlertCircle = AlertCircle;
  readonly CheckCircle = CheckCircle;

  constructor() {
    this.loginForm = this.fb.group({
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required]]
    });

    if (this.route.snapshot.queryParamMap.get('reason') === 'expired') {
      this.error.set('auth.login.sessionExpired');
    } else if (this.route.snapshot.queryParamMap.get('registered') === '1') {
      this.success.set({ key: 'auth.login.registered' });
      // Only claim an email was sent if the server can send one.
      this.authService.getCapabilities().subscribe((c) => {
        if (c.emailEnabled && this.success()?.key === 'auth.login.registered') {
          this.success.set({ key: 'auth.login.registeredEmail' });
        }
      });
    } else if (this.route.snapshot.queryParamMap.get('passwordChanged') === '1') {
      this.success.set({ key: 'auth.login.passwordChanged' });
    } else if (this.route.snapshot.queryParamMap.get('reset') === '1') {
      this.success.set({ key: 'auth.login.reset' });
    }
  }

  handleSubmit() {
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }

    this.error.set('');
    this.errorParams.set({});
    this.success.set(null);
    this.isLoading.set(true);

    const { email, password } = this.loginForm.value;

    this.authService.login(email, password).subscribe({
      next: () => {
        this.success.set({ key: 'auth.login.success' });
        this.isLoading.set(false);
        setTimeout(() => this.afterLogin(), 1000);
      },
      // The API's message is for logs only; the user reads the front's own text.
      // A 401 is the same sentence whatever the cause, so it never says if the email exists.
      error: (err: unknown) => {
        if (isTooManyRequests(err)) {
          // The account is locked for a while: say for how long instead of a generic failure.
          const minutes = retryAfterMinutes(err);
          this.errorParams.set(minutes === null ? {} : { minutes });
          this.error.set(minutes === null ? 'auth.login.tooManyAttemptsNoDelay' : 'auth.login.tooManyAttempts');
        } else {
          this.error.set(err instanceof HttpErrorResponse && err.status === 401 ? 'auth.login.invalidCredentials' : 'auth.login.failed');
        }
        this.isLoading.set(false);
      }
    });
  }

  /** Back to the page `authGuard` interrupted, else home. Same-site paths only. */
  private afterLogin(): void {
    if (this.social.afterLogin()) {
      this.goTo('settings');
      return;
    }
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    if (returnUrl?.startsWith('/') && !returnUrl.startsWith('//')) {
      void this.router.navigateByUrl(returnUrl);
    } else {
      this.goTo('home');
    }
  }

  /** Navigations stay in the language the visitor is reading. */
  protected goTo(...segments: (string | number)[]): void {
    void this.router.navigate(['/', this.locale.active(), ...segments]);
  }
}
