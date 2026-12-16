import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { HttpBackend, HttpClient } from '@angular/common/http';
import { EMPTY, Observable, defer, filter, finalize, firstValueFrom, of, shareReplay, switchMap, tap } from 'rxjs';
import { LoginResponse, ROLE_ADMIN, User } from '@models/entities';
import { API_URL } from './api-config';
import { TokenService } from './token.service';

/** The credentials are valid but the account is not an administrator. */
export class NotAdminError extends Error {
  constructor() {
    super('Accès réservé aux administrateurs.');
    this.name = 'NotAdminError';
  }
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly tokens = inject(TokenService);
  private readonly apiUrl = inject(API_URL);

  // A new login must never borrow, overwrite or refresh the current admin's credentials.
  private readonly loginClient = new HttpClient(inject(HttpBackend));

  login(username: string, password: string): Observable<User> {
    const previous = this.tokens.sessionId();
    const profile = `${this.apiUrl}/users/email?email=${encodeURIComponent(username)}`;
    return this.loginClient.post<LoginResponse>(`${this.apiUrl}/auth`, { username, password }).pipe(
      switchMap(({ accessToken, refreshToken }) =>
        this.loginClient.get<User>(profile, { headers: { Authorization: `Bearer ${accessToken}` } }).pipe(
          filter(() => {
            this.tokens.syncFromStorage();
            return !this.tokens.transition() && this.tokens.sessionId() === previous;
          }),
          tap((user) => {
            if (user.role?.name !== ROLE_ADMIN || !user.id) throw new NotAdminError();
            this.tokens.startSession(user, accessToken, refreshToken);
          }),
        ),
      ),
    );
  }

  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private pending?: { secret: string; response: Observable<LoginResponse> };

  refreshToken(refreshToken: string): Observable<LoginResponse> {
    if (!this.browser) return EMPTY;
    if (this.pending?.secret === refreshToken) return this.pending.response;
    const session = this.tokens.sessionId();
    const current = () => this.tokens.syncFromStorage() && this.tokens.sessionId() === session;
    const rotate = defer(() => {
      if (!current()) return EMPTY;
      // A tab ahead of us in the queue may already have spent this secret.
      const access = this.tokens.token();
      const stored = this.tokens.refreshToken();
      if (!stored || !access) return EMPTY;
      if (stored !== refreshToken) return of({ accessToken: access, refreshToken: stored });

      return this.http.post<LoginResponse>(`${this.apiUrl}/auth/refresh`, { refreshToken }).pipe(
        filter(() => current() && this.tokens.refreshToken() === refreshToken),
        tap(res => this.tokens.setTokens(res.accessToken, res.refreshToken)),
      );
    });

    // Keep the lock until the new credentials are visible in storage.
    const locks = navigator.locks;
    const name = `meetstudent:backoffice:refresh:${session ?? 'legacy'}`;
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

  /**
   * Forget this device immediately. Only explicit sign-out asks the server to revoke it.
   */
  logout() {
    if (!this.tokens.syncFromStorage()) return;
    const refreshToken = this.tokens.refreshToken();
    this.tokens.clear();
    this.pending = undefined;
    if (refreshToken) {
      this.http.post<void>(`${this.apiUrl}/auth/logout`, { refreshToken }).subscribe({
        error: () => this.tokens.logoutUnconfirmed.set(true),
      });
    }
  }
}
