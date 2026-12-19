import { SocialAccessComponent } from '../social/social-access.component';
import { SocialAuthService } from '@services/social-auth.service';
import { ChangeDetectionStrategy, Component, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { defer, catchError, of, switchMap } from 'rxjs';
import { LucideAngularModule, Mail, Lock, User as UserIcon, AlertCircle, UserPlus, GraduationCap, MapPin, Users, BookOpen } from 'lucide-angular';
import { TranslocoDirective } from '@jsverse/transloco';
import { AuthService, RegisterPayload } from '../../../services/auth.service';
import { LocaleService } from '@services/locale.service';

const SENEGAL_SPECIALTIES = [
  'Mathématiques', 'Physique-Chimie', 'Sciences de la Vie et de la Terre (SVT)',
  'Français', 'Anglais', 'Histoire-Géographie', 'Philosophie',
  'Éducation Physique et Sportive (EPS)', 'Sciences Économiques et Sociales (SES)',
  'Informatique', 'Arts Plastiques', 'Musique', 'Arabe', 'Espagnol', 'Allemand',
  'Sciences Physiques', 'Biologie', 'Chimie', 'Lettres Modernes', 'Lettres Classiques',
];

/**
 * Where each field of the API's 400 body (`{ field: message }`) shows up.
 * The confirmation control is named `confirmPassword`, the API calls it
 * `confirmedPassword`.
 */
const API_FIELDS: Record<string, { step: 1 | 2; control: string }> = {
  firstname: { step: 1, control: 'firstname' },
  lastname: { step: 1, control: 'lastname' },
  email: { step: 1, control: 'email' },
  password: { step: 2, control: 'password' },
  confirmedPassword: { step: 2, control: 'confirmPassword' },
  role: { step: 1, control: 'role' },
  qualification: { step: 1, control: 'specialty' },
};

@Component({
  selector: 'app-register-form',
  imports: [SocialAccessComponent, CommonModule, ReactiveFormsModule, LucideAngularModule, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './register-form.component.html'
})
export class RegisterFormComponent {
  protected readonly social = inject(SocialAuthService);
  protected readonly registration = this.social.registration();
  private fb = inject(FormBuilder);
  private authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly locale = inject(LocaleService);

  readonly Mail = Mail;
  readonly Lock = Lock;
  readonly UserIcon = UserIcon;
  readonly AlertCircle = AlertCircle;
  readonly UserPlus = UserPlus;
  readonly GraduationCap = GraduationCap;
  readonly MapPin = MapPin;
  readonly Users = Users;
  readonly BookOpen = BookOpen;

  step = signal(1);
  userType = signal<'student' | 'teacher' | ''>('');
  filteredSpecialties = signal<string[]>([]);
  showSuggestions = signal(false);
  /** A translation key, not a sentence, so a language switch re-renders it. */
  error = signal('');
  isLoading = signal(false);
  /** Messages from the API's 400 body, by API field name. */
  protected readonly serverErrors = signal<Record<string, string>>({});

  step1Form: FormGroup;
  step2Form: FormGroup;

  constructor() {
    this.step1Form = this.fb.group({
      firstname: ['', Validators.required],
      lastname: ['', Validators.required],
      email: ['', [Validators.required, Validators.email]],
      bacType: [''],
      collegeLevel: [''],
      specialty: [''],
      town: ['', Validators.required]
    });

    this.step2Form = this.fb.group({
      password: ['', [Validators.required, Validators.minLength(8)]],
      confirmPassword: ['', Validators.required],
      terms: [false, Validators.requiredTrue]
    });

    if (this.registration) {
      this.step1Form.patchValue({ email: this.registration.email ?? '' });
      for (const name of ['password', 'confirmPassword']) {
        const control = this.step2Form.controls[name];
        control.removeValidators(Validators.required);
        control.updateValueAndValidity();
      }
    }

    this.step1Form.get('specialty')?.valueChanges.subscribe(value => {
      this.handleSpecialtyChange(value || '');
    });
    this.clearServerErrorOnEdit();
  }

  /** The message the API attached to a field, if any. */
  protected fieldError(field: string): string | null {
    return this.serverErrors()[field] ?? null;
  }

  protected specialtyErrorKey(): string | null {
    const specialty = this.step1Form.get('specialty');
    if (!specialty?.touched) return null;
    if (specialty.hasError('maxlength')) return 'auth.register.specialtyTooLong';
    if (specialty.hasError('required') || specialty.hasError('pattern')) return 'auth.register.specialtyRequired';
    return null;
  }

  /**
   * Keeps the API's per-field messages in a signal rather than on the controls:
   * a control's errors are recomputed when its input is re-created (going back
   * to step 1 rebuilds the inputs), which would silently drop them. Returns
   * whether any landed: unknown keys (or a body that is not a field map) fall
   * back to the generic failure text.
   */
  private applyFieldErrors(body: unknown): boolean {
    if (!body || typeof body !== 'object') {
      return false;
    }

    const messages: Record<string, string> = {};
    let firstStep: 1 | 2 | null = null;
    for (const [field, message] of Object.entries(body)) {
      const target = API_FIELDS[field];
      if (!target || typeof message !== 'string') {
        continue;
      }
      messages[field] = message;
      firstStep = firstStep === null ? target.step : (Math.min(firstStep, target.step) as 1 | 2);
    }

    if (firstStep === null) {
      return false;
    }
    this.serverErrors.set(messages);
    this.step.set(firstStep);
    return true;
  }

  /** Editing a field drops the message the API attached to it. */
  private clearServerErrorOnEdit(): void {
    for (const [field, { step, control }] of Object.entries(API_FIELDS)) {
      const form = step === 1 ? this.step1Form : this.step2Form;
      form.get(control)?.valueChanges.subscribe(() => {
        if (this.serverErrors()[field] !== undefined) {
          this.serverErrors.update(({ [field]: _dropped, ...rest }) => rest);
        }
      });
    }
  }

  setUserType(type: 'student' | 'teacher') {
    this.userType.set(type);
    this.serverErrors.update(({ role: _role, qualification: _qualification, ...rest }) => rest);
    if (type === 'student') {
      this.step1Form.get('bacType')?.setValidators(Validators.required);
      this.step1Form.get('collegeLevel')?.setValidators(Validators.required);
      this.step1Form.get('specialty')?.clearValidators();
    } else {
      this.step1Form.get('specialty')?.setValidators([
        Validators.required, Validators.pattern(/\S/), Validators.maxLength(100)
      ]);
      this.step1Form.get('bacType')?.clearValidators();
      this.step1Form.get('collegeLevel')?.clearValidators();
    }
    this.step1Form.get('bacType')?.updateValueAndValidity();
    this.step1Form.get('collegeLevel')?.updateValueAndValidity();
    this.step1Form.get('specialty')?.updateValueAndValidity();
  }

  handleSpecialtyChange(value: string) {
    if (value.trim()) {
      const filtered = SENEGAL_SPECIALTIES.filter(spec =>
        spec.toLowerCase().includes(value.toLowerCase())
      );
      this.filteredSpecialties.set(filtered);
      this.showSuggestions.set(true);
    } else {
      this.filteredSpecialties.set([]);
      this.showSuggestions.set(false);
    }
  }

  selectSpecialty(spec: string) {
    this.step1Form.get('specialty')?.setValue(spec);
    this.showSuggestions.set(false);
    this.filteredSpecialties.set([]);
  }

  /** Back to the page `authGuard` interrupted, else home. Same-site paths only. */
  private afterSignIn(): void {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    if (returnUrl?.startsWith('/') && !returnUrl.startsWith('//')) {
      void this.router.navigateByUrl(returnUrl);
    } else {
      this.goTo('home');
    }
  }

  protected restart() {
    this.social.registration.set(null);
    this.goTo('login');
  }

  protected signInInstead() {
    if (this.registration) {
      this.social.link.set(this.registration);
      this.social.registration.set(null);
    }
    this.goTo('login');
  }

  /** Navigations stay in the language the visitor is reading. */
  protected goTo(...segments: (string | number)[]): void {
    void this.router.navigate(['/', this.locale.active(), ...segments]);
  }

  handleNextStep() {
    this.error.set('');

    if (!this.userType()) {
      this.error.set('auth.register.userTypeRequired');
      return;
    }

    if (this.step1Form.invalid) {
      this.step1Form.markAllAsTouched();
      this.error.set('auth.register.incomplete');
      return;
    }

    this.step.set(2);
  }

  handleSubmit() {
    this.error.set('');
    
    if (this.step2Form.invalid) {
      this.step2Form.markAllAsTouched();
      return;
    }

    const { password, confirmPassword } = this.step2Form.value;

    if (password !== confirmPassword) {
      this.error.set('auth.register.passwordMismatch');
      return;
    }

    this.serverErrors.set({});
    this.isLoading.set(true);

    const email = this.step1Form.value.email;
    // Only the two public registration roles are sent; the API enforces the allowlist.
    // The teacher specialty maps to qualification; other step-one profile fields
    // have no registration API counterpart.
    const userData: RegisterPayload = {
      firstname: this.step1Form.value.firstname,
      lastname: this.step1Form.value.lastname,
      email,
      password,
      confirmedPassword: confirmPassword,
      role: this.userType() === 'teacher' ? 'ROLE_EXPERT'
        : this.userType() === 'student' ? 'ROLE_STUDENT' : undefined,
      ...(this.userType() === 'teacher' ? { qualification: this.step1Form.value.specialty?.trim() } : {}),
      lang: this.locale.active()
    };

    const signup = this.registration ? defer(() => this.social.register(userData)) : this.authService.register(userData).pipe(
      // The account exists and its owner just typed the password: sign them in
      // rather than make them type it again on the login page.
      switchMap(() => this.authService.login(email, password).pipe(
        catchError(() => of(null)),
      )),
    );
    signup.subscribe({
      next: (user) => {
        this.isLoading.set(false);
        if (user) {
          this.afterSignIn();
        } else {
          // Registered but not signed in (the sign-in call failed): the login page says so.
          void this.router.navigate(['/', this.locale.active(), 'login'], {
            queryParams: { registered: '1' },
          });
        }
      },
      // Field messages from a 400 are shown under their fields; anything else
      // gets the front's own text, never the API's raw message.
      error: (err: unknown) => {
        if (this.registration && err instanceof HttpErrorResponse && err.status === 409) {
          this.isLoading.set(false);
          this.signInInstead();
          return;
        }
        const fieldErrors = err instanceof HttpErrorResponse && err.status === 400 && this.applyFieldErrors(err.error);
        this.error.set(fieldErrors ? 'auth.register.fieldErrors' : 'auth.register.failed');
        this.isLoading.set(false);
      }
    });
  }
}
