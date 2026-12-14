import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';

describe('AuthService', () => {
  let service: AuthService;
  let backend: HttpTestingController;
  const base = `${environment.apiUrl}/auth`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AuthService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    localStorage.clear();
    backend.verify();
  });

  it('signs in with an email containing reserved URL characters', () => {
    const tokens = TestBed.inject(TokenService);
    const email = 'awa+%#?@example.com';
    const profile = { id: 7, email: 'AWA+%#?@example.com' };
    let signedIn: unknown;
    service.login(email, 'password').subscribe(user => signedIn = user);
    const login = backend.expectOne(base);
    expect(login.request.body.username).toBe(email);
    login.flush({ accessToken: 'access', refreshToken: 'refresh' });
    backend.expectOne(`${environment.apiUrl}/users/email?email=awa%2B%25%23%3F%40example.com`).flush(profile);
    expect(signedIn).toEqual(profile);
    expect(tokens.user()?.email).toBe(profile.email);
    expect(tokens.isAuthenticated()).toBeTrue();
  });

  it('does not replace a newer session with a late login profile', () => {
    const tokens = TestBed.inject(TokenService);
    const success = jasmine.createSpy('success');
    service.login('awa@example.com', 'password').subscribe({ next: success, error: () => {} });
    backend.expectOne(base).flush({ accessToken: 'a', refreshToken: 'r' });
    const profile = backend.expectOne(`${environment.apiUrl}/users/email?email=awa%40example.com`);
    localStorage.setItem('auth_token', 'new');
    localStorage.setItem('refresh_token', 'new-refresh');
    localStorage.setItem('auth_user', JSON.stringify({ id: 9, email: 'other@example.com' }));
    profile.flush({ id: 7, email: 'awa@example.com' });
    expect(success).not.toHaveBeenCalled();
    expect(tokens.token()).toBe('new');
    expect(tokens.refreshToken()).toBe('new-refresh');
    expect(tokens.user()?.id).toBe(9);
  });

  it('clears the previous identity on profile failure without clearing a later login', () => {
    const tokens = TestBed.inject(TokenService);
    for (const newerLogin of [false, true]) {
      tokens.setTokens('original', 'original-refresh');
      const error = jasmine.createSpy('error');
      service.login('awa@example.com', 'password').subscribe({ error });
      backend.expectOne(base).flush({ accessToken: 'a', refreshToken: 'r' });
      const profile = backend.expectOne(`${environment.apiUrl}/users/email?email=awa%40example.com`);
      if (newerLogin) tokens.setTokens('new', 'new-refresh');
      profile.flush(null, { status: 401, statusText: 'Unauthorized' });
      expect(error).toHaveBeenCalled();
      expect(tokens.token()).toBe(newerLogin ? 'new' : null);
      expect(tokens.refreshToken()).toBe(newerLogin ? 'new-refresh' : null);
    }
  });

  it('rejects a profile for another email instead of caching it with the login tokens', () => {
    const tokens = TestBed.inject(TokenService);
    const error = jasmine.createSpy('error');
    service.login('awa@example.com', 'password').subscribe({ error });
    backend.expectOne(base).flush({ accessToken: 'a', refreshToken: 'r' });
    backend.expectOne(`${environment.apiUrl}/users/email?email=awa%40example.com`)
      .flush({ id: 9, email: 'other@example.com' });
    expect(error).toHaveBeenCalled();
    expect(tokens.user()).toBeNull();
    expect(tokens.isAuthenticated()).toBeFalse();
  });

  it('requests a reset with the email and the language', () => {
    service.requestPasswordReset('awa@example.com', 'fr').subscribe();

    const req = backend.expectOne(`${base}/password-reset/request`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ email: 'awa@example.com', lang: 'fr' });
    req.flush({ status: 'accepted' }, { status: 202, statusText: 'Accepted' });
  });

  it('confirms a reset with the token and both passwords', () => {
    service.confirmPasswordReset('tok', 'Secret123', 'Secret123').subscribe();

    const req = backend.expectOne(`${base}/password-reset/confirm`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ token: 'tok', password: 'Secret123', confirmedPassword: 'Secret123' });
    req.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('reads the capabilities once and shares the answer', () => {
    const answers: unknown[] = [];
    service.getCapabilities().subscribe((c) => answers.push(c));
    service.getCapabilities().subscribe((c) => answers.push(c));

    backend.expectOne(`${base}/capabilities`).flush({ emailEnabled: true });
    service.getCapabilities().subscribe((c) => answers.push(c));

    expect(answers).toEqual([{ emailEnabled: true }, { emailEnabled: true }, { emailEnabled: true }]);
  });

  it('falls back to email disabled when the capabilities call fails', () => {
    let result: unknown;
    service.getCapabilities().subscribe((c) => (result = c));

    backend.expectOne(`${base}/capabilities`).flush(null, { status: 500, statusText: 'Server Error' });

    expect(result).toEqual({ emailEnabled: false });
  });

  it('confirms an email with the token alone', () => {
    service.confirmEmailVerification('tok').subscribe();

    const req = backend.expectOne(`${base}/email-verification/confirm`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ token: 'tok' });
    req.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('confirms an email change with the token alone', () => {
    service.confirmEmailChange('tok').subscribe();

    const req = backend.expectOne(`${base}/email-change/confirm`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ token: 'tok' });
    req.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('asks for a new confirmation email with no body of its own', () => {
    service.resendEmailVerification('fr').subscribe();

    const req = backend.expectOne(`${base}/email-verification/resend?lang=fr`);
    expect(req.request.method).toBe('POST');
    expect(req.request.params.get('lang')).toBe('fr');
    expect(req.request.body).toEqual({});
    req.flush({ status: 'accepted' }, { status: 202, statusText: 'Accepted' });
  });

  it('does not put a refreshed user back after the session ended meanwhile', () => {
    const tokens = TestBed.inject(TokenService);
    tokens.token.set('access');
    tokens.user.set({ id: 7, emailVerified: false } as never);
    const setUser = spyOn(tokens, 'setUser');

    service.refreshCurrentUser().subscribe();
    tokens.user.set(null);
    backend.expectOne(`${environment.apiUrl}/users/id/7`).flush({ id: 7, emailVerified: true });

    expect(setUser).not.toHaveBeenCalled();
  });

  it('refreshes the cached user from the server', () => {
    const tokens = TestBed.inject(TokenService);
    tokens.token.set('access');
    tokens.user.set({ id: 7, email: 'awa@example.com', emailVerified: false } as never);
    const setUser = spyOn(tokens, 'setUser');
    let result: unknown;

    service.refreshCurrentUser().subscribe((u) => (result = u));

    const req = backend.expectOne(`${environment.apiUrl}/users/id/7`);
    expect(req.request.method).toBe('GET');
    const fresh = { id: 7, email: 'awa@example.com', emailVerified: true };
    req.flush(fresh);
    expect(setUser).toHaveBeenCalledWith(fresh as never);
    expect(result).toEqual(fresh);
  });

  it('logout ends the session on the server and clears it locally', () => {
    const tokens = TestBed.inject(TokenService);
    tokens.setTokens('a', 'r');
    service.logout();
    expect(tokens.isAuthenticated()).toBeFalse();
    const req = backend.expectOne(`${base}/logout`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ refreshToken: 'r' });
    req.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('logout still clears locally when the server call fails', () => {
    const tokens = TestBed.inject(TokenService);
    tokens.setTokens('a', 'r');
    service.logout();
    backend.expectOne(`${base}/logout`).error(new ProgressEvent('offline'));
    expect(tokens.isAuthenticated()).toBeFalse();
  });

  it('logout without a refresh token calls nothing', () => {
    TestBed.inject(TokenService).clear();
    service.logout();
    backend.expectNone(`${base}/logout`);
  });
});
