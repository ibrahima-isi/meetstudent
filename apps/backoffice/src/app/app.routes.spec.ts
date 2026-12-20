import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';
import { ThemeService } from '@services/theme.service';
import { TokenService } from '@services/token.service';

describe('routes', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
  });
  afterEach(() => localStorage.clear());

  const signInAdmin = () => {
    const tokens = TestBed.inject(TokenService);
    tokens.startSession({ id: 1, firstname: 'Ada', lastname: 'Admin', email: 'a@x.io', role: { name: 'ROLE_ADMIN' } }, 'a', 'r');
  };

  it('redirects anonymous visitors to the login', async () => {
    await RouterTestingHarness.create('/schools');
    expect(TestBed.inject(Router).url).toContain('/login');
  });

  it('shows the shell and a placeholder to an admin, defaulting to moderation', async () => {
    signInAdmin();
    const harness = await RouterTestingHarness.create('/');
    expect(TestBed.inject(Router).url).toBe('/moderation');
    const el = harness.routeNativeElement as HTMLElement;
    expect(el.querySelector('nav')).toBeTruthy();
    expect(el.querySelector('h1')?.textContent).toContain('Modération');
    expect(el.textContent).toContain('Ada Admin');
  });

  it('has a page for each section', async () => {
    signInAdmin();
    const expected: Record<string, string> = {
      '/schools': 'Écoles',
      '/programs': 'Filières',
      '/courses': 'Nouveau cours',
      '/tags': 'Tags et accréditations',
      '/messages': 'Messages',
      '/forum': 'Forum',
      '/settings': 'Paramètres du site',
    };
    const harness = await RouterTestingHarness.create();
    for (const [url, title] of Object.entries(expected)) {
      await harness.navigateByUrl(url);
      expect((harness.routeNativeElement as HTMLElement).querySelector('h1')?.textContent).toContain(title);
    }
  });

  it('shows the programme search icon with room for text in both course form themes', async () => {
    signInAdmin();
    const harness = await RouterTestingHarness.create('/courses');
    const el = harness.routeNativeElement as HTMLElement;
    TestBed.inject(HttpTestingController).expectOne(r => r.url.endsWith('/schools')).flush({
      content: [{ id: 1, name: 'École A', programs: [{ id: 11, name: 'Gestion' }] }],
      number: 0, totalPages: 1,
    });
    harness.detectChanges();
    const school = el.querySelector<HTMLSelectElement>('#schoolId')!;
    school.selectedIndex = 1;
    school.dispatchEvent(new Event('change'));
    harness.detectChanges();

    const search = el.querySelector<HTMLInputElement>('input[type=search]')!;
    const themes = TestBed.inject(ThemeService);
    const original = themes.choice();
    try {
      for (const theme of ['light', 'dark'] as const) {
        themes.set(theme);
        const style = getComputedStyle(search);
        const source = style.backgroundImage.match(/^url\("(.+)"\)$/)?.[1];
        expect(source).withContext(theme).toBeDefined();
        expect(parseFloat(style.paddingInlineStart)).withContext(theme).toBeGreaterThanOrEqual(44);
        if (source) {
          const icon = new Image();
          icon.src = source;
          await icon.decode();
        }
      }
    } finally {
      themes.set(original);
    }
  });

  it('creates from the Courses menu after choosing a school and one of its programs', async () => {
    signInAdmin();
    const harness = await RouterTestingHarness.create('/moderation');
    const el = harness.routeNativeElement as HTMLElement;
    const link = el.querySelector<HTMLAnchorElement>('nav a[href="/courses"]')!;
    expect(link?.textContent?.trim()).toBe('Cours');
    link.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((r) => r.url.endsWith('/schools')).flush({
      content: [
        { id: 1, name: 'École A', programs: [{ id: 11, name: 'Gestion' }] },
        { id: 2, name: 'École B', programs: [
          { id: 21, name: 'Finance' },
          { id: 22, name: 'Réseaux' },
          { id: 23, name: 'Architecture', code: 'RÉSE' },
        ] },
      ],
      number: 0, totalPages: 1,
    });
    harness.detectChanges();
    const choose = (id: string, index: number) => {
      const field = el.querySelector<HTMLSelectElement>('#' + id)!;
      field.selectedIndex = index;
      field.dispatchEvent(new Event('change'));
      harness.detectChanges();
    };
    const type = (id: string, value: string) => {
      const field = el.querySelector<HTMLInputElement>('#' + id)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
      harness.detectChanges();
    };
    const save = () => {
      el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
      harness.detectChanges();
    };
    type('name', 'Architecture');
    type('durationHours', '42');
    type('semester', '3');
    save();
    http.expectNone((r) => r.method === 'POST');
    choose('schoolId', 1);
    choose('programId', 1);
    choose('schoolId', 2);
    save();
    http.expectNone((r) => r.method === 'POST');
    expect(el.querySelector('#programId')!.textContent).not.toContain('Gestion');
    type('programSearch', 'RESE');
    const programs = el.querySelector<HTMLSelectElement>('select#programId')!;
    expect(Array.from(programs.options).slice(1).map(option => option.textContent?.trim()))
      .toEqual(['Réseaux', 'Architecture · RÉSE']);
    expect(el.querySelector('#programId')!.textContent).not.toContain('Finance');
    choose('programId', 1);
    save();
    const create = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/courses'));
    expect(create.request.body).toEqual({ name: 'Architecture', durationHours: 42, semester: 3, programId: 22 });
    create.flush({ id: 48, ...create.request.body });
    harness.detectChanges();
    expect(el.querySelector('main [role=status]')?.textContent).toContain('Architecture');
  });

  it('ranks programme names ahead of code-only matches when creating a course', async () => {
    signInAdmin();
    const harness = await RouterTestingHarness.create('/courses');
    const el = harness.routeNativeElement as HTMLElement;
    const programs = [
      { id: 1, name: 'Alpha', code: 'TECH' },
      { id: 2, name: 'Beta Technique' },
      { id: 3, name: 'Polytechnique' },
      { id: 4, name: 'Technologie' },
      ...Array.from({ length: 7 }, (_, i) => ({ id: 5 + i, name: 'Arts ' + i })),
    ];
    TestBed.inject(HttpTestingController).expectOne(r => r.url.endsWith('/schools')).flush({
      content: [{ id: 1, name: 'École A', programs }], number: 0, totalPages: 1,
    });
    harness.detectChanges();
    const school = el.querySelector<HTMLSelectElement>('#schoolId')!;
    school.selectedIndex = 1;
    school.dispatchEvent(new Event('change'));
    harness.detectChanges();
    const field = el.querySelector<HTMLInputElement>('#programId')!;
    field.value = 'tech';
    field.dispatchEvent(new Event('input'));
    harness.detectChanges();
    expect(Array.from(el.querySelectorAll('[role=option]'), row => row.textContent?.trim()))
      .toEqual(['Technologie', 'Beta Technique', 'Polytechnique', 'Alpha · TECH']);
  });

  it('finds a school on page two and offers a single searchable programme field for long lists', async () => {
    signInAdmin();
    const harness = await RouterTestingHarness.create('/courses');
    const el = harness.routeNativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    const items = Array.from({ length: 11 }, (_, i) => ({ id: i + 1, name: 'Institut ' + i, code: 'ABC' + i }));
    http.expectOne(r => r.url.endsWith('/schools')).flush({ content: items, number: 0, totalPages: 2 });
    harness.detectChanges();
    expect(el.querySelector('#schoolId:enabled')).toBeNull();
    http.expectOne(r => r.params.get('page') === '1').flush({
      content: [{ id: 20, name: 'École de Thiès', programs: items }], number: 1, totalPages: 2,
    });
    harness.detectChanges();
    const choose = (id: string, term: string) => {
      const field = el.querySelector<HTMLInputElement>('#' + id)!;
      field.value = term;
      field.dispatchEvent(new Event('input'));
      harness.detectChanges();
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      harness.detectChanges();
      return field.value;
    };
    expect(choose('schoolId', 'thies')).toBe('École de Thiès');
    expect(el.querySelector('#programSearch')).toBeNull();
    expect(choose('programId', 'abc9')).toBe('Institut 9 · ABC9');
    choose('schoolId', 'thies');
    expect(el.querySelector<HTMLInputElement>('#programId')!.value).toBe('Institut 9 · ABC9');
    choose('schoolId', 'Institut 1');
    expect(el.querySelector('#programId')).toBeNull();
  });

  it('can retry the next page of schools without losing the course being entered', async () => {
    signInAdmin();
    const harness = await RouterTestingHarness.create('/courses');
    const el = harness.routeNativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    const schoolPage = (page: number) => http.expectOne(
      (r) => r.url.endsWith('/schools') && r.params.get('page') === String(page),
    );
    schoolPage(0).flush({ content: [{ id: 1, name: 'École A' }], number: 0, totalPages: 2 });
    harness.detectChanges();
    const name = el.querySelector<HTMLInputElement>('#name')!;
    name.value = 'Culture générale';
    name.dispatchEvent(new Event('input'));
    const load = () => el.querySelector<HTMLButtonElement>('app-course-program-picker button')!.click();
    schoolPage(1).flush(null, { status: 503, statusText: 'Unavailable' });
    harness.detectChanges();
    expect(el.querySelector('main [role=alert]')?.textContent).toContain('Réessayer');
    load();
    schoolPage(1).flush({ content: [{ id: 2, name: 'École B', programs: [] }], number: 1, totalPages: 2 });
    harness.detectChanges();
    const schools = el.querySelector<HTMLSelectElement>('#schoolId')!;
    expect(schools.options.length).toBe(3);
    schools.selectedIndex = 2;
    schools.dispatchEvent(new Event('change'));
    harness.detectChanges();
    expect(el.textContent).toContain('Aucune filière pour cette école.');
    expect(name.value).toBe('Culture générale');
    http.verify();
  });

  it('logs out from the shell', async () => {
    signInAdmin();
    const harness = await RouterTestingHarness.create('/moderation');
    (harness.routeNativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[data-logout]')!.click();
    await harness.fixture.whenStable();

    expect(TestBed.inject(TokenService).isAuthenticated()).toBeFalse();
    expect(TestBed.inject(Router).url).toContain('/login');
  });

  it('renders a 404 page for unknown urls', async () => {
    const harness = await RouterTestingHarness.create('/nope');
    expect((harness.routeNativeElement as HTMLElement).textContent).toContain('Page introuvable');
  });
});
