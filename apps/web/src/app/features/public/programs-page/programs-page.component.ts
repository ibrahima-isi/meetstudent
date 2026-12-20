import { ChangeDetectionStrategy, Component, DestroyRef, Injector, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LucideAngularModule, Clock, GraduationCap, Star } from 'lucide-angular';
import { Observable, Subject, catchError, debounceTime, filter, map, merge, of, switchMap, tap } from 'rxjs';
import { pluralKey } from '@i18n/plural';
import { Page, Program, PROGRAM_LEVELS, ProgramLevel } from '@models/entities';
import { LocaleService } from '@services/locale.service';
import { MediaService } from '@services/media.service';
import { ProgramLevelCount, ProgramService } from '@services/program.service';
import { WishlistService } from '@services/wishlist.service';
import { CatalogueCoverComponent } from '@shared/components/catalogue-cover/catalogue-cover.component';
import { ErrorStateComponent } from '@shared/components/error-state/error-state.component';
import { CatalogueFilterChipDirective } from '@shared/catalogue-filter-chip.directive';
import { WishlistHeartComponent } from '@shared/components/wishlist-heart/wishlist-heart.component';
import { ImageWithFallbackComponent } from '@shared/components/image-with-fallback/image-with-fallback.component';
import { parseIdList } from '@shared/compare-selection';
import { roundRating } from '@shared/format-rating';

/** Quiet time after the last keystroke before the URL (and so the API) is updated. */
const SEARCH_DEBOUNCE_MS = 300;
const PAGE_SIZE = 12;
/** A comparison holds 2 to 3 programmes. */
const COMPARE_MIN = 2;
const COMPARE_MAX = 3;

