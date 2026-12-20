import { ChangeDetectionStrategy, Component, input, signal, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { catchError, merge, of, Subject, switchMap } from 'rxjs';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { LucideAngularModule, ArrowLeft, MapPin, Heart, GraduationCap, Clock, Calendar, Euro, Users, Book, Star, X } from 'lucide-angular';
import { ImageWithFallbackComponent } from '@shared/components/image-with-fallback/image-with-fallback.component';
import { StarRatingComponent } from '@shared/components/star-rating/star-rating.component';
import { CourseScheduleComponent } from '@shared/components/course-schedule/course-schedule.component';
import { ErrorStateComponent } from '@shared/components/error-state/error-state.component';
import { RecognitionsComponent } from '@shared/components/recognitions/recognitions.component';
import { WishlistHeartComponent } from '@shared/components/wishlist-heart/wishlist-heart.component';
import { ROLE_EXPERT, ROLE_STUDENT } from '@models/roles';
import { School, Program, Course, programLevelKey } from '@models/entities';
import { SchoolService } from '@services/school.service';
import { UserService } from '@services/user.service';
import { TokenService } from '@services/token.service';
import { LocaleService } from '@services/locale.service';
import { WishlistService } from '@services/wishlist.service';
import { TranslocoDirective } from '@jsverse/transloco';
import { pluralKey } from '@i18n/plural';
import { roundRating } from '@shared/format-rating';
import { PageTitleService } from '@shared/page-title';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-school-detail-page',
  imports: [CommonModule, LucideAngularModule, ImageWithFallbackComponent, StarRatingComponent, TranslocoDirective, CourseScheduleComponent, ErrorStateComponent, RouterLink, WishlistHeartComponent, RecognitionsComponent],
  templateUrl: './school-detail-page.component.html'
})
export class SchoolDetailPageComponent {
  /**
   * Bound from `/:lang/schools/:id` by `withComponentInputBinding()`, so it is
   * the raw URL segment — a string, never a number.
   */
  id = input.required<string>();
  private readonly retries = new Subject<string>();
  private loadGeneration = 0;

  private readonly schoolService = inject(SchoolService);
  private readonly tokenService = inject(TokenService);
  private readonly userService = inject(UserService);
  private readonly router = inject(Router);
  private readonly locale = inject(LocaleService);
  private readonly pageTitle = inject(PageTitleService);
  protected readonly wishlist = inject(WishlistService);

  /**
   * Null until the API answers. The page used to receive a whole `School` from
   * its parent; it is reachable by URL now, so it fetches its own.
   */
  school = signal<School | null>(null);
  protected readonly schoolAddress = computed(() => {
    const address = this.school()?.address;
    const location = address?.location?.trim();
    const city = address?.city?.trim();
    const country = address?.country?.trim();
    if (!location && !city && !country) return null;

    return {
      header: [location, city].filter(Boolean).join(', '),
      location,
      cityCountry: [city, country].filter(Boolean).join(', '),
    };
  });

  /** The school request: 'error' shows the retry surface, never placeholder data. */
  schoolStatus = signal<'loading' | 'loaded' | 'error'>('loading');
  readonly isAuthenticated = computed(() => this.tokenService.isAuthenticated());
  private readonly roleName = computed(() => this.tokenService.user()?.role?.name);
  readonly canWishlist = this.wishlist.available;
  /** Mirrors the API: students and experts rate schools. */
  readonly canRateSchool = computed(() => this.roleName() === ROLE_STUDENT || this.roleName() === ROLE_EXPERT);
  /**
   * An expert whose account is pending or rejected is told why instead of getting controls the API would refuse.
   * An absent status (a session stored before approval existed) is not blocked: the API stays the judge.
   */
  readonly expertBlockedStatus = computed(() => {
    const status = this.tokenService.user()?.expertStatus;
    return this.roleName() === ROLE_EXPERT && (status === 'PENDING' || status === 'REJECTED') ? status : null;
  });
  /** Mirrors the API: only approved experts rate programmes and courses. */
  readonly canRateProgramAndCourse = computed(() => this.roleName() === ROLE_EXPERT && this.expertBlockedStatus() === null);
  protected readonly profileLink = computed(() => ['/', this.locale.active(), 'profile']);

