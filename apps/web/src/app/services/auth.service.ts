import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { HttpBackend, HttpClient, HttpParams } from '@angular/common/http';
import { Observable, tap, switchMap, map, catchError, of, shareReplay, EMPTY, filter, defer, finalize, firstValueFrom } from 'rxjs';
import { TokenService } from './token.service';
import { User, LoginResponse } from '@models/entities';
import { environment } from '../../environments/environment';

/**
 * Exactly the backend `RegisterRequest` fields (`UserController.saveUser`).
 * Public registration accepts only the student or teacher role.
 */
export interface RegisterPayload {
  firstname: string;
  lastname: string;
  email: string;
  password: string;
  confirmedPassword: string;
  birthday?: string;
  qualification?: string;
  role?: 'ROLE_STUDENT' | 'ROLE_EXPERT';
  /** The language of the confirmation email. */
  lang?: string;
}

/** What the server can do right now; only the mail switch matters to the web. */
export interface Capabilities {
  emailEnabled: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private http = inject(HttpClient);
  private tokenService = inject(TokenService);
  private apiUrl = `${environment.apiUrl}/auth`;
  private usersUrl = `${environment.apiUrl}/users`;
  private capabilities$?: Observable<Capabilities>;

  // Login must never use or refresh an existing session while fetching the new profile.
  private readonly loginClient = new HttpClient(inject(HttpBackend));

  login(username: string, password: string): Observable<User> {
    return this.completeLogin(username, this.loginClient.post<LoginResponse>(this.apiUrl, { username, password }));
  }

  completeLogin(username: string, credentials: Observable<LoginResponse>): Observable<User> {
    const previousAccess = this.tokenService.token();
    const previousRefresh = this.tokenService.refreshToken();
    const sessionUnchanged = () => {
      this.tokenService.syncFromStorage();
      return !this.tokenService.transition() && this.tokenService.token() === previousAccess && this.tokenService.refreshToken() === previousRefresh;
    };
    const profile = `${this.usersUrl}/email?email=${encodeURIComponent(username)}`;
    return credentials.pipe(
      switchMap(({ accessToken, refreshToken }) =>
        this.loginClient.get<User>(profile, { headers: { Authorization: `Bearer ${accessToken}` } }).pipe(
          tap(user => {
            if (!sessionUnchanged()) throw new Error('Session changed during login');
            if (!user?.id || user.email?.toLowerCase() !== username.toLowerCase()) {
              throw new Error('Unexpected login profile');
            }
            this.tokenService.startSession(user, accessToken, refreshToken);
          }),
          catchError(error => {
            if (sessionUnchanged()) this.tokenService.clear();
            throw error;
          }),
        ),
      ),
    );
  }

  register(userData: RegisterPayload): Observable<User> {
    // Registration endpoint is POST /api/v1/users according to UserController
    return this.http.post<User>(this.usersUrl, userData);
  }

  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private pending?: { secret: string; response: Observable<LoginResponse> };

