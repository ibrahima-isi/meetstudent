import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injectable, PLATFORM_ID, inject, signal, computed } from '@angular/core';
import { User } from '@models/entities';

interface Session {
  sessionId: string | null;
  token: string;
  refreshToken: string | null;
  user: User;
}

const SESSION_KEY = 'meetstudent:web:session';
const MIGRATED_KEY = 'meetstudent:web:session:migrated';
const LEGACY_KEYS = ['auth_token', 'refresh_token', 'auth_user', 'auth_session_id'];

function profileKey(sessionId: string | null, userId: number | undefined) {
  return `meetstudent:web:profile:${sessionId ?? 'legacy'}:${userId}`;
}

function valid(session: Session): boolean {
  const user = session?.user;
  return Number.isSafeInteger(user?.id) && !!user.id &&
    (user.firstname == null || typeof user.firstname === 'string') &&
    (user.lastname == null || typeof user.lastname === 'string') &&
    typeof session.token === 'string' && !!session.token &&
    (session.refreshToken === null || typeof session.refreshToken === 'string' && !!session.refreshToken) &&
    (session.sessionId === null || typeof session.sessionId === 'string' && !!session.sessionId);
}

@Injectable({
  providedIn: 'root'
})
export class TokenService {
  readonly transition = signal<'switch' | 'reload' | 'signed-out' | { expired: string } | null>(null);
  // undefined means a fresh tab, null means its identity cannot be verified.
  private lastAccountId?: number | null;
  private generation = 0;
  private readonly ACCOUNT_KEY = 'meetstudent:web:account';
  private readonly DECLINED_KEY = 'meetstudent:web:declined';
  private pendingSwitch?: string;
  readonly declined = signal(false);
  readonly logoutUnconfirmed = signal(false);
  private started = 0;
  private readonly failures = new Map<string, number>();
  readonly interrupted = signal(false);

  private storage = isPlatformBrowser(inject(PLATFORM_ID)) ? openStorage() : undefined;
  readonly sessionId = signal<string | null>(null);
  token = signal<string | null>(null);
  refreshToken = signal<string | null>(null);
  user = signal<User | null>(null);

  isAuthenticated = computed(() => !!this.token());

