import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { SchoolService } from './school.service';
import { environment } from '../../environments/environment';
import { School, Page } from '@models/entities';
import { provideZonelessChangeDetection } from '@angular/core';

describe('SchoolService', () => {
  let service: SchoolService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        SchoolService,
        provideHttpClient(),
        provideHttpClientTesting(),
        provideZonelessChangeDetection()
      ],
    });
    service = TestBed.inject(SchoolService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  it('uses the verified campus and subject covers and preserves uploaded images', () => {
    service.getSchool(1).subscribe(school => {
      expect(school.coverImageUrl).toBe('/covers/ucad.webp');
      expect(school.programs?.map(p => p.photoImageUrl)).toEqual([
        '/covers/code.webp', '/covers/logistics.webp', '/uploads/public/custom.webp'
      ]);
    });
    httpMock.expectOne(r => r.url.endsWith('/schools/1')).flush({
      name: 'Université Cheikh Anta Diop de Dakar',
      programs: [
        { name: 'Licence en informatique' },
        { name: 'Transport et logistique' },
        { name: 'Médecine', photo: { publicUrl: '/uploads/public/custom.webp' } }
      ]
    });
    service.getSchool(2).subscribe(s => expect(s.coverImageUrl).toBe('/uploads/public/own.jpg'));
    httpMock.expectOne(r => r.url.endsWith('/schools/2')).flush({
      name: 'Université Gaston Berger de Saint-Louis', cover: { publicUrl: '/uploads/public/own.jpg' }
    });
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('omits only the historical V38 evidence tag from school details and listings', () => {
    const regular = [{ id: 1, name: 'Établissement public' }, { id: 3, name: 'MESRI' }];
    const school = {
      id: 1, name: 'Test School',
      tags: [{ id: 2, name: 'Habilitation MESRI documentée' }, ...regular],
    };

    service.getSchool(1).subscribe(item => expect(item.tags).toEqual(regular));
    httpMock.expectOne(`${environment.apiUrl}/schools/1`).flush(school);
    service.getSchools().subscribe(page => expect(page.content[0].tags).toEqual(regular));
    httpMock.expectOne(r => r.url === `${environment.apiUrl}/schools`).flush({ content: [school] });
  });

  it('keeps a null averageRate unrated and a real one as is', () => {
    const ratings: (number | undefined)[] = [];
    service.getSchool(1).subscribe((s) => ratings.push(s.rating));
    httpMock.expectOne((r) => r.url.endsWith('/schools/1')).flush({ id: 1, name: 'A', averageRate: null });
    service.getSchool(2).subscribe((s) => ratings.push(s.rating));
    httpMock.expectOne((r) => r.url.endsWith('/schools/2')).flush({ id: 2, name: 'B', averageRate: 3.5 });
    expect(ratings).toEqual([undefined, 3.5]);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should fetch schools and map fields', () => {
    const mockPage: Page<School> = {
      content: [
        { 
          id: 1, 
          name: 'Test School', 
          address: { location: 'Loc', city: 'City', country: 'Country' } 
        } as any
      ],
      pageable: {} as any,
      last: true,
      totalPages: 1,
      totalElements: 1,
      size: 10,
      number: 0,
      sort: {} as any,
      first: true,
      numberOfElements: 1,
      empty: false
    };

    service.getSchools().subscribe(page => {
      expect(page.content.length).toBe(1);
      // The service stays locale-free: no French default; the template supplies one.
      expect(page.content[0].type).toBeUndefined();
      expect(page.content[0].description).toBeUndefined();
      // Unrated stays unrated: a false 0 would rank it below a school rated 1.
      expect(page.content[0].rating).toBeUndefined();
      // The API sends no review count: the service must not invent a 0.
      expect(page.content[0].reviewCount).toBeUndefined();
      // No shared state: callers own their results.
      expect('schools' in service).toBeFalse();
    });

    const req = httpMock.expectOne(request => 
      request.url.includes('/schools') && request.params.get('page') === '0'
    );
    expect(req.request.method).toBe('GET');
    req.flush(mockPage);
  });

  it('should fetch a single school and map fields', () => {
    const mockSchool: School = {
      id: 1,
      name: 'Test School',
      address: { location: 'Loc', city: 'City', country: 'Country' }
    } as any;

    service.getSchool(1).subscribe(school => {
      expect(school.id).toBe(1);
      expect(school.type).toBeUndefined();
    });

    const req = httpMock.expectOne(`${environment.apiUrl}/schools/1`);
    expect(req.request.method).toBe('GET');
    req.flush(mockSchool);
  });

  // Opposite of the rule: a value the API does send is passed through untouched.
  it('keeps the type and description the API sends', () => {
    const mockSchool = {
      id: 2,
      name: 'UCAD',
      type: 'Université Publique',
      description: 'Fondée en 1957',
      address: { location: 'Loc', city: 'Dakar', country: 'Senegal' },
    } as School;

    service.getSchool(2).subscribe((school) => {
      expect(school.type).toBe('Université Publique');
      expect(school.description).toBe('Fondée en 1957');
    });

    httpMock.expectOne((request) => request.url.endsWith('/schools/2')).flush(mockSchool);
  });

  describe('server-side search', () => {
    const emptyPage = { content: [], last: true, totalElements: 0, number: 0 };

    it('passes the sort to the listing', () => {
      service.getSchools(1, 12, undefined, 'name,asc').subscribe();
      const req = httpMock.expectOne((r) => r.url.endsWith('/schools'));
      expect(req.request.params.get('sort')).toBe('name,asc');
      expect(req.request.params.get('page')).toBe('1');
      req.flush(emptyPage);
    });

    it('sends the city filter, paging and sort to /search', () => {
      service.searchSchools('Dakar', undefined, undefined, undefined, 2, 12, 'address.city,asc').subscribe();
      const req = httpMock.expectOne((r) => r.url.endsWith('/schools/search'));
      expect(req.request.params.get('city')).toBe('Dakar');
      expect(req.request.params.has('country')).toBeFalse();
      expect(req.request.params.get('page')).toBe('2');
      expect(req.request.params.get('size')).toBe('12');
      expect(req.request.params.get('sort')).toBe('address.city,asc');
      req.flush(emptyPage);
    });

    it('lists distinct catalogue cities from /schools/cities', () => {
      let cities: string[] | undefined;
      service.getCatalogueCities().subscribe((list) => (cities = list));
      const req = httpMock.expectOne((r) => r.url.endsWith('/schools/cities'));
      expect(req.request.method).toBe('GET');
      req.flush(['Dakar', 'Thiès']);
      expect(cities).toEqual(['Dakar', 'Thiès']);
    });

    it('accepts an options object on searchSchools and omits blank filters', () => {
      service.searchSchools({ city: 'Thiès', name: 'zénith', status: 'PUBLIC', page: 1, size: 12, sort: 'name,asc' }).subscribe();
      const req = httpMock.expectOne((r) => r.url.endsWith('/schools/search'));
      expect(req.request.params.get('city')).toBe('Thiès');
      expect(req.request.params.get('name')).toBe('zénith');
      expect(req.request.params.get('status')).toBe('PUBLIC');
      expect(req.request.params.get('page')).toBe('1');
      expect(req.request.params.get('size')).toBe('12');
      expect(req.request.params.getAll('sort')).toEqual(['name,asc', 'id,asc']);
      req.flush(emptyPage);

      service.searchSchools({ city: '', name: '', status: 'PRIVATE' }).subscribe();
      const statusOnly = httpMock.expectOne((r) => r.url.endsWith('/schools/search'));
      expect(statusOnly.request.params.has('city')).toBeFalse();
      expect(statusOnly.request.params.has('name')).toBeFalse();
      expect(statusOnly.request.params.get('status')).toBe('PRIVATE');
      statusOnly.flush(emptyPage);
    });

    it('searches by name through /name/{name}, encoded, and maps the fields', () => {
      let rating: number | undefined;
      service.searchSchoolsByName('école & co', 0, 12, 'name,asc').subscribe((p) => (rating = p.content[0].rating));
      const req = httpMock.expectOne((r) => r.url.endsWith(`/schools/name/${encodeURIComponent('école & co')}`));
      expect(req.request.params.get('sort')).toBe('name,asc');
      req.flush({ ...emptyPage, content: [{ id: 1, name: 'X', averageRate: 4, address: { city: 'D' } }] });
      expect(rating).toBe(4);
    });

    it('encodes reserved characters that survive the path', () => {
      service.searchSchoolsByName('a&b=c#d', 0, 12).subscribe();
      const req = httpMock.expectOne((r) => r.url.endsWith('/schools/name/a%26b%3Dc%23d'));
      req.flush(emptyPage);
    });

    for (const term of ['a/b', 'a\\b', '100%', 'a;b']) {
      it(`answers an empty page without a request for "${term}"`, () => {
        let page: Page<School> | undefined;
        service.searchSchoolsByName(term, 0, 12).subscribe((p) => (page = p));
        httpMock.expectNone((r) => r.url.includes('/schools/name'));
        expect(page?.content).toEqual([]);
        expect(page?.last).toBeTrue();
        expect(page?.totalElements).toBe(0);
        expect(page?.empty).toBeTrue();
        expect(page?.number).toBe(0);
      });
    }

    for (const term of ['.', '..']) {
      it(`answers an empty page without a request for the dot segment "${term}"`, () => {
        let page: Page<School> | undefined;
        service.searchSchoolsByName(term, 0, 12).subscribe((p) => (page = p));
        httpMock.expectNone((r) => r.url.includes('/schools/name'));
        expect(page?.content).toEqual([]);
      });
    }

    it('answers an empty page without a request when the term is longer than 50', () => {
      let page: Page<School> | undefined;
      service.searchSchoolsByName('a'.repeat(51), 0, 12).subscribe((p) => (page = p));
      httpMock.expectNone((r) => r.url.includes('/schools/name'));
      expect(page?.empty).toBeTrue();
    });

    it('still searches a term of exactly 50', () => {
      service.searchSchoolsByName('a'.repeat(50), 0, 12).subscribe();
      httpMock.expectOne((r) => r.url.endsWith('/schools/name/' + 'a'.repeat(50))).flush(emptyPage);
    });

    it('answers an empty page, not an error, for a lone surrogate', () => {
      let page: Page<School> | undefined;
      let failed = false;
      service.searchSchoolsByName('\uD800', 0, 12).subscribe({ next: (p) => (page = p), error: () => (failed = true) });
      httpMock.expectNone((r) => r.url.includes('/schools/name'));
      expect(failed).toBeFalse();
      expect(page?.content).toEqual([]);
    });

    it('adds id as a tiebreaker to every sorted paged call', () => {
      service.getSchools(0, 12, undefined, 'name,asc').subscribe();
      expect(httpMock.expectOne((r) => r.url.endsWith('/schools')).request.params.getAll('sort')).toEqual(['name,asc', 'id,asc']);
      service.searchSchools('Dakar', undefined, undefined, undefined, 0, 12, 'name,asc').subscribe();
      expect(httpMock.expectOne((r) => r.url.endsWith('/schools/search')).request.params.getAll('sort')).toEqual(['name,asc', 'id,asc']);
      service.searchSchoolsByName('x', 0, 12, 'address.city,asc').subscribe();
      expect(httpMock.expectOne((r) => r.url.endsWith('/schools/name/x')).request.params.getAll('sort')).toEqual(['address.city,asc', 'id,asc']);
    });

    it('trims before checking and sending', () => {
      service.searchSchoolsByName('  dakar ', 0, 12).subscribe();
      httpMock.expectOne((r) => r.url.endsWith('/schools/name/dakar')).flush(emptyPage);
    });

    it('sends a long non-Latin term as one request without throwing', () => {
      const term = 'é'.repeat(25) + '漢'.repeat(25);
      service.searchSchoolsByName(term, 0, 12).subscribe();
      const req = httpMock.expectOne((r) => r.url.endsWith('/schools/name/' + encodeURIComponent(term)));
      expect(req.request.method).toBe('GET');
      req.flush(emptyPage);
    });
  });
});
