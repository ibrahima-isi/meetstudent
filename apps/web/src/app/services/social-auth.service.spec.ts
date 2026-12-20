import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../environments/environment';
import { TokenService } from './token.service';
import { User } from '@models/entities';
import { SocialAuthService } from './social-auth.service';

describe('SocialAuthService', () => {
  let social: SocialAuthService;
  let http: HttpTestingController;
  const base = environment.apiUrl + '/auth/social';

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    social = TestBed.inject(SocialAuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('only offers configured providers, and ignores unknown providers', () => {
    social.loadProviders();
    http.expectOne(base + '/providers').flush(['google', 'unknown']);
    expect(social.providers()).toEqual(['google']);
  });

  it('keeps password access available on a provider outage', () => {
    social.loadProviders();
    http.expectOne(base + '/providers').flush(null, { status: 503, statusText: 'Unavailable' });
    expect(social.providers()).toEqual([]);
  });

  function start() {
    social.start('google', 'fr', 'login', '/fr/login').subscribe();
    http.expectOne(base + '/start').flush({ url: 'https://accounts.google.com/login', state: 'state', verifier: 'verifier' });
  }

  it('rejects mismatched and replayed callbacks before exchanging the code', () => {
    start();
    expect(() => social.consume('microsoft', 'state')).toThrow();
    expect(() => social.consume('google', 'state')).toThrow();
    start();
    expect(() => social.consume('google', 'wrong')).toThrow();
    start();
    expect(social.consume('google', 'state').purpose).toBe('login');
    expect(() => social.consume('google', 'state')).toThrow();
  });

  it('checks the local profile before publishing provider credentials', () => {
    start();
    const tokens = TestBed.inject(TokenService);
    const destination = jasmine.createSpy('destination');
    social.exchange(social.consume('google', 'state'), 'callback-code').subscribe(destination);
    const exchange = http.expectOne(base + '/exchange');
    expect(exchange.request.body).toEqual({
      provider: 'google', state: 'state', verifier: 'verifier', code: 'callback-code',
    });
    exchange.flush({ status: 'authenticated', email: 'contact@example.com', accessToken: 'access', refreshToken: 'refresh' });
    expect(tokens.isAuthenticated()).toBeFalse();
    const profile = http.expectOne(environment.apiUrl + '/users/email?email=contact%40example.com');
    expect(profile.request.headers.get('Authorization')).toBe('Bearer access');
    profile.flush({ id: 8, email: 'contact@example.com' });
    expect(tokens.isAuthenticated()).toBeTrue();
    expect(destination).toHaveBeenCalledOnceWith('home');
  });

  it('never overwrites an intervening login while the provider responds', () => {
    start();
    const tokens = TestBed.inject(TokenService);
    const error = jasmine.createSpy('error');
    social.exchange(social.consume('google', 'state'), 'code').subscribe({ next: fail, error });
    tokens.startSession({ id: 2 } as User, 'other', 'other-refresh');
    http.expectOne(base + '/exchange').flush({
      status: 'authenticated', email: 'contact@example.com', accessToken: 'access', refreshToken: 'refresh',
    });
    expect(error).toHaveBeenCalled();
    expect(tokens.token()).toBe('other');
  });

  it('requires an explicit link after signing in to an existing account', () => {
    start();
    const destination = jasmine.createSpy('destination');
    social.exchange(social.consume('google', 'state'), 'code').subscribe(destination);
    http.expectOne(base + '/exchange').flush({ status: 'link', proof: 'provider-proof' });
    expect(destination).toHaveBeenCalledOnceWith('login');
    http.expectNone(base + '/link');
    TestBed.inject(TokenService).startSession({ id: 2 } as User, 'access', 'refresh');
    expect(social.afterLogin()).toBeTrue();
    social.update('google', 'password', false).subscribe();
    const link = http.expectOne(base + '/link');
    expect(link.request.body).toEqual({ proof: 'provider-proof', currentPassword: 'password' });
    link.flush(null);
  });

  it('submits an optional password and the teacher specialty only after registration', () => {
    start();
    const destination = jasmine.createSpy('destination');
    social.exchange(social.consume('google', 'state'), 'code').subscribe(destination);
    http.expectOne(base + '/exchange').flush({ status: 'register', proof: 'new-proof' });
    expect(destination).toHaveBeenCalledOnceWith('register');
    const data = { firstname: 'Awa', lastname: 'Dia', email: 'awa@example.com', password: '',
      confirmedPassword: '', role: 'ROLE_EXPERT' as const, qualification: 'Mathématiques', lang: 'fr' };
    social.register(data).subscribe();
    const registration = http.expectOne(base + '/register');
    expect(registration.request.body).toEqual({
      ...data, proof: 'new-proof', password: null, confirmedPassword: null, termsAccepted: true,
    });
    registration.flush({ accessToken: 'access', refreshToken: 'refresh' });
    http.expectOne(environment.apiUrl + '/users/email?email=awa%40example.com').flush({ id: 7, email: data.email });
    expect(social.registration()).toBeNull();
  });

  it('uses each fresh proof once, only within the initiating session', () => {
    const tokens = TestBed.inject(TokenService);
    tokens.startSession({ id: 2 } as User, 'access', 'refresh');
    social.start('microsoft', 'en', 'reauth', '/en/settings').subscribe();
    http.expectOne(base + '/start').flush({ url: 'https://login.microsoftonline.com/auth', state: 's', verifier: 'v' });
    social.exchange(social.consume('microsoft', 's'), 'code').subscribe();
    http.expectOne(base + '/exchange').flush({ status: 'reauth', proof: 'oidc:reauth' });
    expect(social.takeProof()).toBe('oidc:reauth');
    expect(social.takeProof()).toBe('');
  });

  it('expires the authorization request', () => {
    start();
    const later = Date.now() + 15 * 60_000;
    spyOn(Date, 'now').and.returnValue(later);
    expect(() => social.consume('google', 'state')).toThrow();
  });
});
