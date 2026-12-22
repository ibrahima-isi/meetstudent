import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { SchoolsPageComponent } from './schools-page.component';
import { SchoolService } from '@services/school.service';
import { firstValueFrom, Observable, of, throwError } from 'rxjs';
import { LocaleService } from '@services/locale.service';
import { School } from '@models/entities';
import { signal } from '@angular/core';
import { Subject } from 'rxjs';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco } from '@jsverse/transloco';
import { translocoOptions } from '@i18n/transloco.config';

describe('SchoolsPageComponent', () => {
  let component: SchoolsPageComponent;
  let fixture: ComponentFixture<SchoolsPageComponent>;
  let schoolServiceSpy: jasmine.SpyObj<SchoolService>;

  beforeEach(async () => {
    schoolServiceSpy = jasmine.createSpyObj('SchoolService', ['getSchools', 'getCatalogueCities']);
    schoolServiceSpy.getSchools.and.returnValue(of({ content: [] } as any));
    schoolServiceSpy.getCatalogueCities.and.returnValue(of([]));

    await TestBed.configureTestingModule({
      imports: [SchoolsPageComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        // The page navigates now instead of emitting, so it reaches Router and
        // LocaleService — and LocaleService reaches Transloco.
        provideRouter([]),
        provideTransloco(translocoOptions),
        { provide: SchoolService, useValue: schoolServiceSpy }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(SchoolsPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('SchoolsPageComponent translations', () => {
  let fixture: ComponentFixture<SchoolsPageComponent>;

  function text(): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  async function render(lang: 'fr' | 'en') {
    // The same call the locale guard makes: it moves the active locale and
    // loads its bundle, so *transloco has something to render.
    await firstValueFrom(TestBed.inject(LocaleService).use(lang));
    fixture = TestBed.createComponent(SchoolsPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(() => {
    const schoolService = jasmine.createSpyObj('SchoolService', ['getSchools', 'getCatalogueCities']);
    schoolService.getSchools.and.returnValue(of({ content: [] }));
    schoolService.getCatalogueCities.and.returnValue(of([]));

    TestBed.configureTestingModule({
      imports: [SchoolsPageComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideTransloco(translocoOptions),
        { provide: SchoolService, useValue: schoolService },
      ],
    });
  });

  it('renders in French, the source language', async () => {
    await render('fr');

    expect(text()).toContain('Découvrez les meilleurs établissements du Sénégal');
    // French puts zero with one.
    expect(text()).toContain('0 établissement trouvé');
  });

  it('offers no sort by available places, since no capacity data exists', async () => {
    await render('en');

    expect(fixture.nativeElement.querySelector('option[value="places"]')).toBeNull();
    expect(text()).not.toContain('available places');
  });

  it('renders in English when English is active', async () => {
    await render('en');

    expect(fixture.nativeElement.querySelector('section h1')?.textContent).toContain('Discover the best schools in Senegal');
    // English puts zero with many.
    expect(text()).toContain('0 schools found');
  });

  it('searches a long city list without applying an unconfirmed filter', async () => {
    const cities = ['Thiès', ...Array.from({ length: 10 }, (_, i) => 'City ' + i)];
    const service = TestBed.inject(SchoolService) as jasmine.SpyObj<SchoolService>;
    service.getCatalogueCities.and.returnValue(of(cities));
    await render('fr');
    fixture.componentInstance.showFilters.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    const field = fixture.nativeElement.querySelector('#catalogue-city') as HTMLInputElement;
    expect(field.getAttribute('role')).toBe('combobox');
    field.value = 'thies';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=option]')?.textContent).toContain('Thiès');
    field.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeFiltersCount()).toBe(0);
  });

  it('labels the no-filter choice in the active language, not in the data', async () => {
    await render('en');
    fixture.componentInstance.showFilters.set(true);
    fixture.detectChanges();
    await fixture.whenStable();

    const options = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('option'),
    ).map((o) => o.textContent?.trim());
    expect(options).toContain('All cities');
    expect(options).toContain('All statuses');
    expect(options).not.toContain('Toutes les villes');
    expect(fixture.componentInstance.activeFiltersCount()).toBe(0);
  });


  it('names an untyped, undescribed school in the active language', async () => {
    await render('en');
    fixture.componentInstance.schools.set([
      { id: 1, name: 'Bare', address: { location: 'Loc', city: 'Dakar', country: 'Senegal' } },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();

    const badge = (fixture.nativeElement as HTMLElement).querySelector('span.text-indigo-600.text-sm.font-bold');
    expect(badge?.textContent?.trim()).toBe('School');
    expect(text()).toContain('No description available');
    expect(text()).not.toContain('Établissement');
  });

  it('renders a school the API sends without an address', async () => {
    // A JPA @Embeddable whose columns are all null is serialised as `address: null`.
    await render('en');
    fixture.componentInstance.schools.set([{ id: 1, name: 'No address', address: null } as unknown as School]);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(text()).toContain('No address');
  });
  it('rounds the rating to one decimal and shows no review count the API did not send', async () => {
    await render('en');
    fixture.componentInstance.schools.set([
      { id: 1, name: 'Rated', rating: 5.333333333333333, address: { location: 'Loc', city: 'Dakar', country: 'Senegal' } },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(text()).toContain('5.3');
    expect(text()).not.toContain('5.33');
    expect(text()).not.toContain('reviews)');
  });

  it('says Not rated instead of a false 0 when the school has no rating', async () => {
    await render('en');
    fixture.componentInstance.schools.set([
      { id: 1, name: 'Unrated', address: { location: 'Loc', city: 'Dakar', country: 'Senegal' } },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();

    const rating = (fixture.nativeElement as HTMLElement).querySelector('[data-testid="card-rating"]');
    expect(rating?.textContent?.trim()).toBe('Not rated');
  });

  it('shows the review count when the API sends one', async () => {
    await render('en');
    fixture.componentInstance.schools.set([
      { id: 1, name: 'Rated', rating: 4, reviewCount: 12, address: { location: 'Loc', city: 'Dakar', country: 'Senegal' } },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(text()).toContain('(12 reviews)');
  });
});

describe('SchoolsPageComponent data states', () => {
  let fixture: ComponentFixture<SchoolsPageComponent>;
  let getSchools: jasmine.Spy;

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
  const q = (sel: string) => (fixture.nativeElement as HTMLElement).querySelector(sel);

  async function render(response: Observable<unknown>) {
    getSchools = jasmine.createSpy('getSchools').and.returnValue(response);
    TestBed.configureTestingModule({
      imports: [SchoolsPageComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideTransloco(translocoOptions),
        { provide: SchoolService, useValue: { getSchools, getCatalogueCities: () => of([]) } },
      ],
    });
    await firstValueFrom(TestBed.inject(LocaleService).use('en'));
    fixture = TestBed.createComponent(SchoolsPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it('does not render its own header: the shell owns navigation', async () => {
    await render(of({ content: [], last: true, totalElements: 0 }));

    expect(q('header')).toBeNull();
  });

  it('shows a loading state while the request is pending', async () => {
    await render(new Subject<never>());

    expect(q('[aria-busy="true"]')).not.toBeNull();
    expect(text()).not.toContain('No school matches');
  });

  it('shows an error state, never fake schools, when the API fails', async () => {
    await render(throwError(() => new Error('down')));

    expect(q('app-error-state')).not.toBeNull();
    expect(fixture.componentInstance.schools()).toEqual([]);
    expect(text()).not.toContain('Cheikh Anta Diop');
    expect(text()).not.toContain('Gaston Berger');
  });

  it('retries the fetch and recovers when the retry button is pressed', async () => {
    await render(throwError(() => new Error('down')));
    getSchools.and.returnValue(
      of({ content: [{ id: 1, name: 'Real School', address: { city: 'Dakar' } }] }),
    );

    (q('app-error-state button') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(getSchools).toHaveBeenCalledTimes(2);
    expect(q('app-error-state')).toBeNull();
    expect(text()).toContain('Real School');
  });

  it('shows a translated empty message when the API returns no schools', async () => {
    await render(of({ content: [] }));

    expect(q('app-error-state')).toBeNull();
    expect(text()).toContain('No schools are listed yet');
  });
});

describe('SchoolsPageComponent server search', () => {
  let harness: RouterTestingHarness;
  let router: Router;
  let getSchools: jasmine.Spy;
  let searchSchoolsByName: jasmine.Spy;

  const school = (id: number, name: string, city = 'Dakar', type = 'Public') => ({
    id,
    name,
    type,
    address: { city, location: 'L', country: 'SN' },
  });
  const page = (content: unknown[], number = 0, last = true, totalElements = content.length) => ({
    content,
    number,
    last,
    totalElements,
  });
  const el = () => harness.routeNativeElement as HTMLElement;
  const text = () => el().textContent ?? '';
  const input = () => el().querySelector('input[type="text"]') as HTMLInputElement;
  const q = (sel: string) => el().querySelector(sel);

  async function settle(): Promise<void> {
    await harness.fixture.whenStable();
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  function type(value: string): void {
    input().value = value;
    input().dispatchEvent(new Event('input'));
    harness.detectChanges();
  }

  function pick(selector: string, value: string): void {
    const select = q(selector) as HTMLSelectElement;
    select.value = value;
    select.dispatchEvent(new Event('change'));
    harness.detectChanges();
  }

  async function open(url: string, lang: 'fr' | 'en' = 'en') {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'schools', component: SchoolsPageComponent }]),
        provideTransloco(translocoOptions),
        { provide: SchoolService, useValue: { getSchools, searchSchoolsByName, getCatalogueCities: () => of([]) } },
      ],
    });
    await firstValueFrom(TestBed.inject(LocaleService).use(lang));
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl(url, SchoolsPageComponent);
    await settle();
    return component;
  }

  beforeEach(() => {
    jasmine.clock().install();
    jasmine.clock().mockDate();
    getSchools = jasmine.createSpy('getSchools').and.returnValue(of(page([school(1, 'Alpha'), school(2, 'Beta', 'Thiès')])));
    searchSchoolsByName = jasmine.createSpy('searchSchoolsByName').and.returnValue(of(page([school(3, 'Dakar Tech')])));
  });

  afterEach(() => jasmine.clock().uninstall());

  it('reserves space inside the catalogue search and sort fields for their icons', async () => {
    await open('/schools');

    const searchStyle = getComputedStyle(input());
    expect(searchStyle.backgroundImage).not.toBe('none');
    expect(parseFloat(searchStyle.paddingInlineStart)).toBeGreaterThanOrEqual(44);

    const sortStyle = getComputedStyle(q('select')!);
    expect(sortStyle.backgroundImage).not.toBe('none');
    expect(parseFloat(sortStyle.paddingInlineEnd)).toBeGreaterThanOrEqual(40);
  });

  for (const lang of ['fr', 'en'] as const) {
    it(`shows a server acronym match without filtering the school name again in ${lang}`, async () => {
      searchSchoolsByName.and.returnValue(of(page([school(3, 'Institut Supérieur Informatique')])));
      await open('/schools?q=I-S-I', lang);

      expect(input().placeholder).toContain(lang === 'fr' ? 'sigle' : 'acronym');
      expect(searchSchoolsByName).toHaveBeenCalledOnceWith('I-S-I', 0, 12, 'name,asc');
      expect(text()).toContain('Institut Supérieur Informatique');
    });
  }

  it('without ?q= lists one page of 12 and never searches by name', async () => {
    await open('/schools');

    expect(getSchools).toHaveBeenCalledTimes(1);
    expect(getSchools.calls.mostRecent().args.slice(0, 2)).toEqual([0, 12]);
    expect(getSchools.calls.mostRecent().args[3]).toBe('name,asc');
    expect(searchSchoolsByName).not.toHaveBeenCalled();
    expect(text()).toContain('Alpha');
  });

  it('?q=dakar searches on the server once, with no debounce, and prefills the input', async () => {
    const component = await open('/schools?q=dakar');

    expect(searchSchoolsByName).toHaveBeenCalledTimes(1);
    expect(searchSchoolsByName).toHaveBeenCalledWith('dakar', 0, 12, 'name,asc');
    expect(getSchools).not.toHaveBeenCalled();
    expect(component.searchQuery()).toBe('dakar');
    expect(input().value).toBe('dakar');
    expect(text()).toContain('Dakar Tech');
  });

  it('does not filter the server answer again on the client', async () => {
    searchSchoolsByName.and.returnValue(of(page([school(3, 'Unrelated Name')])));
    await open('/schools?q=dakar');

    expect(text()).toContain('Unrelated Name');
  });

  it('removing ?q= restarts with the plain listing and clears the input', async () => {
    await open('/schools?q=dakar');
    await router.navigateByUrl('/schools');
    await settle();

    expect(getSchools).toHaveBeenCalledTimes(1);
    expect(input().value).toBe('');
  });

  it('navigating to ?q=lyon cancels the request in flight and drops its late answer', async () => {
    const slow = new Subject<unknown>();
    searchSchoolsByName.and.callFake((term: string) =>
      term === 'dakar' ? slow : of(page([school(9, 'Lyon School')])),
    );
    await open('/schools?q=dakar');
    expect(q('[aria-busy="true"]')).not.toBeNull();

    await router.navigateByUrl('/schools?q=lyon');
    await settle();
    slow.next(page([school(8, 'Stale Dakar School')]));
    slow.complete();
    await settle();

    expect(searchSchoolsByName).toHaveBeenCalledWith('lyon', 0, 12, 'name,asc');
    expect(text()).toContain('Lyon School');
    expect(text()).not.toContain('Stale Dakar School');
  });

  it('typing d, da, dak makes no request until 300ms, then one navigation carrying q', async () => {
    await open('/schools');
    const navigate = spyOn(router, 'navigate').and.callThrough();
    getSchools.calls.reset();

    type('d');
    type('da');
    type('dak');
    jasmine.clock().tick(299);
    await settle();
    expect(navigate).not.toHaveBeenCalled();
    expect(searchSchoolsByName).not.toHaveBeenCalled();

    jasmine.clock().tick(1);
    await settle();

    expect(navigate).toHaveBeenCalledTimes(1);
    const [commands, extras] = navigate.calls.mostRecent().args;
    expect(commands).toEqual([]);
    expect(extras).toEqual(
      jasmine.objectContaining({ queryParams: { q: 'dak' }, queryParamsHandling: 'merge', replaceUrl: true }),
    );
    expect(router.url).toBe('/schools?q=dak');
    expect(searchSchoolsByName).toHaveBeenCalledTimes(1);
    expect(searchSchoolsByName.calls.mostRecent().args[0]).toBe('dak');
  });

  it('does not overwrite what the visitor keeps typing when the URL catches up', async () => {
    await open('/schools');
    type('dak');
    jasmine.clock().tick(300);
    type('dako');
    await settle();

    expect(router.url).toBe('/schools?q=dak');
    expect(input().value).toBe('dako');
  });

  it('typing the same term again after the URL cleared it still searches', async () => {
    await open('/schools');
    type('dak');
    jasmine.clock().tick(300);
    await settle();
    await router.navigateByUrl('/schools');
    await settle();
    searchSchoolsByName.calls.reset();

    type('dak');
    jasmine.clock().tick(300);
    await settle();

    expect(searchSchoolsByName).toHaveBeenCalledTimes(1);
  });

  it('clearing the input removes q from the URL', async () => {
    await open('/schools?q=dakar');
    type('');
    jasmine.clock().tick(300);
    await settle();

    expect(router.url).toBe('/schools');
    expect(getSchools).toHaveBeenCalledTimes(1);
  });

  for (const hostile of ['<img src=x onerror=alert(1)>', 'a&b=c#d']) {
    it(`keeps a hostile ?q= as plain text: ${hostile}`, async () => {
      const component = await open('/schools?q=' + encodeURIComponent(hostile));

      expect(component.searchQuery()).toBe(hostile);
      expect(input().value).toBe(hostile);
      expect(searchSchoolsByName.calls.mostRecent().args[0]).toBe(hostile);
      expect(q('img[src="x"]')).toBeNull();
    });
  }

  it('shows "no results", not an error, for a term the path cannot carry', async () => {
    // The real service over the testing HTTP layer: the term must not reach the network.
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'schools', component: SchoolsPageComponent }]),
        provideTransloco(translocoOptions),
        SchoolService,
      ],
    });
    await firstValueFrom(TestBed.inject(LocaleService).use('en'));
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/schools?q=' + encodeURIComponent('a/b'), SchoolsPageComponent);
    await settle();

    expect(q('app-error-state')).toBeNull();
    expect(text()).toContain('No school matches');
    const http = TestBed.inject(HttpTestingController);
    http.expectNone((r) => r.url.includes('/schools/name'));
  });

  it('load more appends the next page and disappears on the last one', async () => {
    getSchools.and.callFake((n: number) =>
      of(n === 0 ? page([school(1, 'Alpha')], 0, false, 2) : page([school(2, 'Beta')], 1, true, 2)),
    );
    await open('/schools');
    expect(q('[data-testid="load-more"]')).not.toBeNull();

    (q('[data-testid="load-more"]') as HTMLButtonElement).click();
    await settle();

    expect(getSchools.calls.mostRecent().args.slice(0, 2)).toEqual([1, 12]);
    expect(text()).toContain('Alpha');
    expect(text()).toContain('Beta');
    expect(q('[data-testid="load-more"]')).toBeNull();
  });

  it('shows catalogue cities before loading more and sends both filters with the name search', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'schools', component: SchoolsPageComponent }]),
        provideTransloco(translocoOptions),
      ],
    });
    await firstValueFrom(TestBed.inject(LocaleService).use('fr'));
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/schools?q=zenith', SchoolsPageComponent);
    await settle();

    const http = TestBed.inject(HttpTestingController);
    http.expectOne((request) => request.url.endsWith('/schools/cities')).flush(['Dakar', 'Thiès']);
    http.expectOne((request) => request.url.endsWith('/schools/name/zenith'))
      .flush(page([school(1, 'Premier résultat')], 0, false, 25));
    (q('button[aria-controls="catalogue-filters"]') as HTMLButtonElement).click();
    await settle();

    const optionText = (id: string) =>
      Array.from(el().querySelectorAll(`#${id} option`)).map((option) => option.textContent?.trim());
    expect(optionText('catalogue-city')).toEqual(['Toutes les villes', 'Dakar', 'Thiès']);
    expect(optionText('catalogue-status')).toEqual(['Tous les statuts', 'Public', 'Privé']);

    pick('#catalogue-city', 'Thiès');
    await settle();
    const cityRequest = http.expectOne((request) => request.url.endsWith('/schools/search'));
    expect(cityRequest.request.params.get('name')).toBe('zenith');
    expect(cityRequest.request.params.get('city')).toBe('Thiès');
    cityRequest.flush(page([school(2, 'Résultat de Thiès', 'Thiès')]));

    pick('#catalogue-status', 'PRIVATE');
    await settle();
    const combined = http.expectOne((request) => request.url.endsWith('/schools/search'));
    expect(combined.request.params.get('name')).toBe('zenith');
    expect(combined.request.params.get('city')).toBe('Thiès');
    expect(combined.request.params.get('status')).toBe('PRIVATE');
    expect(combined.request.params.get('page')).toBe('0');
    combined.flush(page([school(3, 'École privée', 'Thiès')], 0, false, 14));
    await settle();

    expect(text()).toContain('École privée');
    expect(text()).toContain('14 établissements trouvés');
    expect(optionText('catalogue-city')).toContain('Dakar');

    (q('[data-testid="load-more"]') as HTMLButtonElement).click();
    await settle();
    const more = http.expectOne((request) => request.url.endsWith('/schools/search'));
    expect(more.request.params.get('page')).toBe('1');
    expect(more.request.params.get('name')).toBe('zenith');
    expect(more.request.params.get('city')).toBe('Thiès');
    expect(more.request.params.get('status')).toBe('PRIVATE');
    more.flush(page([school(4, 'Autre école privée', 'Thiès')], 1, true, 14));
    await settle();
    expect(text()).toContain('Autre école privée');
    expect(text()).toContain('14 établissements trouvés');
    http.verify();
  });

  it('filters by status alone, restores untagged schools when cleared, and retries failed cities load', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'schools', component: SchoolsPageComponent }]),
        provideTransloco(translocoOptions),
      ],
    });
    await firstValueFrom(TestBed.inject(LocaleService).use('fr'));
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/schools', SchoolsPageComponent);
    await settle();

    const http = TestBed.inject(HttpTestingController);
    http.expectOne((request) => request.url.endsWith('/schools/cities')).flush({}, { status: 500, statusText: 'Unavailable' });
    http.expectOne((request) => request.url.endsWith('/schools')).flush(page([school(1, 'Sans statut')], 0, true, 1));
    await settle();

    (q('button[aria-controls="catalogue-filters"]') as HTMLButtonElement).click();
    await settle();
    const retryOnOpen = http.expectOne((request) => request.url.endsWith('/schools/cities'));
    retryOnOpen.flush({}, { status: 500, statusText: 'Unavailable' });
    await settle();

    expect(text()).toContain('Impossible de charger les villes.');
    const retryBtn = Array.from(el().querySelectorAll('#catalogue-filters button')).find((b) =>
      b.textContent?.includes('Réessayer'),
    ) as HTMLButtonElement;
    retryBtn.click();
    await settle();
    http.expectOne((request) => request.url.endsWith('/schools/cities')).flush(['Thiès', 'Dakar']);
    await settle();
    expect(text()).not.toContain('Impossible de charger les villes.');
    expect(
      Array.from(el().querySelectorAll('#catalogue-city option')).map((o) => o.textContent?.trim()),
    ).toEqual(['Toutes les villes', 'Dakar', 'Thiès']);

    const dakar = q('button[data-city="Dakar"]') as HTMLButtonElement;
    dakar.click();
    await settle();
    const byCity = http.expectOne((request) => request.url.endsWith('/schools/search'));
    expect(byCity.request.params.get('city')).toBe('Dakar');
    byCity.flush(page([school(1, 'Sans statut')]));
    await settle();
    expect(dakar.getAttribute('aria-pressed')).toBe('true');
    expect((q('#catalogue-city') as HTMLSelectElement).value).toBe('Dakar');

    pick('#catalogue-city', '');
    await settle();
    http.expectOne((request) => request.url.endsWith('/schools')).flush(page([school(1, 'Sans statut')]));
    await settle();
    expect(dakar.getAttribute('aria-pressed')).toBe('false');

    const publicChip = q('button[data-status="PUBLIC"]') as HTMLButtonElement;
    publicChip.click();
    await settle();
    const statusOnly = http.expectOne((request) => request.url.endsWith('/schools/search'));
    expect(statusOnly.request.params.has('city')).toBeFalse();
    expect(statusOnly.request.params.has('name')).toBeFalse();
    expect(statusOnly.request.params.get('status')).toBe('PUBLIC');
    statusOnly.flush(page([school(2, 'Université publique')], 0, true, 1));
    await settle();
    expect(publicChip.getAttribute('aria-pressed')).toBe('true');
    expect((q('#catalogue-status') as HTMLSelectElement).value).toBe('PUBLIC');
    expect(text()).toContain('Université publique');

    pick('#catalogue-status', '');
    await settle();
    const allSchools = http.expectOne((request) => request.url.endsWith('/schools'));
    allSchools.flush(page([school(1, 'Sans statut'), school(2, 'Université publique')], 0, true, 2));
    await settle();
    expect(text()).toContain('Sans statut');
    expect(text()).toContain('2 établissements trouvés');
    http.verify();
  });

  it('a failed load more keeps the cards and offers a retry that works', async () => {
    let fail = true;
    getSchools.and.callFake((n: number) =>
      n === 0
        ? of(page([school(1, 'Alpha')], 0, false, 2))
        : fail
          ? throwError(() => new Error('down'))
          : of(page([school(2, 'Beta')], 1, true, 2)),
    );
    await open('/schools');
    (q('[data-testid="load-more"]') as HTMLButtonElement).click();
    await settle();

    expect(q('[data-testid="load-more-error"]')).not.toBeNull();
    expect(q('app-error-state')).toBeNull();
    expect(text()).toContain('Alpha');

    fail = false;
    (q('[data-testid="load-more-error"] button') as HTMLButtonElement).click();
    await settle();

    expect(q('[data-testid="load-more-error"]')).toBeNull();
    expect(text()).toContain('Alpha');
    expect(text()).toContain('Beta');
  });

  it('a failed first page shows the error state and retry recovers', async () => {
    let fail = true;
    getSchools.and.callFake(() => (fail ? throwError(() => new Error('down')) : of(page([school(1, 'Alpha')]))));
    await open('/schools');
    expect(q('app-error-state')).not.toBeNull();

    fail = false;
    (q('app-error-state button') as HTMLButtonElement).click();
    await settle();

    expect(q('app-error-state')).toBeNull();
    expect(text()).toContain('Alpha');
  });

  it('changing the sort restarts at page 0 with the server sort', async () => {
    getSchools.and.callFake((n: number) => of(page([school(1, 'Alpha')], n, false, 30)));
    const component = await open('/schools');
    (q('[data-testid="load-more"]') as HTMLButtonElement).click();
    await settle();
    expect(getSchools.calls.mostRecent().args[0]).toBe(1);

    component.sortBy.set('city');
    await settle();

    expect(getSchools.calls.mostRecent().args.slice(0, 2)).toEqual([0, 12]);
    expect(getSchools.calls.mostRecent().args[3]).toBe('address.city,asc');
    expect(component.schools().length).toBe(1);
  });

  it('shows the server total, not the loaded count', async () => {
    getSchools.and.returnValue(of(page([school(1, 'Alpha')], 0, false, 40)));
    await open('/schools');

    expect(text()).toContain('40 schools found');
  });

  it('says nothing is listed without a term, and "no results" with one', async () => {
    getSchools.and.returnValue(of(page([])));
    await open('/schools');
    expect(text()).toContain('No schools are listed yet');

    searchSchoolsByName.and.returnValue(of(page([])));
    await router.navigateByUrl('/schools?q=zzz');
    await settle();
    expect(text()).toContain('No school matches');
  });

  it('does not duplicate a school a later page repeats', async () => {
    getSchools.and.callFake((n: number) =>
      of(n === 0 ? page([school(1, 'Alpha')], 0, false, 3) : page([school(1, 'Alpha'), school(2, 'Beta')], 1, true, 3)),
    );
    const component = await open('/schools');
    (q('[data-testid="load-more"]') as HTMLButtonElement).click();
    await settle();

    expect(component.schools().map((x) => x.id)).toEqual([1, 2]);
    expect(el().querySelectorAll('h3').length).toBe(2);
  });

  it('limits the input to 50 characters and names it for assistive technology', async () => {
    await open('/schools');

    expect(input().getAttribute('maxlength')).toBe('50');
    expect(input().getAttribute('aria-label')).toBe('School name or acronym');
  });

  it('announces the result count politely', async () => {
    await open('/schools');

    expect(q('[aria-live="polite"]')?.textContent).toContain('2 schools found');
  });

  it('keeps Load more focusable and ignores clicks while loading', async () => {
    const slow = new Subject<unknown>();
    getSchools.and.callFake((n: number) => (n === 0 ? of(page([school(1, 'Alpha')], 0, false, 2)) : slow));
    await open('/schools');
    const button = q('[data-testid="load-more"]') as HTMLButtonElement;
    button.click();
    await settle();

    expect(button.disabled).toBeFalse();
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();
    await settle();
    expect(getSchools.calls.allArgs().filter((a) => a[0] === 1).length).toBe(1);
  });
});

