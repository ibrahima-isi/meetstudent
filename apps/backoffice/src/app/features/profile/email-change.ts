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
    <section aria-labelledby="email-title" class="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6">
      <div>
        <h2 id="email-title" class="text-lg font-semibold">Adresse e-mail</h2>
        <p class="mt-1 text-sm text-muted-foreground">
          Votre adresse de connexion reste <strong class="wrap-anywhere text-foreground">{{ profile().email }}</strong>
          jusqu’à la confirmation du changement sur le site public.
          Vous devrez alors vous reconnecter sur tous vos appareils avec la nouvelle adresse.
        </p>
      </div>
      @if (busy() === 'load') {
        <p role="status" class="text-sm text-muted-foreground">Vérification des demandes en cours…</p>
      } @else if (pending() === undefined) {
        <button class="btn btn-secondary" type="button" (click)="load()">Réessayer</button>
      } @else if (pending(); as address) {
        <div class="space-y-2 rounded-lg bg-brand-soft p-4 text-sm text-brand-soft-foreground">
          <p>En attente de confirmation pour <strong class="wrap-anywhere">{{ address }}</strong></p>
          <p>Utilisez le dernier lien reçu. Si le lien a expiré ou a déjà été utilisé, vérifiez votre adresse de connexion avant de renouveler la demande.</p>
        </div>
        <div class="flex flex-wrap gap-3">
          <button class="btn btn-primary" type="button" data-resend [disabled]="!!busy()" (click)="resend()">
            {{ busy() === 'resend' ? 'Envoi…' : 'Renvoyer le lien' }}
          </button>
          <button class="btn btn-secondary" type="button" data-cancel [disabled]="!!busy()" (click)="cancel()">
            {{ busy() === 'cancel' ? 'Annulation…' : 'Annuler la demande' }}
          </button>
        </div>
      } @else {
        <form id="email-form" aria-labelledby="email-title" [formGroup]="form" (ngSubmit)="request()" (input)="clearFeedback()" class="space-y-4">
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="min-w-0 space-y-1">
              <label class="text-sm font-medium" for="newEmail">Nouvelle adresse e-mail</label>
              <input id="newEmail" type="email" class="field-input" autocomplete="email" formControlName="newEmail"
                required maxlength="255" [readOnly]="!!busy()" aria-describedby="email-error" />
            </div>
            <div class="min-w-0 space-y-1">
              <label class="text-sm font-medium" for="emailPassword">Mot de passe actuel</label>
              <input id="emailPassword" type="password" class="field-input" autocomplete="current-password"
                formControlName="currentPassword" required [readOnly]="!!busy()" aria-describedby="email-error" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary" [disabled]="!!busy()">
            {{ busy() ? 'Envoi…' : 'Envoyer le lien' }}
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
  readonly error = signal('');
  readonly notice = signal('');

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
        if (resent && result.pendingEmail) this.notice.set('Nouvel envoi demandé. Le lien précédent est désactivé.');
        this.busy.set(null);
      },
      error: () => {
        this.busy.set(null);
        this.error.set('Impossible de vérifier les demandes en cours.');
      },
    });
  }

  request() {
    if (this.busy()) return;
    const { newEmail, currentPassword } = this.form.getRawValue();
    if (this.form.controls.newEmail.invalid) return this.error.set('Saisissez une adresse e-mail valide.');
    if (newEmail.toLowerCase() === this.profile().email.toLowerCase()) {
      return this.error.set('Cette adresse est déjà votre adresse de connexion.');
    }
    if (!currentPassword.trim() || tooLong(currentPassword)) {
      return this.error.set('Saisissez votre mot de passe actuel (72 octets maximum).');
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
        this.notice.set(action === 'cancel' ? 'Demande annulée. Le lien est désactivé.'
          : 'Demande enregistrée. Consultez votre nouvelle boîte de réception.');
      },
      error: err => {
        this.busy.set(null);
        if (err instanceof HttpErrorResponse && err.status === 409) {
          this.pending.set(null);
          this.error.set('Cette demande n’est plus active. Faites une nouvelle demande.');
        } else if (err instanceof HttpErrorResponse && err.status === 503 && action !== 'cancel') {
          this.error.set('L’envoi d’e-mails est indisponible. Réessayez plus tard.');
        } else {
          this.error.set(credentialError(err));
        }
      },
    });
  }
}
