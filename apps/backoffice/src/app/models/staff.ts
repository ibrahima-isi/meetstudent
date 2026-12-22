export const permissionGroups = [
  { label: 'Catalogue', actions: [
    ['CATALOGUE_VIEW', 'Consulter'], ['CATALOGUE_CREATE', 'Créer'],
    ['CATALOGUE_EDIT', 'Modifier'], ['CATALOGUE_DELETE', 'Supprimer'],
  ] },
  { label: 'Documents et forum', actions: [
    ['MODERATION_VIEW', 'Consulter'], ['MODERATION_EDIT', 'Modérer'], ['MODERATION_DELETE', 'Supprimer du forum'],
  ] },
  { label: 'Experts', actions: [
    ['EXPERTS_VIEW', 'Consulter'], ['EXPERTS_APPROVE', 'Approuver ou rejeter'],
  ] },
  { label: 'Messages', actions: [
    ['MESSAGES_VIEW', 'Consulter'], ['MESSAGES_RESEND', 'Renvoyer les e-mails'], ['MESSAGES_DELETE', 'Supprimer'],
  ] },
  { label: 'Paramètres du site', actions: [
    ['SETTINGS_VIEW', 'Consulter'], ['SETTINGS_EDIT', 'Modifier'], ['SETTINGS_TEST_MAIL', 'Tester les e-mails'],
  ] },
  { label: 'Utilisateurs', actions: [
    ['STAFF_VIEW', 'Consulter'], ['STAFF_CREATE', 'Inviter'], ['STAFF_EDIT', 'Modifier'],
    ['STAFF_GRANT', 'Attribuer des droits'], ['STAFF_DEACTIVATE', 'Désactiver ou réactiver'],
    ['STAFF_RESEND', 'Renvoyer les invitations'],
  ] },
] as const;

export type PermissionGroup = typeof permissionGroups[number];
export type StaffPermission = PermissionGroup['actions'][number][0];
export const staffStatuses = {
  ACTIVE: 'Actif', PENDING: 'En attente', FAILED: 'Échec de l’invitation', DISABLED: 'Désactivé',
} as const;

export interface StaffDetails {
  firstname: string;
  lastname: string;
  fullAccess: boolean;
  permissions: StaffPermission[];
}

export interface Staff extends StaffDetails {
  id: number;
  revision: number;
  email: string;
  status: keyof typeof staffStatuses;
}
