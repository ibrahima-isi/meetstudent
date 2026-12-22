export const permissionGroups = [
  { label: { fr: 'Catalogue', en: 'Catalog' }, actions: [
    ['CATALOGUE_VIEW', { fr: 'Consulter', en: 'View' }],
    ['CATALOGUE_CREATE', { fr: 'Créer', en: 'Create' }],
    ['CATALOGUE_EDIT', { fr: 'Modifier', en: 'Edit' }],
    ['CATALOGUE_DELETE', { fr: 'Supprimer', en: 'Delete' }],
  ] },
  { label: { fr: 'Documents et forum', en: 'Documents and forum' }, actions: [
    ['MODERATION_VIEW', { fr: 'Consulter', en: 'View' }],
    ['MODERATION_EDIT', { fr: 'Modérer', en: 'Moderate' }],
    ['MODERATION_DELETE', { fr: 'Supprimer du forum', en: 'Delete from the forum' }],
  ] },
  { label: { fr: 'Experts', en: 'Experts' }, actions: [
    ['EXPERTS_VIEW', { fr: 'Consulter', en: 'View' }],
    ['EXPERTS_APPROVE', { fr: 'Approuver ou rejeter', en: 'Approve or reject' }],
  ] },
  { label: { fr: 'Messages', en: 'Messages' }, actions: [
    ['MESSAGES_VIEW', { fr: 'Consulter', en: 'View' }],
    ['MESSAGES_RESEND', { fr: 'Renvoyer les e-mails', en: 'Resend emails' }],
    ['MESSAGES_DELETE', { fr: 'Supprimer', en: 'Delete' }],
  ] },
  { label: { fr: 'Paramètres du site', en: 'Site settings' }, actions: [
    ['SETTINGS_VIEW', { fr: 'Consulter', en: 'View' }],
    ['SETTINGS_EDIT', { fr: 'Modifier', en: 'Edit' }],
    ['SETTINGS_TEST_MAIL', { fr: 'Tester les e-mails', en: 'Test emails' }],
  ] },
  { label: { fr: 'Utilisateurs', en: 'Users' }, actions: [
    ['STAFF_VIEW', { fr: 'Consulter', en: 'View' }],
    ['STAFF_CREATE', { fr: 'Inviter', en: 'Invite' }],
    ['STAFF_EDIT', { fr: 'Modifier', en: 'Edit' }],
    ['STAFF_GRANT', { fr: 'Attribuer des droits', en: 'Grant permissions' }],
    ['STAFF_DEACTIVATE', { fr: 'Désactiver ou réactiver', en: 'Deactivate or reactivate' }],
    ['STAFF_RESEND', { fr: 'Renvoyer les invitations', en: 'Resend invitations' }],
  ] },
] as const;

export type PermissionGroup = typeof permissionGroups[number];
export type StaffPermission = PermissionGroup['actions'][number][0];
export const staffStatuses = {
  ACTIVE: { fr: 'Actif', en: 'Active' },
  PENDING: { fr: 'En attente', en: 'Pending' },
  FAILED: { fr: 'Échec de l’invitation', en: 'Invitation failed' },
  DISABLED: { fr: 'Désactivé', en: 'Disabled' },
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