describe('SchoolsPageComponent comparison selection', () => {
  let harness: RouterTestingHarness;
  let router: Router;

  const school = (id: number, name: string) => ({
    id,
    name,
    address: { city: 'Dakar', location: 'L', country: 'SN' },
  });
  const el = () => harness.routeNativeElement as HTMLElement;
  const q = (sel: string) => el().querySelector(sel);
  const boxes = () => Array.from(el().querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
  const box = (name: string) => el().querySelector<HTMLInputElement>(`input[aria-label="Select ${name} to compare"]`);
  const bar = () => q('[data-testid="compare-bar"]');
  const compareButton = () => q('[data-testid="compare-action"]') as HTMLButtonElement | null;

  async function settle(): Promise<void> {
    await harness.fixture.whenStable();
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  async function open(url: string) {
    const content = [1, 2, 3, 4].map((id) => school(id, ['Alpha', 'Beta', 'Gamma', 'Delta'][id - 1]));
    const getSchools = jasmine.createSpy('getSchools').and.returnValue(of({ content, number: 0, last: true, totalElements: 4 }));
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'schools', component: SchoolsPageComponent },
          { path: 'en/schools/compare', children: [] },
        ]),
        provideTransloco(translocoOptions),
        { provide: SchoolService, useValue: { getSchools, searchSchoolsByName: getSchools, getCatalogueCities: () => of([]) } },
      ],
    });
    await firstValueFrom(TestBed.inject(LocaleService).use('en'));
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url, SchoolsPageComponent);
    await settle();
  }

  async function check(name: string): Promise<void> {
    box(name)!.click();
    await settle();
  }

  it('gives every card a select checkbox with an accessible label', async () => {
    await open('/schools');

    expect(boxes().length).toBe(4);
    expect(box('Alpha')).not.toBeNull();
  });

  it('shows no bar until something is selected', async () => {
    await open('/schools');

    expect(bar()).toBeNull();
  });

  it('announces the count and the limit in a live region that exists before the first pick', async () => {
    await open('/schools');
    const live = q('[data-testid="compare-status"]');
    expect(live?.getAttribute('role')).toBe('status');
    expect(live?.textContent?.trim()).toBe('');

    await check('Alpha');
    expect(q('[data-testid="compare-status"]')).toBe(live);
    expect(live?.textContent).toContain('1 school selected');

    await check('Beta');
    await check('Gamma');
    await check('Delta');
    expect(live?.textContent).toContain('You can compare up to 3 schools');
  });

  it('keeps Compare disabled with one school and enables it at two, mirroring the selection in the URL next to ?q=', async () => {
    await open('/schools?q=a');
    await check('Alpha');

    expect(bar()?.textContent).toContain('1 school selected');
    expect(compareButton()?.disabled).toBeTrue();

    await check('Beta');

    expect(bar()?.textContent).toContain('2 schools selected');
    expect(compareButton()?.disabled).toBeFalse();
    const params = router.parseUrl(router.url).queryParams;
    expect(params['compare']).toBe('1,2');
    expect(params['q']).toBe('a');
  });

  it('refuses a 4th school with a message and leaves the box unchecked', async () => {
    await open('/schools');
    await check('Alpha');
    await check('Beta');
    await check('Gamma');
    await check('Delta');

    expect(box('Delta')!.checked).toBeFalse();
    expect(router.parseUrl(router.url).queryParams['compare']).toBe('1,2,3');
    expect(q('[data-testid="compare-limit"]')?.textContent).toContain('You can compare up to 3 schools');
  });

  it('restores the selection from ?compare= on load, and drops a school when unchecked', async () => {
    await open('/schools?compare=1,2');

    expect(box('Alpha')!.checked).toBeTrue();
    expect(box('Beta')!.checked).toBeTrue();
    expect(box('Gamma')!.checked).toBeFalse();

    await check('Alpha');

    expect(router.parseUrl(router.url).queryParams['compare']).toBe('2');
  });

  it('ignores invalid and surplus ids in ?compare=', async () => {
    await open('/schools?compare=1,x,1,-2,2,3,4');

    expect(bar()?.textContent).toContain('3 schools selected');
    expect(box('Delta')!.checked).toBeFalse();
  });

  it('does not open the school when its checkbox is clicked', async () => {
    await open('/schools');
    await check('Alpha');

    expect(router.url.startsWith('/schools?')).toBeTrue();
  });

  it('goes to the comparison page with the selected ids', async () => {
    await open('/schools?compare=2,3');

    compareButton()!.click();
    await settle();

    expect(router.url).toBe('/en/schools/compare?ids=2,3');
  });
});
