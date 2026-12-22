import { LanguageService } from '@services/language.service';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable } from 'rxjs';
import { Profile, ProfileService } from '@services/profile.service';
import { Alert } from '@shared/components/alert/alert';
import { credentialError, tooLong } from './credentials';

@Component({
  selector: 'app-email-change',
  host: { class: 'block' },
  imports: [ReactiveFormsModule, Alert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-labelledby="email-title" class="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6">
      <div>
        <h2 id="email-title" class="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
          <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-soft-foreground">
            <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg>
          </span>
          {{ lang.t('Adresse e-mail', 'Email address') }}
        </h2>
        <p class="mt-3 text-sm leading-relaxed text-muted-foreground">
          {{ lang.t('Votre adresse de connexion reste', 'Your sign-in address will remain') }} <strong class="wrap-anywhere text-foreground">{{ profile().email }}</strong>
          {{ lang.t('jusqu’à la confirmation du changement sur le site public.', 'until you confirm the change on the public website.') }}
          {{ lang.t('Vous devrez alors vous reconnecter sur tous vos appareils avec la nouvelle adresse.', 'You will then need to sign in again on all devices with your new address.') }}
        </p>
      </div>
      @if (busy() === 'load') {
        <p role="status" class="text-sm text-muted-foreground">{{ lang.t('Vérification des demandes en cours…', 'Checking pending requests…') }}</p>
      } @else if (pending() === undefined) {
        <button class="btn btn-secondary" type="button" (click)="load()">{{ lang.t('Réessayer', 'Retry') }}</button>
      } @else if (pending(); as address) {
        <div class="space-y-2 rounded-lg bg-brand-soft p-4 text-sm text-brand-soft-foreground">
          <p>{{ lang.t('En attente de confirmation pour', 'Awaiting confirmation for') }} <strong class="wrap-anywhere">{{ address }}</strong></p>
          <p>{{ lang.t('Utilisez le dernier lien reçu. Si le lien a expiré ou a déjà été utilisé, vérifiez votre adresse de connexion avant de renouveler la demande.', 'Use the most recent link. If it has expired or has already been used, check your sign-in address before trying again.') }}</p>
        </div>
        <div class="flex flex-wrap gap-3">
          <button class="btn btn-primary" type="button" data-resend [disabled]="!!busy()" (click)="resend()">
            {{ busy() === 'resend' ? lang.t('Envoi…', 'Sending…') : lang.t('Renvoyer le lien', 'Resend link') }}
          </button>
          <button class="btn btn-secondary" type="button" data-cancel [disabled]="!!busy()" (click)="cancel()">
            {{ busy() === 'cancel' ? lang.t('Annulation…', 'Cancelling…') : lang.t('Annuler la demande', 'Cancel request') }}
          </button>
        </div>
      } @else {
        <form id="email-form" aria-labelledby="email-title" [formGroup]="form" (ngSubmit)="request()" (input)="clearFeedback()" class="space-y-4">
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="min-w-0 space-y-1">
              <label class="text-sm font-medium" for="newEmail">{{ lang.t('Nouvelle adresse e-mail', 'New email address') }}</label>
              <input id="newEmail" type="email" class="field-input" autocomplete="email" formControlName="newEmail"
                required maxlength="255" [readOnly]="!!busy()" aria-describedby="email-error" />
            </div>
            <div class="min-w-0 space-y-1">
              <label class="text-sm font-medium" for="emailPassword">{{ lang.t('Mot de passe actuel', 'Current password') }}</label>
              <input id="emailPassword" type="password" class="field-input" autocomplete="current-password"
                formControlName="currentPassword" required [readOnly]="!!busy()" aria-describedby="email-error" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary" [disabled]="!!busy()">
            {{ busy() ? lang.t('Envoi…', 'Sending…') : lang.t('Envoyer le lien', 'Send link') }}
          </button>
        </form>
      }
      <app-alert id="email-error" [message]="error()" />
      @if (notice()) {
        <p role="status" class="text-sm text-brand-soft-foreground">{{ notice() }}</p>
      }
    </section>
  `,
})
export class EmailChange implements OnInit {
  readonly lang = inject(LanguageService);
  readonly profile = input.required<Profile>();
  private readonly service = inject(ProfileService);
  private readonly destroyRef = inject(DestroyRef);
  readonly form = inject(FormBuilder).nonNullable.group({
    newEmail: ['', [Validators.email, Validators.required, Validators.maxLength(255)]],
    currentPassword: '',
  });
  // undefined means the pending state could not be read. Never silently replace a pending request.
  readonly pending = signal<string | null | undefined>(undefined);
  readonly busy = signal<'load' | 'send' | 'resend' | 'cancel' | null>(null);
  readonly error = this.lang.message();
  readonly notice = this.lang.message();

  ngOnInit() {
    this.load();
  }

  clearFeedback() {
    this.error.set('');
    this.notice.set('');
  }

  load(resent = false) {
    this.clearFeedback();
    this.pending.set(undefined);
    this.busy.set('load');
    this.service.pendingEmail(this.profile().id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => {
        this.pending.set(result.pendingEmail ?? null);
        if (resent && result.pendingEmail) this.notice.set('Nouvel envoi demandé. Le lien précédent est désactivé.', 'New link requested. The previous link is no longer valid.');
        this.busy.set(null);
      },
      error: () => {
        this.busy.set(null);
        this.error.set('Impossible de vérifier les demandes en cours.', 'Unable to check pending requests.');
      },
    });
  }

  request() {
    if (this.busy()) return;
    const { newEmail, currentPassword } = this.form.getRawValue();
    if (this.form.controls.newEmail.invalid) return this.error.set('Saisissez une adresse e-mail valide.', 'Enter a valid email address.');
    if (newEmail.toLowerCase() === this.profile().email.toLowerCase()) {
      return this.error.set('Cette adresse est déjà votre adresse de connexion.', 'You already use this email address to sign in.');
    }
    if (!currentPassword.trim() || tooLong(currentPassword)) {
      return this.error.set('Saisissez votre mot de passe actuel (72 octets maximum).', 'Enter your current password (up to 72 bytes).');
    }
    this.form.controls.currentPassword.reset();
    this.run('send', this.service.changeEmail(this.profile().id, newEmail, currentPassword), newEmail);
  }

  resend() {
    this.run('resend', this.service.resend(this.profile().id));
  }

  cancel() {
    this.run('cancel', this.service.cancel(this.profile().id));
  }

  private run(action: 'send' | 'resend' | 'cancel', request: Observable<void>, pending: string | null = null) {
    if (this.busy()) return;
    this.busy.set(action);
    this.clearFeedback();
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        // Another tab may have replaced the pending address since the last lookup.
        if (action === 'resend') return this.load(true);
        this.busy.set(null);
        this.form.reset();
        this.pending.set(pending);
        if (action === 'cancel') {
          this.notice.set('Demande annulée. Le lien est désactivé.', 'Request cancelled. The link is no longer valid.');
        } else {
          this.notice.set('Demande enregistrée. Consultez votre nouvelle boîte de réception.', 'Request received. Check your new inbox.');
        }
      },
      error: err => {
        this.busy.set(null);
        if (err instanceof HttpErrorResponse && err.status === 409) {
          this.pending.set(null);
          this.error.set('Cette demande n’est plus active. Faites une nouvelle demande.', 'This request is no longer active. Submit a new request.');
        } else if (err instanceof HttpErrorResponse && err.status === 503 && action !== 'cancel') {
          this.error.set('L’envoi d’e-mails est indisponible. Réessayez plus tard.', 'Email delivery is unavailable. Try again later.');
        } else {
          this.error.set(...credentialError(err));
        }
      },
    });
  }
}