  /** Applying goes through the contact page, in the language being read. */
  protected readonly levelKey = programLevelKey;
  protected readonly lang = computed(() => this.locale.active());
  protected readonly contactLink = computed(() => ['/', this.locale.active(), 'contact']);

  readonly ArrowLeft = ArrowLeft;
  readonly MapPin = MapPin;
  readonly Heart = Heart;
  readonly GraduationCap = GraduationCap;
  readonly Clock = Clock;
  readonly Calendar = Calendar;
  readonly Euro = Euro;
  readonly Users = Users;
  readonly Book = Book;
  readonly Star = Star;
  readonly X = X;

  readonly programs = computed(() => this.school()?.programs ?? []);
  showLoginPrompt = signal(false);

  // Course Modal State
  selectedProgram = signal<Program | null>(null);
  courses = signal<Course[]>([]);
  showCoursesModal = signal(false);

  constructor() {
    // The stored session can predate the admin's decision: read the account again for an expert.
    if (this.roleName() === ROLE_EXPERT) {
      this.userService.refreshSessionUser().subscribe();
    }
    // The wishlist lives on the server: fetch it so the heart reflects it after a reload.
    if (this.canWishlist()) {
      this.wishlist.load();
    }

    merge(toObservable(this.id), this.retries).pipe(
      switchMap(segment => {
        this.loadGeneration++;
        if (this.school()) this.closeCoursesModal();
        this.school.set(null);
        this.schoolStatus.set('loading');
        const id = Number(segment);
        if (!Number.isInteger(id)) return of(null);
        return this.schoolService.getSchool(id).pipe(catchError(() => of(null)));
      }),
      takeUntilDestroyed(),
    ).subscribe(school => {
      this.school.set(school);
      this.schoolStatus.set(school ? 'loaded' : 'error');
      if (school) this.pageTitle.set(school.name);
    });
  }

  /**
   * After a school rating is saved, re-reads the school for the server's
   * aggregate. Only the rating is patched, so programmes are not reloaded.
   */
  protected refreshAggregate(): void {
    const id = this.school()?.id;
    const generation = this.loadGeneration;
    if (id === undefined) {
      return;
    }
    this.schoolService.getSchool(id).subscribe({
      next: (fresh) => this.school.update(current =>
        generation === this.loadGeneration && current?.id === id ? { ...current, rating: fresh.rating } : current),
      // The rating itself was saved; a stale aggregate is acceptable.
      error: () => undefined,
    });
  }

  protected retry(): void {
    this.retries.next(this.id());
  }

  /** The school response embeds `programs[].courses`, so there is nothing to fetch. */
  openCoursesModal(program: Program) {
    this.selectedProgram.set(program);
    this.courses.set(program.courses ?? []);
    this.showCoursesModal.set(true);
  }

  closeCoursesModal() {
    this.showCoursesModal.set(false);
    this.selectedProgram.set(null);
    this.courses.set([]);
  }

  sortedProgrammes = computed(() => {
    const locale = this.locale.active();
    return [...this.programs()].sort((a, b) => (a.name || '').localeCompare(b.name || '', locale));
  });

  /** The key for a count, by the plural rule of the language being read. */
  protected plural(base: string, count: number): string {
    return pluralKey(base, count, this.locale.active());
  }

  protected readonly roundRating = roundRating;

  /** Euro amount in the format of the language being read. */
  protected fee(amount: number): string {
    return new Intl.NumberFormat(this.locale.active(), {
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    }).format(amount);
  }

  /** Known to be full: the administrator declared 0 seats. Unknown seats are not full. */
  protected isFull(programme: Program): boolean {
    return programme.availableSeats === 0;
  }

  toggleWishlist(school: School) {
    if (!this.isAuthenticated()) {
      this.showLoginPrompt.set(true);
      return;
    }
    if (this.canWishlist()) this.wishlist.toggle(school);
  }

  handleLoginClick() {
    this.showLoginPrompt.set(false);
    this.goTo('login');
  }

  /**
   * The page is reachable from both the public landing and the student home,
   * so "back" follows the visitor's status rather than browser history — the
   * same rule the old view state machine applied.
   */
  goBack(): void {
    if (this.isAuthenticated()) {
      this.goTo('home');
      return;
    }
    this.goTo();
  }

  /** Navigations stay in the language the visitor is reading. */
  private goTo(...segments: (string | number)[]): void {
    void this.router.navigate(['/', this.locale.active(), ...segments]);
  }
}
