import { SocialAccessComponent } from '../../auth/social/social-access.component';
import { SocialAuthService } from '@services/social-auth.service';
import { ChangeDetectionStrategy, Component, signal, input, OnInit, inject, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { LucideAngularModule, ArrowLeft, User as UserIcon, Phone, MapPin, GraduationCap, Book, Save, Heart, Briefcase, MailCheck, BadgeCheck, CircleX, Hourglass } from 'lucide-angular';
import { pluralKey } from '@i18n/plural';
import { LocaleService } from '@services/locale.service';
import { TokenService } from '@services/token.service';
import { ProfileUpdate, UserService } from '@services/user.service';
import { MediaService } from '@services/media.service';
import { WishlistService } from '@services/wishlist.service';
import { User } from '@models/entities';
import { ROLE_ADMIN, ROLE_EXPERT, ROLE_STUDENT } from '@models/roles';
import { UserDocumentsComponent } from '../user-documents/user-documents.component';
import { ProfileEmailSectionComponent } from './profile-email-section/profile-email-section.component';
import { MeshBackgroundComponent } from '@shared/components/mesh-background/mesh-background.component';
import { WishlistItemComponent } from '@shared/components/wishlist-item/wishlist-item.component';
import { WishlistProgramItemComponent } from '@shared/components/wishlist-program-item/wishlist-program-item.component';
import { TranslocoDirective } from '@jsverse/transloco';
import { isTooManyRequests, retryAfterMinutes } from '@shared/retry-after';

/** The fields of the API's 400 body (`{ field: message }`) this form can show. */
const FORM_FIELDS = ['firstname', 'lastname', 'phone', 'qualification', 'password', 'currentPassword'] as const;
type FormField = (typeof FORM_FIELDS)[number];

/** A translation key, so a language switch re-renders the message. */
type SaveStatus = 'saved' | 'fieldErrors' | 'failed' | 'locked' | null;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-profile-page',
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterLink,
    LucideAngularModule,
    UserDocumentsComponent,
    ProfileEmailSectionComponent,
    SocialAccessComponent,
    MeshBackgroundComponent,
    WishlistItemComponent,
    WishlistProgramItemComponent,
    TranslocoDirective,
  ],
  templateUrl: './profile-page.component.html'
})
export class ProfilePageComponent implements OnInit {
  protected readonly social = inject(SocialAuthService);
  readonly settings = input(false);
  private readonly media = inject(MediaService);
  protected readonly avatar = computed(() => this.media.resolveUrl({ publicUrl: this.profile().photoUrl ?? null }));
  protected readonly uploadingPhoto = signal(false);
  protected readonly photoError = signal(false);
  protected readonly confirmingDelete = signal(false);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal(false);
  protected readonly deletePassword = new FormControl('', { nonNullable: true, validators: Validators.required });
  private tokenService = inject(TokenService);
  private readonly userService = inject(UserService);
  private readonly router = inject(Router);
  protected readonly locale = inject(LocaleService);
  protected readonly wishlist = inject(WishlistService);
  protected readonly canWishlist = this.wishlist.available;

  readonly ArrowLeft = ArrowLeft;
  readonly UserIcon = UserIcon;
  readonly Phone = Phone;
  readonly MapPin = MapPin;
  readonly GraduationCap = GraduationCap;
  readonly Book = Book;
  readonly Save = Save;
  readonly Heart = Heart;
  readonly Briefcase = Briefcase;
  readonly MailCheck = MailCheck;
  readonly BadgeCheck = BadgeCheck;
  readonly CircleX = CircleX;
  readonly Hourglass = Hourglass;

  profile = signal<Partial<User>>({
    firstname: '',
    lastname: '',
    email: '',
    role: { name: ROLE_STUDENT },
  });

  // Read confirmation live without replacing the editable profile snapshot.
  protected readonly emailVerified = computed(() => {
    const current = this.tokenService.user();
    return current && current.id === this.profile().id && current.email === this.profile().email
      ? current.emailVerified : undefined;
  });
  protected readonly isStudent = computed(() => this.profile().role?.name === ROLE_STUDENT);
  protected readonly isAdmin = computed(() => this.profile().role?.name === ROLE_ADMIN);
  protected readonly isExpert = computed(() => this.profile().role?.name === ROLE_EXPERT);

