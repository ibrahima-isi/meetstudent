import { NamePicker } from '@shared/components/name-picker';
import { ChangeDetectionStrategy, Component, signal, computed, inject, OnInit, Injector, DestroyRef } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Observable, Subject, catchError, debounceTime, filter, map, merge, of, switchMap, tap } from 'rxjs';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { LucideAngularModule, MapPin, Star, Filter } from 'lucide-angular';
import { ImageWithFallbackComponent } from '@shared/components/image-with-fallback/image-with-fallback.component';
import { CatalogueCoverComponent } from '@shared/components/catalogue-cover/catalogue-cover.component';
import { ErrorStateComponent } from '@shared/components/error-state/error-state.component';
import { CatalogueFilterChipDirective } from '@shared/catalogue-filter-chip.directive';
import { Page, School } from '@models/entities';
import { SchoolService, type CatalogueStatus } from '@services/school.service';
import { LocaleService } from '@services/locale.service';
import { TranslocoDirective } from '@jsverse/transloco';
import { pluralKey } from '@i18n/plural';
import { parseIdList } from '@shared/compare-selection';
import { roundRating } from '@shared/format-rating';

/** Quiet time after the last keystroke before the URL (and so the API) is updated. */
const SEARCH_DEBOUNCE_MS = 300;
const PAGE_SIZE = 12;
/** A comparison holds 2 to 3 schools. */
const COMPARE_MIN = 2;
const COMPARE_MAX = 3;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-schools-page',
  imports: [
    CommonModule,
    FormsModule, NamePicker,
    LucideAngularModule,
    ImageWithFallbackComponent,
    TranslocoDirective,
    CatalogueCoverComponent,
    ErrorStateComponent,
    CatalogueFilterChipDirective,
  ],
  templateUrl: './schools-page.component.html'
})
export class SchoolsPageComponent implements OnInit {
  private schoolService = inject(SchoolService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly locale = inject(LocaleService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  readonly MapPin = MapPin;
  readonly Star = Star;
  readonly Filter = Filter;

  schools = signal<School[]>([]);
  /** What the input shows right now; the API only hears the `term` the URL carries. */
  searchQuery = signal('');
  /** '' means no filter; the template labels that choice in the active language. */
  selectedCity = signal('');
  selectedStatus = signal<CatalogueStatus | ''>('');
  protected readonly quickStatuses = [
    { value: 'PUBLIC', label: 'schools.publicStatus' },
    { value: 'PRIVATE', label: 'schools.privateStatus' },
  ] as const;
  showFilters = signal(false);
  sortBy = signal<'name' | 'city'>('name');

  /** 'loading' until the first answer; 'error' shows the retry surface, never placeholder data. */
  status = signal<'loading' | 'loaded' | 'error'>('loading');
  /** Placeholder cards shown while loading. */
  protected readonly skeletons = [0, 1, 2];

  /** Trimmed `?q=`: the URL is the source of truth for the search. */
  private readonly term = signal('');
  private readonly pageNumber = signal(0);
  private readonly lastPage = signal(true);
  private readonly totalElements = signal<number | undefined>(undefined);
  protected readonly loadingMore = signal(false);
  protected readonly loadMoreFailed = signal(false);
  protected readonly hasMore = computed(() => !this.lastPage());

  /** Ids picked for comparison; the `?compare=` URL parameter is the source of truth. */
  protected readonly selectedIds = signal<number[]>([]);
  protected readonly limitReached = signal(false);
  protected readonly canCompare = computed(
    () => this.selectedIds().length >= COMPARE_MIN && this.selectedIds().length <= COMPARE_MAX,
  );

  private readonly typed$ = new Subject<string>();
  private readonly pageRequests$ = new Subject<number>();
  /** The term this page last wrote to the URL, so its echo does not overwrite the input. */
  private pushedTerm: string | null = null;
  private readonly catalogueCities = signal<string[] | null>(null);
  protected readonly cities = computed(() =>
    [...(this.catalogueCities() ?? [])].sort((a, b) => a.localeCompare(b, this.locale.active())),
  );
  protected readonly citiesLoadFailed = signal(false);
  protected readonly loadingCities = signal(false);

  /** What the server is asked. Changing any of it restarts from page 0. */
  private readonly criteria = computed(
    () => ({
      term: this.term(),
      city: this.selectedCity(),
      status: this.selectedStatus(),
      sort: this.serverSort(this.sortBy()),
    }),
    { equal: (a, b) => a.term === b.term && a.city === b.city && a.status === b.status && a.sort === b.sort },
  );

  constructor() {
    this.typed$
      .pipe(
        debounceTime(SEARCH_DEBOUNCE_MS),
        map((v) => v.trim()),
        // Compared with the term in force, not with the previous keystroke: the
        // URL can clear it behind the input's back, and the same text must then search again.
        filter((v) => v !== this.term()),
        takeUntilDestroyed(),
      )
      .subscribe((term) => {
        this.pushedTerm = term;
        void this.router.navigate([], {
          relativeTo: this.route,
          queryParams: { q: term || null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      });

    // One pipeline for first load, criteria changes, retry and load more.
    // switchMap cancels the request in flight, so a slow answer to an old
    // search can never overwrite a newer one.
    merge(toObservable(this.criteria, { injector: this.injector }).pipe(map(() => 0)), this.pageRequests$)
      .pipe(
        tap((page) => this.begin(page)),
        switchMap((page) =>
          this.fetch(this.criteria(), page).pipe(
            map((result) => ({ page, result })),
            catchError(() => of({ page, result: null })),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(({ page, result }) => this.finish(page, result));
  }

  ngOnInit(): void {
    // Read synchronously: the first request is fired by the toObservable(criteria)
    // effect during the first change detection (still SSR-safe), after this has
    // run, so it already carries the term and needs no debounce.
    this.applyUrlTerm(this.route.snapshot.queryParamMap.get('q'));
    this.selectedIds.set(parseIdList(this.route.snapshot.queryParamMap.get('compare'), COMPARE_MAX));
    this.loadCities();
    // External navigation (hero deep link, Back) moves the term later on.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.applyUrlTerm(params.get('q'));
      this.selectedIds.set(parseIdList(params.get('compare'), COMPARE_MAX));
    });
  }

  protected isSelected(school: School): boolean {
    return school.id !== undefined && this.selectedIds().includes(school.id);
  }

  protected toggleSelection(school: School, event: Event): void {
    event.stopPropagation();
    const id = school.id;
    if (id === undefined) return;
    const current = this.selectedIds();
    let next: number[];
    if (current.includes(id)) {
      next = current.filter((other) => other !== id);
      this.limitReached.set(false);
    } else if (current.length >= COMPARE_MAX) {
      // The box was ticked by the click; the URL stays as it is, so untick it again.
      (event.target as HTMLInputElement).checked = false;
      this.limitReached.set(true);
      return;
    } else {
      next = [...current, id];
      this.limitReached.set(false);
    }
    this.writeSelection(next);
  }

  protected clearSelection(): void {
    this.limitReached.set(false);
    this.writeSelection([]);
  }

  private writeSelection(ids: number[]): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { compare: ids.length > 0 ? ids.join(',') : null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected compare(): void {
    if (!this.canCompare()) return;
    void this.router.navigate(['/', this.locale.active(), 'schools', 'compare'], {
      queryParams: { ids: this.selectedIds().join(',') },
    });
  }

  private applyUrlTerm(raw: string | null): void {
    const value = raw ?? '';
    const term = value.trim();
    // The echo of what the visitor just typed must not fight their next keystrokes.
    if (term !== this.pushedTerm) {
      this.searchQuery.set(value);
    }
    this.pushedTerm = null;
    this.term.set(term);
  }

  protected onSearchInput(value: string): void {
    this.searchQuery.set(value);
    this.typed$.next(value);
  }

  /** Retry action of the error state: refetches the first page with the current criteria. */
  protected load(): void {
    this.pageRequests$.next(0);
  }

  protected loadMore(): void {
    this.pageRequests$.next(this.pageNumber() + 1);
  }

  protected toggleFilters(): void {
    this.showFilters.update((shown) => !shown);
    if (this.showFilters() && this.catalogueCities() === null && !this.loadingCities()) {
      this.loadCities();
    }
  }

  protected loadCities(): void {
    if (this.loadingCities()) return;
    this.citiesLoadFailed.set(false);
    this.loadingCities.set(true);
    this.schoolService.getCatalogueCities().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (cities) => {
        this.catalogueCities.set(cities);
        this.loadingCities.set(false);
      },
      error: () => {
        this.citiesLoadFailed.set(true);
        this.loadingCities.set(false);
      },
    });
  }

  private serverSort(sort: 'name' | 'city'): string {
    return sort === 'city' ? 'address.city,asc' : 'name,asc';
  }

  private fetch({ term, city, status, sort }: ReturnType<typeof this.criteria>, page: number): Observable<Page<School>> {
    if (city || status) {
      return this.schoolService.searchSchools({ city, name: term, status, page, size: PAGE_SIZE, sort });
    }
    if (term) {
      return this.schoolService.searchSchoolsByName(term, page, PAGE_SIZE, sort);
    }
    return this.schoolService.getSchools(page, PAGE_SIZE, undefined, sort);
  }

  private begin(page: number): void {
    if (page === 0) {
      this.status.set('loading');
      this.loadingMore.set(false);
      this.loadMoreFailed.set(false);
    } else {
      this.loadingMore.set(true);
      this.loadMoreFailed.set(false);
    }
  }

  private finish(page: number, result: Page<School> | null): void {
    this.loadingMore.set(false);
    if (result === null) {
      if (page === 0) {
        this.schools.set([]);
        this.lastPage.set(true);
        this.status.set('error');
      } else {
        this.loadMoreFailed.set(true);
      }
      return;
    }
    const content = result.content ?? [];
    // A page boundary can repeat a school when the data moved between requests.
    this.schools.update((current) => {
      if (page === 0) return content;
      const seen = new Set(current.map((school) => school.id));
      return [...current, ...content.filter((school) => !seen.has(school.id))];
    });
    this.pageNumber.set(page);
    this.lastPage.set(result.last ?? true);
    this.totalElements.set(result.totalElements);
    this.status.set('loaded');
  }

  activeFiltersCount = computed(() => {
    let count = 0;
    if (this.selectedCity() !== '') count++;
    if (this.selectedStatus() !== '') count++;
    return count;
  });

  protected readonly hasFilters = computed(() => this.term() !== '' || this.activeFiltersCount() > 0);

  protected readonly resultCount = computed(() => this.totalElements() ?? this.schools().length);

  /**
   * A school the API returned always carries an id; the type says otherwise
   * because the same interface is used for writes. Without one there is no
   * address to route to, so the click is dropped rather than sent to `/schools/`.
   */
  protected openSchool(school: School): void {
    if (school.id !== undefined) {
      this.goTo('schools', school.id);
    }
  }

  protected readonly roundRating = roundRating;

  /** The key for a count, by the plural rule of the language being read. */
  protected plural(base: string, count: number): string {
    return pluralKey(base, count, this.locale.active());
  }

  /** Navigations stay in the language the visitor is reading. */
  protected goTo(...segments: (string | number)[]): void {
    void this.router.navigate(['/', this.locale.active(), ...segments]);
  }
}
