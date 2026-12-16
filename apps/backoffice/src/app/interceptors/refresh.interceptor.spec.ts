import { Router, provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from '@services/auth.service';
import { TokenService } from '@services/token.service';
import { API_URL } from '@services/api-config';
import { App } from '../app';
import { jwtInterceptor } from './jwt.interceptor';
import { refreshInterceptor } from './refresh.interceptor';

const api = 'http://api.test/api/v1';
const unauthorized = { status: 401, statusText: 'Unauthorized' };

describe('refreshInterceptor without Web Locks', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let tokens: TokenService;
  let auth: AuthService;
  const logoutUrl = `${api}/auth/logout`;
  const refreshUrl = `${api}/auth/refresh`;

  beforeEach(() => {
    spyOnProperty(navigator, 'locks').and.stub();
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(withInterceptors([jwtInterceptor, refreshInterceptor])),
        provideHttpClientTesting(),
        { provide: API_URL, useValue: api },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    tokens = TestBed.inject(TokenService);
    auth = TestBed.inject(AuthService);
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    tokens.setTokens('old-access', 'old-refresh');
  });

  afterEach(() => {
    backend.verify();
    localStorage.clear();
  });

  for (const status of [0, 503]) {
    it(`offers manual retry without refreshing or repeating a failed upload (${status})`, () => {
      const mediaUrl = `${api}/media`;
      http.post(mediaUrl, new FormData()).subscribe({ error: () => undefined });
      const upload = backend.expectOne(mediaUrl);
      if (status === 0) upload.error(new ProgressEvent('error'));
      else upload.flush(null, { status, statusText: 'Unavailable' });

      expect(tokens.interrupted()).toBeTrue();
      expect(tokens.refreshToken()).toBe('old-refresh');
      backend.expectNone(refreshUrl);
      backend.expectNone(mediaUrl);
    });
  }

  it('leaves public request failures and rejected files to their own forms', () => {
    for (const [url, status] of [[`${api}/contact`, 503], [`${api}/media`, 400]] as const) {
      http.post(url, new FormData()).subscribe({ error: () => undefined });
      backend.expectOne(url).flush(null, { status, statusText: 'Failed' });
    }
    expect(tokens.interrupted()).toBeFalse();
  });

  it('blocks an outgoing draft after another login, even before the storage event', () => {
    localStorage.setItem('auth_session_id', 'new-session');
    localStorage.setItem('auth_token', 'other-access');
    http.post('/api/draft', {}).subscribe({ next: fail, error: fail });
    backend.expectNone('/api/draft');
    expect(tokens.token()).toBeNull();
    expect(localStorage.getItem('auth_token')).toBe('other-access');
  });

  it('does not deliver a profile update after another login, even before the storage event', () => {
    const received = jasmine.createSpy('profile');
    http.put('/api/profile', {}).subscribe(received);
    localStorage.setItem('auth_session_id', 'new-session');
    localStorage.setItem('auth_token', 'other-access');
    backend.expectOne('/api/profile').flush({ id: 1 });
    expect(received).not.toHaveBeenCalled();
    expect(localStorage.getItem('auth_token')).toBe('other-access');
  });

  it('attaches the bearer token', () => {
    http.get('/api/data').subscribe();
    expect(backend.expectOne('/api/data').request.headers.get('Authorization')).toBe(
      'Bearer old-access',
    );
  });

  it('refreshes on a 401 and retries with the new token', () => {
    let result: unknown;
    http.get('/api/data').subscribe((r) => (result = r));

    backend.expectOne('/api/data').flush(null, unauthorized);
    const refresh = backend.expectOne(refreshUrl);
    expect(refresh.request.body).toEqual({ refreshToken: 'old-refresh' });
    refresh.flush({ accessToken: 'new-access', refreshToken: 'new-refresh' });

    const retry = backend.expectOne('/api/data');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer new-access');
    retry.flush({ ok: true });
    expect(result).toEqual({ ok: true });
  });

  it('retries immediately with a rotation not yet announced by a storage event', () => {
    http.get('/api/data').subscribe();
    localStorage.setItem('auth_token', 'from-other-tab');
    localStorage.setItem('auth_refresh_token', 'rotated');

    backend.expectOne('/api/data').flush(null, unauthorized);
    backend.expectNone(refreshUrl);
    backend.expectNone(logoutUrl);
    const retry = backend.expectOne('/api/data');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer from-other-tab');
    retry.flush({});
  });

  it('uses a concurrent rotation if our refresh is refused', () => {
    http.get('/api/data').subscribe({ error: fail });
    backend.expectOne('/api/data').flush(null, unauthorized);
    localStorage.setItem('auth_token', 'winner');
    localStorage.setItem('auth_refresh_token', 'winner-refresh');
    backend.expectOne(refreshUrl).flush(null, unauthorized);

    backend.expectNone(logoutUrl);
    const retry = backend.expectOne('/api/data');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer winner');
    retry.flush({});
  });

  it('adopts a concurrent rotation without replaying a write after a refresh outage', () => {
    http.post('/api/draft', {}).subscribe({ error: () => undefined });
    backend.expectOne('/api/draft').flush(null, { status: 401, statusText: 'Unauthorized' });
    localStorage.setItem('auth_token', 'winner');
    localStorage.setItem('auth_refresh_token', 'winner-refresh');
    backend.expectOne(refreshUrl).flush(null, { status: 503, statusText: 'Unavailable' });

    expect(tokens.refreshToken()).toBe('winner-refresh');
    expect(tokens.interrupted()).toBeTrue();
    backend.expectNone('/api/draft');
  });

  it('offers a manual retry after a refresh outage, without resending an interrupted write', () => {
    const app = TestBed.createComponent(App);
    http.patch('/api/settings', { draft: 'do not resend' }).subscribe({ error: () => undefined });
    backend.expectOne('/api/settings').flush(null, unauthorized);
    backend.expectOne(refreshUrl).flush(null, { status: 503, statusText: 'Unavailable' });
    app.detectChanges();

    expect(app.nativeElement.textContent).toContain('Réessayer');
    expect(tokens.refreshToken()).toBe('old-refresh');
    backend.expectNone(logoutUrl);
    backend.expectNone('/api/settings');
  });

  it('discards a late successful refresh after another tab signs out', () => {
    http.post('/api/data', {}).subscribe({ next: fail, error: () => undefined });
    backend.expectOne('/api/data').flush(null, unauthorized);
    localStorage.clear();
    backend.expectOne(refreshUrl).flush({ accessToken: 'late', refreshToken: 'late-refresh' });

    expect(localStorage.length).toBe(0);
    expect(tokens.token()).toBeNull();
    backend.expectNone('/api/data');
  });

  it('signs out with the latest secret and warns if offline, keeping no token', () => {
    const app = TestBed.createComponent(App);
    localStorage.setItem('auth_refresh_token', 'recent');
    auth.logout();
    expect(localStorage.length).toBe(0);
    const logout = backend.expectOne(logoutUrl);
    expect(logout.request.body).toEqual({ refreshToken: 'recent' });
    expect(logout.request.headers.has('Authorization')).toBeFalse();
    logout.error(new ProgressEvent('offline'));
    app.detectChanges();
    expect(app.nativeElement.textContent).toContain('serveur');
    expect(app.nativeElement.textContent).toContain('déconnexion');
    expect(tokens.refreshToken()).toBeNull();
  });

  it('isolates an account change and never retries a pending write with the new identity', () => {
    const admin = { id: 1, firstname: 'A', lastname: 'B', email: 'a@x.io', role: { name: 'ROLE_ADMIN' } };
    tokens.setUser(admin);
    const app = TestBed.createComponent(App);
    http.post('/api/data', {}).subscribe({ next: fail, error: () => undefined });
    localStorage.setItem('auth_user', JSON.stringify({ ...admin, id: 2 }));
    localStorage.setItem('auth_token', 'second-admin');
    localStorage.setItem('auth_refresh_token', 'second-secret');
    backend.expectOne('/api/data').flush(null, unauthorized);
    app.detectChanges();

    expect(app.nativeElement.textContent).toContain('Le compte a changé. Continuer avec le nouveau compte ?');
    expect(app.nativeElement.querySelector('router-outlet')).toBeNull();
    expect(tokens.user()).toBeNull();
    backend.expectNone('/api/data');
    auth.logout();
    backend.expectNone(logoutUrl);
    expect(localStorage.getItem('auth_token')).toBe('second-admin');
  });

  it('blocks a pending mutation on reauthentication, even with the same admin id', () => {
    const admin = { id: 1, firstname: 'A', lastname: 'B', email: 'a@x.io', role: { name: 'ROLE_ADMIN' } };
    tokens.setUser(admin);
    http.post('/api/data', {}).subscribe({ next: fail, error: () => undefined });
    backend.expectOne('/api/data').flush(null, unauthorized);
    localStorage.setItem('auth_session_id', 'new-session');
    localStorage.setItem('auth_token', 'new-login');
    localStorage.setItem('auth_refresh_token', 'new-secret');
    backend.expectOne(refreshUrl).flush(null, unauthorized);
    backend.expectNone('/api/data');
    expect(localStorage.getItem('auth_refresh_token')).toBe('new-secret');
    backend.expectNone(logoutUrl);
  });

  it('a retry rejected after a newer rotation cannot clear the winning session', () => {
    http.get('/api/data').subscribe({ error: () => undefined });
    backend.expectOne('/api/data').flush(null, unauthorized);
    backend.expectOne(refreshUrl).flush({ accessToken: 'new', refreshToken: 'new-secret' });
    localStorage.setItem('auth_token', 'winner');
    localStorage.setItem('auth_refresh_token', 'winner-secret');
    backend.expectOne('/api/data').flush(null, unauthorized);
    expect(tokens.refreshToken()).toBe('winner-secret');
    expect(localStorage.getItem('auth_token')).toBe('winner');
    backend.expectNone(logoutUrl);
  });

  it('discards delayed callbacks and blocks further actions in the isolated tab', () => {
    const admin = { id: 1, firstname: 'A', lastname: 'B', email: 'a@x.io', role: { name: 'ROLE_ADMIN' } };
    tokens.setUser(admin);
    http.get('/api/load').subscribe({ next: () => fail('stale data') });
    localStorage.setItem('auth_user', JSON.stringify({ ...admin, id: 2 }));
    window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage, key: 'auth_user' }));
    backend.expectOne('/api/load').flush({});
    http.post('/api/save', {}).subscribe({ error: () => undefined });
    backend.expectNone('/api/save');
    expect(tokens.user()).toBeNull();
  });

  it('shares one refresh across a burst of 401s', () => {
    const results: unknown[] = [];
    http.get('/api/a').subscribe((r) => results.push(r));
    http.get('/api/b').subscribe((r) => results.push(r));

    backend.expectOne('/api/a').flush(null, unauthorized);
    backend.expectOne('/api/b').flush(null, unauthorized);
    backend.expectOne(refreshUrl).flush({ accessToken: 'n', refreshToken: 'r' });
    backend.expectOne('/api/a').flush('a');
    backend.expectOne('/api/b').flush('b');

    expect(results).toEqual(['a', 'b']);
  });

  it('retries only once when the retry is still 401', () => {
    let error: unknown;
    http.get('/api/data').subscribe({ error: (e) => (error = e) });

    backend.expectOne('/api/data').flush(null, unauthorized);
    backend.expectOne(refreshUrl).flush({ accessToken: 'n', refreshToken: 'r' });
    backend.expectOne('/api/data').flush(null, unauthorized);

    backend.expectNone(refreshUrl);
    expect(tokens.token()).toBeNull();
    expect(tokens.refreshToken()).toBeNull();
    expect(TestBed.inject(Router).navigate).toHaveBeenCalled();
    expect(error).toBeTruthy();
  });

  it('expires locally on definitive refusal without revoking anything on the server', () => {
    let error: unknown;
    http.get('/api/data').subscribe({ error: (e) => (error = e) });

    backend.expectOne('/api/data').flush(null, unauthorized);
    backend.expectOne(refreshUrl).flush(null, unauthorized);

    backend.expectNone(logoutUrl);
    expect(tokens.token()).toBeNull();
    expect(error).toBeTruthy();
  });

  it('leaves an anonymous request alone', () => {
    tokens.clear();
    let error: unknown;
    http.get('/api/data').subscribe({ error: (e) => (error = e) });

    backend.expectOne('/api/data').flush(null, unauthorized);

    backend.expectNone(refreshUrl);
    backend.expectNone(logoutUrl);
    expect(error).toBeTruthy();
  });

  it('never refreshes for the auth endpoints themselves', () => {
    const errors: unknown[] = [];
    http.post(`${api}/auth`, {}).subscribe({ error: (e) => errors.push(e) });
    http.post(refreshUrl, {}).subscribe({ error: (e) => errors.push(e) });

    backend.expectOne(`${api}/auth`).flush(null, unauthorized);
    backend.expectOne(refreshUrl).flush(null, unauthorized);

    backend.expectNone(refreshUrl);
    expect(errors.length).toBe(2);
  });

  it('returns an expired admin session to login with the interrupted page', () => {
    spyOnProperty(TestBed.inject(Router), 'url').and.returnValue('/schools?page=2');
    http.get('/api/data').subscribe({ error: () => undefined });
    backend.expectOne('/api/data').flush(null, unauthorized);
    backend.expectOne(refreshUrl).flush(null, unauthorized);
    expect(tokens.token()).toBeNull();
    expect(tokens.refreshToken()).toBeNull();
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledOnceWith(['/login'], {
      queryParams: { reason: 'expired', returnUrl: '/schools?page=2' },
    });
  });

  it('passes non-401 errors through', () => {
    let status = 0;
    http.get('/api/data').subscribe({ error: (e) => (status = e.status) });
    backend.expectOne('/api/data').flush(null, { status: 500, statusText: 'Server Error' });
    expect(status).toBe(500);
  });
});


describe('refreshInterceptor during server rendering', () => {
  it('passes a 401 through without browser logout, refresh or redirect', () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: PLATFORM_ID, useValue: 'server' },
        provideHttpClient(withInterceptors([refreshInterceptor])),
        provideHttpClientTesting(),
        { provide: API_URL, useValue: api },
      ],
    });
    const auth = TestBed.inject(AuthService);
    const locks = spyOnProperty(navigator, 'locks').and.throwError('server has no navigator');
    auth.refreshToken('unused').subscribe({ next: fail, error: fail });
    expect(locks).not.toHaveBeenCalled();
    const logout = spyOn(auth, 'logout').and.callThrough();
    const backend = TestBed.inject(HttpTestingController);
    let status = 0;
    TestBed.inject(HttpClient).get('/api/data').subscribe({ error: (error) => status = error.status });
    backend.expectOne('/api/data').flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(status).toBe(401);
    expect(logout).not.toHaveBeenCalled();
    backend.verify();
  });
});
