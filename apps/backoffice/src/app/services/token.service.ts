import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ROLE_ADMIN, User } from '@models/entities';

const SESSION_KEY = 'meetstudent:backoffice:session';
const MIGRATED = SESSION_KEY + ':migrated';

interface Session {
  token: string;
  refreshToken: string | null;
  user: User;
  sessionId: string | null;
}

const TAB_ACCOUNT = 'meetstudent:backoffice:account';
const TAB_DECLINED = 'meetstudent:backoffice:declined';

// null is an unused key in a fresh tab. undefined means we cannot check the identity.
const readTab = (key: string): string | null | undefined => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return undefined;
  }
};

const writeTab = (key: string, value: string): boolean => {
  try {
    if (readTab(key) === undefined) return false;
    sessionStorage.setItem(key, value);
    return readTab(key) === value;
  } catch {
    return false;
  }
};

const switchTarget = (user: User | null, session: string | null) =>
  user?.id && user.role?.name === ROLE_ADMIN ? `${user.id}:${session ?? 'legacy'}` : null;

const present = (value: unknown) => typeof value === 'string' && value.length > 0;

function valid(session: Session | null): session is Session {
  return !!session && present(session.token) && (session.refreshToken === null || present(session.refreshToken))
    && (session.sessionId === null || present(session.sessionId)) && Number.isSafeInteger(session.user?.id)
    && !!session.user.id && present(session.user.role?.name);
}

// Profile writes must never republish a stale access/refresh pair after a concurrent rotation.
function nameKey(session: Session): string {
  return `meetstudent:backoffice:profile:${session.sessionId ?? 'legacy'}:${session.user.id}`;
}

function withSavedName(session: Session): Session {
  try {
    const name = JSON.parse(localStorage.getItem(nameKey(session)) ?? 'null');
    if (typeof name?.firstname === 'string' && typeof name?.lastname === 'string') {
      const { firstname, lastname } = name;
      return { ...session, user: { ...session.user, firstname, lastname } };
    }
  } catch {
    // A damaged cache cannot invalidate a login.
  }
  return session;
}

function removeName(session: Session | null) {
  if (!session) return;
  try {
    localStorage.removeItem(nameKey(session));
  } catch {
    // A failed cleanup cannot undo a login or logout.
  }
}

function readSession(): Session | null {
  try {
    const session: Session | null = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null');
    return valid(session) ? withSavedName(session) : null;
  } catch {
    return null;
  }
}

// Only bootstrap may read the old split keys. A deleted or damaged snapshot must
// never resurrect credentials left behind by an old tab.
function restore(): Session | null {
  try {
    if (localStorage.getItem(MIGRATED) !== null) return readSession();
    if (localStorage.getItem(SESSION_KEY) !== null) {
      localStorage.setItem(MIGRATED, '1');
      return readSession();
    }
    const token = localStorage.getItem('auth_token');
    if (!token) return null;
    const legacy = {
      token,
      refreshToken: localStorage.getItem('auth_refresh_token'),
      user: JSON.parse(localStorage.getItem('auth_user') ?? 'null'),
      sessionId: localStorage.getItem('auth_session_id'),
    };
    if (!valid(legacy)) return null;
    if (localStorage.getItem(MIGRATED) === null && localStorage.getItem(SESSION_KEY) === null) {
      localStorage.setItem(MIGRATED, '1');
      localStorage.setItem(SESSION_KEY, JSON.stringify(legacy));
      for (const key of ['auth_token', 'auth_refresh_token', 'auth_user', 'auth_session_id']) {
        localStorage.removeItem(key);
      }
    }
    return readSession();
  } catch {
    return null;
  }
}