@Component({
  selector: 'app-programs-page',
  imports: [FormsModule, RouterLink, LucideAngularModule, TranslocoDirective, CatalogueCoverComponent, ErrorStateComponent, ImageWithFallbackComponent, WishlistHeartComponent, CatalogueFilterChipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './programs-page.component.html',
})
export class ProgramsPageComponent implements OnInit {
  private readonly programService = inject(ProgramService);
  private readonly wishlist = inject(WishlistService);
  private readonly mediaService = inject(MediaService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly locale = inject(LocaleService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  protected readonly Star = Star;
  protected readonly Clock = Clock;
  protected readonly GraduationCap = GraduationCap;

  protected readonly programs = signal<Program[]>([]);
  /** What the input shows right now; the API only hears the `term` the URL carries. */
  readonly searchQuery = signal('');
  /** 'loading' until the first answer; 'error' shows the retry surface, never placeholder data. */
  protected readonly status = signal<'loading' | 'loaded' | 'error'>('loading');
  protected readonly skeletons = [0, 1, 2];

  /** Trimmed `?q=`: the URL is the source of truth for the search. */
  private readonly term = signal('');
  protected readonly selectedLevel = signal<ProgramLevel | ''>('');
  private readonly levelCounts = signal<ProgramLevelCount[] | null>(null);
  protected readonly levelsLoadFailed = signal(false);
  protected readonly levelChips = computed(() => {
    const counts = this.levelCounts();
    const selected = this.selectedLevel();
    return PROGRAM_LEVELS.map(level => {
      const count = counts && (counts.find(entry => entry.level === level)?.count ?? 0);
      return { level, count, visible: level === selected || (count ?? 0) > 0 };
    });
  });
  protected readonly hasLevelChips = computed(() => this.levelChips().some(chip => chip.visible));
  private readonly criteria = computed(() => ({ term: this.term(), level: this.selectedLevel() }));
  private readonly pageNumber = signal(0);
  private readonly lastPage = signal(true);
  private readonly totalElements = signal<number | undefined>(undefined);
  protected readonly loadingMore = signal(false);
  protected readonly loadMoreFailed = signal(false);
  protected readonly hasMore = computed(() => !this.lastPage());
  protected readonly resultCount = computed(() => this.totalElements() ?? this.programs().length);

  /** Ids picked for comparison; the `?compare=` URL parameter is the source of truth. */
  protected readonly selectedIds = signal<number[]>([]);
  protected readonly limitReached = signal(false);
  protected readonly canCompare = computed(
    () => this.selectedIds().length >= COMPARE_MIN && this.selectedIds().length <= COMPARE_MAX,
  );

  private readonly typed$ = new Subject<string>();
  private readonly pageRequests$ = new Subject<number>();
  private readonly levelRetries$ = new Subject<string>();
  /** The term this page last wrote to the URL, so its echo does not overwrite the input. */
  private pushedTerm: string | null = null;

  constructor() {
    this.typed$
      .pipe(
        debounceTime(SEARCH_DEBOUNCE_MS),
        map((v) => v.trim()),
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

    merge(toObservable(this.term, { injector: this.injector }), this.levelRetries$)
      .pipe(
        tap(() => {
          this.levelCounts.set(null);
          this.levelsLoadFailed.set(false);
        }),
        switchMap((term) => this.programService.getCatalogueLevels(term).pipe(
          catchError(() => {
            this.levelsLoadFailed.set(true);
            return of(null);
          }),
        )),
        takeUntilDestroyed(),
      )
      .subscribe((counts) => this.levelCounts.set(counts));

    // One pipeline for first load, filter changes, retry and load more. switchMap
    // cancels the request in flight, so a slow answer to an old search never
    // overwrites a newer one.
    merge(toObservable(this.criteria, { injector: this.injector }).pipe(map(() => 0)), this.pageRequests$)
      .pipe(
        tap((page) => this.begin(page)),
        switchMap((page) =>
          this.fetch(page).pipe(
            map((result) => ({ page, result })),
            catchError(() => of({ page, result: null })),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(({ page, result }) => this.finish(page, result));
  }

  ngOnInit(): void {
    // The hearts reflect the server's list; only a student has one.
    if (this.wishlist.available()) this.wishlist.load();
    this.applyUrlParams(this.route.snapshot.queryParamMap);
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => this.applyUrlParams(params));
  }

  protected isSelected(program: Program): boolean {
    return program.id !== undefined && this.selectedIds().includes(program.id);
  }

  protected toggleSelection(program: Program, event: Event): void {
    const id = program.id;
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
    void this.router.navigate(['/', this.locale.active(), 'programs', 'compare'], {
      queryParams: { ids: this.selectedIds().join(',') },
    });
  }

  private applyUrlParams(params: ParamMap): void {
    const value = params.get('q') ?? '';
    // The echo of what the visitor just typed must not fight their next keystrokes.
    if (value.trim() !== this.pushedTerm) {
      this.searchQuery.set(value);
    }
    this.pushedTerm = null;
    this.term.set(value.trim());
    const level = params.get('level');
    this.selectedLevel.set(PROGRAM_LEVELS.find((candidate) => candidate === level) ?? '');
    this.selectedIds.set(parseIdList(params.get('compare'), COMPARE_MAX));
  }

  protected onSearchInput(value: string): void {
    this.searchQuery.set(value);
    this.typed$.next(value);
  }

  protected toggleLevel(level: ProgramLevel): void {
    const term = this.searchQuery().trim();
    this.pushedTerm = term;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q: term || null, level: this.selectedLevel() === level ? null : level },
      queryParamsHandling: 'merge',
    });
  }

  protected retryLevels(): void {
    this.levelRetries$.next(this.term());
  }

  /** Retry action of the error state: refetches the first page. */
  protected load(): void {
    this.pageRequests$.next(0);
  }

  protected loadMore(): void {
    this.pageRequests$.next(this.pageNumber() + 1);
  }

  private fetch(page: number): Observable<Page<Program>> {
    const { term, level } = this.criteria();
    if (level) return this.programService.searchProgramsByLevel(level, term, page, PAGE_SIZE);
    return term
      ? this.programService.searchProgramsByName(term, page, PAGE_SIZE)
      : this.programService.getPrograms(page, PAGE_SIZE);
  }

  private begin(page: number): void {
    if (page === 0) {
      this.status.set('loading');
      this.loadingMore.set(false);
    } else {
      this.loadingMore.set(true);
    }
    this.loadMoreFailed.set(false);
  }

  private finish(page: number, result: Page<Program> | null): void {
    this.loadingMore.set(false);
    if (result === null) {
      if (page === 0) {
        this.programs.set([]);
        this.lastPage.set(true);
        this.totalElements.set(undefined);
        this.status.set('error');
      } else {
        this.loadMoreFailed.set(true);
      }
      return;
    }
    const content = result.content ?? [];
    this.programs.update((current) => {
      if (page === 0) return content;
      const seen = new Set(current.map((p) => p.id));
      return [...current, ...content.filter((p) => !seen.has(p.id))];
    });
    this.pageNumber.set(page);
    this.lastPage.set(result.last ?? true);
    this.totalElements.set(result.totalElements);
    this.status.set('loaded');
  }

  protected readonly hasFilters = computed(() => this.term() !== '' || this.selectedLevel() !== '');
  protected readonly roundRating = roundRating;

  protected photoOf(program: Program): string {
    return this.mediaService.resolveUrl(program.photo) ?? program.photoImageUrl ?? '';
  }

  protected hasDuration(program: Program): program is Program & { duration: number } {
    return typeof program.duration === 'number' && program.duration > 0;
  }

  protected readonly lang = computed(() => this.locale.active());

  /** The key for a count, by the plural rule of the language being read. */
  protected plural(base: string, count: number): string {
    return pluralKey(base, count, this.locale.active());
  }
}
