import { StaffPermission } from '@models/staff';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { API_URL } from '@services/api-config';
import { LanguageService } from '@services/language.service';
import { admin } from '@services/session.fixture';
import { TokenService } from '@services/token.service';
import { routes } from '../../app.routes';

const api = '/api/v1';
const staff = api + '/admin/staff';
const owner = { id: 1, firstname: 'Ada', lastname: 'Admin', email: 'ada@x.io', fullAccess: true, permissions: [], status: 'ACTIVE' };
const editor = { id: 2, revision: 7, firstname: 'Zoé', lastname: 'Diop', email: 'zoe@example.org', fullAccess: false, permissions: ['CATALOGUE_VIEW'], status: 'ACTIVE' };
const failed = { ...editor, id: 3, firstname: 'Sana', email: 'sana@example.org', status: 'FAILED' };
const manager = ['STAFF_VIEW', 'STAFF_CREATE', 'STAFF_EDIT', 'STAFF_GRANT', 'STAFF_DEACTIVATE', 'STAFF_RESEND', 'CATALOGUE_VIEW', 'CATALOGUE_EDIT'] as const;
const reset = () => { localStorage.clear(); sessionStorage.clear(); };

describe('Staff access and management', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  let tokens: TokenService;
  const root = () => harness.routeNativeElement!;
  const find = (selector: string) => root().querySelector<HTMLElement>(selector);
  const click = (selector: string) => {
    find(selector)!.click();
    harness.detectChanges();
  };
  const input = (selector: string, value: string) => {
    const field = root().querySelector<HTMLInputElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input'));
    harness.detectChanges();
  };
  const start = async (url: string, grants?: readonly StaffPermission[]) => {
    const user = { ...admin, staffPermissions: grants ? [...grants] : null };
    tokens.startSession(user, 'access', 'refresh');
    harness = await RouterTestingHarness.create(url);
  };
  const open = async (grants?: readonly StaffPermission[]) => {
    await start('/staff', grants);
    http.expectOne({ url: staff, method: 'GET' }).flush([owner, editor, failed]);
    harness.detectChanges();
  };
  const list = (path: string, row: object) => {
    http.expectOne(r => r.url === api + path).flush({ content: [row], totalElements: 1, totalPages: 1, number: 0 });
    harness.detectChanges();
  };

  beforeEach(() => {
    reset();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(), provideRouter(routes),
        provideHttpClient(), provideHttpClientTesting(), { provide: API_URL, useValue: api },
      ],
    });
    tokens = TestBed.inject(TokenService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    TestBed.inject(LanguageService).setLocale('fr');
    http.verify();
    reset();
  });

  it('lands on the first allowed page and blocks direct routes and individual controls', async () => {
    await start('/', ['CATALOGUE_VIEW', 'CATALOGUE_EDIT']);
    expect(TestBed.inject(Router).url).toBe('/schools');
    list('/schools', { id: 2, name: 'École' });
    expect(find('[data-edit]')).toBeTruthy();
    expect(find('[data-new], [data-delete]')).toBeNull();
    expect(Array.from(root().querySelectorAll('nav a'), a => a.getAttribute('href')))
      .toEqual(['/schools', '/programs', '/tags']);
    for (const url of ['/staff', '/messages', '/courses', '/moderation', '/settings', '/experts', '/forum']) {
      await harness.navigateByUrl(url);
      expect(TestBed.inject(Router).url).withContext(url).toBe('/schools');
    }
  });

  it('leaves self-service available without grants, including after a session rotation', async () => {
    await start('/staff', []);
    expect(TestBed.inject(Router).url).toBe('/profile');
    tokens.setTokens('new', 'rotated');
    await harness.navigateByUrl('/settings');
    expect(TestBed.inject(Router).url).toBe('/profile');
    expect(find('nav a')).toBeNull();
    http.expectOne(api + '/admin/profile').flush({ id: 1, firstname: 'A', lastname: 'B', email: 'a@x.io' });
    harness.detectChanges();
    http.expectOne(api + '/users/1/email-change').flush({});
  });

  it('keeps read-only document, forum and expert views free of decisions', async () => {
    await start('/moderation', ['MODERATION_VIEW', 'EXPERTS_VIEW']);
    list('/media', { id: 1, verificationStatus: 'PENDING', originalFilename: 'doc.pdf', sizeBytes: 100 });
    expect(find('[data-view]')).toBeTruthy();
    expect(find('[data-approve], [data-reject]')).toBeNull();
    await harness.navigateByUrl('/forum');
    list('/admin/forum/reports', { id: 1, status: 'OPEN', targetType: 'THREAD', createdAt: '2026-02-10' });
    expect(find('[data-report] button')).toBeNull();
    await harness.navigateByUrl('/experts');
    list('/admin/experts', { id: 1, firstname: 'Z', lastname: 'D', status: 'PENDING', registeredAt: '2026-02-10' });
    expect(find('[data-approve], [data-reject]')).toBeNull();
  });

  it('checks sensitive actions separately from viewing messages and settings', async () => {
    await start('/messages', ['MESSAGES_VIEW', 'MESSAGES_RESEND', 'SETTINGS_VIEW']);
    list('/admin/messages', { id: 1, createdAt: '2026-02-10', mailStatus: 'UNKNOWN' });
    expect(find('[data-resend]')).toBeTruthy();
    expect(find('[data-delete]')).toBeNull();
    await harness.navigateByUrl('/settings');
    http.expectOne(api + '/site-settings').flush({ contactEmail: 'a@x.io', aboutFr: 'Bonjour', aboutEn: 'Hello' });
    harness.detectChanges();
    expect(find('#settings-contactEmail')?.matches(':read-only')).toBeTrue();
    expect(find('[data-mail-test], button[type=submit]')).toBeNull();
  });

  it('keeps full access for existing admins and filters staff by status and accented name', async () => {
    await open();
    expect(find('nav a[href="/staff"]')?.textContent).toContain('Utilisateurs');
    expect(find('[data-staff="1"] button')).toBeNull();
    expect(find('[data-staff="3"]')?.textContent).toContain('Échec');
    input('#staff-search', 'zoe');
    expect(find('[data-staff="2"]')).toBeTruthy();
    expect(find('[data-staff="3"]')).toBeNull();
    input('#staff-search', '');
    input('#staff-status', 'FAILED');
    expect(find('[data-staff="2"]')).toBeNull();
    expect(find('[data-staff="3"]')).toBeTruthy();
  });

  it('invites without credentials and automatically enforces view prerequisites and grant boundaries', async () => {
    await open(manager);
    click('[data-invite]');
    expect(find('input[type=password], #fullAccess, #MESSAGES_VIEW:enabled')).toBeNull();
    expect(find('#staff-form')?.textContent).toContain('Inviter exige aussi le droit');
    input('#firstname', '  Sofia  ');
    input('#lastname', 'Ndiaye');
    input('#email', 'sofia@example.org');
    click('#CATALOGUE_EDIT');
    expect(find('#CATALOGUE_VIEW:checked')).toBeTruthy();
    click('#CATALOGUE_VIEW');
    expect(find('#CATALOGUE_EDIT:checked')).toBeNull();
    click('#CATALOGUE_EDIT');
    click('#staff-form button[type=submit]');
    const request = http.expectOne({ method: 'POST', url: staff });
    expect(request.request.body).toEqual({
      firstname: 'Sofia', lastname: 'Ndiaye', email: 'sofia@example.org',
      fullAccess: false, permissions: ['CATALOGUE_VIEW', 'CATALOGUE_EDIT'],
    });
    request.flush({ ...request.request.body, id: 4, status: 'FAILED' });
    harness.detectChanges();
    expect(find('[data-staff="4"] [data-resend]')).toBeTruthy();
    expect(find('[data-staff="4"]')?.textContent).toContain('Échec');
  });

  it('translates status, permissions and confirmation without losing the current filter', async () => {
    await open();
    input('#staff-status', 'ACTIVE');
    click('[data-staff="2"] [data-status]');
    TestBed.inject(LanguageService).setLocale('en');
    harness.detectChanges();
    expect(find('h1')?.textContent).toContain('Users');
    expect(find('#staff-search')?.getAttribute('placeholder')).toBe('Name or email address');
    expect(find('#staff-status option:checked')?.textContent).toBe('Active');
    expect(find('[data-staff="3"]')).toBeNull();
    const row = find('[data-staff="2"]')?.textContent;
    expect(row).toContain('Zoé Diop');
    expect(row).toContain('zoe@example.org');
    expect(row).toContain('Catalog · View');
    expect(row).toContain('Deactivate this account and end all its sessions?');
    expect(find('[data-confirm-status]')?.textContent).toContain('Confirm');
  });

  it('updates the load error, retry button and invitation notice in place', async () => {
    const lang = TestBed.inject(LanguageService);
    await start('/staff');
    http.expectOne(staff).flush(null, { status: 500, statusText: 'Error' });
    harness.detectChanges();
    expect(find('[role=alert]')?.textContent).toContain('Impossible de charger les comptes.');
    lang.setLocale('en');
    harness.detectChanges();
    expect(find('[role=alert]')?.textContent).toContain('Could not load accounts.');
    expect(find('app-staff-page button')?.textContent).toContain('Retry');
    click('app-staff-page button');
    http.expectOne(staff).flush([failed]);
    harness.detectChanges();
    click('[data-resend]');
    http.expectOne(staff + '/3/resend').flush({ ...failed, status: 'PENDING' });
    harness.detectChanges();
    expect(find('[role=status]')?.textContent).toContain('Invitation sent.');
    lang.setLocale('fr');
    harness.detectChanges();
    expect(find('[role=status]')?.textContent).toContain('Invitation envoyée.');
  });

  it('translates an open form and its validation without changing the draft or grants', async () => {
    await open(manager);
    click('[data-invite]');
    input('#firstname', 'Élodie');
    input('#lastname', 'Diop');
    click('#CATALOGUE_EDIT');
    click('#staff-form button[type=submit]');
    expect(find('[role=alert]')?.textContent).toContain('Saisissez une adresse e-mail valide.');
    TestBed.inject(LanguageService).setLocale('en');
    harness.detectChanges();
    expect(find('#staff-form-title')?.textContent).toContain('Invite a team member');
    expect(find('#staff-form')?.textContent).toContain('Grant permissions');
    expect(find('[role=alert]')?.textContent).toContain('Enter a valid email address.');
    expect(find('#MESSAGES_VIEW:enabled')).toBeNull();
    input('#email', 'elodie@example.org');
    click('#staff-form button[type=submit]');
    const invite = http.expectOne({ method: 'POST', url: staff });
    expect(invite.request.body).toEqual({
      firstname: 'Élodie', lastname: 'Diop', email: 'elodie@example.org',
      fullAccess: false, permissions: ['CATALOGUE_VIEW', 'CATALOGUE_EDIT'],
    });
    invite.flush(null, { status: 409, statusText: 'Conflict' });
    harness.detectChanges();
    expect(find('[role=alert]')?.textContent).toContain('already in use');
    TestBed.inject(LanguageService).setLocale('fr');
    harness.detectChanges();
    expect(find('[role=alert]')?.textContent).toContain('déjà utilisée');
  });

  it('blocks editing stronger accounts and supports granting a limited right to a peer', async () => {
    await open(manager);
    expect(find('[data-staff="1"] button')).toBeNull();
    click('[data-staff="2"] [data-edit]');
    expect(find('#email:enabled')).toBeNull();
    click('#CATALOGUE_EDIT');
    input('#firstname', 'Adama');
    click('#staff-form button[type=submit]');
    const edit = http.expectOne({ method: 'PATCH', url: staff + '/2' });
    expect(edit.request.body).toEqual({
      revision: 7, firstname: 'Adama', lastname: 'Diop', fullAccess: false, permissions: ['CATALOGUE_VIEW', 'CATALOGUE_EDIT'],
    });
    edit.flush({ ...editor, ...edit.request.body });
    harness.detectChanges();
    expect(find('[data-staff="2"]')?.textContent).toContain('Adama');
  });

  it('closes a stale edit and loads current permissions after a conflict', async () => {
    await open(manager);
    click('[data-staff="2"] [data-edit]');
    click('#staff-form button[type=submit]');
    http.expectOne({ method: 'PATCH', url: staff + '/2' }).flush(null, { status: 409, statusText: 'Conflict' });
    http.expectOne({ method: 'GET', url: staff }).flush([{ ...editor, revision: 8, firstname: 'Mariam' }]);
    harness.detectChanges();
    expect(find('#staff-form')).toBeNull();
    expect(find('[data-staff="2"]')?.textContent).toContain('Mariam');
  });

  it('does not grant by implication when staff may edit details only', async () => {
    await open(['STAFF_VIEW', 'STAFF_EDIT', 'STAFF_CREATE', 'CATALOGUE_VIEW']);
    expect(find('[data-invite], [data-status], [data-resend]')).toBeNull();
    click('[data-staff="2"] [data-edit]');
    expect(find('input[type=checkbox]:enabled')).toBeNull();
    input('#lastname', 'Diakité');
    click('#staff-form button[type=submit]');
    const edit = http.expectOne({ method: 'PATCH', url: staff + '/2' });
    expect(edit.request.body.permissions).toEqual(editor.permissions);
    edit.flush({ ...editor, lastname: 'Diakité' });
  });

  it('reports a duplicate on invitation without elevating the existing account', async () => {
    await open();
    click('[data-invite]');
    input('#firstname', 'Alice');
    input('#lastname', 'Sow');
    input('#email', 'taken@example.org');
    click('#staff-form button[type=submit]');
    http.expectOne({ method: 'POST', url: staff }).flush(null, { status: 409, statusText: 'Conflict' });
    harness.detectChanges();
    expect(find('[role=alert]')?.textContent).toContain('déjà');
    expect(find('#staff-form')).toBeTruthy();
  });

  it('confirms changes of status and retries failed invitations without exposing secrets', async () => {
    await open();
    click('[data-staff="3"] [data-resend]');
    const resend = http.expectOne({ method: 'POST', url: staff + '/3/resend' });
    expect(resend.request.body).toBeNull();
    resend.flush({ ...failed, status: 'PENDING' });
    harness.detectChanges();
    expect(find('[data-staff="3"]')?.textContent).toContain('En attente');
    for (const enabled of [false, true]) {
      click('[data-staff="2"] [data-status]');
      click('[data-confirm-status]');
      const update = http.expectOne({ method: 'PUT', url: staff + '/2/status' });
      expect(update.request.body).toEqual({ enabled, revision: enabled ? 8 : 7 });
      update.flush({ ...editor, revision: enabled ? 9 : 8, status: enabled ? 'ACTIVE' : 'DISABLED' });
      harness.detectChanges();
      expect(find('[data-staff="2"]')?.textContent).toContain(enabled ? 'Actif' : 'Désactivé');
    }
  });
});
