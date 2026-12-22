import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { API_URL } from '@services/api-config';
import { admin, publish, stored } from '@services/session.fixture';
import { TokenService } from '@services/token.service';
import { routes } from '../../app.routes';
import { jwtInterceptor } from '../../interceptors/jwt.interceptor';
import { refreshInterceptor } from '../../interceptors/refresh.interceptor';

const api = '/api/v1';
const profile = api + '/admin/profile';
const email = api + '/users/1/email-change';
const password = profile + '/password';
const identity = { id: 1, firstname: 'Awa', lastname: 'Diop', email: 'awa@example.org' };
const newEmail = 'autre@example.org';
const currentPassword = ' secret actuel ';
const newPassword = ' nouveau secret ';

describe('Signed-in profile', () => {
  let http: HttpTestingController;
  let tokens: TokenService;
  let harness: RouterTestingHarness;
  const root = () => harness.routeNativeElement!;
  const field = (id: string) => root().querySelector<HTMLInputElement>('#' + id)!;
  const change = (id: string, value: string) => {
    const input = field(id);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    harness.detectChanges();
  };
  const click = (selector: string) => {
    root().querySelector<HTMLButtonElement>(selector)!.click();
    harness.detectChanges();
  };
  const submit = (form: string) => click('#' + form + '-form button[type=submit]');
  const open = async (pendingEmail?: string) => {
    harness = await RouterTestingHarness.create('/profile');
    const request = http.expectOne({ url: profile, method: 'GET' });
    expect(request.request.headers.get('Authorization')).toBe('Bearer access');
    request.flush(identity);
    harness.detectChanges();
    http.expectOne({ url: email, method: 'GET' }).flush(pendingEmail ? { pendingEmail } : {});
    harness.detectChanges();
  };
  const requestEmail = () => {
    change('newEmail', newEmail);
    change('emailPassword', currentPassword);
    submit('email');
    return http.expectOne({ url: email, method: 'POST' });
  };
  const changePassword = (next = newPassword, confirm = next) => {
    change('currentPassword', currentPassword);
    change('newPassword', next);
    change('confirmPassword', confirm);
    submit('password');
  };

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(), provideRouter(routes),
        provideHttpClient(withInterceptors([jwtInterceptor, refreshInterceptor])),
        provideHttpClientTesting(), { provide: API_URL, useValue: api },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    tokens = TestBed.inject(TokenService);
    tokens.startSession(admin, 'access', 'refresh');
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('translates all sections in place without submitting or losing edits', async () => {
    await open();
    change('firstname', 'Écoles');
    change('newEmail', 'invalid');
    submit('email');
    click('button[lang="en"]');
    expect(root().querySelector('main h1')?.textContent).toContain('My profile');
    expect(root().textContent).toContain('First name');
    expect(root().textContent).toContain('New email address');
    expect(root().textContent).toContain('Confirm password');
    expect(root().textContent).toContain('Enter a valid email address.');
    expect(field('firstname').value).toBe('Écoles');
    expect(field('newEmail').value).toBe('invalid');
    click('button[lang="fr"]');
    expect(root().textContent).toContain('Prénom');
  });

  it('protects the route and sends no profile request before login', async () => {
    tokens.clear();
    await RouterTestingHarness.create('/profile');
    expect(TestBed.inject(Router).url).toContain('/login?returnUrl=%2Fprofile');
  });

  it('loads the current account, saves only the names and updates the sidebar without rewriting credentials', async () => {
    await open();
    expect(root().querySelector('aside a[href="/profile"]')?.textContent).toContain('Mon profil');
    expect(field('firstname').value).toBe('Awa');
    expect(field('lastname').value).toBe('Diop');
    expect(root().textContent).toContain(identity.email);
    change('firstname', '  Mariama  ');
    submit('identity');
    const patch = http.expectOne({ url: profile, method: 'PATCH' });
    expect(patch.request.body).toEqual({ firstname: 'Mariama', lastname: 'Diop' });
    submit('identity');
    publish({ token: 'rotated', refreshToken: 'rotated-refresh' });
    patch.flush({ ...identity, firstname: 'Mariama' });
    harness.detectChanges();
    expect(root().querySelector('aside')?.textContent).toContain('Mariama Diop');
    expect(root().querySelector('[role=status]')?.textContent).toContain('enregistr');
    expect(stored()?.token).toBe('rotated');
    expect(stored()?.refreshToken).toBe('rotated-refresh');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    expect(TestBed.inject(TokenService).user()?.firstname).toBe('Mariama');
  });

  it('treats null and omitted names as empty fields and lets the admin fill them in', async () => {
    harness = await RouterTestingHarness.create('/profile');
    http.expectOne(profile).flush({ id: identity.id, email: identity.email, firstname: null });
    harness.detectChanges();
    http.expectOne(email).flush({});
    harness.detectChanges();
    expect(tokens.user()?.firstname).toBe('');
    expect(tokens.user()?.lastname).toBe('');
    submit('identity');
    expect(field('firstname').getAttribute('aria-invalid')).toBe('true');
    change('firstname', identity.firstname);
    submit('identity');
    expect(field('lastname').getAttribute('aria-invalid')).toBe('true');
    change('lastname', identity.lastname);
    submit('identity');
    http.expectOne({ url: profile, method: 'PATCH' }).flush(identity);
    harness.detectChanges();
    expect(root().querySelector('aside')?.textContent).toContain('Awa Diop');
  });

  it('offers a retry if the profile cannot be read and catches blank names', async () => {
    harness = await RouterTestingHarness.create('/profile');
    http.expectOne(profile).flush(null, { status: 500, statusText: 'Error' });
    harness.detectChanges();
    expect(root().querySelector('form')).toBeNull();
    click('main button');
    http.expectOne(profile).flush(identity);
    harness.detectChanges();
    http.expectOne(email).flush({});
    harness.detectChanges();
    change('lastname', '   ');
    submit('identity');
    expect(field('lastname').getAttribute('aria-invalid')).toBe('true');
  });

  it('uses the selected language when requesting or resending confirmation', async () => {
    await open();
    click('button[lang="en"]');
    const request = requestEmail();
    expect(request.request.body.lang).toBe('en');
    request.flush({});
    harness.detectChanges();
    click('[data-resend]');
    const resend = http.expectOne(r => r.url === email + '/resend');
    expect(resend.request.params.get('lang')).toBe('en');
    resend.flush({});
    http.expectOne(email).flush({ pendingEmail: newEmail });
  });

  it('keeps the sign-in address until confirmation and supports resending and cancellation', async () => {
    await open();
    const request = requestEmail();
    expect(request.request.body).toEqual({ newEmail, currentPassword, lang: 'fr' });
    request.flush({ status: 'accepted' }, { status: 202, statusText: 'Accepted' });
    harness.detectChanges();
    expect(root().textContent).toContain(identity.email);
    expect(root().textContent).toContain(newEmail);
    expect(root().textContent).toContain('site public');
    expect(root().textContent).toContain('expiré');
    expect(JSON.stringify(localStorage)).not.toContain(currentPassword);
    click('[data-resend]');
    http.expectOne(r => r.method === 'POST' && r.url === email + '/resend').flush({ status: 'accepted' });
    harness.detectChanges();
    http.expectOne({ url: email, method: 'GET' }).flush({ pendingEmail: newEmail });
    harness.detectChanges();
    click('[data-cancel]');
    http.expectOne({ url: email, method: 'DELETE' }).flush(null);
    harness.detectChanges();
    expect(root().textContent).not.toContain(newEmail);
    expect(field('emailPassword').value).toBe('');
  });

  it('reads the latest destination after another tab replaced the pending email before resend', async () => {
    await open(newEmail);
    click('[data-resend]');
    http.expectOne(r => r.url === email + '/resend').flush({ status: 'accepted' });
    harness.detectChanges();
    expect(root().textContent).not.toContain(newEmail);
    http.expectOne({ url: email, method: 'GET' }).flush({ pendingEmail: 'updated@example.org' });
    harness.detectChanges();
    expect(root().textContent).toContain('updated@example.org');
    expect(root().textContent).toContain('Nouvel envoi demandé');
  });

  it('never falls back to a stale address if the pending lookup fails after resend', async () => {
    await open(newEmail);
    click('[data-resend]');
    http.expectOne(r => r.url === email + '/resend').flush({ status: 'accepted' });
    http.expectOne(email).flush(null, { status: 500, statusText: 'Unavailable' });
    harness.detectChanges();
    expect(root().textContent).not.toContain(newEmail);
    expect(root().querySelector('app-email-change button')?.textContent).toContain('Réessayer');
  });

  it('returns to a fresh request when the pending link has expired', async () => {
    await open(newEmail);
    click('[data-resend]');
    http.expectOne(r => r.url === email + '/resend').flush(null, { status: 409, statusText: 'Conflict' });
    harness.detectChanges();
    expect(root().textContent).toContain('nouvelle demande');
    expect(field('newEmail').value).toBe('');
  });

  for (const [status, body, expected] of [
    [400, { currentPassword }, 'actuel incorrect'],
    [400, { newEmail: 'Cet email est déjà utilisé' }, 'déjà utilisée'],
    [429, {}, 'Trop de tentatives'],
    [503, { message: 'Email delivery is not available' }, 'indisponible'],
  ] as const) {
    it('handles email errors safely: ' + expected, async () => {
      await open();
      requestEmail().flush(body, { status, statusText: 'Error' });
      harness.detectChanges();
      expect(root().querySelector('[role=alert]')?.textContent).toContain(expected);
      expect(root().textContent).not.toContain(currentPassword);
      expect(field('emailPassword').value).toBe('');
      expect(tokens.interrupted()).toBeFalse();
    });
  }

  it('validates password length, UTF-8 bytes, change and confirmation before submission', async () => {
    await open();
    for (const [next, confirm] of [['short'], ['🔑'.repeat(4)], ['é'.repeat(37)], [currentPassword], [newPassword, 'mismatch']]) {
      changePassword(next, confirm);
      expect(root().querySelector('#password-form [role=alert]')).toBeTruthy();
      http.expectNone(password);
    }
  });

  it('clears sensitive inputs and keeps the session after a failed password check', async () => {
    await open();
    changePassword();
    http.expectOne(password).flush({ currentPassword }, { status: 400, statusText: 'Invalid' });
    harness.detectChanges();
    expect(tokens.isAuthenticated()).toBeTrue();
    expect(root().textContent).toContain('actuel incorrect');
    expect(root().textContent).not.toContain(currentPassword);
    for (const id of ['currentPassword', 'newPassword', 'confirmPassword']) expect(field(id).value).toBe('');
  });

  it('sends only the password fields, clears this session and invites a fresh login on success', async () => {
    await open();
    changePassword();
    const request = http.expectOne({ url: password, method: 'PUT' });
    expect(request.request.body).toEqual({ currentPassword, newPassword, confirmPassword: newPassword });
    expect(JSON.stringify(localStorage)).not.toContain(newPassword);
    request.flush(null, { status: 204, statusText: 'No Content' });
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(stored()).toBeNull();
    expect(TestBed.inject(Router).url).toContain('/login');
    expect(root().textContent).toContain('Mot de passe modifié');
  });

  it('never copies a late name change into another session', async () => {
    await open();
    change('firstname', 'Marie');
    submit('identity');
    tokens.startSession(admin, 'next', 'new-refresh');
    http.expectOne(profile).flush({ ...identity, firstname: 'Marie' });
    expect(tokens.user()?.firstname).toBe(admin.firstname);
    expect(stored()?.token).toBe('next');
  });

  it('preserves the last saved name and the draft when the API rejects an edit', async () => {
    await open();
    change('lastname', 'Draft');
    submit('identity');
    http.expectOne(profile).flush({ lastname: 'Invalid' }, { status: 400, statusText: 'Invalid' });
    harness.detectChanges();
    expect(field('lastname').value).toBe('Draft');
    expect(field('lastname').getAttribute('aria-invalid')).toBe('true');
    expect(root().querySelector('aside')?.textContent).toContain('Awa Diop');
  });

  it('does not silently overwrite a pending request when its lookup fails', async () => {
    harness = await RouterTestingHarness.create('/profile');
    http.expectOne(profile).flush(identity);
    harness.detectChanges();
    http.expectOne(email).flush(null, { status: 500, statusText: 'Unavailable' });
    harness.detectChanges();
    expect(field('newEmail')).toBeNull();
    click('app-email-change button');
    http.expectOne(email).flush({ pendingEmail: newEmail });
    harness.detectChanges();
    expect(root().textContent).toContain(newEmail);
  });

  it('never signs a replacement account out for a late password response', async () => {
    await open();
    changePassword();
    publish({ user: { ...admin, id: 2 }, sessionId: 'other', token: 'replacement' });
    http.expectOne(password).flush(null);
    expect(stored()?.token).toBe('replacement');
  });
});
