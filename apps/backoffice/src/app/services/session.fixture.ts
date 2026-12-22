import { TokenService } from './token.service';
import { User } from '@models/entities';

export const admin: User = {
  id: 1, firstname: 'Ada', lastname: 'Admin', email: 'ada@x.io', role: { name: 'ROLE_ADMIN' },
};

// Standalone feature tests render the same controls as an unrestricted administrator.
export const fullAdminProvider = { provide: TokenService, useValue: { user: () => admin } };

export const sessionKey = 'meetstudent:backoffice:session';

interface StoredSession {
  user: User;
  token: string;
  refreshToken: string;
  sessionId: string | null;
}

export function stored(): StoredSession | null {
  return JSON.parse(localStorage.getItem(sessionKey) ?? 'null');
}

export function publish(change: Partial<StoredSession>) {
  localStorage.setItem(sessionKey, JSON.stringify({ ...stored(), ...change }));
}

export function legacySession() {
  localStorage.setItem('auth_token', 'old-access');
  localStorage.setItem('auth_refresh_token', 'old-refresh');
  localStorage.setItem('auth_user', JSON.stringify(admin));
}
