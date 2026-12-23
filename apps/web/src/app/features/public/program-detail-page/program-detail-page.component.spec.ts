import { TestBed } from '@angular/core/testing';
import { Provider, provideZonelessChangeDetection, RESPONSE_INIT, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { translocoOptions } from '@i18n/transloco.config';
import { LocaleService } from '@services/locale.service';
import { TokenService } from '@services/token.service';
import { WishlistService } from '@services/wishlist.service';
import { ProgramDetailPageComponent } from './program-detail-page.component';

describe('ProgramDetailPageComponent', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  const full = {
    id: 5,
    name: 'Computer Science',
    schoolId: 7,
    schoolName: 'ISI Dakar',
    description: 'Learn algorithms.\nThen build things.',
    level: 'MASTER',
    annualFee: 1500,
    annualFeeCurrency: 'EUR',
    availableSeats: 12,
    duration: 2,
    courses: [
      { id: 1, name: 'Algorithms', description: 'Sorting and graphs', durationHours: 42, semester: 3 },
      { id: 2, name: 'Databases' },
    ],
  };

  const el = () => harness.routeNativeElement as HTMLElement;
  const text = () => (el().textContent ?? '').replace(/\s+/g, ' ');
  const q = (sel: string) => el().querySelector(sel);
  const byId = (id: string) => q(`[data-testid="${id}"]`) as HTMLElement | null;
  const flat = (s: string | null | undefined) => (s ?? '').replace(/[\s  ]+/g, ' ').trim();

  async function settle(): Promise<void> {
    await harness.fixture.whenStable();
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  async function open(id: string, answer: unknown | 'skip' | { status: number }, lang: 'fr' | 'en' = 'en', extra: Provider[] = []) {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'programs/:id', component: ProgramDetailPageComponent }]),
        provideTransloco(translocoOptions),
        { provide: TokenService, useValue: { isAuthenticated: () => false, user: signal(null) } },
        ...extra,
      ],
    });
    await firstValueFrom(TestBed.inject(LocaleService).use(lang));
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl(`/programs/${id}`, ProgramDetailPageComponent);
    if (answer !== 'skip') {
      await Promise.resolve();
      respond(answer);
    }
    await navigation;
    await settle();
    if (answer !== 'skip' && answer && typeof answer === 'object' && 'id' in answer) {
      http.expectOne(`/api/v1/programs/${id}/recognitions?page=0&size=3`).flush({ content: [], number: 0, totalPages: 0, totalElements: 0 });
      await settle();
    }
  }

  function respond(answer: unknown) {
    const req = http.expectOne((r) => /\/programs\/\d+$/.test(r.url));
    if (answer && typeof answer === 'object' && 'status' in (answer as object)) {
      req.flush({ message: 'x' }, { status: (answer as { status: number }).status, statusText: 'err' });
    } else {
      req.flush(answer as object);
    }
  }

  it('keeps the programme and its school link on the catalogue gradient', async () => {
    await open('5', full);
    const cover = q('section');
    expect(cover?.querySelector('h1')?.textContent).toContain('Computer Science');
    expect(cover?.querySelector('a[href="/en/schools/7"]')?.textContent).toContain('ISI Dakar');
    const background = cover?.querySelector('[aria-hidden="true"]');
    expect(background && getComputedStyle(background).backgroundImage).toContain('radial-gradient');
  });

  it('identifies the programme listing separately without implying recognition or open admissions', async () => {
    const url = 'https://www.sencampus.com/formations/licence-professionnelle-genie-civil';
    await open('5', { ...full, catalogueSourceUrl: url }, 'fr');

    const listing = q('app-recognitions aside');
    expect(listing?.textContent).toContain('Source de la formation');
    expect(listing?.textContent).toContain('sencampus.com');
    expect(listing?.textContent).toContain('les admissions sont ouvertes');
    expect(listing?.querySelector('a')?.getAttribute('href')).toBe(url);
    expect(listing?.querySelector('a')?.getAttribute('rel')).toContain('noreferrer');
    expect(q('app-recognitions section')).toBeNull();
  });

  it('does not render an unsafe listing link', async () => {
    await open('5', { ...full, catalogueSourceUrl: 'javascript:alert(1)' });
    expect(q('app-recognitions aside')).toBeNull();
  });

  it('keeps programme details on a recognition error and retries only the official records', async () => {
    await open('5', 'skip');
    respond(full);
    await settle();
    http.expectOne('/api/v1/programs/5/recognitions?page=0&size=3').flush(null, { status: 503, statusText: 'Down' });
    await settle();
    expect(byId('program-name')?.textContent).toContain('Computer Science');
    expect(q('[role="alert"]')?.textContent).toContain('official records');
    (q('[role="alert"] button') as HTMLButtonElement).click();
    const source = 'https://www.lecames.org/diplome_cames/web/site/repertoire-simple';
    http.expectOne('/api/v1/programs/5/recognitions?page=0&size=3').flush({ number: 0, totalPages: 1, totalElements: 1, content: [
      {
        authority: 'CAMES', kind: 'RECOGNITION', reference: '2498', sourceUrl: source,
        startsAt: 2022, endsAt: null, scope: null, programName: full.name, programId: 5,
      },
    ] });
    await settle();
    const records = q('app-recognitions');
    expect(records?.textContent).toContain('whether admissions are open');
    expect(records?.textContent).toContain('Recognition');
    expect(records?.textContent).toContain('CAMES');
    expect(records?.textContent).toContain('2498');
    expect(records?.textContent).toContain('Select Senegal');
    expect(records?.textContent).toContain('2022');
    expect(records?.textContent).toContain('Expiry not specified');
    expect(records?.querySelector('a')?.getAttribute('href')).toBe(source);
    expect(records?.querySelector('a')?.getAttribute('rel')).toContain('noopener');
    expect(q('[role="alert"]')).toBeNull();
  });

  for (const [lang, label] of [['fr', 'Refus d’accréditation'], ['en', 'Accreditation refused']] as const) {
    it(`identifies a refused accreditation in ${lang}`, async () => {
      await open('5', 'skip', lang);
      respond(full);
      await settle();
      http.expectOne('/api/v1/programs/5/recognitions?page=0&size=3').flush({
        number: 0, totalPages: 1, totalElements: 1,
        content: [{
          authority: 'ANAQ-Sup', kind: 'REFUSAL', reference: '101', sourceUrl: 'https://anaqsup.sn/acreditations/',
          startsAt: 2023, endsAt: null, scope: null, programName: full.name, programId: 5,
        }],
      });
      await settle();
      expect(q('app-recognitions h3')?.textContent).toContain(label);
    });
  }

  it('cancels stale requests and hides the section when no record is available', async () => {
    await open('5', 'skip');
    respond(full);
    await settle();
    const previous = http.expectOne('/api/v1/programs/5/recognitions?page=0&size=3');
    await harness.navigateByUrl('/programs/6', ProgramDetailPageComponent);
    respond({ ...full, id: 6 });
    await settle();
    expect(previous.cancelled).toBeTrue();
    http.expectOne('/api/v1/programs/6/recognitions?page=0&size=3').flush({ content: [], number: 0, totalPages: 0, totalElements: 0 });
    await settle();
    expect(q('app-recognitions section')).toBeNull();
    expect(q('[role="alert"]')).toBeNull();
  });

  it('shows a subject cover when the programme has no photo', async () => {
    await open('5', { ...full, name: 'Médecine' });
    expect(q('img[alt=""]')?.getAttribute('src')).toBe('/covers/health.webp');
  });

  afterEach(() => http?.verify());

  describe('wishlist heart', () => {
    let load: jasmine.Spy;
    const wishlistStub = (available: boolean, signedIn = true): Provider[] => {
      load = jasmine.createSpy('load');
      return [
        { provide: TokenService, useValue: { user: () => (signedIn ? { id: 9 } : null), isAuthenticated: () => signedIn } },
        {
          provide: WishlistService,
          useValue: {
            available: () => available,
            load,
            hasProgram: () => false,
            isProgramPending: () => false,
            toggleProgram: () => undefined,
          },
        },
      ];
    };
    const heart = () => byId('program-wishlist-toggle');

    it('puts the heart in the header and loads the list once for a student', async () => {
      await open('5', full, 'en', wishlistStub(true));

      expect(heart()).not.toBeNull();
      expect(heart()?.closest('section')).toBe(byId('program-name')!.closest('section')!);
      expect(load).toHaveBeenCalledTimes(1);
    });

    it('shows no heart and does not load the list for an expert', async () => {
      await open('5', full, 'en', wishlistStub(false));

      expect(heart()).toBeNull();
      expect(load).not.toHaveBeenCalled();
    });

    it('keeps the heart for an anonymous visitor, who is invited to sign in', async () => {
      await open('5', full, 'en', wishlistStub(false, false));

      expect(heart()).not.toBeNull();
      expect(load).not.toHaveBeenCalled();
    });
  });

  it('shows name, school link, description, level, fee, seats and courses with their description', async () => {
    await open('5', full);

    expect(byId('program-name')?.textContent).toContain('Computer Science');
    expect(q('a[href="/en/schools/7"]')?.textContent).toContain('ISI Dakar');
    expect(byId('program-description')?.textContent).toContain('Learn algorithms.');
    expect(flat(byId('program-level')?.textContent)).toContain('Master');
    expect(flat(byId('program-fee')?.textContent)).toContain('€1,500');
    expect(flat(byId('program-seats')?.textContent)).toContain('12 places available');
    const courses = Array.from(el().querySelectorAll('[data-testid="course-item"]'));
    expect(courses.length).toBe(2);
    expect(courses[0].textContent).toContain('Algorithms');
    expect(courses[0].textContent).toContain('Sorting and graphs');
    expect(flat(courses[0].textContent)).toContain('42 h · Semester 3');
    expect(courses[1].textContent).not.toContain('Semester');
    expect(courses[1].textContent).toContain('Databases');
  });

  it('renders in French: translated level, euro format of the language and plural', async () => {
    await open('5', { ...full, level: 'LICENCE', availableSeats: 1 }, 'fr');

    expect(flat(byId('program-level')?.textContent)).toContain('Licence');
    expect(flat(byId('program-fee')?.textContent)).toMatch(/1 500(,00)? €/);
    expect(flat(byId('program-seats')?.textContent)).toContain('1 place disponible');
  });

  it('shows legacy amounts in FCFA without rounding away decimals', async () => {
    await open('5', { ...full, annualFee: 1250.5, annualFeeCurrency: undefined }, 'fr');
    expect(flat(byId('program-fee')?.textContent)).toContain('Frais annuels');
    expect(flat(byId('program-fee')?.textContent)).toContain('1 250,50 FCFA');
  });

  it('shows a zero fee in US dollars', async () => {
    await open('5', { ...full, annualFee: 0, annualFeeCurrency: 'USD' });
    expect(flat(byId('program-fee')?.textContent)).toContain('USD 0');
  });

  it('labels a missing annual fee in French without inventing a price', async () => {
    await open('5', { ...full, annualFee: null }, 'fr');
    expect(flat(byId('program-fee')?.textContent)).toBe('Frais annuels Non renseigné');
  });

  it('keeps the annual fee visible when other optional fields are missing', async () => {
    await open('5', { id: 5, name: 'Bare' });

    expect(byId('program-name')?.textContent).toContain('Bare');
    for (const id of ['program-description', 'program-level', 'program-seats', 'program-courses', 'program-school']) {
      expect(byId(id)).withContext(id).toBeNull();
    }
    expect(flat(byId('program-fee')?.textContent)).toBe('Annual fee Not provided');
  });

  it('shows 0 seats as full', async () => {
    await open('5', { ...full, availableSeats: 0 });
    expect(flat(byId('program-seats')?.textContent)).toContain('Full');
  });

  it('keeps the description as plain text: markup and URLs create no element', async () => {
    const payload = '<script>alert(1)</script><img src=x onerror="alert(2)"> https://evil.example/x';
    await open('5', {
      ...full,
      description: payload,
      courses: [{ id: 1, name: 'C', description: payload }],
    });

    for (const box of [byId('program-description')!, byId('course-item')!]) {
      expect(box.textContent).toContain('<script>alert(1)</script>');
      expect(box.textContent).toContain('<img src=x onerror="alert(2)">');
      expect(box.querySelector('script, img, a')).toBeNull();
    }
    expect(byId('program-description')?.classList.contains('whitespace-pre-line')).toBeTrue();
    expect(byId('program-description')?.children.length).toBe(0);
  });

  it('shows a not-found message with a link to the programmes and no retry when the program does not exist', async () => {
    await open('5', { status: 404 });

    expect(byId('program-not-found')?.textContent).toContain('Programme not found');
    expect(q('[role="alert"]')).toBeNull();
    expect(q('[data-testid="program-not-found"] button')).toBeNull();
    expect(byId('program-name')).toBeNull();
    expect(q('[data-testid="program-not-found"] a')?.getAttribute('href')).toBe('/en/programs');
  });

  it('puts the program name in the page title once loaded', async () => {
    await open('5', full);
    expect(TestBed.inject(Title).getTitle()).toBe('Computer Science | MeetStudent');
  });

  it('answers HTTP 404 on the server when the API says the program does not exist', async () => {
    const responseInit: ResponseInit = { status: 200 };
    await open('5', { status: 404 }, 'en', [{ provide: RESPONSE_INIT, useValue: responseInit }]);
    expect(responseInit.status).toBe(404);
  });

  it('keeps HTTP 200 on the server when the API merely fails', async () => {
    const responseInit: ResponseInit = { status: 200 };
    await open('5', { status: 500 }, 'en', [{ provide: RESPONSE_INIT, useValue: responseInit }]);
    expect(responseInit.status).toBe(200);
    expect(q('[role="alert"] button')).not.toBeNull();
    expect(byId('program-not-found')).toBeNull();
  });

  it('shows the error state when the API fails', async () => {
    await open('5', { status: 500 });

    expect(q('[role="alert"]')).not.toBeNull();
  });

  for (const bad of ['1e3', '0x10', '0', '12345678901', '1.5', 'abc']) {
    it(`treats the id "${bad}" as not found without calling the API, with HTTP 404 on the server`, async () => {
      const responseInit: ResponseInit = { status: 200 };
      await open(bad, 'skip', 'en', [{ provide: RESPONSE_INIT, useValue: responseInit }]);

      expect(byId('program-not-found')).not.toBeNull();
      expect(q('[role="alert"]')).toBeNull();
      expect(responseInit.status).toBe(404);
      http.expectNone(() => true);
    });
  }

  it('shows a loading state while the program is pending', async () => {
    await open('5', 'skip');

    expect(q('[aria-busy="true"]')).not.toBeNull();
    respond(full);
  });
});
