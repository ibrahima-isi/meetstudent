import { HttpErrorResponse } from '@angular/common/http';
import { fieldErrorsFrom, httpMessage } from '@shared/utils/http-errors';

export const tooLong = (password: string) => new TextEncoder().encode(password).length > 72;

export function credentialError(error: unknown): [string, string] {
  const fields = fieldErrorsFrom(error);
  if (fields?.['currentPassword']) return ['Mot de passe actuel incorrect.', 'Incorrect current password.'];
  if (fields?.['newEmail']) return ['Adresse e-mail invalide ou déjà utilisée.', 'Invalid email address or address already in use.'];
  if (fields?.['confirmPassword']) return ['Les mots de passe ne correspondent pas.', 'Passwords do not match.'];
  if (fields?.['newPassword']) return ['Choisissez un autre mot de passe conforme aux critères.', 'Choose another password that meets the requirements.'];
  if (error instanceof HttpErrorResponse && error.status === 429) {
    const seconds = Number(error.headers.get('Retry-After'));
    return seconds > 0 && Number.isSafeInteger(seconds)
      ? [`Trop de tentatives. Réessayez dans ${seconds} s.`, `Too many attempts. Try again in ${seconds} s.`]
      : ['Trop de tentatives. Réessayez plus tard.', 'Too many attempts. Try again later.'];
  }
  return httpMessage(error) ?? [
    'Impossible de terminer cette opération. Réessayez plus tard.',
    'Unable to complete this action. Try again later.',
  ];
}