  constructor() {
    const destroyRef = inject(DestroyRef);
    if (!this.storage) return;
    const session = this.readSession();
    const account = this.readTab(this.ACCOUNT_KEY);
    const refusal = this.readTab(this.DECLINED_KEY);
    if (refusal !== null || account === undefined) this.lastAccountId = null;
    else if (account !== null) this.lastAccountId = Number(account) || null;
    if (session) {
      const id = session.user.id!;
      const accepted = refusal === null && account === this.switchKey(session);
      if (this.lastAccountId === undefined || accepted) {
        this.lastAccountId = this.writeAccount(String(id)) ? id : null;
      }
      if (this.lastAccountId !== id) this.showSwitch(session);
      else this.adopt(session);
    }

    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== this.storage) return;
      if (event.key !== null && event.key !== SESSION_KEY &&
          event.key !== profileKey(this.sessionId(), this.user()?.id)) return;
      this.syncFromStorage();
    };
    window.addEventListener('storage', onStorage);
    destroyRef.onDestroy(() => window.removeEventListener('storage', onStorage));
  }

  beginRequest(target: string) {
    const attempt = ++this.started;
    const retry = this.failures.has(target);
    if (retry) this.failures.set(target, attempt);
    return {
      failed: () => {
        // A superseded retry cannot revive a warning or invalidate a pending retry.
        if (retry || this.failures.has(target)) return;
        this.failures.set(target, 0);
        this.interrupted.set(true);
      },
      completed: () => {
        if (this.failures.get(target) !== attempt) return;
        this.failures.delete(target);
        this.interrupted.set(this.failures.size > 0);
      },
    };
  }

  private readTab(key: string) {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return undefined;
    }
  }

  private writeAccount(value: string): boolean {
    if (this.readTab(this.ACCOUNT_KEY) === undefined) return false;
    try {
      sessionStorage.setItem(this.ACCOUNT_KEY, value);
      if (this.readTab(this.ACCOUNT_KEY) !== value) return false;
      sessionStorage.removeItem(this.DECLINED_KEY);
      return true;
    } catch {
      return false;
    }
  }

  private switchKey(session: Session) {
    return `${session.user.id}:${session.sessionId ?? 'legacy'}`;
  }

  private showSwitch(session: Session) {
    this.pendingSwitch = this.switchKey(session);
    this.declined.set(this.readTab(this.DECLINED_KEY) === this.pendingSwitch);
    this.transition.set('switch');
    this.forget();
  }

  declineSwitch() {
    if (!this.pendingSwitch) return;
    try {
      sessionStorage.setItem(this.DECLINED_KEY, this.pendingSwitch);
      sessionStorage.setItem(this.ACCOUNT_KEY, 'neutral');
    } catch {
      // Keep the tab neutral even when its preference cannot be saved.
    }
    this.lastAccountId = null;
    this.declined.set(true);
  }

  /** Consent belongs to the session shown, even before a queued storage event arrives. */
  acceptSwitch(): boolean {
    if (this.transition() !== 'switch') return false;
    const session = this.readSession();
    if (!session || this.switchKey(session) !== this.pendingSwitch) {
      this.syncFromStorage();
      return false;
    }
    // The next document may consume this consent only for the exact session shown.
    return this.writeAccount(this.switchKey(session));
  }

  startSession(user: User, token: string, refreshToken: string) {
    const session = { user, token, refreshToken, sessionId: crypto.randomUUID() };
    if (!this.storage || !valid(session) || user.id === undefined) throw new Error('Invalid session');
    const oldProfile = this.user() ? profileKey(this.sessionId(), this.user()?.id) : null;
    if (!this.writeAccount(String(user.id))) throw new Error('Cannot persist tab identity');
    try {
      this.publish(session);
    } catch (error) {
      this.lastAccountId ??= null;
      this.writeAccount(String(this.lastAccountId ?? 'neutral'));
      this.syncFromStorage();
      throw error;
    }
    if (oldProfile) this.removeProfile(oldProfile);
    this.lastAccountId = user.id;
    this.generation++;
    this.failures.clear();
    this.interrupted.set(false);
    this.logoutUnconfirmed.set(false);
  }

  setTokens(token: string, refreshToken: string) {
    const session = this.currentSession();
    if (!session || session.refreshToken !== this.refreshToken()) return;
    try {
      this.publish({ ...session, token, refreshToken });
    } catch (error) {
      // The server spent this secret. A retry must not replay it or clear a newer pair.
      if (this.syncFromStorage() && this.refreshToken() === session.refreshToken) {
        this.clear();
        this.transition.set('signed-out');
      }
      throw error;
    }
  }

  setUser(user: User) {
    const session = this.currentSession();
    if (!this.storage || !session || session.user.id !== user.id || !valid({ ...session, user })) return;
    // A late profile save must never republish credentials, even if a login races setItem.
    const key = profileKey(session.sessionId, user.id);
    this.storage.setItem(key, JSON.stringify(user));
    const current = this.currentSession();
    if (current) this.adopt(current);
    else this.removeProfile(key);
  }

  private removeProfile(key: string) {
    try {
      this.storage?.removeItem(key);
    } catch {
      // Profile cleanup cannot undo a published login or sign-out.
    }
  }

  private currentSession() {
    const session = this.readSession();
    if (!this.transition() && session && this.sessionId() === session.sessionId &&
        this.user()?.id === session.user.id) return session;
    this.syncFromStorage();
    return null;
  }

  private publish(session: Session) {
    if (!this.storage || !valid(session)) throw new Error('Invalid session');
    markMigrated(this.storage);
    // A single atomic write. A failed publisher must never roll back a concurrent login.
    this.storage.setItem(SESSION_KEY, JSON.stringify(session));
    this.adopt(session);
  }

  private adopt(session: Session) {
    this.sessionId.set(session.sessionId);
    this.user.set(session.user);
    this.token.set(session.token);
    this.refreshToken.set(session.refreshToken);
  }

  clear() {
    if (this.user()) this.removeProfile(profileKey(this.sessionId(), this.user()?.id));
    try {
      this.storage?.removeItem(SESSION_KEY);
    } catch {
      this.storage = undefined;
    }
    this.forget();
  }

  private forget() {
    if (this.token()) this.generation++;
    this.failures.clear();
    this.interrupted.set(false);
    this.sessionId.set(null);
    this.token.set(null);
    this.refreshToken.set(null);
    this.user.set(null);
  }

  /** Legacy sessions have a null ID both before and after logout. Rotations keep their generation. */
  captureSession() {
    const id = this.sessionId();
    const generation = this.generation;
    const authenticated = this.isAuthenticated();
    return () => {
      if (this.transition() || this.generation !== generation || this.sessionId() !== id) return false;
      const session = this.readSession();
      if ((session?.sessionId ?? null) !== id || !!session !== authenticated ||
          session?.user.id !== this.user()?.id) {
        this.syncFromStorage();
        return false;
      }
      return true;
    };
  }

  /** Adopt a rotation, but never give another session this tab's pending actions. */
  syncFromStorage(): boolean {
    const session = this.readSession();
    if (!session) {
      if (this.token() || this.transition() === 'switch' || this.transition() === 'reload') {
        this.transition.set('signed-out');
      }
      this.forget();
      return false;
    }
    if (this.lastAccountId !== undefined && this.lastAccountId !== session.user.id) {
      this.showSwitch(session);
      return false;
    }
    if (this.transition() || session.sessionId !== this.sessionId() || !this.token()) {
      this.transition.set('reload');
      this.forget();
      return false;
    }
    this.adopt(session);
    return true;
  }

  private readSession(): Session | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(SESSION_KEY);
      if (raw === null) return null;
      const session = parseSession(raw);
      if (session) {
        const cached = this.storage.getItem(profileKey(session.sessionId, session.user.id));
        if (cached) {
          try {
            const user: User = JSON.parse(cached);
            if (user?.id === session.user.id && valid({ ...session, user })) return { ...session, user };
          } catch {
            // The complete login profile is the fallback for a damaged profile update.
          }
        }
        return session;
      }
      if (this.storage.getItem(SESSION_KEY) === raw) this.storage.removeItem(SESSION_KEY);
    } catch {
      // Losing read access does not authorize overwriting or deleting another tab's session.
      this.storage = undefined;
    }
    return null;
  }
}