@Injectable({ providedIn: 'root' })
export class TokenService {
  readonly loginUrl = signal('/login');
  readonly logoutUnconfirmed = signal(false);
  readonly passwordChanged = signal(false);
  readonly transition = signal<'switch' | 'reload' | 'signed-out' | 'closing' | null>(null);
  // Stable across rotations, distinct even for a fresh login of the same admin.
  private readonly session = signal<Session | null>(null);
  readonly sessionId = computed(() => this.session()?.sessionId ?? null);
  private requestSequence = 0;
  private readonly interruptedActions = new Map<string, number>();
  readonly interrupted = signal(false);
  readonly token = computed(() => this.session()?.token ?? null);
  readonly refreshToken = computed(() => this.session()?.refreshToken ?? null);
  readonly user = computed(() => this.session()?.user ?? null);
  readonly displayName = computed(() => {
    const user = this.user();
    return [user?.firstname, user?.lastname].filter(Boolean).join(' ').trim();
  });

  readonly declined = signal(false);
  private pendingAccount: string | null = null;
  private lastAccountId?: number;
  private generation = 0;

  readonly isAuthenticated = computed(() => !!this.token());
  readonly isAdmin = computed(() => this.user()?.role?.name === ROLE_ADMIN);

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    this.session.set(restore());
    // Remember only an id per tab. A reload must not give a pending tab the new account.
    const accepted = readTab(TAB_ACCOUNT);
    this.lastAccountId = accepted == null ? undefined : Number(accepted) || undefined;
    const id = this.user()?.id;
    if (this.token() && id) {
      const pending = switchTarget(this.user(), this.sessionId());
      const fresh = accepted === null && readTab(TAB_DECLINED) === null;
      if ((fresh || (pending && accepted === pending)) && writeTab(TAB_ACCOUNT, String(id))) {
        this.lastAccountId = id;
      }
      if (this.lastAccountId !== id) this.syncFromStorage();
    }
    const onStorage = (event: StorageEvent) => {
      try {
        if (event.storageArea !== localStorage) return;
      } catch {
        return;
      }
      const session = this.session();
      if (event.key === null || event.key === SESSION_KEY || (session && event.key === nameKey(session))) {
        this.syncFromStorage();
      }
    };
    window.addEventListener('storage', onStorage);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('storage', onStorage));
  }

  // A recovery must start after the interruption. Only the latest retry for
  // that target may clear it. No request, response or draft is retained.
  trackRequest(targets: string[]) {
    const attempt = ++this.requestSequence;
    const initial = targets.filter(target => !this.interruptedActions.has(target));
    for (const target of targets) {
      if (this.interruptedActions.has(target)) this.interruptedActions.set(target, attempt);
    }
    return {
      failed: () => {
        // A failed retry leaves its warning alone, including when a newer
        // retry has already resolved it.
        for (const target of initial) {
          if (!this.interruptedActions.has(target)) this.interruptedActions.set(target, 0);
        }
        this.interrupted.set(this.interruptedActions.size > 0);
      },
      recovered: () => {
        for (const target of targets) {
          if (this.interruptedActions.get(target) === attempt) this.interruptedActions.delete(target);
        }
        this.interrupted.set(this.interruptedActions.size > 0);
      },
    };
  }

  /** Legacy sessions and anonymous requests both have a null id. Clearing invalidates the former. */
  captureSession(): () => boolean {
    const session = this.session();
    const generation = this.generation;
    return () => {
      const current = readSession();
      return !this.transition() && generation === this.generation &&
        session?.sessionId === current?.sessionId && session?.user.id === current?.user.id;
    };
  }

  /** A tab may adopt a rotation, but must never give its pending actions another identity. */
  syncFromStorage(): boolean {
    const current = readSession();
    if (!current) {
      if (this.token() || this.transition()) {
        this.transition.set('signed-out');
        this.forget();
      }
      return false;
    }
    const { user, sessionId } = current;
    if (this.transition() || !this.token() || this.user()?.id !== user.id ||
        this.lastAccountId !== user.id || this.sessionId() !== sessionId) {
      const sameAccount = !!user?.id && user.id === this.lastAccountId && user.role?.name === ROLE_ADMIN;
      if (!sameAccount) {
        // An anonymous tab also needs a marker, but a queued event must never undo consent.
        if (readTab(TAB_ACCOUNT) === null) writeTab(TAB_ACCOUNT, String(this.lastAccountId ?? 0));
        this.pendingAccount = switchTarget(user, sessionId);
        this.declined.set(!!this.pendingAccount && readTab(TAB_DECLINED) === this.pendingAccount);
      }
      this.transition.set(sameAccount ? 'reload' : 'switch');
      this.forget();
      return false;
    }
    this.session.set(current);
    return true;
  }

  declineAccount() {
    if (this.pendingAccount) {
      writeTab(TAB_ACCOUNT, String(this.lastAccountId || 0));
      writeTab(TAB_DECLINED, this.pendingAccount);
    }
    this.declined.set(true);
  }

  acceptAccount(): boolean {
    const current = readSession();
    if (this.transition() !== 'switch' || !this.pendingAccount || !current ||
        this.pendingAccount !== switchTarget(current.user, current.sessionId)) {
      this.syncFromStorage();
      return false;
    }
    // The new document alone may read the new credentials.
    return writeTab(TAB_ACCOUNT, this.pendingAccount);
  }

  /** Immediately hide the former admin's data, even when the lazy login chunk is offline. */
  showLogin(router: Router, queryParams?: { reason: 'expired'; returnUrl?: string }) {
    if (this.transition() === 'switch' || this.transition() === 'reload') return;
    this.transition.set('closing');
    this.loginUrl.set(router.serializeUrl(router.createUrlTree(['/login'], { queryParams })));
    const navigation = queryParams ? router.navigate(['/login'], { queryParams }) : router.navigateByUrl('/login');
    void navigation.then(() => {
      if (/^\/login(?:[?#]|$)/.test(router.url) && this.transition() === 'closing') this.transition.set(null);
    }).catch(() => { /* The neutral screen links to a full reload. */ });
  }

  startSession(user: User, token: string, refreshToken: string) {
    const session = { user, token, refreshToken, sessionId: crypto.randomUUID() };
    if (!valid(session)) throw new Error('Session invalide');
    if (!writeTab(TAB_ACCOUNT, String(user.id))) throw new Error('Stockage indisponible');
    try {
      localStorage.setItem(MIGRATED, '1');
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (error) {
      writeTab(TAB_ACCOUNT, String(this.lastAccountId ?? 0));
      this.syncFromStorage();
      throw error;
    }
    this.generation++;
    this.interruptedActions.clear();
    this.interrupted.set(false);
    this.transition.set(null);
    removeName(this.session());
    this.logoutUnconfirmed.set(false);
    this.passwordChanged.set(false);
    this.lastAccountId = user.id;
    this.session.set(session);
  }

  updateName({ id, firstname, lastname }: Pick<User, 'id' | 'firstname' | 'lastname'>) {
    if (!this.syncFromStorage()) return;
    const session = this.session();
    if (!session || session.user.id !== id) return;
    if (session.user.firstname === firstname && session.user.lastname === lastname) return;
    this.session.set({ ...session, user: { ...session.user, firstname, lastname } });
    try {
      localStorage.setItem(nameKey(session), JSON.stringify({ firstname, lastname }));
    } catch {
      // The API saved the names. Keep them visible in this tab even when storage is full.
    }
  }

  setTokens(token: string, refreshToken: string) {
    const current = this.session();
    if (!current || !this.syncFromStorage() || this.refreshToken() !== current.refreshToken) return;
    const rotated = { ...this.session()!, token, refreshToken };
    try {
      if (!valid(rotated)) throw new Error('Session invalide');
      localStorage.setItem(SESSION_KEY, JSON.stringify(rotated));
      this.session.set(rotated);
    } catch (error) {
      // The server consumed this secret. Preserve a newer login or rotation.
      if (this.syncFromStorage() && this.refreshToken() === current.refreshToken) {
        this.clear();
        this.transition.set('signed-out');
      }
      throw error;
    }
  }

  clear() {
    localStorage.removeItem(SESSION_KEY);
    removeName(this.session());
    this.forget();
  }

  private forget() {
    this.generation++;
    this.interruptedActions.clear();
    this.interrupted.set(false);
    this.session.set(null);
  }
}
