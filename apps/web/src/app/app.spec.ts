import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideTransloco } from '@jsverse/transloco';
import { translocoOptions } from '@i18n/transloco.config';
import { TokenService } from '@services/token.service';
import { RatingService } from '@services/rating.service';
import { AuthService } from '@services/auth.service';
import { LocaleService } from '@services/locale.service';
import { User } from '@models/entities';
import { firstValueFrom } from 'rxjs';
import { refreshInterceptor } from './interceptors/refresh.interceptor';
import { jwtInterceptor } from './interceptors/jwt.interceptor';
import { Router, provideRouter } from '@angular/router';
import { App } from './app';

describe('App', () => {
  async function configureApp() {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([{ path: 'fr/login', children: [] }]),
        provideTransloco(translocoOptions),
        provideHttpClient(withInterceptors([jwtInterceptor, refreshInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  }

  beforeEach(async () => {
    // Other suites may leave a migration marker or a tab account behind.
    localStorage.clear();
    sessionStorage.clear();
    await configureApp();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('hides the outlet and keeps a way back when the login chunk fails after expiry', async () => {
    spyOnProperty(navigator, 'locks').and.stub();
    await firstValueFrom(TestBed.inject(LocaleService).use('fr'));
    const router = TestBed.inject(Router);
    spyOnProperty(router, 'url').and.returnValue('/fr/profile');
    spyOn(router, 'navigate').and.resolveTo(false);
    const fixture = TestBed.createComponent(App);
    const backend = TestBed.inject(HttpTestingController);
    TestBed.inject(TokenService).startSession({ id: 1 } as User, 'access', 'refresh');
    fixture.detectChanges();
    TestBed.inject(HttpClient).get('/api/data').subscribe({ error: () => undefined });
    backend.expectOne('/api/data').flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne('/api/v1/auth/refresh').flush(null, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('router-outlet')).toBeNull();
    await fixture.whenStable();
    const link = fixture.nativeElement.querySelector('main a');
    expect(link?.getAttribute('href')).toBe('/fr/login?reason=expired&returnUrl=%2Ffr%2Fprofile');
  });

  it('keeps a declined account switch neutral through reload without signing out the other tab', async () => {
    await firstValueFrom(TestBed.inject(LocaleService).use('fr'));
    const fixture = TestBed.createComponent(App);
    const tokens = TestBed.inject(TokenService);
    tokens.startSession({ id: 1 } as User, 'access', 'refresh');
    const key = 'meetstudent:web:session';
    const newValue = JSON.stringify({ sessionId: 'second', token: 'other', refreshToken: 'new', user: { id: 2 } });
    localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue, storageArea: localStorage }));
    fixture.detectChanges();
    fixture.nativeElement.querySelector('main button').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Fermer cet onglet');

    TestBed.resetTestingModule();
    await configureApp();
    await firstValueFrom(TestBed.inject(LocaleService).use('fr'));
    const restored = TestBed.createComponent(App);
    restored.detectChanges();
    expect(restored.nativeElement.querySelector('router-outlet')).toBeNull();
    expect(restored.nativeElement.textContent).toContain('Fermer cet onglet');
    expect(restored.nativeElement.textContent).toContain('Continuer avec le nouveau compte');
    expect(TestBed.inject(TokenService).isAuthenticated()).toBeFalse();
    expect(localStorage.getItem(key)).toBe(newValue);
  });

  it('drops a legacy profile response after logout and still serves anonymous requests', async () => {
    localStorage.setItem('auth_token', 'legacy');
    localStorage.setItem('refresh_token', 'refresh');
    localStorage.setItem('auth_user', '{"id":7}');
    const fixture = TestBed.createComponent(App);
    const tokens = TestBed.inject(TokenService);
    const http = TestBed.inject(HttpClient);
    const backend = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.patch<User>('/api/v1/users/7', {}).subscribe(profile => tokens.setUser(profile));
    const pending = backend.expectOne('/api/v1/users/7');
    TestBed.inject(AuthService).logout();
    backend.expectOne('/api/v1/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/fr/login');
    pending.flush({ id: 7, firstname: 'Ada' });
    expect(tokens.user()).toBeNull();
    expect(localStorage.getItem('meetstudent:web:session')).toBeNull();
    const anonymous = jasmine.createSpy('anonymous');
    http.get('/api/v1/schools').subscribe(anonymous);
    backend.expectOne('/api/v1/schools').flush([]);
    expect(anonymous).toHaveBeenCalledOnceWith([]);
  });

  for (const status of [0, 503]) {
    it(`offers manual retry for an interrupted profile change (${status}) until it succeeds`, async () => {
      await firstValueFrom(TestBed.inject(LocaleService).use('fr'));
      const fixture = TestBed.createComponent(App);
      const tokens = TestBed.inject(TokenService);
      const http = TestBed.inject(HttpClient);
      const backend = TestBed.inject(HttpTestingController);
      tokens.startSession({ id: 7 } as User, 'access', 'refresh');
      fixture.detectChanges();
      const url = '/api/v1/users/7';
      const save = () => http.patch(url, { firstname: 'Ada' });
      save().subscribe({ error: () => undefined });
      const pending = backend.expectOne(url);
      if (status === 0) pending.error(new ProgressEvent('offline'));
      else pending.flush(null, { status, statusText: 'Unavailable' });
      backend.expectNone(url);
      backend.expectNone('/api/v1/auth/refresh');
      expect(tokens.token()).toBe('access');
      expect(tokens.refreshToken()).toBe('refresh');
      http.get('/api/v1/schools').subscribe();
      backend.expectOne('/api/v1/schools').flush([]);
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Connexion interrompue');
      expect(fixture.nativeElement.querySelector('[role=alert] button')?.textContent).toContain('Réessayer');
      save().subscribe();
      backend.expectOne(url).flush({ id: 7, firstname: 'Ada' });
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('[role=alert]')).toBeNull();
    });
  }

  it('keeps independent rating failures visible until a new attempt succeeds for each target', async () => {
    await firstValueFrom(TestBed.inject(LocaleService).use('fr'));
    const fixture = TestBed.createComponent(App);
    const backend = TestBed.inject(HttpTestingController);
    const ratings = TestBed.inject(RatingService);
    TestBed.inject(TokenService).startSession({ id: 7 } as User, 'access', 'refresh');
    const rate = (id: number) => {
      ratings.rateProgram(id, 7, 4, 'Private draft').subscribe({ error: () => undefined });
      return backend.expectOne('/api/v1/program-rates');
    };
    const warning = () => {
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('[role=alert]') !== null;
    };
    const outage = { status: 503, statusText: 'Unavailable' };
    const created = { status: 201, statusText: 'Created' };

    const earlier = rate(1);
    const sameTarget = rate(2);
    rate(2).flush(null, outage);
    earlier.flush({}, created);
    expect(warning()).toBeTrue();
    sameTarget.flush({}, created);
    expect(warning()).toBeTrue();
    rate(1).flush({}, created);
    expect(warning()).toBeTrue();

    rate(3).flush(null, outage);
    rate(3).flush({}, created);
    expect(warning()).toBeTrue();
    rate(2).flush({}, created);
    expect(warning()).toBeFalse();
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('Private draft');
  });

  it('distinguishes upload categories and discards interrupted actions on reload', async () => {
    const backend = TestBed.inject(HttpTestingController);
    const http = TestBed.inject(HttpClient);
    const tokens = TestBed.inject(TokenService);
    tokens.startSession({ id: 7 } as User, 'access', 'refresh');
    const upload = (category: string) => {
      const form = new FormData();
      form.set('file', new File(['private'], 'personal-document.pdf'));
      http.post('/api/v1/media', form, { params: { category } }).subscribe({ error: () => undefined });
      return backend.expectOne(`/api/v1/media?category=${category}`);
    };
    upload('DIPLOMA').error(new ProgressEvent('offline'));
    upload('CERTIFICATE').flush({});
    expect(tokens.interrupted()).toBeTrue();
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('personal-document.pdf');
    backend.verify();

    TestBed.resetTestingModule();
    await configureApp();
    const restored = TestBed.inject(TokenService);
    expect(restored.isAuthenticated()).toBeTrue();
    expect(restored.interrupted()).toBeFalse();
    TestBed.inject(HttpTestingController).expectNone(req => req.url === '/api/v1/media');
  });

  it('should create the app', () => {
    expect(TestBed.createComponent(App).componentInstance).toBeTruthy();
  });

  it('renders a router outlet and nothing else', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('router-outlet')).toBeTruthy();
  });
});
