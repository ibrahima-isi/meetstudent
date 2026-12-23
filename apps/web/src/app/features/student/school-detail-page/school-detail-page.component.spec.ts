import { TestBed } from '@angular/core/testing';
import { computed, provideZonelessChangeDetection, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, withComponentInputBinding, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Title } from '@angular/platform-browser';
import { firstValueFrom, of, Subject, throwError, NEVER } from 'rxjs';
import { provideTransloco, TranslocoService } from '@jsverse/transloco';
import { translocoOptions } from '@i18n/transloco.config';
import { School, Program, Course } from '@models/entities';
import { SchoolService } from '@services/school.service';
import { TokenService } from '@services/token.service';
import { UserService } from '@services/user.service';
import { RatingService } from '@services/rating.service';
import { LocaleService } from '@services/locale.service';
import { WishlistService } from '@services/wishlist.service';
import { SchoolDetailPageComponent } from './school-detail-page.component';

describe('SchoolDetailPageComponent', () => {
  let schoolServiceSpy: jasmine.SpyObj<SchoolService>;
  let ratingServiceSpy: jasmine.SpyObj<RatingService>;
  let userServiceSpy: jasmine.SpyObj<UserService>;
  let authenticated: ReturnType<typeof signal<boolean>>;
  let currentUser: ReturnType<typeof signal<{ id: number; role: { name: string }; expertStatus?: 'PENDING' | 'APPROVED' | 'REJECTED' } | null>>;
  let locale: ReturnType<typeof signal<'fr' | 'en'>>;
  let harness: RouterTestingHarness;
  let wishlist: {
    available: () => boolean;
    schools: ReturnType<typeof signal<School[]>>;
    error: ReturnType<typeof signal<boolean>>;
    load: jasmine.Spy;
    toggle: jasmine.Spy;
    has: (id: number) => boolean;
    hasProgram: (id: number) => boolean;
    isProgramPending: (id: number) => boolean;
    toggleProgram: jasmine.Spy;
    isPending: (id: number) => boolean;
    dismissError: jasmine.Spy;
  };

  const mockSchool: School = {
    id: 7,
    name: 'Test School',
    type: 'University',
    address: { location: 'Loc', city: 'City', country: 'Country' },
    description: 'Desc',
    tags: [{ id: 1, name: 'Tag1' }],
  };

  /**
   * Navigating for real rather than calling `setInput`: the point of the route
   * is that `/schools/:id` renders with no prior navigation, so the id has to
   * arrive through `withComponentInputBinding()` the way it does in the app.
   */
  async function renderAt(url: string): Promise<SchoolDetailPageComponent> {
    harness = await RouterTestingHarness.create();
    return harness.navigateByUrl(url, SchoolDetailPageComponent);
  }

  beforeEach(() => {
    schoolServiceSpy = jasmine.createSpyObj('SchoolService', ['getSchool']);
    ratingServiceSpy = jasmine.createSpyObj('RatingService', [
      'rateSchool',
      'rateProgram',
      'rateCourse',
    ]);
    userServiceSpy = jasmine.createSpyObj('UserService', ['refreshSessionUser']);
    userServiceSpy.refreshSessionUser.and.returnValue(of(null));
    authenticated = signal(true);
    currentUser = signal<{ id: number; role: { name: string } } | null>({ id: 3, role: { name: 'ROLE_STUDENT' } });
    const saved = signal<School[]>([]);
    wishlist = {
      available: computed(() => currentUser()?.role?.name === 'ROLE_STUDENT'),
      schools: saved,
      error: signal(false),
      load: jasmine.createSpy('load'),
      toggle: jasmine.createSpy('toggle'),
      has: (id: number) => saved().some((s) => s.id === id),
      hasProgram: () => false,
      isProgramPending: () => false,
      toggleProgram: jasmine.createSpy('toggleProgram'),
      isPending: () => false,
      dismissError: jasmine.createSpy('dismissError'),
    };
    locale = signal<'fr' | 'en'>('fr');

    schoolServiceSpy.getSchool.and.returnValue(of(mockSchool));

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(
          [{ path: 'schools/:id', component: SchoolDetailPageComponent }],
          withComponentInputBinding(),
        ),
        { provide: SchoolService, useValue: schoolServiceSpy },
        { provide: RatingService, useValue: ratingServiceSpy },
        { provide: UserService, useValue: userServiceSpy },
        { provide: TokenService, useValue: { isAuthenticated: authenticated, user: currentUser } },
        { provide: WishlistService, useValue: wishlist },
        { provide: LocaleService, useValue: { active: locale } },
        provideTransloco(translocoOptions),
      ],
    });
  });

  it('distinguishes the archived school listing from a sourced decision', async () => {
    const http = TestBed.inject(HttpTestingController);
    await firstValueFrom(TestBed.inject(TranslocoService).load('fr'));
    const url = 'https://web.archive.org/web/20250502195732id_/https://mesrisenegal.sn/epes.pdf#page=2';
    const school = { ...mockSchool, catalogueSourceUrl: url };
    schoolServiceSpy.getSchool.and.returnValue(of(school));
    await renderAt('/schools/7');
    await harness.fixture.whenStable();
    http.expectOne('/api/v1/schools/7/recognitions?page=0&size=3').flush({ number: 0, totalPages: 1, totalElements: 1, content: [{
      authority: 'MESRI', kind: 'APPROVAL', reference: 'AP-2017', sourceUrl: url,
      startsAt: 2017, endsAt: null, scope: 'Licence en droit', programId: null, programName: null,
    }] });
    await harness.fixture.whenStable();
    const panel = harness.routeNativeElement!.querySelector('app-recognitions')!;
    expect(panel.querySelector('aside a')?.getAttribute('href')).toBe(url);
    expect(panel.querySelector('aside')?.textContent).toContain('Source de l’établissement');
    expect(panel.querySelector('aside')?.textContent).toContain('archive');
    expect(panel.querySelector('section')?.textContent).toContain('AP-2017');
    expect(panel.textContent?.match(/les admissions sont ouvertes/g)?.length).toBe(1);
    http.verify();
  });

  it('shows institutional acts and names the only programme covered by an accreditation', async () => {
    const http = TestBed.inject(HttpTestingController);
    await firstValueFrom(TestBed.inject(TranslocoService).load('fr'));
    await renderAt('/schools/7');
    await harness.fixture.whenStable();
    const source = 'https://web.archive.org/web/20250502195732id_/https://mesrisenegal.sn/liste.pdf#page=5';
    http.expectOne('/api/v1/schools/7/recognitions?page=0&size=3').flush({ number: 0, totalPages: 1, totalElements: 2, content: [
      {
        authority: 'MESRI', kind: 'APPROVAL', reference: 'AP-2017', sourceUrl: source,
        startsAt: 2017, endsAt: null, scope: 'Licence en droit', programId: null, programName: null,
      },
      {
        authority: 'ANAQ-Sup', kind: 'ACCREDITATION', reference: '7394',
        sourceUrl: 'https://anaqsup.sn/acreditations/', startsAt: 2026, endsAt: null,
        scope: null, programId: 13, programName: 'Doctorat en éducation',
      },
    ] });
    await harness.fixture.whenStable();
    const page = harness.routeNativeElement!;
    const records = page.querySelectorAll('app-recognitions li');
    expect(records.length).toBe(2);
    expect(page.querySelector('app-recognitions')?.textContent).toContain('les admissions sont ouvertes');
    expect(records[0].textContent).toContain('Agrément');
    expect(records[0].textContent).toContain('MESRI');
    expect(records[0].textContent).toContain('AP-2017');
    expect(records[0].textContent).toContain('Source archivée');
    expect(records[0].textContent).toContain('2017');
    expect(records[0].textContent).toContain('Échéance non précisée');
    expect(records[0].textContent).toContain('Licence en droit');
    expect(records[0].querySelector('a')?.getAttribute('href')).toBe(source);
    expect(records[1].textContent).toContain('Accréditation');
    expect(records[1].textContent).toContain('ANAQ-Sup');
    expect(records[1].textContent).toContain('Échéance non précisée');
    expect(records[1].querySelector('a[href="/fr/programs/13"]')?.textContent).toContain('Doctorat en éducation');
    http.verify();
  });

  it('loads more decisions on demand and retries only the failed page', async () => {
    const http = TestBed.inject(HttpTestingController);
    await firstValueFrom(TestBed.inject(TranslocoService).load('fr'));
    await renderAt('/schools/7');
    await harness.fixture.whenStable();
    const records = [1, 2, 3, 4].map((id) => ({
      authority: 'MESRI', kind: 'AUTHORIZATION', reference: `HA-${id}`,
      sourceUrl: 'https://mesrisenegal.sn/liste.pdf', startsAt: null, endsAt: 2027,
      scope: null, programId: null, programName: null,
    }));
    http.expectOne('/api/v1/schools/7/recognitions?page=0&size=3').flush({
      content: records.slice(0, 3), number: 0, totalPages: 2, totalElements: 4,
    });
    await harness.fixture.whenStable();
    const panel = harness.routeNativeElement!.querySelector('app-recognitions')!;
    expect(panel.querySelectorAll('li').length).toBe(3);
    panel.querySelector<HTMLButtonElement>('button')!.click();
    const nextPage = '/api/v1/schools/7/recognitions?page=1&size=3';
    http.expectOne(nextPage).flush(null, { status: 503, statusText: 'Down' });
    await harness.fixture.whenStable();
    expect(panel.querySelectorAll('li').length).toBe(3);
    panel.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    http.expectOne(nextPage).flush({ content: records.slice(3), number: 1, totalPages: 2, totalElements: 4 });
    await harness.fixture.whenStable();
    expect(panel.querySelectorAll('li').length).toBe(4);
    expect(panel.querySelector('button')).toBeNull();
    expect(panel.textContent).toContain('Habilitation');
    expect(panel.textContent).toContain('Année de décision non précisée');
    expect(panel.textContent).toContain('Échéance en 2027');
    http.verify();
  });

  it('loads the school named by the URL, with no input from a parent', async () => {
    const component = await renderAt('/schools/7');

    expect(schoolServiceSpy.getSchool).toHaveBeenCalledWith(7);
    expect(component.school()?.name).toBe('Test School');
  });

  it('keeps the requested school, programmes and title when the previous school answers late', async () => {
    TestBed.overrideProvider(SchoolService, { useFactory: () => new SchoolService() });
    const http = TestBed.inject(HttpTestingController);
    await firstValueFrom(TestBed.inject(TranslocoService).load('fr'));
    await renderAt('/schools/7');
    const previous = http.expectOne('/api/v1/schools/7');

    await harness.navigateByUrl('/schools/8', SchoolDetailPageComponent);
    http.expectOne('/api/v1/schools/8').flush({
      ...mockSchool, id: 8, name: 'School Eight', programs: [{ id: 23, name: 'Computing' }],
    });
    if (!previous.cancelled) previous.flush({ ...mockSchool, programs: [{ id: 24, name: 'History' }] });
    await harness.fixture.whenStable();

    http.expectOne('/api/v1/schools/8/recognitions?page=0&size=3').flush({ content: [], number: 0, totalPages: 0, totalElements: 0 });
    expect(harness.routeNativeElement?.textContent).toContain('School Eight');
    expect(harness.routeNativeElement?.textContent).toContain('Computing');
    expect(harness.routeNativeElement?.textContent).not.toContain('History');
    expect(TestBed.inject(Title).getTitle()).toBe('School Eight | MeetStudent');
    http.verify();
  });

  it('treats an empty programme list as final without loading the global catalogue', async () => {
    schoolServiceSpy.getSchool.and.returnValue(of({ ...mockSchool, programs: [] }));
    await renderAt('/schools/7');

    TestBed.inject(HttpTestingController).expectNone(request => request.url === '/api/v1/programs');
  });

  it('leaves the previous courses and delayed rating behind when changing schools', async () => {
    TestBed.overrideProvider(SchoolService, { useFactory: () => new SchoolService() });
    TestBed.overrideProvider(RatingService, { useFactory: () => new RatingService() });
    const http = TestBed.inject(HttpTestingController);
    await firstValueFrom(TestBed.inject(TranslocoService).load('fr'));
    await renderAt('/schools/7');
    http.expectOne('/api/v1/schools/7').flush({
      ...mockSchool, programs: [{ id: 5, name: 'Computing', courses: [{ id: 9, name: 'Algorithms' }] }],
    });
    await harness.fixture.whenStable();
    http.expectOne('/api/v1/schools/7/recognitions?page=0&size=3').flush({ content: [], number: 0, totalPages: 0, totalElements: 0 });
    const page = harness.routeNativeElement!;
    page.querySelectorAll<HTMLButtonElement>('[data-testid="school-rating"] app-star-rating button')[3].click();
    await harness.fixture.whenStable();
    page.querySelector<HTMLButtonElement>('[data-testid="school-rating"] textarea + button')!.click();
    http.expectOne('/api/v1/school-rates').flush({ note: 4 });
    const previousRating = http.expectOne('/api/v1/schools/7');
    page.querySelector<HTMLButtonElement>('[data-testid="programme-apply"] + button')!.click();
    await harness.fixture.whenStable();
    expect(page.textContent).toContain('Algorithms');

    await harness.navigateByUrl('/schools/8', SchoolDetailPageComponent);
    http.expectOne('/api/v1/schools/8').flush({ ...mockSchool, id: 8, name: 'School Eight', rating: 3 });
    if (!previousRating.cancelled) previousRating.flush({ ...mockSchool, rating: 4.5 });
    await harness.fixture.whenStable();

    http.expectOne('/api/v1/schools/8/recognitions?page=0&size=3').flush({ content: [], number: 0, totalPages: 0, totalElements: 0 });
    expect(page.querySelector('[data-testid="school-aggregate"]')?.textContent?.trim()).toBe('3');
    expect(page.textContent).not.toContain('Algorithms');
    http.verify();
  });

  it('ignores an old aggregate after leaving and returning to the same school', async () => {
    TestBed.overrideProvider(SchoolService, { useFactory: () => new SchoolService() });
    TestBed.overrideProvider(RatingService, { useFactory: () => new RatingService() });
    const http = TestBed.inject(HttpTestingController);
    await firstValueFrom(TestBed.inject(TranslocoService).load('fr'));
    await renderAt('/schools/7');
    http.expectOne('/api/v1/schools/7').flush({ ...mockSchool, averageRate: 2 });
    await harness.fixture.whenStable();
    http.expectOne('/api/v1/schools/7/recognitions?page=0&size=3').flush({ content: [], number: 0, totalPages: 0, totalElements: 0 });
    const page = harness.routeNativeElement!;
    page.querySelectorAll<HTMLButtonElement>('[data-testid="school-rating"] app-star-rating button')[3].click();
    await harness.fixture.whenStable();
    page.querySelector<HTMLButtonElement>('[data-testid="school-rating"] textarea + button')!.click();
    http.expectOne('/api/v1/school-rates').flush({ note: 4 });
    const oldAggregate = http.expectOne('/api/v1/schools/7');

    await harness.navigateByUrl('/schools/8', SchoolDetailPageComponent);
    http.expectOne('/api/v1/schools/8').flush({ ...mockSchool, id: 8, name: 'School Eight' });
    await harness.navigateByUrl('/schools/7', SchoolDetailPageComponent);
    http.expectOne('/api/v1/schools/7').flush({ ...mockSchool, averageRate: 4.6 });
    if (!oldAggregate.cancelled) oldAggregate.flush({ ...mockSchool, averageRate: 3.5 });
    await harness.fixture.whenStable();

    http.expectOne('/api/v1/schools/7/recognitions?page=0&size=3').flush({ content: [], number: 0, totalPages: 0, totalElements: 0 });
    expect(page.querySelector('[data-testid="school-aggregate"]')?.textContent?.trim()).toBe('4.6');
    http.verify();
  });

  it('puts the school name in the page title', async () => {
    await renderAt('/schools/7');

    expect(TestBed.inject(Title).getTitle()).toBe('Test School | MeetStudent');
  });

  it('sends an authenticated visitor back to the localised home', async () => {
    const component = await renderAt('/schools/7');
    const navigate = spyOn(TestBed.inject(Router), 'navigate');

    component.goBack();

    expect(navigate).toHaveBeenCalledWith(['/', 'fr', 'home']);
  });

  it('sends an anonymous visitor back to the localised landing page', async () => {
    authenticated.set(false);
    const component = await renderAt('/schools/7');
    const navigate = spyOn(TestBed.inject(Router), 'navigate');

    component.goBack();

    expect(navigate).toHaveBeenCalledWith(['/', 'fr']);
  });

  it('takes the login prompt to the localised login screen', async () => {
    authenticated.set(false);
    const component = await renderAt('/schools/7');
    const navigate = spyOn(TestBed.inject(Router), 'navigate');

    component.handleLoginClick();

    expect(navigate).toHaveBeenCalledWith(['/', 'fr', 'login']);
    expect(component.showLoginPrompt()).toBeFalse();
  });

  it('opens the courses modal for a program', async () => {
    const mockProgram: Program = { id: 1, name: 'Prog 1', duration: 3, courses: [{ id: 1, name: 'Course 1' } as Course] };

    const component = await renderAt('/schools/7');
    component.openCoursesModal(mockProgram);

    expect(component.showCoursesModal()).toBeTrue();
    expect(component.selectedProgram()).toEqual(mockProgram);
    // The school response embeds programs[].courses: no extra request.
    expect(component.courses()).toEqual(mockProgram.courses!);
  });

  it('shows an empty course list for a program without courses', async () => {
    const component = await renderAt('/schools/7');
    component.openCoursesModal({ id: 2, name: 'Prog 2', duration: 1 });

    expect(component.courses()).toEqual([]);
  });

  it('closes the courses modal', async () => {
    const component = await renderAt('/schools/7');
    component.showCoursesModal.set(true);

    component.closeCoursesModal();

    expect(component.showCoursesModal()).toBeFalse();
    expect(component.selectedProgram()).toBeNull();
  });

  it('has no theme toggle (the shell navbar has it) but keeps the back button and the heart', async () => {
    const transloco = TestBed.inject(TranslocoService);
    await firstValueFrom(transloco.load('fr'));
    transloco.setActiveLang('fr');
    await renderAt('/schools/7');
    harness.detectChanges();
    const root = harness.routeNativeElement as HTMLElement;

    expect(root.querySelector('app-theme-toggle')).toBeNull();
    expect(root.textContent).toMatch(/Retour|Back/);
    expect(root.querySelector('[data-testid="wishlist-toggle"]')).not.toBeNull();
  });

  it('clears the dock above the loading block', async () => {
    const transloco = TestBed.inject(TranslocoService);
    await firstValueFrom(transloco.load('fr'));
    transloco.setActiveLang('fr');
    schoolServiceSpy.getSchool.and.returnValue(NEVER);
    await renderAt('/schools/7');
    harness.detectChanges();

    const block = harness.routeNativeElement?.querySelector('[role="status"]');
    expect(block?.classList.contains('pt-24')).toBeTrue();
  });

  describe('wishlist', () => {
    const button = () => harness.routeNativeElement?.querySelector('[data-testid="wishlist-toggle"]') as HTMLButtonElement | null;
    async function settle() {
      harness.detectChanges();
      await harness.fixture.whenStable();
    }
    beforeEach(async () => {
      locale.set('en');
      const transloco = TestBed.inject(TranslocoService);
      await firstValueFrom(transloco.load('en'));
      transloco.setActiveLang('en');
    });

    it('loads the wishlist from the API when an authenticated visitor opens the page', async () => {
      await renderAt('/schools/7');

      expect(wishlist.load).toHaveBeenCalled();
    });

    describe('programme hearts', () => {
      const heart = () => harness.routeNativeElement?.querySelector('[data-testid="program-wishlist-toggle"]') as HTMLButtonElement | null;
      const withProgramme = () =>
        schoolServiceSpy.getSchool.and.returnValue(of({ ...mockSchool, programs: [{ id: 21, name: 'Licence Info' } as Program] }));

      it('lets a student save a programme from the list', async () => {
        withProgramme();
        await renderAt('/schools/7');
        await settle();

        heart()!.click();

        expect(wishlist.toggleProgram).toHaveBeenCalledWith(jasmine.objectContaining({ id: 21 }));
      });

      it('shows no programme heart to an expert', async () => {
        currentUser.set({ id: 4, role: { name: 'ROLE_EXPERT' } });
        withProgramme();
        await renderAt('/schools/7');
        await settle();

        expect(heart()).toBeNull();
      });
    });

    it('shows no student heart or wishlist load to an expert', async () => {
      currentUser.set({ id: 4, role: { name: 'ROLE_EXPERT' } });
      await renderAt('/schools/7');
      await settle();

      expect(button()).toBeNull();
      expect(wishlist.load).not.toHaveBeenCalled();
      expect(wishlist.toggle).not.toHaveBeenCalled();
    });

    it('offers to add a school that is not wishlisted, and toggles it on click', async () => {
      await renderAt('/schools/7');
      await settle();

      expect(button()?.getAttribute('aria-pressed')).toBe('false');
      button()?.click();

      expect(wishlist.toggle).toHaveBeenCalledWith(jasmine.objectContaining({ id: 7 }));
    });

    it('shows the pressed state for a school already wishlisted', async () => {
      wishlist.schools.set([mockSchool]);
      await renderAt('/schools/7');
      await settle();

      expect(button()?.getAttribute('aria-pressed')).toBe('true');
    });

    it('asks an anonymous visitor to sign in instead of toggling', async () => {
      authenticated.set(false);
      const component = await renderAt('/schools/7');
      await settle();

      button()?.click();

      expect(wishlist.toggle).not.toHaveBeenCalled();
      expect(component.showLoginPrompt()).toBeTrue();
    });

    it('tells the visitor when the update failed (the service has rolled it back)', async () => {
      wishlist.error.set(true);
      await renderAt('/schools/7');
      await settle();

      expect(harness.routeNativeElement?.querySelector('[role="alert"][data-testid="wishlist-error"]')).not.toBeNull();
    });
  });

  describe('translations', () => {
    const programs = [
      { id: 1, name: 'Prog A', duration: 3, availableSeats: 5, school: { id: 7 } },
      { id: 2, name: 'Prog B', duration: 1, availableSeats: 1, school: { id: 7 } },
    ] as Program[];

    beforeEach(() => {
      schoolServiceSpy.getSchool.and.returnValue(of({ ...mockSchool, programs }));
    });

    async function renderIn(lang: 'fr' | 'en'): Promise<string> {
      locale.set(lang);
      const transloco = TestBed.inject(TranslocoService);
      await firstValueFrom(transloco.load(lang));
      transloco.setActiveLang(lang);
      await renderAt('/schools/7');
      harness.detectChanges();
      await harness.fixture.whenStable();
      return harness.routeNativeElement?.textContent ?? '';
    }

    it('renders in French, with French plurals', async () => {
      const text = await renderIn('fr');

      expect(text).toContain('Retour');
      expect(text).toContain('Formations recensées (2)');
      expect(text).toContain('3 ans');
      expect(text).toContain('1 an');
      expect(text).toContain('5 places disponibles');
      expect(text).toContain('1 place disponible');
    });

    it('offers no sort by available places, since no capacity data exists', async () => {
      await renderIn('en');

      expect(harness.routeNativeElement?.querySelector('option[value="places"]')).toBeNull();
      expect(harness.routeNativeElement?.textContent).not.toContain('Sort by available places');
    });

    it('renders in English, with English plurals', async () => {
      const text = await renderIn('en');

      expect(text).toContain('Back');
      expect(text).toContain('Listed programmes (2)');
      expect(text).toContain('3 years');
      expect(text).toContain('1 year');
      expect(text).toContain('5 places available');
      expect(text).toContain('1 place available');
    });

    it('falls back to translated copy when the API sends no type or description', async () => {
      schoolServiceSpy.getSchool.and.returnValue(
        of({ id: 7, name: 'Bare', address: { location: 'Loc', city: 'City', country: 'Country' } }),
      );
      const text = await renderIn('en');

      const badge = harness.routeNativeElement?.querySelector('span.inline-block');
      expect(badge?.textContent?.trim()).toBe('School');
      expect(text).toContain('No description available');
      expect(text).not.toContain('Établissement');
    });

    for (const { location, city, country, header, lines } of [
      { location: null, city: 'Dakar', country: 'Sénégal', header: 'Dakar', lines: ['Dakar, Sénégal'] },
      { location: 'Fann', city: 'Dakar', country: 'Sénégal', header: 'Fann, Dakar', lines: ['Fann', 'Dakar, Sénégal'] },
      { location: 'Fann', city: '  ', country: 'Sénégal', header: 'Fann', lines: ['Fann', 'Sénégal'] },
      { location: '', city: 'Dakar', country: '', header: 'Dakar', lines: ['Dakar'] },
      { location: '', city: '', country: 'Sénégal', header: undefined, lines: ['Sénégal'] },
    ]) {
      it(`only separates populated address fields for ${JSON.stringify([location, city, country])}`, async () => {
        const address = { location, city, country } as School['address'];
        schoolServiceSpy.getSchool.and.returnValue(of({ ...mockSchool, address }));
        await renderIn('fr');

        const page = harness.routeNativeElement!;
        expect(page.querySelector('h1 + div span')?.textContent?.trim()).toBe(header);
        const details = page.querySelectorAll('[data-testid="school-address"] p + p');
        expect(Array.from(details, line => line.textContent?.trim())).toEqual(lines);
      });
    }

    it('renders a school the API sends without an address', async () => {
      // A JPA @Embeddable whose columns are all null is serialised as `address: null`.
      schoolServiceSpy.getSchool.and.returnValue(
        of({ id: 7, name: 'No address', address: null } as unknown as School),
      );
      const text = await renderIn('en');

      expect(text).toContain('No address');
      expect(harness.routeNativeElement?.querySelector('[data-testid="school-address"]')).toBeNull();
    });
  });
  describe('data states', () => {
    const text = () => harness.routeNativeElement?.textContent ?? '';
    const q = (sel: string) => harness.routeNativeElement?.querySelector(sel) ?? null;

    async function settle() {
      harness.detectChanges();
      await harness.fixture.whenStable();
    }

    beforeEach(async () => {
      const transloco = TestBed.inject(TranslocoService);
      await firstValueFrom(transloco.load('en'));
      transloco.setActiveLang('en');
      locale.set('en');
    });

    it('shows a loading state while the school is being fetched', async () => {
      schoolServiceSpy.getSchool.and.returnValue(new Subject<School>());
      await renderAt('/schools/7');
      await settle();

      expect(q('[aria-busy="true"]')).not.toBeNull();
      expect(q('app-error-state')).toBeNull();
    });

    it('shows an error state with retry when the school cannot be loaded', async () => {
      schoolServiceSpy.getSchool.and.returnValue(throwError(() => new Error('down')));
      await renderAt('/schools/7');
      await settle();

      expect(q('app-error-state')).not.toBeNull();
      expect(q('[aria-busy="true"]')).toBeNull();
    });

    it('re-fetches the school when retry is pressed', async () => {
      schoolServiceSpy.getSchool.and.returnValue(throwError(() => new Error('down')));
      await renderAt('/schools/7');
      await settle();
      schoolServiceSpy.getSchool.and.returnValue(of(mockSchool));

      (q('app-error-state button') as HTMLButtonElement).click();
      await settle();

      expect(schoolServiceSpy.getSchool).toHaveBeenCalledTimes(2);
      expect(q('app-error-state')).toBeNull();
      expect(text()).toContain('Test School');
    });

    it('shows a translated empty message when the school has no programmes', async () => {
      await renderAt('/schools/7');
      await settle();

      expect(q('app-error-state')).toBeNull();
      expect(text()).toContain('No programmes are listed for this school yet');
    });
  });

  describe('rating', () => {
    const q = (sel: string) => harness.routeNativeElement?.querySelector(sel) ?? null;
    const qa = (sel: string) => harness.routeNativeElement?.querySelectorAll(sel) ?? [];
    const progs = [{ id: 5, name: 'Prog', duration: 3, school: { id: 7 } }] as Program[];
    async function settle() {
      harness.detectChanges();
      await harness.fixture.whenStable();
    }
    async function render() {
      schoolServiceSpy.getSchool.and.returnValue(of({ ...mockSchool, programs: progs }));
      const component = await renderAt('/schools/7');
      await settle();
      return component;
    }
    /** Stars of the school widget, in the sidebar. */
    const schoolStars = () => qa('[data-testid="school-rating"] app-star-rating button');

    beforeEach(async () => {
      const transloco = TestBed.inject(TranslocoService);
      await firstValueFrom(transloco.load('en'));
      transloco.setActiveLang('en');
      locale.set('en');
    });

    it('lets a student rate the school but shows no programme rating controls', async () => {
      await render();

      expect(q('[data-testid="school-rating"] app-star-rating')).not.toBeNull();
      expect(q('[data-testid="programme-rating"]')).toBeNull();
    });

    it('lets an expert rate the school and its programmes', async () => {
      currentUser.set({ id: 4, role: { name: 'ROLE_EXPERT' } });
      await render();

      expect(q('[data-testid="school-rating"] app-star-rating')).not.toBeNull();
      expect(q('[data-testid="programme-rating"] app-star-rating')).not.toBeNull();
    });

    it('explains to a pending expert why programme rating is unavailable, while the school stays ratable', async () => {
      currentUser.set({ id: 4, role: { name: 'ROLE_EXPERT' }, expertStatus: 'PENDING' });
      await render();

      expect(q('[data-testid="programme-rating"]')).toBeNull();
      expect(q('[data-testid="school-rating"] app-star-rating')).not.toBeNull();
      expect(q('[data-testid="expert-rating-blocked"]')?.textContent).toContain('awaiting approval');
    });

    it('explains to a rejected expert that programme rating is unavailable', async () => {
      currentUser.set({ id: 4, role: { name: 'ROLE_EXPERT' }, expertStatus: 'REJECTED' });
      await render();

      expect(q('[data-testid="programme-rating"]')).toBeNull();
      expect(q('[data-testid="expert-rating-blocked"]')?.textContent).toContain('was rejected');
    });

    it('re-reads the account of an expert so a decision shows without signing in again', async () => {
      currentUser.set({ id: 4, role: { name: 'ROLE_EXPERT' }, expertStatus: 'PENDING' });
      userServiceSpy.refreshSessionUser.and.callFake(() => {
        currentUser.set({ id: 4, role: { name: 'ROLE_EXPERT' }, expertStatus: 'APPROVED' });
        return of(null);
      });
      await render();

      expect(userServiceSpy.refreshSessionUser).toHaveBeenCalledTimes(1);
      expect(q('[data-testid="expert-rating-blocked"]')).toBeNull();
      expect(q('[data-testid="programme-rating"] app-star-rating')).not.toBeNull();
    });

    it('does not re-read the account of a student', async () => {
      await render();

      expect(userServiceSpy.refreshSessionUser).not.toHaveBeenCalled();
    });

    it('keeps the rating controls for an approved expert and shows no blocking notice', async () => {
      currentUser.set({ id: 4, role: { name: 'ROLE_EXPERT' }, expertStatus: 'APPROVED' });
      await render();

      expect(q('[data-testid="programme-rating"] app-star-rating')).not.toBeNull();
      expect(q('[data-testid="expert-rating-blocked"]')).toBeNull();
    });

    it('explains the block in the courses modal too', async () => {
      currentUser.set({ id: 4, role: { name: 'ROLE_EXPERT' }, expertStatus: 'PENDING' });
      const component = await render();
      component.openCoursesModal({ ...progs[0], courses: [{ id: 9, name: 'C' } as Course] });
      await settle();

      expect(q('[data-testid="course-rating"]')).toBeNull();
      expect(q('[data-testid="course-expert-rating-blocked"]')).not.toBeNull();
    });

    it('offers expert-only course rating controls in the courses modal', async () => {
      currentUser.set({ id: 4, role: { name: 'ROLE_EXPERT' } });
      const component = await render();
      const withCourses = { ...progs[0], courses: [{ id: 9, name: 'C' } as Course] };
      component.openCoursesModal(withCourses);
      await settle();
      expect(q('[data-testid="course-rating"] app-star-rating')).not.toBeNull();

      component.closeCoursesModal();
      currentUser.set({ id: 3, role: { name: 'ROLE_STUDENT' } });
      component.openCoursesModal(withCourses);
      await settle();
      expect(q('[data-testid="course-rating"]')).toBeNull();
    });

    it('shows an anonymous visitor a sign-in prompt instead of any rating control', async () => {
      authenticated.set(false);
      currentUser.set(null);
      await render();

      expect(q('app-star-rating')).toBeNull();
      expect(q('[data-testid="school-rating"]')?.textContent).toContain('Sign in to leave a rating');
    });

    it('shows no rating controls to an admin, who cannot rate', async () => {
      currentUser.set({ id: 1, role: { name: 'ROLE_ADMIN' } });
      await render();

      expect(q('app-star-rating')).toBeNull();
    });

    it('submits the school rating and refreshes the aggregate from the API', async () => {
      ratingServiceSpy.rateSchool.and.returnValue(of({} as any));
      const component = await render();
      schoolServiceSpy.getSchool.and.returnValue(of({ ...mockSchool, rating: 4.5 }));

      (schoolStars()[3] as HTMLButtonElement).click();
      await settle();
      (q('[data-testid="school-rating"] textarea + button') as HTMLButtonElement).click();
      await settle();

      expect(ratingServiceSpy.rateSchool).toHaveBeenCalledWith(7, 3, 4, '');
      expect(component.school()?.rating).toBe(4.5);
      expect(q('[data-testid="school-aggregate"]')?.textContent).toContain('4.5');
      expect(q('[data-testid="programme-link"]')?.textContent).toContain('Prog');
    });
  });

  describe('what the API does not provide', () => {
    const text = () => harness.routeNativeElement?.textContent ?? '';
    async function renderWith(school: School, programmes: Program[]) {
      schoolServiceSpy.getSchool.and.returnValue(of({ ...school, programs: programmes }));
      await renderAt('/schools/7');
      harness.detectChanges();
      await harness.fixture.whenStable();
    }

    beforeEach(async () => {
      const transloco = TestBed.inject(TranslocoService);
      await firstValueFrom(transloco.load('en'));
      transloco.setActiveLang('en');
      locale.set('en');
    });

    for (const duration of [undefined, null, 0, -1]) {
      it(`hides the duration text and clock for a programme with duration ${duration}`, async () => {
        const programme: Program = { id: 1, name: 'Programme without duration', ...(duration === undefined ? {} : { duration }) };
        await renderWith(mockSchool, [programme]);

        expect(text()).toContain('Programme without duration');
        expect(text()).not.toContain('year');
        expect(harness.routeNativeElement!.querySelector('[data-testid="programme-duration"]')).toBeNull();
      });
    }

    it('leaves no empty level or lone icon for a programme without a level', async () => {
      await renderWith(mockSchool, [{ id: 1, name: 'Prog', duration: 3 }]);

      expect(text()).toContain('Prog');
      expect(text()).not.toContain('Licence');
      expect(harness.routeNativeElement!.querySelector('[data-testid="programme-level"]')).toBeNull();
      const emptySpans = Array.from(harness.routeNativeElement!.querySelectorAll('span'))
        .filter((s) => s.children.length === 0 && (s.textContent ?? '').trim() === '');
      expect(emptySpans.length).withContext('empty spans left on the page').toBe(0);
    });

    it('shows no level for a value outside the closed list', async () => {
      await renderWith(mockSchool, [{ id: 1, name: 'Prog', duration: 3, level: 'Master' as never }]);

      expect(harness.routeNativeElement!.querySelector('[data-testid="programme-level"]')).toBeNull();
      expect(text()).not.toContain('programDetail');
    });

    it('shows the level, with its icon, when the programme has one', async () => {
      await renderWith(mockSchool, [{ id: 1, name: 'Prog', duration: 3, level: 'MASTER' }]);

      const level = harness.routeNativeElement!.querySelector('[data-testid="programme-level"]');
      expect(level?.textContent?.trim()).toBe('Master');
      expect(level?.querySelector('lucide-icon')).not.toBeNull();
    });

    it('omits the annual fee when the programme has none', async () => {
      await renderWith(mockSchool, [{ id: 1, name: 'Prog', duration: 3 }]);

      expect(harness.routeNativeElement!.querySelector('[data-testid="programme-fee"]')).toBeNull();
    });

    it('shows the annual fee, with its icon, when the programme has one', async () => {
      await renderWith(mockSchool, [{ id: 1, name: 'Prog', duration: 3, annualFee: 1500 }]);

      const fee = harness.routeNativeElement!.querySelector('[data-testid="programme-fee"]');
      expect(fee?.textContent?.trim()).toContain('1,500');
      expect(fee?.textContent).toContain('FCFA');
      expect(fee?.textContent?.trim()).toContain('per year');
      expect(fee?.querySelector('lucide-icon')).not.toBeNull();
    });

    it('uses each programme currency on the same school page', async () => {
      await renderWith(mockSchool, [
        { id: 1, name: 'A', annualFee: 99, annualFeeCurrency: 'USD' },
        { id: 2, name: 'B', annualFee: 110, annualFeeCurrency: 'EUR' },
      ]);
      const fees = Array.from(harness.routeNativeElement!.querySelectorAll('[data-testid="programme-fee"]'),
        fee => fee.textContent?.replace(/\s+/g, ' '));
      expect(fees.some(text => text?.includes('USD 99'))).toBeTrue();
      expect(fees.some(text => text?.includes('€110'))).toBeTrue();
    });

    it('shows a course description in the courses modal when present and omits it otherwise', async () => {
      await renderWith(mockSchool, [
        {
          id: 1,
          name: 'Prog',
          duration: 3,
          courses: [
            { id: 10, name: 'Algorithmique', code: 'ALG', description: 'Structures de données et complexité.', durationHours: 24, semester: 1 },
            { id: 11, name: 'Réseaux', code: 'RES' },
          ],
        },
      ]);

      const viewCoursesBtn = Array.from(harness.routeNativeElement!.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('View courses'),
      );
      expect(viewCoursesBtn).toBeTruthy();
      viewCoursesBtn!.click();
      harness.detectChanges();

      const descriptions = harness.routeNativeElement!.querySelectorAll('[data-testid="course-description"]');
      expect(descriptions.length).toBe(1);
      expect(descriptions[0].parentElement?.textContent).toContain('24 h');
      expect(descriptions[0].parentElement?.textContent).toContain('Semester 1');
      expect(descriptions[0].textContent?.trim()).toBe('Structures de données et complexité.');
    });

    it('links each programme to its public page, in the current language', async () => {
      await renderWith(mockSchool, [{ id: 42, name: 'Prog', duration: 3 }]);

      const link = harness.routeNativeElement!.querySelector('a[data-testid="programme-link"]');
      expect(link?.getAttribute('href')).toBe('/en/programs/42');
      expect(link?.textContent).toContain('Prog');
    });

    it('shows no availability, waiting list or intake for a programme without capacity or start date', async () => {
      await renderWith(mockSchool, [{ id: 1, name: 'Prog', duration: 3 }]);

      expect(text()).toContain('Prog');
      expect(text()).not.toContain('Full');
      expect(text()).not.toContain('Waiting list');
      expect(text()).not.toContain('Intake');
    });

    it('shows availability and intake when the programme has them', async () => {
      await renderWith(mockSchool, [{ id: 1, name: 'Prog', duration: 3, availableSeats: 20, startDate: '2026-09' }]);

      expect(text()).toContain('20 places available');
      expect(text()).toContain('Intake: 2026-09');
      expect(text()).not.toContain('Waiting list');
    });

    it('offers the waiting list only when the programme is known to be full', async () => {
      await renderWith(mockSchool, [{ id: 1, name: 'Prog', duration: 3, availableSeats: 0 }]);

      expect(text()).toContain('Full');
      expect(text()).toContain('Waiting list');
    });

    describe('the apply link', () => {
      const applyLink = () => harness.routeNativeElement!.querySelector('a[data-testid="programme-apply"]') as HTMLAnchorElement | null;

      it('leads to the contact page of the current language, naming the school', async () => {
        await renderWith(mockSchool, [{ id: 1, name: 'Prog', duration: 3 }]);

        const href = applyLink()?.getAttribute('href') ?? '';
        expect(href).toBe('/en/contact?school=Test%20School');
        expect(harness.routeNativeElement!.querySelector('button[data-testid="programme-apply"]')).toBeNull();
      });

      it('is never dead: the waiting-list entry of a full programme is a live link too', async () => {
        await renderWith(mockSchool, [{ id: 1, name: 'Prog', duration: 3, availableSeats: 0 }]);

        expect(applyLink()?.textContent).toContain('Waiting list');
        expect(applyLink()?.getAttribute('href')).toBe('/en/contact?school=Test%20School');
        expect(applyLink()?.getAttribute('aria-disabled')).toBeNull();
      });
    });

    it('rounds the average to one decimal and shows no review count the API did not send', async () => {
      await renderWith({ ...mockSchool, rating: 5.333333333333333 }, []);

      expect(harness.routeNativeElement?.querySelector('[data-testid="school-aggregate"]')?.textContent?.trim()).toBe('5.3');
      expect(text()).not.toContain('verified reviews');
    });

    describe('the programme photo', () => {
      const photo = () => harness.routeNativeElement!.querySelector('[data-testid="programme-photo"] img') as HTMLImageElement | null;

      it('is shown on the programme card, with the programme name as its alt text', async () => {
        await renderWith(mockSchool, [{ id: 1, name: 'Prog', duration: 3, photoImageUrl: '/uploads/public/prog.jpg' }]);

        expect(photo()?.getAttribute('src')).toBe('/uploads/public/prog.jpg');
        expect(photo()?.alt).toBe('Prog');
      });

      it('leaves no empty frame for a programme without one', async () => {
        await renderWith(mockSchool, [{ id: 1, name: 'Prog', duration: 3 }]);

        expect(harness.routeNativeElement!.querySelector('[data-testid="programme-photo"]')).toBeNull();
      });
    });

    describe('the aggregate stars', () => {
      const filledStars = () =>
        Array.from(
          harness.routeNativeElement!.querySelectorAll('[data-testid="school-aggregate-stars"] lucide-icon') as NodeListOf<HTMLElement>,
        ).map((icon) => !icon.classList.contains('opacity-30'));

      it('are all dimmed for a school nobody has rated', async () => {
        await renderWith({ ...mockSchool, rating: 0 }, []);

        expect(filledStars()).toEqual([false, false, false, false, false]);
      });

      it('fill as many stars as the rounded average', async () => {
        await renderWith({ ...mockSchool, rating: 3.4 }, []);

        expect(filledStars()).toEqual([true, true, true, false, false]);
      });

      it('round up from the half star', async () => {
        await renderWith({ ...mockSchool, rating: 3.6 }, []);

        expect(filledStars()).toEqual([true, true, true, true, false]);
      });

      it('fill all five for a perfect average', async () => {
        await renderWith({ ...mockSchool, rating: 5 }, []);

        expect(filledStars()).toEqual([true, true, true, true, true]);
      });
    });

    it('shows the review count when the API sends one', async () => {
      await renderWith({ ...mockSchool, rating: 4, reviewCount: 3 }, []);

      expect(text()).toContain('3 verified reviews');
    });
  });
});
