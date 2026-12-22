import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { PermissionGroup, Staff, StaffDetails, StaffPermission, permissionGroups } from '@models/staff';
import { StaffAccess } from '@services/staff-access.service';
import { Alert } from '@shared/components/alert/alert';

@Component({
  selector: 'app-staff-form',
  imports: [ReactiveFormsModule, Alert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form id="staff-form" [formGroup]="form" (ngSubmit)="submit()" aria-labelledby="staff-form-title"
      class="max-w-4xl space-y-5 rounded-xl border border-border bg-card p-4 sm:p-6">
      <div>
        <h2 id="staff-form-title" class="text-lg font-semibold">
          {{ target() ? 'Modifier le compte' : 'Inviter un membre de l’équipe' }}
        </h2>
        @if (target(); as staff) {
          <p class="wrap-anywhere text-sm text-muted-foreground">{{ staff.email }}</p>
        } @else {
          <p class="mt-1 text-sm text-muted-foreground">
            La personne choisira son mot de passe grâce à un lien temporaire à usage unique.
          </p>
        }
      </div>
      <fieldset [disabled]="busy()" class="grid min-w-0 gap-4 sm:grid-cols-2">
        <div class="min-w-0 space-y-1">
          <label class="text-sm font-medium" for="firstname">Prénom</label>
          <input id="firstname" class="field-input" formControlName="firstname" required maxlength="100" autocomplete="off" />
        </div>
        <div class="min-w-0 space-y-1">
          <label class="text-sm font-medium" for="lastname">Nom</label>
          <input id="lastname" class="field-input" formControlName="lastname" required maxlength="50" autocomplete="off" />
        </div>
        @if (!target()) {
          <div class="min-w-0 space-y-1 sm:col-span-2">
            <label class="text-sm font-medium" for="email">Adresse e-mail professionnelle</label>
            <input id="email" type="email" class="field-input" formControlName="email" required maxlength="255" autocomplete="off" />
          </div>
        }
      </fieldset>
      <div>
        <h3 class="font-semibold">Droits d’accès</h3>
        @if (access.full()) {
          <label class="mt-2 flex min-h-11 items-center gap-3 rounded-lg bg-brand-soft px-3 text-sm font-medium text-brand-soft-foreground">
            <input #full id="fullAccess" type="checkbox" class="size-4 accent-brand" [checked]="fullAccess()"
              [disabled]="busy()" (change)="fullAccess.set(full.checked)" />
            Accès complet, y compris la gestion des utilisateurs et des droits
          </label>
        }
        @if (!fullAccess()) {
          <p class="mt-1 text-sm text-muted-foreground">
            @if (!access.has('STAFF_GRANT')) {
              Vous pouvez modifier le nom et le prénom uniquement.
            } @else {
              Une action inclut la consultation du module. Retirer la consultation retire toutes ses actions.
              Sans droit, seul le profil personnel reste accessible.
              Inviter exige aussi le droit « Attribuer des droits ».
            }
          </p>
          <div class="mt-3 divide-y divide-border border-y border-border">
            @for (group of groups; track group.label) {
              <fieldset class="min-w-0 py-2 text-sm">
                <legend class="float-left w-full pt-2 font-semibold">{{ group.label }}</legend>
                <div class="clear-left grid gap-x-3 sm:grid-cols-2 lg:grid-cols-3">
                  @for (action of group.actions; track action[0]) {
                    <label class="flex min-h-11 items-center gap-2 has-disabled:text-muted-foreground">
                      <input #grant type="checkbox" class="size-4 shrink-0 accent-brand" [id]="action[0]"
                        [checked]="selected().has(action[0])"
                        [disabled]="busy() || !access.has('STAFF_GRANT') || !access.has(action[0])"
                        (change)="toggle(group, action[0], grant.checked)" />
                      {{ action[1] }}
                    </label>
                  }
                </div>
              </fieldset>
            }
          </div>
        }
      </div>
      <app-alert [message]="validation() || error()" />
      <div class="flex flex-wrap gap-3">
        <button type="submit" class="btn btn-primary" [disabled]="busy()">
          {{ busy() ? 'Enregistrement…' : target() ? 'Enregistrer' : 'Envoyer l’invitation' }}
        </button>
        <button type="button" class="btn btn-secondary" [disabled]="busy()" (click)="cancel.emit()">Annuler</button>
      </div>
    </form>
  `,
})
export class StaffForm implements OnInit {
  protected readonly access = inject(StaffAccess);
  readonly target = input.required<Staff | null>();
  readonly busy = input.required<boolean>();
  readonly error = input.required<string>();
  readonly save = output<StaffDetails & { email: string }>();
  readonly cancel = output<void>();
  readonly groups = permissionGroups;
  readonly selected = signal(new Set<StaffPermission>());
  readonly fullAccess = signal(false);
  readonly validation = signal('');
  readonly form = inject(FormBuilder).nonNullable.group({
    firstname: ['', [Validators.required, Validators.maxLength(100)]],
    lastname: ['', [Validators.required, Validators.maxLength(50)]],
    email: ['', [Validators.email, Validators.maxLength(255)]],
  });
  private readonly permissions = computed(() => {
    const permissions: StaffPermission[] = [];
    for (const group of this.groups) {
      for (const [key] of group.actions) {
        if (this.selected().has(key)) permissions.push(key);
      }
    }
    return permissions;
  });

  ngOnInit() {
    const staff = this.target();
    if (!staff) return;
    this.form.patchValue({ firstname: staff.firstname ?? '', lastname: staff.lastname ?? '' });
    this.fullAccess.set(staff.fullAccess);
    this.selected.set(new Set(staff.permissions));
  }

  toggle(group: PermissionGroup, key: StaffPermission, checked: boolean) {
    if (!this.access.has('STAFF_GRANT') || !this.access.has(key)) return;
    const next = new Set(this.selected());
    const view = group.actions[0][0];
    if (checked) {
      next.add(view).add(key);
    } else if (key === view) {
      for (const [action] of group.actions) next.delete(action);
    } else {
      next.delete(key);
    }
    this.selected.set(next);
  }

  submit() {
    if (this.busy()) return;
    const firstname = this.form.controls.firstname.value.trim();
    const lastname = this.form.controls.lastname.value.trim();
    const email = this.form.controls.email.value.trim();
    if (!firstname || !lastname || this.form.controls.firstname.invalid || this.form.controls.lastname.invalid) {
      return this.validation.set('Indiquez le prénom (100 caractères maximum) et le nom (50 maximum).');
    }
    if (!this.target() && (!email || this.form.controls.email.invalid)) {
      return this.validation.set('Saisissez une adresse e-mail valide.');
    }
    this.validation.set('');
    const fullAccess = this.fullAccess();
    this.save.emit({ firstname, lastname, email, fullAccess, permissions: fullAccess ? [] : this.permissions() });
  }
}