  protected readonly fullName = computed(() => `${this.profile().firstname ?? ''} ${this.profile().lastname ?? ''}`.trim());
  /** Up to two letters for the avatar: first name and last name, whichever exist. */
  protected readonly initials = computed(() =>
    [this.profile().firstname, this.profile().lastname]
      .map((part) => part?.trim()[0]?.toUpperCase() ?? '')
      .join(''),
  );

  /**
   * The editable fields. The email is not one of them: it changes through its own
   * section (current password + a link to the new address). `qualification` is the
   * bac type for a student and the specialty for an expert — one backend field, two inputs. `password` is a
   * new password: empty means unchanged, otherwise 8 characters or more (the
   * backend rule).
   */
  protected readonly form = inject(NonNullableFormBuilder).group({
    firstname: ['', Validators.required],
    lastname: ['', Validators.required],
    phone: ['', Validators.pattern(/^\+?(?:[0-9][ -]?){6,14}[0-9]$/)],
    qualification: [''],
    password: ['', Validators.minLength(8)],
    currentPassword: [''],
  });

  isEditing = signal(false);
  protected readonly isSaving = signal(false);
  protected readonly saveStatus = signal<SaveStatus>(null);
  /** The wait of a lock-out, in minutes; null when the API did not say. */
  protected readonly waitMinutes = signal<number | null>(null);
  /** Messages from the API's 400 body, by field. */
  protected readonly serverErrors = signal<Partial<Record<FormField, string>>>({});

  constructor() {
    this.form.controls.password.valueChanges.subscribe((password) => {
      const current = this.form.controls.currentPassword;
      current.setValidators(password && !this.social.passwordless() ? Validators.required : null);
      current.updateValueAndValidity();
    });
    // Editing a field drops the message the API attached to it.
    for (const field of FORM_FIELDS) {
      this.form.controls[field].valueChanges.subscribe(() => {
        if (this.serverErrors()[field] !== undefined) {
          this.serverErrors.update(({ [field]: _dropped, ...rest }) => rest);
        }
      });
    }
  }

  ngOnInit() {
    const currentUser = this.tokenService.user();
    if (currentUser) {
      this.profile.set(currentUser);
      this.resetForm();
      if (!this.settings()) this.refreshExpertStatus(currentUser);
    }

    if (this.settings()) {
      this.isEditing.set(true);
    } else if (this.canWishlist()) {
      this.wishlist.load();
    }
  }

  /** An admin decides while the expert is away: reading the account again brings the decision in. */
  private refreshExpertStatus(current: Partial<User>): void {
    if (current.role?.name !== ROLE_EXPERT) return;
    this.userService.refreshSessionUser().subscribe((updated) => {
      if (updated) this.profile.set(updated);
    });
  }

  /** The key for a count, by the plural rule of the language being read. */
  protected plural(base: string, count: number): string {
    return pluralKey(base, count, this.locale.active());
  }

  /** The message the API attached to a field, if any. */
  protected serverError(field: FormField): string | null {
    return this.serverErrors()[field] ?? null;
  }

  /** Why a field is invalid, as a translation key; shown once it was touched. */
  protected clientError(field: FormField): string | null {
    const control = this.form.controls[field];
    if (!control.touched || !control.errors) {
      return null;
    }
    if (control.errors['required']) return 'profile.errors.required';
    if (control.errors['pattern']) return 'settings.invalidPhone';
    if (control.errors['minlength']) return 'profile.errors.passwordMin';
    return null;
  }

