import { MessageService } from '@services/message.service';
import { TagsPage } from '../features/tags/tags-page';
import { MailTestService } from '@services/mail-test.service';
import { admin, publish, sessionKey, stored, legacySession } from '@services/session.fixture';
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
    sessionStorage.clear();
    legacySession();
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
  });

  afterEach(() => {
    backend.verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  for (const status of [0, 503]) {
    it(`keeps an interrupted settings write pending until a successful manual retry (${status})`, () => {
      const app = TestBed.createComponent(App);
      const settings = `${api}/site-settings`;
      const changes = { aboutFr: 'Nouveau texte' };
      http.patch(settings, changes).subscribe({ error: () => undefined });
      const failed = backend.expectOne(settings);
      if (status === 0) failed.error(new ProgressEvent('offline'));
      else failed.flush(null, { status, statusText: 'Unavailable' });

      backend.expectNone(settings);
      backend.expectNone(refreshUrl);
      expect(tokens.refreshToken()).toBe('old-refresh');
      http.get(settings).subscribe();
      backend.expectOne(settings).flush({});
      app.detectChanges();
      expect(app.nativeElement.textContent).toContain('Réessayer');

      http.patch(settings, changes).subscribe();
      backend.expectOne(settings).flush(changes);
      app.detectChanges();
      expect(app.nativeElement.textContent).not.toContain('Réessayer');
    });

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

  function openTags() {
    const page = TestBed.createComponent(TagsPage);
    const tags = `${api}/tags`;
    const submit = (value: string) => {
      const input: HTMLInputElement = page.nativeElement.querySelector('#tag-name');
      input.value = value;
      input.dispatchEvent(new Event('input'));
      page.nativeElement.querySelector('[data-create]').dispatchEvent(new Event('submit'));
      return backend.expectOne(tags);
    };
    page.detectChanges();
    backend.expectOne(tags).flush([]);
    return { page, tags, submit };
  }

  it('keeps a failed tag visible when an earlier creation finishes after changing tabs', () => {
    const app = TestBed.createComponent(App);
    const { page, tags, submit } = openTags();
    const alpha = submit('Alpha');
    page.nativeElement.querySelector('[data-tab=accreditations]').click();
    page.detectChanges();
    backend.expectOne(req => req.url === `${api}/accreditations`).flush({ content: [], totalPages: 0 });
    page.nativeElement.querySelector('[data-tab=tags]').click();
    page.detectChanges();
    backend.expectOne(tags).flush([]);
    submit('Beta').flush(null, { status: 503, statusText: 'Unavailable' });
    alpha.flush({ id: 1, name: 'Alpha' }, { status: 201, statusText: 'Created' });
    backend.expectOne(tags).flush([{ id: 1, name: 'Alpha' }]);
    app.detectChanges();
    expect(app.nativeElement.textContent).toContain('Connexion interrompue');
    submit('Beta').flush({ id: 2, name: 'Beta' });
    backend.expectOne(tags).flush([]);
    app.detectChanges();
    expect(app.nativeElement.textContent).not.toContain('Connexion interrompue');
  });

  it('does not treat another tag from the same form as a retry', () => {
    const { tags, submit } = openTags();
    submit('Beta').flush(null, { status: 503, statusText: 'Unavailable' });
    submit('Gamma').flush({ id: 3, name: 'Gamma' });
    backend.expectOne(tags).flush([]);
    expect(tokens.interrupted()).toBeTrue();
  });

  it('recovers only the failed settings field and only on its latest successful retry', () => {
    const settings = `${api}/site-settings`;
    const patch = (body: object) => {
      http.patch(settings, body).subscribe({ error: () => undefined });
      return backend.expectOne(settings);
    };
    const unavailable = { status: 503, statusText: 'Unavailable' };
    patch({ aboutFr: 'Texte' }).flush(null, unavailable);
    patch({ aboutEn: 'Text' }).flush(null, unavailable);
    patch({ aboutEn: 'Text' }).flush({});
    expect(tokens.interrupted()).toBeTrue();
    const earlier = patch({ aboutFr: 'Texte' });
    const later = patch({ aboutFr: 'Texte' });
    earlier.flush({});
    expect(tokens.interrupted()).toBeTrue();
    later.flush({});
    expect(tokens.interrupted()).toBeFalse();
  });

  it('recovers on the latest retry even when an older retry fails while it is pending', () => {
    const url = `${api}/schools/9`;
    const save = () => {
      http.put(url, {}).subscribe({ error: () => undefined });
      return backend.expectOne(url);
    };
    const unavailable = { status: 503, statusText: 'Unavailable' };
    save().flush(null, unavailable);
    const earlier = save();
    const latest = save();
    earlier.flush(null, unavailable);
    expect(tokens.interrupted()).toBeTrue();
    latest.flush({});
    expect(tokens.interrupted()).toBeFalse();
  });

  it('shows SMTP diagnostics without a connection warning, but warns on a gateway outage', () => {
    const app = TestBed.createComponent(App);
    const mail = TestBed.inject(MailTestService);
    const url = `${api}/admin/mail/test`;
    for (const [status, outcome] of [[503, 'DISABLED'], [502, 'TLS_FAILED']] as const) {
      mail.send().subscribe(result => expect(result.status).toBe(outcome));
      backend.expectOne(url).flush({ status: outcome }, { status, statusText: 'Diagnostic' });
      app.detectChanges();
      expect(app.nativeElement.textContent).not.toContain('Connexion interrompue');
    }
    mail.send().subscribe();
    backend.expectOne(url).flush(null, { status: 503, statusText: 'Unavailable' });
    app.detectChanges();
    expect(app.nativeElement.textContent).toContain('Connexion interrompue');
  });

  it('recognizes disabled notification delivery only on message resend with the documented 503', () => {
    const messages = TestBed.inject(MessageService);
    const url = `${api}/admin/messages/12/resend`;
    const disabled = { message: 'Email delivery is not available' };
    const unavailable = { status: 503, statusText: 'Unavailable' };

    messages.resend(12).subscribe({ error: () => undefined });
    backend.expectOne(url).flush(disabled, unavailable);
    expect(tokens.interrupted()).toBeFalse();

    messages.resend(12).subscribe({ error: () => undefined });
    backend.expectOne(url).flush({ message: 'Service unavailable' }, unavailable);
    expect(tokens.interrupted()).toBeTrue();

    messages.resend(12).subscribe({ error: () => undefined });
    backend.expectOne(url).flush(disabled, unavailable);
    expect(tokens.interrupted()).toBeFalse();

    http.post(`${api}/tags`, { name: 'Tag' }).subscribe({ error: () => undefined });
    backend.expectOne(`${api}/tags`).flush(disabled, unavailable);
    expect(tokens.interrupted()).toBeTrue();
  });

  it('leaves public request failures and rejected files to their own forms', () => {
    for (const [url, status] of [[`${api}/contact`, 503], [`${api}/media`, 400]] as const) {
      http.post(url, new FormData()).subscribe({ error: () => undefined });
      backend.expectOne(url).flush(null, { status, statusText: 'Failed' });
    }
    expect(tokens.interrupted()).toBeFalse();
  });

  it('blocks an outgoing draft after another login, even before the storage event', () => {
    publish({ sessionId: 'new-session', token: 'other-access' });
    http.post('/api/draft', {}).subscribe({ next: fail, error: fail });
    backend.expectNone('/api/draft');
    expect(tokens.token()).toBeNull();
    expect(stored()?.token).toBe('other-access');
  });

  it('does not deliver a profile update after another login, even before the storage event', () => {
    const received = jasmine.createSpy('profile');
    http.put('/api/profile', {}).subscribe(received);
    publish({ sessionId: 'new-session', token: 'other-access' });
    backend.expectOne('/api/profile').flush({ id: 1 });
    expect(received).not.toHaveBeenCalled();
    expect(stored()?.token).toBe('other-access');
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
    publish({ token: 'from-other-tab', refreshToken: 'rotated' });

    backend.expectOne('/api/data').flush(null, unauthorized);
    backend.expectNone(refreshUrl);
    backend.expectNone(logoutUrl);
    const retry = backend.expectOne('/api/data');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer from-other-tab');
    retry.flush({});
  });

  for (const concurrent of ['none', 'login', 'rotation']) {
    it(`never replays a spent secret after a rotation fails to persist (concurrent ${concurrent})`, () => {
      const winner = {
        token: 'winner',
        refreshToken: 'winner-refresh',
        user: concurrent === 'login' ? { ...admin, id: 2 } : admin,
        sessionId: concurrent === 'login' ? 'other' : null,
      };
      const write = Storage.prototype.setItem;
      spyOn(Storage.prototype, 'setItem').and.callFake(function (this: Storage, key, value) {
        if (this === localStorage && key === sessionKey) {
          if (concurrent !== 'none') write.call(this, key, JSON.stringify(winner));
          throw new DOMException('Full', 'QuotaExceededError');
        }
        write.call(this, key, value);
      });

      http.post('/api/draft', {}).subscribe({ next: fail, error: () => undefined });
      http.get('/api/pending').subscribe({ error: () => undefined });
      const delayed = backend.expectOne('/api/pending');
      backend.expectOne('/api/draft').flush(null, unauthorized);
      const refresh = backend.expectOne(refreshUrl);
      expect(refresh.request.body).toEqual({ refreshToken: 'old-refresh' });
      refresh.flush({ accessToken: 'rotated', refreshToken: 'new-secret' });
      delayed.flush(null, unauthorized);

      backend.expectNone(refreshUrl);
      backend.expectNone('/api/draft');
      backend.expectNone(logoutUrl);
      expect(stored()).toEqual(concurrent === 'none' ? null : winner);
      if (concurrent === 'rotation') {
        const retry = backend.expectOne('/api/pending');
        expect(retry.request.headers.get('Authorization')).toBe('Bearer winner');
        retry.flush({});
      } else {
        expect(tokens.refreshToken()).toBeNull();
        expect(tokens.transition()).toBe(concurrent === 'login' ? 'switch' : 'signed-out');
      }
    });
  }

  it('uses a concurrent rotation if our refresh is refused', () => {
    http.get('/api/data').subscribe({ error: fail });
    backend.expectOne('/api/data').flush(null, unauthorized);
    publish({ token: 'winner', refreshToken: 'winner-refresh' });
    backend.expectOne(refreshUrl).flush(null, unauthorized);

    backend.expectNone(logoutUrl);
    const retry = backend.expectOne('/api/data');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer winner');
    retry.flush({});
  });

  it('adopts a concurrent rotation without replaying a write after a refresh outage', () => {
    http.post('/api/draft', {}).subscribe({ error: () => undefined });
    backend.expectOne('/api/draft').flush(null, { status: 401, statusText: 'Unauthorized' });
    publish({ token: 'winner', refreshToken: 'winner-refresh' });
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

    expect(stored()).toBeNull();
    expect(tokens.token()).toBeNull();
    backend.expectNone('/api/data');
  });

  it('signs out with the latest secret and warns if offline, keeping no token', () => {
    const app = TestBed.createComponent(App);
    publish({ refreshToken: 'recent' });
    auth.logout();
    expect(stored()).toBeNull();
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
    const app = TestBed.createComponent(App);
    http.post('/api/data', {}).subscribe({ next: fail, error: () => undefined });
    publish({ user: { ...admin, id: 2 }, token: 'second-admin', refreshToken: 'second-secret' });
    backend.expectOne('/api/data').flush(null, unauthorized);
    app.detectChanges();

    expect(app.nativeElement.textContent).toContain('Le compte a changé. Continuer avec le nouveau compte ?');
    expect(app.nativeElement.querySelector('router-outlet')).toBeNull();
    expect(tokens.user()).toBeNull();
    backend.expectNone('/api/data');
    auth.logout();
    backend.expectNone(logoutUrl);
    expect(stored()?.token).toBe('second-admin');
  });

  it('blocks a pending mutation on reauthentication, even with the same admin id', () => {
    http.post('/api/data', {}).subscribe({ next: fail, error: () => undefined });
    backend.expectOne('/api/data').flush(null, unauthorized);
    publish({ sessionId: 'new-session', token: 'new-login', refreshToken: 'new-secret' });
    backend.expectOne(refreshUrl).flush(null, unauthorized);
    backend.expectNone('/api/data');
    expect(stored()?.refreshToken).toBe('new-secret');
    backend.expectNone(logoutUrl);
  });

  it('a retry rejected after a newer rotation cannot clear the winning session', () => {
    http.get('/api/data').subscribe({ error: () => undefined });
    backend.expectOne('/api/data').flush(null, unauthorized);
    backend.expectOne(refreshUrl).flush({ accessToken: 'new', refreshToken: 'new-secret' });
    publish({ token: 'winner', refreshToken: 'winner-secret' });
    backend.expectOne('/api/data').flush(null, unauthorized);
    expect(tokens.refreshToken()).toBe('winner-secret');
    expect(stored()?.token).toBe('winner');
    backend.expectNone(logoutUrl);
  });

  it('discards delayed callbacks and blocks further actions in the isolated tab', () => {
    http.get('/api/load').subscribe({ next: () => fail('stale data') });
    publish({ user: { ...admin, id: 2 } });
    window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage, key: sessionKey }));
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

  it('does not reopen a legacy session when a delayed login profile arrives after logout', async () => {
    expect(tokens.sessionId()).toBeNull();
    expect(tokens.isAuthenticated()).toBeTrue();
    const app = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    spyOnProperty(router, 'url').and.returnValue('/login');
    spyOn(router, 'navigateByUrl').and.resolveTo(true);
    auth.login('a@x.io', 'pw').subscribe({ next: () => fail('obsolete login') });
    backend.expectOne(`${api}/auth`).flush({ accessToken: 'late', refreshToken: 'late-refresh' });
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage }));
    await app.whenStable();
    expect(tokens.transition()).toBeNull();
    backend.expectOne(`${api}/users/email?email=a%40x.io`).flush({
      id: 1, firstname: 'A', lastname: 'B', email: 'a@x.io', role: { name: 'ROLE_ADMIN' },
    });
    expect(tokens.isAuthenticated()).toBeFalse();
    expect(stored()).toBeNull();
  });

  it('discards a legacy response after reaching login, while allowing anonymous requests', async () => {
    const app = TestBed.createComponent(App);
    const url = spyOnProperty(TestBed.inject(Router), 'url').and.returnValue('/schools');
    const received = jasmine.createSpy('received');
    http.get('/api/private').subscribe(received);
    http.get('/api/data').subscribe({ error: () => undefined });
    backend.expectOne('/api/data').flush(null, unauthorized);
    backend.expectOne(refreshUrl).flush(null, unauthorized);
    url.and.returnValue('/login?reason=expired');
    await app.whenStable();

    expect(app.nativeElement.querySelector('router-outlet')).toBeTruthy();
    backend.expectOne('/api/private').flush('private');
    http.get('/api/public').subscribe(received);
    backend.expectOne('/api/public').flush('public');
    expect(received).toHaveBeenCalledOnceWith('public');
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

  it('hides private content and retains the login target if expiration navigation fails', async () => {
    const app = TestBed.createComponent(App);
    app.detectChanges();
    const router = TestBed.inject(Router);
    spyOnProperty(router, 'url').and.returnValue('/schools?page=2');
    (router.navigate as jasmine.Spy).and.resolveTo(false);
    http.get('/api/data').subscribe({ error: () => undefined });
    backend.expectOne('/api/data').flush(null, unauthorized);
    backend.expectOne(refreshUrl).flush(null, unauthorized);
    await app.whenStable();
    expect(app.nativeElement.querySelector('router-outlet')).toBeNull();
    expect(app.nativeElement.querySelector('a')?.getAttribute('href'))
      .toBe('/login?reason=expired&returnUrl=%2Fschools%3Fpage%3D2');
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
