import { Injectable, inject } from '@angular/core';
import { HttpBackend, HttpClient } from '@angular/common/http';
import { EMPTY, Observable, filter, finalize, shareReplay, switchMap, tap } from 'rxjs';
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

  private pending?: { secret: string; response: Observable<LoginResponse> };

  refreshToken(refreshToken: string): Observable<LoginResponse> {
    if (this.pending?.secret === refreshToken) return this.pending.response;

    const response = this.http.post<LoginResponse>(`${this.apiUrl}/auth/refresh`, { refreshToken }).pipe(
      switchMap((res) => {
        if (!this.tokens.syncFromStorage() || this.tokens.refreshToken() !== refreshToken) return EMPTY;
        this.tokens.setTokens(res.accessToken, res.refreshToken);
        return [res];
      }),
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
