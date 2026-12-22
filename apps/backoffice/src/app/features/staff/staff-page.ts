import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { Staff, StaffDetails, permissionGroups, staffStatuses } from '@models/staff';
import { LanguageService } from '@services/language.service';
import { StaffAccess } from '@services/staff-access.service';
import { StaffService } from '@services/staff.service';
import { TokenService } from '@services/token.service';
import { Alert } from '@shared/components/alert/alert';
import { messageFrom } from '@shared/utils/http-errors';
import { StaffForm } from './staff-form';

const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
type Operation = 'invite' | 'edit' | 'status' | 'resend';

@Component({
  selector: 'app-staff-page',
  imports: [Alert, StaffForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="max-w-6xl space-y-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-semibold">{{ lang.t('Utilisateurs', 'Users') }}</h1>
          <p class="mt-1 text-sm text-muted-foreground">
            {{ lang.t('Comptes de l’équipe ayant accès à l’espace d’administration.',
              'Team accounts with access to the admin area.') }}
          </p>
        </div>
        @if (canInvite() && !editing() && accounts()) {
          <button type="button" data-invite class="btn btn-primary" [disabled]="busy()" (click)="edit(null)">
            {{ lang.t('Inviter un membre', 'Invite a team member') }}
          </button>
        }
      </div>
      @if (editing(); as editor) {
        <app-staff-form [target]="editor.target" [busy]="busy()" [error]="error()"
          (cancel)="close()" (save)="save($event)" />
      } @else {
        <app-alert [message]="error()" />
        @if (notice()) {
          <p role="status" class="rounded-lg bg-brand-soft p-3 text-sm text-brand-soft-foreground">{{ notice() }}</p>
        }
        @if (!accounts()) {
          @if (error()) {
            <button type="button" class="btn btn-secondary" (click)="load()">{{ lang.t('Réessayer', 'Retry') }}</button>
          } @else {
            <p role="status" class="text-sm text-muted-foreground">{{ lang.t('Chargement des comptes…', 'Loading accounts…') }}</p>
          }
        } @else {
          <div class="grid gap-3 sm:grid-cols-[1fr_14rem]">
            <div class="min-w-0 space-y-1">
              <label class="text-sm font-medium" for="staff-search">{{ lang.t('Rechercher', 'Search') }}</label>
              <input #search type="search" id="staff-search" class="field-input field-search"
                [placeholder]="lang.t('Nom ou adresse e-mail', 'Name or email address')"
                [value]="query()" (input)="query.set(search.value); confirming.set(null)" />
            </div>
            <div class="min-w-0 space-y-1">
              <label class="text-sm font-medium" for="staff-status">{{ lang.t('Statut', 'Status') }}</label>
              <select #status id="staff-status" class="field-input" [value]="filter()"
                (change)="filter.set(status.value); confirming.set(null)">
                <option value="">{{ lang.t('Tous les statuts', 'All statuses') }}</option>
                @for (option of statuses; track option[0]) {
                  <option [value]="option[0]">{{ option[1][lang.locale()] }}</option>
                }
              </select>
            </div>
          </div>
          <ul class="divide-y divide-border rounded-xl border border-border bg-card">
            @for (person of filtered(); track person.id) {
              <li [attr.data-staff]="person.id" class="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div class="min-w-0 flex-1 basis-64 space-y-1 wrap-anywhere">
                  <div class="flex flex-wrap items-center gap-2">
                    <bdi class="font-semibold">{{ person.firstname }} {{ person.lastname }}</bdi>
                    @if (person.id === current()?.id) { <span class="text-muted-foreground">{{ lang.t('(vous)', '(you)') }}</span> }
                    <span class="rounded-md bg-muted px-2 py-1 text-xs font-medium"
                      [class.text-destructive]="person.status === 'FAILED'">{{ statusLabel(person.status) }}</span>
                  </div>
                  <p class="text-muted-foreground">{{ person.email }}</p>
                  @if (person.fullAccess) {
                    <p class="text-brand-soft-foreground">{{ lang.t('Accès complet', 'Full access') }}</p>
                  } @else if (person.permissions.length) {
                    <details>
                      <summary class="min-h-7 cursor-pointer py-1 font-medium text-brand-soft-foreground">
                        {{ lang.t('Voir les droits', 'View permissions') }} ({{ person.permissions.length }})
                      </summary>
                      <ul class="space-y-1">
                        @for (line of grants(person); track $index) { <li>{{ line }}</li> }
                      </ul>
                    </details>
                  } @else {
                    <p>{{ lang.t('Profil personnel uniquement', 'Personal profile only') }}</p>
                  }
                </div>
                @if (access.canManage(person)) {
                  <div class="flex flex-wrap items-center gap-2">
                    @if (confirming() === person.id) {
                      <p class="w-full">
                        {{ person.status === 'DISABLED' ? lang.t('Réactiver ce compte ?', 'Reactivate this account?')
                          : lang.t('Désactiver ce compte et fermer ses sessions ?', 'Deactivate this account and end all its sessions?') }}
                      </p>
                      <button type="button" data-confirm-status class="btn btn-primary" [disabled]="busy()" (click)="setStatus(person)">
                        {{ lang.t('Confirmer', 'Confirm') }}
                      </button>
                      <button type="button" class="btn btn-secondary" [disabled]="busy()" (click)="confirming.set(null)">
                        {{ lang.t('Annuler', 'Cancel') }}
                      </button>
                    } @else {
                      @if (access.has('STAFF_RESEND') && (person.status === 'FAILED' || person.status === 'PENDING')) {
                        <button type="button" data-resend class="btn btn-secondary" [disabled]="busy()" (click)="resend(person)">
                          {{ lang.t('Renvoyer l’invitation', 'Resend invitation') }}
                        </button>
                      }
                      @if (access.has('STAFF_EDIT')) {
                        <button type="button" data-edit class="btn btn-secondary" [disabled]="busy()" (click)="edit(person)">
                          {{ lang.t('Modifier', 'Edit') }}
                        </button>
                      }
                      @if (access.has('STAFF_DEACTIVATE')) {
                        <button type="button" data-status class="btn btn-secondary" [disabled]="busy()" (click)="confirming.set(person.id)">
                          {{ person.status === 'DISABLED' ? lang.t('Réactiver', 'Reactivate') : lang.t('Désactiver', 'Deactivate') }}
                        </button>
                      }
                    }
                  </div>
                }
              </li>
            } @empty {
              <li class="p-6 text-center text-sm text-muted-foreground">
                {{ lang.t('Aucun compte ne correspond à votre recherche.', 'No accounts match your search.') }}
              </li>
            }
          </ul>
        }
      }
    </div>
  `,
})
export class StaffPage {
  private readonly service = inject(StaffService);
  private readonly destroyRef = inject(DestroyRef);
  readonly lang = inject(LanguageService);
  readonly access = inject(StaffAccess);
  readonly current = inject(TokenService).user;
  readonly statuses = Object.entries(staffStatuses);
  readonly accounts = signal<Staff[] | null>(null);
  readonly query = signal('');
  readonly filter = signal('');
  readonly busy = signal(false);
  readonly error = this.lang.message();
  readonly notice = this.lang.message();
  readonly editing = signal<{ target: Staff | null } | null>(null);
  readonly confirming = signal<number | null>(null);
  readonly canInvite = computed(() => this.access.has('STAFF_CREATE') && this.access.has('STAFF_GRANT'));
  readonly filtered = computed(() => {
    const term = normalize(this.query());
    return (this.accounts() ?? []).filter(person =>
      (!this.filter() || person.status === this.filter()) &&
      normalize([person.firstname, person.lastname, person.email].join(' ')).includes(term));
  });

  constructor() {
    this.load();
  }

  load() {
    this.error.set('');
    this.service.list().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: accounts => this.accounts.set(accounts),
      error: err => this.error.set(() => messageFrom(err,
        this.lang.t('Impossible de charger les comptes.', 'Could not load accounts.'), this.lang)),
    });
  }

  statusLabel(status: Staff['status']) {
    return staffStatuses[status]?.[this.lang.locale()];
  }

  grants(person: Staff): string[] {
    const locale = this.lang.locale();
    return permissionGroups.flatMap(group => {
      const labels = group.actions.filter(([key]) => person.permissions.includes(key))
        .map(([, label]) => label[locale]);
      return labels.length ? [group.label[locale] + ' · ' + labels.join(', ')] : [];
    });
  }

  edit(target: Staff | null) {
    this.close();
    this.editing.set({ target });
  }

  close() {
    this.error.set('');
    this.notice.set('');
    this.confirming.set(null);
    this.editing.set(null);
  }

  save({ email, ...details }: StaffDetails & { email: string }) {
    const editor = this.editing();
    if (!editor || this.busy()) return;
    const { target } = editor;
    if (target ? !this.access.canManage(target) || !this.access.has('STAFF_EDIT') : !this.canInvite()) return;
    if (target && !this.access.has('STAFF_GRANT')) {
      details.fullAccess = target.fullAccess;
      details.permissions = target.permissions;
    }
    if ((details.fullAccess && !this.access.full()) || details.permissions.some(key => !this.access.has(key))) {
      this.error.set('Vous ne pouvez attribuer que les droits dont vous disposez.',
        'You can only grant permissions you have.');
      return;
    }
    if (target) this.run('edit', this.service.update(target.id, { ...details, revision: target.revision }));
    else this.run('invite', this.service.invite({ ...details, email }));
  }

  setStatus(person: Staff) {
    if (this.confirming() !== person.id || !this.access.canManage(person) || !this.access.has('STAFF_DEACTIVATE')) return;
    this.run('status', this.service.setEnabled(person.id, person.status === 'DISABLED', person.revision));
  }

  resend(person: Staff) {
    if (!this.access.canManage(person) || !this.access.has('STAFF_RESEND')) return;
    this.run('resend', this.service.resend(person.id));
  }

  private run(action: Operation, request: Observable<Staff>) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    this.confirming.set(null);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: saved => {
        this.busy.set(false);
        this.close();
        this.accounts.update(rows => [saved, ...(rows ?? []).filter(row => row.id !== saved.id)]);
        if (action === 'invite') this.query.set('');
        if (this.filter() && this.filter() !== saved.status) this.filter.set('');
        if (saved.status === 'FAILED') {
          this.error.set('Compte enregistré. Une nouvelle invitation est nécessaire.',
            'Account saved. You need to send a new invitation.');
        } else if (action === 'invite' || action === 'resend') {
          this.notice.set('Invitation envoyée. Seul le dernier lien reste valable.',
            'Invitation sent. Only the latest link is valid.');
        } else if (action === 'edit') {
          this.notice.set('Compte modifié.', 'Account updated.');
        } else if (saved.status === 'DISABLED') {
          this.notice.set('Compte désactivé.', 'Account deactivated.');
        } else {
          this.notice.set('Compte réactivé.', 'Account reactivated.');
        }
      },
      error: err => {
        this.busy.set(false);
        if ((action === 'edit' || action === 'status') && err instanceof HttpErrorResponse && err.status === 409) {
          this.close();
          this.accounts.set(null);
          this.load();
          this.notice.set('Ce compte a changé. Vérifiez ses droits actuels avant de le modifier à nouveau.',
            'This account has changed. Check its current permissions before editing it again.');
          return;
        }
        this.error.set(() => this.failure(action, err));
      },
    });
  }

  private failure(action: Operation, error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 409) return action === 'invite'
        ? this.lang.t('Cette adresse est déjà utilisée. Le compte existant reste inchangé.',
          'This email address is already in use. The existing account is unchanged.')
        : this.lang.t('Cette opération est impossible. Vérifiez le statut du compte et conservez un administrateur avec accès complet.',
          'This action is unavailable. Check the account status and keep at least one administrator with full access.');
      if (error.status === 429) return this.lang.t('Trop de demandes. Patientez avant de réessayer.',
        'Too many requests. Please wait before trying again.');
      if (error.status === 400) return this.lang.t('Vérifiez les informations et les droits saisis.',
        'Check the account details and permissions.');
      if (error.status === 503) return this.lang.t('Service indisponible. Vérifiez le statut du compte avant de réessayer.',
        'Service unavailable. Check the account status before trying again.');
    }
    return messageFrom(error, this.lang.t('Impossible de terminer cette opération. Réessayez.',
      'Could not complete this action. Try again.'), this.lang);
  }
}