  handleSave() {
    if (this.isSaving()) {
      return;
    }

    this.saveStatus.set(null);
    const id = this.profile().id;
    if (this.form.invalid || id === undefined) {
      this.form.markAllAsTouched();
      return;
    }

    const { password, currentPassword, phone, ...fields } = this.form.getRawValue();
    const credential = password && this.social.passwordless() ? this.social.takeProof() : currentPassword;
    if (password && !credential) return;
    const changes: ProfileUpdate = password ? { ...fields, password, currentPassword: credential } : fields;

    if (this.form.controls.phone.dirty) changes.phone = phone.replace(/[ -]/g, '');
    this.serverErrors.set({});
    this.isSaving.set(true);
    this.userService.updateProfile(id, changes).subscribe({
      next: (saved) => {
        if (password) {
          this.tokenService.clear();
          this.resetForm();
          this.isSaving.set(false);
          void this.router.navigate(['/', this.locale.active(), 'login'], { queryParams: { passwordChanged: '1' } });
          return;
        }
        const updated: User = { ...(this.profile() as User), ...saved };
        this.tokenService.setUser(updated);
        this.profile.set(updated);
        this.resetForm();
        this.isEditing.set(false);
        this.isSaving.set(false);
        this.saveStatus.set('saved');
      },
      error: (err: unknown) => {
        this.isSaving.set(false);
        if (isTooManyRequests(err)) {
          // Too many wrong current passwords: say for how long instead of a generic failure.
          this.waitMinutes.set(retryAfterMinutes(err));
          this.saveStatus.set('locked');
          return;
        }
        const mapped = err instanceof HttpErrorResponse && err.status === 400 && this.applyFieldErrors(err.error);
        this.saveStatus.set(mapped ? 'fieldErrors' : 'failed');
      },
    });
  }

  protected editProfile(): void {
    if (!this.settings()) {
      void this.router.navigate(['/', this.locale.active(), 'settings'], { fragment: 'identity' });
      return;
    }
    this.saveStatus.set(null);
    this.isEditing.set(true);
  }

  protected uploadPhoto(input: HTMLInputElement): void {
    const file = input.files?.[0];
    if (!file || this.uploadingPhoto()) return;
    input.value = '';
    this.photoError.set(false);
    this.uploadingPhoto.set(true);
    this.media.upload(file, 'USER_PHOTO').subscribe({
      next: (photo) => {
        this.uploadingPhoto.set(false);
        const current = this.tokenService.user();
        if (!current || current.id !== this.profile().id) return;
        const updated = { ...current, photoUrl: photo.publicUrl ?? undefined };
        this.tokenService.setUser(updated);
        this.profile.update(profile => ({ ...profile, photoUrl: updated.photoUrl }));
      },
      error: () => {
        this.uploadingPhoto.set(false);
        this.photoError.set(true);
      },
    });
  }

  protected closeDelete(): void {
    this.deletePassword.reset();
    this.confirmingDelete.set(false);
    this.deleteError.set(false);
  }

  protected deleteAccount(): void {
    const id = this.profile().id;
    if (!id || !this.confirmingDelete() || this.deleting()) return;
    const credential = this.social.passwordless() ? this.social.takeProof() : this.deletePassword.value;
    if (!credential) return;
    this.deleting.set(true);
    this.deleteError.set(false);
    this.userService.deleteAccount(id, credential).subscribe({
      next: () => {
        this.tokenService.clear();
        this.goTo('login');
      },
      error: () => {
        this.deleting.set(false);
        this.deletePassword.reset();
        this.deleteError.set(true);
      },
    });
  }

  handleCancel() {
    this.resetForm();
    this.serverErrors.set({});
    this.saveStatus.set(null);
    this.isEditing.set(false);
  }

  /** Returns whether any message landed; anything else falls back to the generic failure. */
  private applyFieldErrors(body: unknown): boolean {
    if (!body || typeof body !== 'object') {
      return false;
    }

    const messages: Partial<Record<FormField, string>> = {};
    for (const field of FORM_FIELDS) {
      const message = (body as Record<string, unknown>)[field];
      if (typeof message === 'string') {
        messages[field] = message;
      }
    }

    if (Object.keys(messages).length === 0) {
      return false;
    }
    this.serverErrors.set(messages);
    return true;
  }

  private resetForm(): void {
    const { firstname, lastname, qualification } = this.profile();
    this.form.reset({
      firstname: firstname ?? '',
      lastname: lastname ?? '',
      qualification: qualification ?? '',
      phone: this.profile().phone ?? '',
      password: '',
      currentPassword: '',
    });
  }

  /** Navigations stay in the language the visitor is reading. */
  protected goTo(...segments: (string | number)[]): void {
    void this.router.navigate(['/', this.locale.active(), ...segments]);
  }
}
