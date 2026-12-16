import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ROLE_ADMIN, User } from '@models/entities';

const TOKEN_KEY = 'auth_token';
const REFRESH_TOKEN_KEY = 'auth_refresh_token';
const USER_KEY = 'auth_user';
const SESSION_KEY = 'auth_session_id';

const read = (key: string): string | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
};

const readUser = (): User | null => {
  const stored = read(USER_KEY);
  if (!stored) return null;
  try {
    return JSON.parse(stored) as User;
  } catch {
    return null;
  }
};

@Injectable({ providedIn: 'root' })
export class TokenService {
  readonly logoutUnconfirmed = signal(false);
  readonly transition = signal<'switch' | 'reload' | 'signed-out' | 'closing' | null>(null);
  // Stable across rotations, distinct even for a fresh login of the same admin.
  readonly sessionId = signal(read(SESSION_KEY));
  readonly interrupted = signal(false);
  readonly token = signal<string | null>(read(TOKEN_KEY));
  readonly refreshToken = signal<string | null>(read(REFRESH_TOKEN_KEY));
  readonly user = signal<User | null>(readUser());

  private lastAccountId = this.user()?.id;

  readonly isAuthenticated = computed(() => !!this.token());
  readonly isAdmin = computed(() => this.user()?.role?.name === ROLE_ADMIN);

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== localStorage) return;
      if (event.key === null || [TOKEN_KEY, REFRESH_TOKEN_KEY, USER_KEY, SESSION_KEY].includes(event.key)) {
        this.syncFromStorage();
      }
    };
    window.addEventListener('storage', onStorage);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('storage', onStorage));
  }

  /** Even a successful HTTP response can precede the cross-tab storage event. */
  ownsSession(session: string | null): boolean {
    return !this.transition() && this.sessionId() === session && read(SESSION_KEY) === session;
  }

  /** A tab may adopt a rotation, but must never give its pending actions another identity. */
  syncFromStorage(): boolean {
    const token = read(TOKEN_KEY);
    if (!token) {
      if (this.token() || this.transition()) this.transition.set('signed-out');
      this.forget();
      return false;
    }
    const user = readUser();
    if (this.transition() || !this.token() || this.lastAccountId !== user?.id || this.sessionId() !== read(SESSION_KEY)) {
      const sameAccount = !!user?.id && user.id === this.lastAccountId && user.role?.name === ROLE_ADMIN;
      this.transition.set(sameAccount ? 'reload' : 'switch');
      this.forget();
      return false;
    }
    this.token.set(token);
    this.refreshToken.set(read(REFRESH_TOKEN_KEY));
    this.user.set(user);
    return true;
  }

  /** Immediately hide the former admin's data, even when the lazy login chunk is offline. */
  showLogin(router: Router) {
    if (this.transition() === 'switch' || this.transition() === 'reload') return;
    this.transition.set('closing');
    void router.navigateByUrl('/login').then(() => {
      if (router.url === '/login' && this.transition() === 'closing') this.transition.set(null);
    }).catch(() => { /* The neutral screen links to a full reload. */ });
  }

  startSession(user: User, accessToken: string, refreshToken: string) {
    const sessionId = crypto.randomUUID();
    this.transition.set(null);
    this.logoutUnconfirmed.set(false);
    this.setUser(user);
    this.setTokens(accessToken, refreshToken);
    localStorage.setItem(SESSION_KEY, sessionId);
    this.sessionId.set(sessionId);
  }

  setTokens(accessToken: string, refreshToken: string) {
    localStorage.setItem(TOKEN_KEY, accessToken);
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    this.token.set(accessToken);
    this.refreshToken.set(refreshToken);
  }

  setUser(user: User) {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    this.user.set(user);
    this.lastAccountId = user.id;
  }

  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(SESSION_KEY);
    this.forget();
  }

  private forget() {
    this.sessionId.set(null);
    this.interrupted.set(false);
    this.token.set(null);
    this.refreshToken.set(null);
    this.user.set(null);
  }
}