  refreshToken(refreshToken: string): Observable<LoginResponse> {
    if (!this.browser) return EMPTY;
    if (this.pending?.secret === refreshToken) return this.pending.response;
    const session = this.tokenService.sessionId();
    const current = () => this.tokenService.syncFromStorage() && this.tokenService.sessionId() === session;
    const rotate = defer(() => {
      if (!current()) return EMPTY;
      // A tab ahead of us in the queue may already have spent this secret.
      const access = this.tokenService.token();
      const stored = this.tokenService.refreshToken();
      if (!stored || !access) return EMPTY;
      if (stored !== refreshToken) return of({ accessToken: access, refreshToken: stored });

      return this.http.post<LoginResponse>(`${this.apiUrl}/refresh`, { refreshToken }).pipe(
        filter(() => current() && this.tokenService.refreshToken() === refreshToken),
        tap(res => this.tokenService.setTokens(res.accessToken, res.refreshToken)),
      );
    });

    // Keep the lock until the new credentials are visible in storage.
    const locks = navigator.locks;
    const name = `meetstudent:web:refresh:${session ?? 'legacy'}`;
    const response = (locks
      ? defer(async () => locks.request(name, () => firstValueFrom(rotate, { defaultValue: null }))).pipe(
          filter(res => res !== null),
        )
      : rotate
    ).pipe(
      finalize(() => {
        if (this.pending?.secret === refreshToken) this.pending = undefined;
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    this.pending = { secret: refreshToken, response };
    return response;
  }

  /** Always 202 for a well-formed address, whether or not an account exists. */
  requestPasswordReset(email: string, lang: string): Observable<unknown> {
    return this.http.post(`${this.apiUrl}/password-reset/request`, { email, lang });
  }

  /** 204 on success; 400 `{token}` for a bad link, `{password}` / `{confirmedPassword}` otherwise. */
  confirmPasswordReset(token: string, password: string, confirmedPassword: string): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/password-reset/confirm`, { token, password, confirmedPassword });
  }

  /** 204 on success; 400 `{token}` for any bad link (unknown, expired, used). */
  confirmEmailVerification(token: string): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/email-verification/confirm`, { token });
  }

  /** 204 on success; 400 `{token}` for any bad link (unknown, expired, used, address taken meanwhile). */
  confirmEmailChange(token: string): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/email-change/confirm`, { token });
  }

  /** Needs the session; `lang` picks the language of the email. 202; 409 already verified; 429 daily limit or cooldown; 503 mail off. */
  resendEmailVerification(lang: string): Observable<unknown> {
    return this.http.post(`${this.apiUrl}/email-verification/resend`, {}, { params: new HttpParams().set('lang', lang) });
  }

  /** A link can be confirmed in a browser that does not share this session. */
  refreshPendingVerification(): Observable<User> {
    const account = this.tokenService.user();
    if (!this.tokenService.isAuthenticated() || account?.id === undefined || account.emailVerified !== false) {
      return EMPTY;
    }
    const session = this.tokenService.sessionId();
    return this.http.get<User>(`${this.usersUrl}/id/${account.id}`).pipe(
      tap(fresh => {
        const current = this.tokenService.user();
        if (fresh.emailVerified !== true || fresh.id !== account.id || fresh.email !== account.email ||
            !this.tokenService.isAuthenticated() || this.tokenService.sessionId() !== session ||
            !current || current.id !== account.id || current.email !== account.email || current.emailVerified !== false) return;
        // Only promote this address. An older response must not replace newer edits.
        this.tokenService.setUser({ ...current, emailVerified: true });
      }),
      catchError(() => EMPTY),
    );
  }

  /** Reloads the signed-in user into the cache, to pick up `emailVerified`. */
  refreshCurrentUser(): Observable<User> {
    const id = this.tokenService.user()?.id;
    if (id === undefined) {
      return EMPTY;
    }
    return this.http.get<User>(`${this.usersUrl}/id/${id}`).pipe(tap(user => {
      // Not if the session ended, or changed hands, while the request was in flight.
      if (this.tokenService.isAuthenticated() && this.tokenService.user()?.id === id) {
        this.tokenService.setUser(user);
      }
    }));
  }

  /**
   * Read once and shared. Any failure means "assume no mail": the pages then
   * say delivery is unavailable instead of promising an email that may never come.
   */
  getCapabilities(): Observable<Capabilities> {
    this.capabilities$ ??= this.http.get<Capabilities>(`${this.apiUrl}/capabilities`).pipe(
      catchError(() => of<Capabilities>({ emailEnabled: false })),
      shareReplay({ bufferSize: 1, refCount: false })
    );
    return this.capabilities$;
  }

  /** Forget the session immediately. Never keep credentials to retry an offline logout. */
  logout() {
    if (!this.tokenService.syncFromStorage()) return;
    const refreshToken = this.tokenService.refreshToken();
    this.tokenService.clear();
    this.tokenService.transition.set('signed-out');
    this.pending = undefined;
    if (refreshToken) {
      this.http.post<void>(`${this.apiUrl}/logout`, { refreshToken }).subscribe({
        error: () => this.tokenService.logoutUnconfirmed.set(true),
      });
    }
  }
}