function parseSession(raw: string): Session | null {
  try {
    const session: Session = JSON.parse(raw);
    if (valid(session)) return session;
  } catch {
    // Never combine a malformed snapshot with another identity's cached fields.
  }
  return null;
}

function markMigrated(storage: Storage) {
  if (storage.getItem(MIGRATED_KEY) === null) storage.setItem(MIGRATED_KEY, '1');
}

/** Only bootstrap can import the four pre-migration keys. Logout never revives them. */
function openStorage(): Storage | undefined {
  let storage: Storage;
  let migrated: boolean;
  try {
    storage = window.localStorage;
    migrated = storage.getItem(MIGRATED_KEY) !== null;
  } catch {
    return undefined;
  }

  try {
    if (!migrated) {
      markMigrated(storage);
      const token = storage.getItem('auth_token');
      if (token && storage.getItem(SESSION_KEY) === null) {
        const session: Session = {
          token,
          refreshToken: storage.getItem('refresh_token'),
          user: JSON.parse(storage.getItem('auth_user') ?? 'null'),
          sessionId: storage.getItem('auth_session_id'),
        };
        if (valid(session) && storage.getItem(SESSION_KEY) === null) {
          storage.setItem(SESSION_KEY, JSON.stringify(session));
        }
      }
    }
  } catch {
    // Invalid JSON or insufficient quota. Never authenticate from the legacy fields directly.
  }
  try {
    for (const key of LEGACY_KEYS) storage.removeItem(key);
    return storage;
  } catch {
    return undefined;
  }
}
