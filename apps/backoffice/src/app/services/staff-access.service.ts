import { Injectable, computed, inject } from '@angular/core';
import { ROLE_ADMIN } from '@models/entities';
import { Staff, StaffPermission, permissionGroups } from '@models/staff';
import { TokenService } from './token.service';

const navigation = [
  { path: '/moderation', label: 'Modération', english: 'Moderation', permission: 'MODERATION_VIEW' },
  { path: '/schools', label: 'Écoles', english: 'Schools', permission: 'CATALOGUE_VIEW' },
  { path: '/programs', label: 'Filières', english: 'Programs', permission: 'CATALOGUE_VIEW' },
  { path: '/courses', label: 'Cours', english: 'Courses', permission: 'CATALOGUE_CREATE' },
  { path: '/tags', label: 'Tags et accréditations', english: 'Tags and accreditations', permission: 'CATALOGUE_VIEW' },
  { path: '/experts', label: 'Experts', english: 'Experts', permission: 'EXPERTS_VIEW' },
  { path: '/messages', label: 'Messages', english: 'Messages', permission: 'MESSAGES_VIEW' },
  { path: '/forum', label: 'Forum', english: 'Forum', permission: 'MODERATION_VIEW' },
  { path: '/settings', label: 'Paramètres', english: 'Settings', permission: 'SETTINGS_VIEW' },
  { path: '/staff', label: 'Utilisateurs', english: 'Users', permission: 'STAFF_VIEW' },
] as const;

@Injectable({ providedIn: 'root' })
export class StaffAccess {
  private readonly user = inject(TokenService).user;
  // Only legacy/full administrators omit this field. An empty list grants self-service only.
  readonly full = computed(() => this.user()?.role.name === ROLE_ADMIN && this.user()?.staffPermissions == null);
  private readonly grants = computed(() => {
    const user = this.user();
    const permissions = new Set<StaffPermission>();
    if (user?.role.name !== ROLE_ADMIN || !Array.isArray(user.staffPermissions)) return permissions;
    for (const group of permissionGroups) {
      if (!user.staffPermissions.includes(group.actions[0][0])) continue;
      for (const [key] of group.actions) {
        if (user.staffPermissions.includes(key)) permissions.add(key);
      }
    }
    return permissions;
  });

  readonly navigation = computed(() => navigation.filter(item => this.has(item.permission)));

  has(permission: StaffPermission) {
    return this.full() || this.grants().has(permission);
  }

  canManage(target: Staff) {
    return target.id !== this.user()?.id && (this.full() ||
      (!target.fullAccess && target.permissions.every(permission => this.has(permission))));
  }
}
