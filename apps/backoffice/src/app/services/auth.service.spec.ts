import { admin, publish, sessionKey, stored } from '@services/session.fixture';
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService, NotAdminError } from './auth.service';
import { TokenService } from './token.service';
import { API_URL } from './api-config';

const api = 'http://api.test/api/v1';

describe('AuthService', () => {
  let auth: AuthService;
  let tokens: TokenService;
  let backend: HttpTestingController;

  beforeEach(() => {
    spyOnProperty(navigator, 'locks').and.stub();
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_URL, useValue: api },
      ],
    });
    auth = TestBed.inject(AuthService);
    tokens = TestBed.inject(TokenService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    backend.verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  const loginAs = (roleName: string) => {
    let user: unknown;
    let error: unknown;
    auth.login('a+%#?@x.io', 'pw').subscribe({ next: (u) => (user = u), error: (e) => (error = e) });
    const req = backend.expectOne(`${api}/auth`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ username: 'a+%#?@x.io', password: 'pw' });
    req.flush({ accessToken: 'acc', refreshToken: 'ref' });
    expect(tokens.isAuthenticated()).toBeFalse();
    expect(stored()).toBeNull();
    const lookup = backend.expectOne(`${api}/users/email?email=a%2B%25%23%3F%40x.io`);
    expect(lookup.request.headers.get('Authorization')).toBe('Bearer acc');
    lookup.flush({
      id: 1, firstname: 'A', lastname: 'B', email: 'a+%#?@x.io', role: { name: roleName },
    });
    return { user, error };
  };

  it('stores tokens and the profile of an admin', () => {
    const { user, error } = loginAs('ROLE_ADMIN');

    expect(error).toBeUndefined();
    expect(user).toBeTruthy();
    expect(tokens.token()).toBe('acc');
    expect(tokens.refreshToken()).toBe('ref');
    expect(tokens.isAdmin()).toBeTrue();
    expect(stored()?.token).toBe('acc');
  });

  it('stays anonymous after reload if the browser cannot persist the session', () => {
    const original = Storage.prototype.setItem;
    spyOn(Storage.prototype, 'setItem').and.callFake(function (this: Storage, key, value) {
      if (this === localStorage && key === sessionKey) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      original.call(this, key, value);
    });
    const { user, error } = loginAs('ROLE_ADMIN');
    expect(error).toBeInstanceOf(DOMException);
    expect(user).toBeUndefined();
    expect(tokens.user()).toBeNull();
    expect(stored()).toBeNull();
    const reloaded = TestBed.runInInjectionContext(() => new TokenService());
    expect(reloaded.isAuthenticated()).toBeFalse();
    expect(reloaded.user()).toBeNull();
  });

  it('keeps a concurrent login intact when rolling back a failed write', () => {
    const original = Storage.prototype.setItem;
    spyOn(Storage.prototype, 'setItem').and.callFake(function (this: Storage, key, value) {
      if (this === localStorage && key === sessionKey) {
        original.call(this, sessionKey, JSON.stringify({
          sessionId: 'other', user: { ...admin, id: 2 }, token: 'winner', refreshToken: 'winner-secret',
        }));
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      original.call(this, key, value);
    });
    const { error } = loginAs('ROLE_ADMIN');
    expect(error).toBeInstanceOf(DOMException);
    expect(tokens.isAuthenticated()).toBeFalse();
    expect(stored()?.token).toBe('winner');
    expect(stored()?.refreshToken).toBe('winner-secret');
    expect(stored()?.sessionId).toBe('other');
  });

  it('restores the complete winning profile when another tab logs in just before publication fails', () => {
    const otherTab = TestBed.runInInjectionContext(() => new TokenService());
    const winner = { id: 2, firstname: 'W', lastname: 'B', email: 'w@x.io', role: { name: 'ROLE_ADMIN' } };
    const original = Storage.prototype.setItem;
    let won = false;
    spyOn(Storage.prototype, 'setItem').and.callFake(function (this: Storage, key, value) {
      if (this === localStorage && !won && key === sessionKey) {
        won = true;
        otherTab.startSession(winner, 'winner', 'winner-secret');
        throw new DOMException('Full', 'QuotaExceededError');
      }
      original.call(this, key, value);
    });
    expect(loginAs('ROLE_ADMIN').error).toBeInstanceOf(DOMException);
    sessionStorage.clear();
    const reloaded = TestBed.runInInjectionContext(() => new TokenService());
    expect(reloaded.user()).toEqual(winner);
    expect(reloaded.token()).toBe('winner');
    expect(reloaded.refreshToken()).toBe('winner-secret');
    expect(reloaded.sessionId()).toBe(otherTab.sessionId());
  });

  it('never publishes a late profile over another tab’s login', () => {
    auth.login('a@x.io', 'pw').subscribe({ next: () => fail('obsolete login'), error: () => undefined });
    backend.expectOne(`${api}/auth`).flush({ accessToken: 'late', refreshToken: 'late-refresh' });
    publish({ user: { ...admin, id: 2 }, token: 'winner', refreshToken: 'winner-secret', sessionId: 'winner-session' });
    backend.expectOne(`${api}/users/email?email=a%40x.io`).flush({
      id: 1, firstname: 'A', lastname: 'B', email: 'a@x.io', role: { name: 'ROLE_ADMIN' },
    });
    expect(stored()?.token).toBe('winner');
    expect(stored()?.refreshToken).toBe('winner-secret');
  });

  it('refuses a non-admin and leaves nothing stored', () => {
    const { error } = loginAs('ROLE_STUDENT');

    expect(error).toBeInstanceOf(NotAdminError);
    backend.expectNone(`${api}/auth/logout`);
    expect(tokens.token()).toBeNull();
    expect(tokens.user()).toBeNull();
    expect(stored()).toBeNull();
  });

  it('passes bad credentials through and stores nothing', () => {
    let status = 0;
    auth.login('a@x.io', 'bad').subscribe({ error: (e) => (status = e.status) });
    backend.expectOne(`${api}/auth`).flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(status).toBe(401);
    expect(tokens.isAuthenticated()).toBeFalse();
  });

  it('refreshToken posts the token and stores the rotated pair', () => {
    tokens.startSession(admin, 'access', 'old');
    auth.refreshToken('old').subscribe();
    const req = backend.expectOne(`${api}/auth/refresh`);
    expect(req.request.body).toEqual({ refreshToken: 'old' });
    req.flush({ accessToken: 'n', refreshToken: 'nr' });

    expect(tokens.token()).toBe('n');
    expect(tokens.refreshToken()).toBe('nr');
  });

  it('logout ends the session on the server and clears it locally', () => {
    tokens.startSession(admin, 'a', 'r');
    auth.logout();
    expect(tokens.isAuthenticated()).toBeFalse();
    const req = backend.expectOne(`${api}/auth/logout`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ refreshToken: 'r' });
    req.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('logout still clears locally when the server call fails', () => {
    tokens.startSession(admin, 'a', 'r');
    auth.logout();
    backend.expectOne(`${api}/auth/logout`).error(new ProgressEvent('offline'));
    expect(tokens.isAuthenticated()).toBeFalse();
  });

  it('logout without a refresh token calls nothing', () => {
    auth.logout();
    expect(tokens.isAuthenticated()).toBeFalse();
    backend.expectNone(`${api}/auth/logout`);
  });
});
