import type { LanguageService } from '@services/language.service';
import { HttpErrorResponse } from '@angular/common/http';

/**
 * The API answers a failed bean validation with a flat `{ "field.path": "message" }`
 * map and status 400. Returns that map, or null for any other error.
 */
export function fieldErrorsFrom(err: unknown): Record<string, string> | null {
  if (!(err instanceof HttpErrorResponse) || err.status !== 400) return null;
  const body: unknown = err.error;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const entries = Object.entries(body);
  if (!entries.length || !entries.every(([, v]) => typeof v === 'string')) return null;
  return Object.fromEntries(entries) as Record<string, string>;
}

export function httpMessage(err: unknown): [string, string] | null {
  switch (err instanceof HttpErrorResponse ? err.status : -1) {
    case 0:
      return ['Impossible de joindre le serveur. Réessayez plus tard.', 'Unable to reach the server. Try again later.'];
    case 401:
      return ['Votre session a expiré. Reconnectez-vous.', 'Your session has expired. Sign in again.'];
    case 403:
      return ["Vous n'avez pas les droits nécessaires pour cette action.", 'You do not have permission to do this.'];
    case 404:
      return ['Élément introuvable : il a peut-être déjà été supprimé.', 'Item not found. It may already have been deleted.'];
    default:
      return null;
  }
}

export function messageFrom(err: unknown, fallback: string, lang?: LanguageService): string {
  const message = httpMessage(err);
  if (!message) return fallback;
  return lang ? lang.t(...message) : message[0];
}

/** Only show local copy. A validation response can contain submitted values or backend details. */
export function validationMessage(field: string, detail: string, lang: LanguageService): string {
  const duplicate = /déjà|already|duplicate/i.test(detail);
  switch (field) {
    case 'name': return duplicate
      ? lang.t('Nom déjà pris', 'Name already in use')
      : lang.t('Nom invalide', 'Invalid name');
    case 'code': return duplicate
      ? lang.t('Code déjà utilisé', 'Code already in use')
      : lang.t('Code invalide', 'Invalid code');
    case 'city': return lang.t('Ville invalide', 'Invalid city');
    case 'level': return lang.t('Niveau invalide', 'Invalid level');
    case 'contactEmail': return lang.t('Saisissez une adresse e-mail valide.', 'Enter a valid email address.');
    case 'reason': return /caractères non autorisés|invalid characters/i.test(detail)
      ? lang.t('Le motif contient des caractères non autorisés.', 'The reason contains invalid characters.')
      : lang.t('Vérifiez le motif saisi.', 'Check the reason you entered.');
    case 'description': {
      const limit = /at most (\d{1,5}) characters/i.exec(detail)?.[1];
      if (limit) return lang.t(`${limit} caractères maximum.`, `Up to ${limit} characters.`);
      break;
    }
  }
  if (field.endsWith('Url')) return lang.t('Saisissez une URL complète en https (https://…), sans espace.', 'Enter a full HTTPS URL (https://…) without spaces.');
  return lang.t('Valeur invalide.', 'Invalid value.');
}
