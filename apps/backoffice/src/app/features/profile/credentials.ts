import { HttpErrorResponse } from '@angular/common/http';
import { fieldErrorsFrom, messageFrom } from '@shared/utils/http-errors';

export const tooLong = (password: string) => new TextEncoder().encode(password).length > 72;

export function credentialError(error: unknown): string {
  const fields = fieldErrorsFrom(error);
  if (fields?.['currentPassword']) return 'Mot de passe actuel incorrect.';
  if (fields?.['newEmail']) return 'Adresse e-mail invalide ou déjà utilisée.';
  if (fields?.['confirmPassword']) return 'Les mots de passe ne correspondent pas.';
  if (fields?.['newPassword']) return 'Choisissez un autre mot de passe conforme aux critères.';
  if (error instanceof HttpErrorResponse && error.status === 429) {
    const seconds = Number(error.headers.get('Retry-After'));
    return seconds > 0 && Number.isSafeInteger(seconds)
      ? `Trop de tentatives. Réessayez dans ${seconds} s.`
      : 'Trop de tentatives. Réessayez plus tard.';
  }
  return messageFrom(error, 'Impossible de terminer cette opération. Réessayez plus tard.');
}
