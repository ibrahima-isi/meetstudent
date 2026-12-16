import { DestroyRef, Injectable, inject, signal, computed } from '@angular/core';
import { User } from '@models/entities';

@Injectable({
  providedIn: 'root'
})
export class TokenService {
  readonly transition = signal<'switch' | 'reload' | 'signed-out' | null>(null);
  private lastAccountId?: number;
  readonly logoutUnconfirmed = signal(false);
  readonly interrupted = signal(false);
  private readonly TOKEN_KEY = 'auth_token';
  private readonly REFRESH_TOKEN_KEY = 'refresh_token';
  private readonly USER_KEY = 'auth_user';

  private readonly SESSION_KEY = 'auth_session_id';
  readonly sessionId = signal(typeof window === 'undefined' ? null : localStorage.getItem(this.SESSION_KEY));
  private readonly KEYS = [this.SESSION_KEY, this.TOKEN_KEY, this.REFRESH_TOKEN_KEY, this.USER_KEY];

  token = signal<string | null>(this.getStoredToken());
  refreshToken = signal<string | null>(this.getStoredRefreshToken());
  user = signal<User | null>(null);

  isAuthenticated = computed(() => !!this.token());

  constructor() {
    const destroyRef = inject(DestroyRef);
    if (typeof window === 'undefined') return;
    try {
      const profile = this.getStoredUser();
      if (this.token() && !profile) this.clear();
      this.user.set(profile);
      this.lastAccountId = profile?.id;
    } catch {
      // At startup there is no trusted in-memory profile to fall back to.
      this.clear();
    }

    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== localStorage) return;
      if (event.key !== null && !this.KEYS.includes(event.key)) return;
      this.syncFromStorage();
    };
    window.addEventListener('storage', onStorage);
    destroyRef.onDestroy(() => window.removeEventListener('storage', onStorage));
  }

  startSession(user: User, accessToken: string, refreshToken: string) {
    this.logoutUnconfirmed.set(false);
    this.setUser(user);
    const id = crypto.randomUUID();
    localStorage.setItem(this.SESSION_KEY, id);
    this.sessionId.set(id);
    this.setTokens(accessToken, refreshToken);
  }

  setTokens(accessToken: string, refreshToken: string) {
    localStorage.setItem(this.TOKEN_KEY, accessToken);
    localStorage.setItem(this.REFRESH_TOKEN_KEY, refreshToken);
    this.token.set(accessToken);
    this.refreshToken.set(refreshToken);
  }

  setUser(user: User) {
    localStorage.setItem(this.USER_KEY, JSON.stringify(user));
    this.user.set(user);
    this.lastAccountId = user.id;
  }

  clear() {
    // Other tabs can observe each removal separately. Publish sign-out
    // before removing the session ID, or they may infer a new login.
    localStorage.removeItem(this.TOKEN_KEY);
    localStorage.removeItem(this.REFRESH_TOKEN_KEY);
    localStorage.removeItem(this.USER_KEY);
    localStorage.removeItem(this.SESSION_KEY);
    this.forget();
  }

  private forget() {
    this.interrupted.set(false);
    this.sessionId.set(null);
    this.token.set(null);
    this.refreshToken.set(null);
    this.user.set(null);
  }

  /** Even a successful HTTP response can precede the cross-tab storage event. */
  ownsSession(session: string | null): boolean {
    return !this.transition() && this.sessionId() === session && localStorage.getItem(this.SESSION_KEY) === session;
  }

  /** Adopt a rotation, but never give another session this tab's pending actions. */
  syncFromStorage(): boolean {
    if (typeof localStorage === 'undefined') return false;
    const token = this.getStoredToken();
    if (!token) {
      if (this.token() || this.transition()) this.transition.set('signed-out');
      this.forget();
      return false;
    }
    let user = this.user();
    try {
      user = this.getStoredUser();
    } catch {
      // Preserve a known profile if another tab wrote an unreadable payload.
    }
    const changedAccount = this.lastAccountId !== undefined && this.lastAccountId !== user?.id;
    if (this.transition() || changedAccount || localStorage.getItem(this.SESSION_KEY) !== this.sessionId()) {
      this.transition.set(changedAccount ? 'switch' : 'reload');
      this.forget();
      return false;
    }
    this.token.set(token);
    this.refreshToken.set(this.getStoredRefreshToken());
    this.user.set(user);
    this.lastAccountId = user?.id;
    return true;
  }

  private getStoredToken(): string | null {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(this.TOKEN_KEY);
  }

  private getStoredRefreshToken(): string | null {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(this.REFRESH_TOKEN_KEY);
  }

  private getStoredUser(): User | null {
    if (typeof localStorage === 'undefined') return null;
    const stored = localStorage.getItem(this.USER_KEY);
    if (stored === null) return null;
    const user: User | null = JSON.parse(stored);
    if (!Number.isInteger(user?.id) ||
        (user?.firstname != null && typeof user.firstname !== 'string') ||
        (user?.lastname != null && typeof user.lastname !== 'string')) {
      throw new Error('Invalid stored profile');
    }
    return user;
  }
}
