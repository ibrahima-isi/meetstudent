import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal, Type } from '@angular/core';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { NEVER, firstValueFrom, of, throwError } from 'rxjs';
import { translocoOptions } from '@i18n/transloco.config';
import { LocaleService } from '@services/locale.service';
import { MediaService } from '@services/media.service';
import { ProgramService } from '@services/program.service';
import { CourseService } from '@services/course.service';
import { SchoolService } from '@services/school.service';
import { TokenService } from '@services/token.service';
import { WishlistService } from '@services/wishlist.service';
import { LoginFormComponent } from '../features/auth/login-form/login-form.component';
import { ForgotPasswordComponent } from '../features/auth/forgot-password/forgot-password.component';
import { ResetPasswordComponent } from '../features/auth/reset-password/reset-password.component';
import { VerifyEmailComponent } from '../features/auth/verify-email/verify-email.component';
import { EmailVerificationBannerComponent } from './components/email-verification-banner/email-verification-banner.component';
import { RegisterFormComponent } from '../features/auth/register-form/register-form.component';
import { KeyFiguresComponent } from '../features/public/landing-page/sections/key-figures.component';
import { FeaturedSchoolsComponent } from '../features/public/landing-page/sections/featured-schools.component';
import { HowItWorksComponent } from '../features/public/landing-page/sections/how-it-works.component';
import { CtaBandComponent } from '../features/public/landing-page/sections/cta-band.component';
import { SiteFooterComponent } from '../features/public/landing-page/sections/site-footer.component';
import { TestimonialsComponent } from '../features/public/landing-page/sections/testimonials.component';
import { LandingPageComponent } from '../features/public/landing-page/landing-page.component';
import { LandingHeroComponent } from '../features/public/landing-page/sections/landing-hero.component';
import { SchoolsPageComponent } from '../features/public/schools-page/schools-page.component';
import { SchoolsRankingPageComponent } from '../features/public/schools-ranking-page/schools-ranking-page.component';
import { ProgramsRankingPageComponent } from '../features/public/programs-ranking-page/programs-ranking-page.component';
import { SchoolsComparePageComponent } from '../features/public/schools-compare-page/schools-compare-page.component';
import { CoursesComparePageComponent } from '../features/public/courses-compare-page/courses-compare-page.component';
import { ProgramsComparePageComponent } from '../features/public/programs-compare-page/programs-compare-page.component';
import { ProgramDetailPageComponent } from '../features/public/program-detail-page/program-detail-page.component';
import { ProgramsPageComponent } from '../features/public/programs-page/programs-page.component';
import { AccreditationsPageComponent } from '../features/public/accreditations-page/accreditations-page.component';
import { CoursesPageComponent } from '../features/public/courses-page/courses-page.component';
import { HomePageComponent } from '../features/student/home-page/home-page.component';
import { ProfilePageComponent } from '../features/student/profile-page/profile-page.component';
import { SchoolDetailPageComponent } from '../features/student/school-detail-page/school-detail-page.component';
import { UserDocumentsComponent } from '../features/student/user-documents/user-documents.component';
import { ForumPageComponent } from '../features/public/forum-page/forum-page.component';
import { ForumThreadPageComponent } from '../features/public/forum-thread-page/forum-thread-page.component';
import { ForumComposerComponent } from '../features/public/forum-shared/forum-composer.component';
import { ForumGateComponent } from '../features/public/forum-shared/forum-gate.component';
import { PublicShellComponent } from './layouts/public-shell/public-shell.component';
import { AuthLayoutComponent } from './layouts/auth-layout/auth-layout.component';
import { AuthBrandPanelComponent } from './layouts/auth-layout/auth-brand-panel.component';
import { DockNavbarComponent } from './components/dock-navbar/dock-navbar.component';
import { ErrorStateComponent } from './components/error-state/error-state.component';
import { ImageWithFallbackComponent } from './components/image-with-fallback/image-with-fallback.component';
import { LanguageSwitcherComponent } from './components/language-switcher/language-switcher.component';
import { NotFoundComponent } from './components/not-found/not-found.component';
import { StarRatingComponent } from './components/star-rating/star-rating.component';
import { MeshBackgroundComponent } from './components/mesh-background/mesh-background.component';
import { ThemeToggleComponent } from './components/theme-toggle/theme-toggle.component';
import { WishlistCartComponent } from './components/wishlist-cart/wishlist-cart.component';

/**
 * Guard for the dark/light sweep: a raw palette class that only works on one
 * background (`bg-white`, `text-gray-900`, `border-gray-200`, `bg-red-50`...)
 * must either be replaced by a semantic token (`bg-card`, `text-foreground`,
 * `border-border`...) or be paired with a `dark:` class of the same kind and
 * the same variant (`hover:`, `focus:`...). Colours that read on both
 * backgrounds (brand buttons with white text, overlays) are listed below.
 */
const PALETTE = /^(bg|text|border|ring|divide|placeholder|from|to|via|fill|stroke)-(white|black|(?:gray|slate|zinc|neutral|stone|red|green|blue|indigo|purple|yellow|amber)-\d+)(\/\d+)?$/;

const BOTH_MODES = new Set([
  'bg-indigo-600',
  'hover:bg-indigo-700',
  'bg-indigo-600/90',
  'bg-gray-800/80',
  'text-white',
  'from-indigo-600',
  'to-purple-700',
  'text-indigo-100',
  'fill-yellow-400',
  'text-yellow-400',
  'focus:ring-indigo-500',
  // Overlays and tints over photos, readable on either theme.
  'bg-black/50',
  'bg-black/60',
  'from-black/60',
  'bg-white/20',
  'bg-red-600',
  'hover:bg-red-700',
  'text-indigo-300',
]);

function lightOnlyClasses(root: HTMLElement): string[] {
  const offenders = new Set<string>();
  for (const element of Array.from(root.querySelectorAll('*'))) {
    const classes = (element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
    for (const cls of classes) {
      if (cls.startsWith('dark:') || BOTH_MODES.has(cls) || !PALETTE.test(cls.split(':').pop()!)) {
        continue;
      }
      const parts = cls.split(':');
      const utility = parts.pop()!;
      const variants = parts.length ? parts.join(':') + ':' : '';
      const kind = utility.split('-')[0];
      const paired = classes.some((other) => other.startsWith(`dark:${variants}${kind}-`));
      if (!paired) {
        offenders.add(cls);
      }
    }
  }
  return [...offenders].sort();
}

describe('dark mode: no light-only palette classes', () => {
  const school = {
    id: 1,
    name: 'Harvard',
    description: 'd',
    type: 'Univ',
    rating: 4,
    reviewCount: 2,
    coverImageUrl: '',
    address: { city: 'Cambridge', location: 'MA' },
    tags: [1, 2, 3].map((id) => ({ id, name: `tag${id}` })),
  };

  const secondSchool = { ...school, id: 2, name: 'Stanford', tags: [] };
  const programmes = [
    { id: 10, name: 'Computer Science', level: 'MASTER', duration: 2, startDate: '2026-09', availableSeats: 18, rating: 4, description: 'p', courses: [{ id: 100, name: 'Algorithms', code: 'CS101' }] },
    { id: 11, name: 'Law', level: 'LICENCE', duration: 3, startDate: '2026-09', availableSeats: 0, rating: 3 },
  ];
  const detailedSchool = {
    ...school,
    address: { city: 'Cambridge', location: 'MA', country: 'USA' },
    accreditations: [{ id: 1, name: 'AACSB' }],
    programs: programmes,
  };
  const student = { id: 7, firstname: 'Ada', lastname: 'L', email: 'a@b.c', role: { name: 'ROLE_STUDENT' } };
  const expert = { ...student, role: { name: 'ROLE_EXPERT' } };
  const documents = [
    { id: 1, category: 'DIPLOMA', verificationStatus: 'PENDING', rejectionReason: null, originalFilename: 'a.pdf' },
    { id: 2, category: 'CERTIFICATE', verificationStatus: 'VERIFIED', rejectionReason: null, originalFilename: 'b.pdf' },
    { id: 3, category: 'BULLETIN', verificationStatus: 'REJECTED', rejectionReason: 'Blurry', originalFilename: 'c.pdf' },
  ];

  /** Detail page as this role; the effect that loads the school runs on the first detectChanges. */
  const detailAs = (role: typeof student | typeof expert) => (c: any, f: ComponentFixture<any>) => {
    TestBed.inject(TokenService).user.set(role as never);
    f.componentRef.setInput('id', '1');
  };
  const homeWith = (answer: unknown) => () =>
    spyOn(TestBed.inject(SchoolService), 'getSchools').and.returnValue(answer as never);
  const profileAs = (role: typeof student | typeof expert) => (c: any) => {
    c.profile.set(role);
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideTransloco(translocoOptions),
        {
          provide: SchoolService,
          useValue: {
            getSchools: () => of({ content: [school, secondSchool], last: false, totalElements: 5 }),
            getSchool: () => of(detailedSchool),
            getCatalogueCities: () => of(['Dakar', 'Thiès']),
          },
        },
        { provide: ProgramService, useValue: { getPrograms: () => of({ content: [] }), getProgram: () => of({ id: 1, name: 'P' }) } },
        { provide: MediaService, useValue: { mine: () => of(documents), resolveUrl: () => null } },
        {
          provide: TokenService,
          useValue: { isAuthenticated: signal(true), user: signal(student), clear: () => undefined },
        },
        {
          provide: WishlistService,
          useValue: {
            available: signal(true),
            schools: signal([school]),
            programs: signal([{ id: 21, name: 'Licence Info', schoolId: 1, schoolName: 'School', duration: 3 }]),
            programsError: signal(true),
            status: signal('loaded'),
            error: signal(true),
            load: () => undefined,
            has: (id: number) => id === 1,
            isPending: (id: number) => id === 2,
            hasProgram: (id: number) => id === 21,
            isProgramPending: () => false,
            toggleProgram: () => undefined,
            dismissError: () => undefined,
            toggle: () => undefined,
          },
        },
      ],
    });
    await firstValueFrom(TestBed.inject(LocaleService).use('en'));
  });

  async function render<T>(type: Type<T>, setup?: (component: T, fixture: ComponentFixture<T>) => void): Promise<HTMLElement> {
    const fixture: ComponentFixture<T> = TestBed.createComponent(type);
    setup?.(fixture.componentInstance, fixture);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const detailSetup = (extra?: (c: any, f: ComponentFixture<any>) => void, role = student) => {
    const as = detailAs(role);
    return (c: any, f: ComponentFixture<any>) => {
      as(c, f);
      extra?.(c, f);
    };
  };

  const cases: [string, Type<unknown>, ((component: any, fixture: ComponentFixture<any>) => void)?][] = [
    ['auth layout', AuthLayoutComponent],
    ['auth brand panel', AuthBrandPanelComponent],
    ['public shell', PublicShellComponent],
    ['login form', LoginFormComponent],
    [
      'login form with error and success',
      LoginFormComponent,
      (c) => {
        c.error.set('auth.login.failed');
        c.success.set({ key: 'auth.login.registered', params: {} });
        c.loginForm.markAllAsTouched();
      },
    ],
    ['forgot password', ForgotPasswordComponent],
    [
      'forgot password, sent and email disabled',
      ForgotPasswordComponent,
      (c) => {
        c.emailEnabled.set(false);
        c.sent.set(true);
        c.error.set('auth.forgot.failed');
      },
    ],
    ['reset password', ResetPasswordComponent, (c) => c.state.set('form')],
    [
      'reset password with errors',
      ResetPasswordComponent,
      (c) => {
        c.state.set('form');
        c.error.set('auth.reset.failed');
        c.form.markAllAsTouched();
      },
    ],
    ['reset password, invalid link', ResetPasswordComponent, (c) => c.state.set('invalid')],
    ['reset password, expired link', ResetPasswordComponent, (c) => c.state.set('expired')],
    ['verify email, verifying', VerifyEmailComponent, (c) => c.state.set('verifying')],
    ['verify email, confirmed', VerifyEmailComponent, (c) => c.state.set('success')],
    ['verify email, expired link', VerifyEmailComponent, (c) => c.state.set('expired')],
    ['verify email, invalid link', VerifyEmailComponent, (c) => c.state.set('invalid')],
    ['verify email, failure', VerifyEmailComponent, (c) => c.state.set('error')],
    ['email verification banner', EmailVerificationBannerComponent, (c) => c.feedback.set('alreadyVerified')],
    ['register step 1 (student)', RegisterFormComponent, (c) => c.userType.set('student')],
    [
      'register step 1 (teacher, suggestions)',
      RegisterFormComponent,
      (c) => {
        c.userType.set('teacher');
        c.error.set('auth.register.failed');
      },
    ],
    ['register step 2', RegisterFormComponent, (c) => c.step.set(2)],
    [
      'schools page with schools',
      SchoolsPageComponent,
      (c) => {
        c.schools.set([school]);
        c.status.set('loaded');
        c.showFilters.set(true);
      },
    ],
    ['schools page loading', SchoolsPageComponent, (c) => c.status.set('loading')],
    ['schools page error', SchoolsPageComponent, (c) => c.status.set('error')],
    [
      'programs page with programs',
      ProgramsPageComponent,
      (c) => {
        c.programs.set([{ id: 1, name: 'Data', code: 'DS', schoolId: 1, schoolName: 'School' }]);
        c.status.set('loaded');
      },
    ],
    [
      'program detail page loaded',
      ProgramDetailPageComponent,
      (c) => {
        c.program.set({
          id: 1, name: 'Data', schoolId: 1, schoolName: 'School', description: 'd', level: 'MASTER', annualFee: 1500,
          availableSeats: 3, duration: 2, courses: [{ id: 1, name: 'Algorithms', description: 'a' }],
        });
        c.status.set('loaded');
      },
    ],
    ['program detail page full', ProgramDetailPageComponent, (c) => { c.program.set({ id: 1, name: 'Data', availableSeats: 0 }); c.status.set('loaded'); }],
    ['program detail page loading', ProgramDetailPageComponent, (c) => c.status.set('loading')],
    ['program detail page error', ProgramDetailPageComponent, (c) => c.status.set('error')],
    ['programs page loading', ProgramsPageComponent, (c) => c.status.set('loading')],
    ['programs page error', ProgramsPageComponent, (c) => c.status.set('error')],
    [
      'courses page with courses',
      CoursesPageComponent,
      (c) => {
        c.courses.set([{ id: 1, name: 'Algorithms', code: 'ALG', programId: 1, programName: 'Program', averageRate: 4 }]);
        c.status.set('loaded');
      },
    ],
    ['courses page loading', CoursesPageComponent, (c) => c.status.set('loading')],
    ['courses page error', CoursesPageComponent, (c) => c.status.set('error')],
    [
      'accreditations page with accreditations',
      AccreditationsPageComponent,
      (c) => {
        c.accreditations.set([
          { id: 1, name: 'AACSB', code: 'AACSB', description: 'Label' },
          { id: 2, name: 'Bare', code: 'BARE' },
        ]);
        c.status.set('loaded');
      },
    ],
    ['accreditations page loading', AccreditationsPageComponent, (c) => c.status.set('loading')],
    ['accreditations page error', AccreditationsPageComponent, (c) => c.status.set('error')],
    ['error state', ErrorStateComponent, undefined],
    [
      'image with fallback',
      ImageWithFallbackComponent,
      (c, f) => {
        f.componentRef.setInput('src', 'broken.png');
        c.didError.set(true);
      },
    ],
    ['language switcher', LanguageSwitcherComponent],
    ['not found', NotFoundComponent],
    ['theme toggle', ThemeToggleComponent],
    ['dock navbar', DockNavbarComponent],
    ['dock navbar with the account menu open', DockNavbarComponent, (c) => c.accountOpen.set(true)],
    ['mesh background', MeshBackgroundComponent],
    ['landing page', LandingPageComponent],
    ['landing hero', LandingHeroComponent],
    ['key figures', KeyFiguresComponent],
    ['how it works', HowItWorksComponent],
    ['featured schools', FeaturedSchoolsComponent],
    ['featured schools loading', FeaturedSchoolsComponent, () => spyOn(TestBed.inject(SchoolService), 'getSchools').and.returnValue(NEVER)],
    ['featured schools error', FeaturedSchoolsComponent, () => spyOn(TestBed.inject(SchoolService), 'getSchools').and.returnValue(throwError(() => new Error('x')))],
    ['testimonials', TestimonialsComponent],
    ['cta band', CtaBandComponent],
    ['site footer', SiteFooterComponent],
    ['wishlist cart', WishlistCartComponent, (c) => c.isOpen.set(true)],
    ['home with schools, filters and load more', HomePageComponent, (c) => c.showFilters.set(true)],
    ['home with a failed load more', HomePageComponent, (c) => c.loadMoreFailed.set(true)],
    ['home empty', HomePageComponent, homeWith(of({ content: [], last: true, totalElements: 0 }))],
    ['home loading', HomePageComponent, homeWith(NEVER)],
    ['home error', HomePageComponent, homeWith(throwError(() => new Error('x')))],
    ['school detail as student', SchoolDetailPageComponent, detailSetup()],
    ['school detail as expert with course modal', SchoolDetailPageComponent, detailSetup((c) => c.openCoursesModal(programmes[0]), expert)],
    ['school detail as expert, login prompt', SchoolDetailPageComponent, detailSetup((c) => c.showLoginPrompt.set(true), expert)],
    [
      'school detail loading',
      SchoolDetailPageComponent,
      detailSetup(() => spyOn(TestBed.inject(SchoolService), 'getSchool').and.returnValue(NEVER)),
    ],
    [
      'school detail error',
      SchoolDetailPageComponent,
      detailSetup(() => spyOn(TestBed.inject(SchoolService), 'getSchool').and.returnValue(throwError(() => new Error('x')))),
    ],
    [
      'school detail with programmes loading',
      SchoolDetailPageComponent,
      detailSetup(() => {
        spyOn(TestBed.inject(SchoolService), 'getSchool').and.returnValue(of({ ...detailedSchool, programs: [] }) as never);
        spyOn(TestBed.inject(ProgramService), 'getPrograms').and.returnValue(NEVER);
      }),
    ],
    [
      'school detail with programmes error',
      SchoolDetailPageComponent,
      detailSetup(() => {
        spyOn(TestBed.inject(SchoolService), 'getSchool').and.returnValue(of({ ...detailedSchool, programs: [] }) as never);
        spyOn(TestBed.inject(ProgramService), 'getPrograms').and.returnValue(throwError(() => new Error('x')));
      }),
    ],
    [
      'forum list with threads, pager and open form',
      ForumPageComponent,
      (c) => {
        c.threads.set([
          { id: 1, title: 'T', body: 'B', authorName: 'Awa', authorRole: 'STUDENT', authorDeleted: false, mine: false, locked: true, hidden: false, replyCount: 2, schoolName: 'S', createdAt: '2026-10-01T00:00:00Z' },
          { id: 2, title: 'T2', body: 'B2', authorDeleted: true, mine: false, locked: false, hidden: false, replyCount: 0, createdAt: '2026-10-01T00:00:00Z' },
        ]);
        c.totalPages.set(3);
        c.pageNumber.set(1);
        c.schools.set([{ id: 1, name: 'S' }]);
        c.composing.set(true);
        c.status.set('loaded');
      },
    ],
    ['forum list loading', ForumPageComponent, (c) => c.status.set('loading')],
    ['forum list empty', ForumPageComponent, (c) => c.status.set('loaded')],
    ['forum list error', ForumPageComponent, (c) => c.status.set('error')],
    [
      'forum thread with replies, edit and delete',
      ForumThreadPageComponent,
      (c) => {
        c.thread.set({ id: 1, title: 'T', body: 'B', authorName: 'Awa', authorRole: 'EXPERT', authorDeleted: false, mine: true, locked: false, hidden: false, replyCount: 1, createdAt: '2026-10-01T00:00:00Z', modifiedAt: '2026-10-02T00:00:00Z' });
        c.replies.set([{ id: 2, threadId: 1, body: 'R', authorName: 'Moussa', authorRole: 'STUDENT', authorDeleted: false, mine: true, hidden: false, createdAt: '2026-10-01T00:00:00Z' }]);
        c.confirming.set({ kind: 'reply', id: 2 });
        c.actionError.set('failed');
        c.hasMore.set(true);
        c.moreFailed.set(true);
        c.repliesStatus.set('loaded');
        c.status.set('loaded');
      },
    ],
    [
      'forum thread locked, replies failing',
      ForumThreadPageComponent,
      (c) => {
        c.thread.set({ id: 1, title: 'T', body: 'B', authorDeleted: true, mine: false, locked: true, hidden: false, replyCount: 0, createdAt: '2026-10-01T00:00:00Z' });
        c.repliesStatus.set('error');
        c.status.set('loaded');
      },
    ],
    ['forum thread not found', ForumThreadPageComponent],
    ['forum thread loading', ForumThreadPageComponent, (c) => c.status.set('loading')],
    ['forum composer with errors', ForumComposerComponent, (c, f) => {
      f.componentRef.setInput('kind', 'thread');
      f.componentRef.setInput('schools', [{ id: 1, name: 'S' }]);
      c.failure.set({ kind: 'rateLimited', seconds: 30 });
      c.form.markAllAsTouched();
    }],
    ...(['anonymous', 'pending', 'rejected', 'unverified', 'readOnly'] as const).map(
      (state) => [`forum gate (${state})`, ForumGateComponent, (_c: any, f: ComponentFixture<any>) => f.componentRef.setInput('state', state)] as [string, Type<unknown>, ((component: any, fixture: ComponentFixture<any>) => void)?],
    ),
    ['profile (student, wishlist, documents)', ProfilePageComponent, profileAs(student)],
    ['profile editing as student', ProfilePageComponent, (c) => { profileAs(student)(c); c.isEditing.set(true); }],
    ['profile editing as expert', ProfilePageComponent, (c) => { profileAs(expert)(c); c.isEditing.set(true); }],
    ['user documents with every status', UserDocumentsComponent],
    ['user documents with upload progress and error', UserDocumentsComponent, (c) => {
      c.uploadProgress.set(40);
      c.error.set('documents.errors.uploadFailed');
    }],
    ['user documents with delete confirmation', UserDocumentsComponent, (c) => c.pendingDeleteId.set(1)],
    ['user documents empty', UserDocumentsComponent, () => spyOn(TestBed.inject(MediaService), 'mine').and.returnValue(of([]))],
    ['user documents loading', UserDocumentsComponent, () => spyOn(TestBed.inject(MediaService), 'mine').and.returnValue(NEVER)],
  ];

  for (const [name, type, setup] of cases) {
    it(`${name} has none`, async () => {
      const root = await render(type, setup);
      expect(lightOnlyClasses(root)).toEqual([]);
    });
  }

  /** Comparison screens need a URL; each case also proves its state is on screen. */
  const withUrl = (url: string, extra?: (c: any) => void) => (c: any) => {
    void TestBed.inject(Router).navigateByUrl(url);
    extra?.(c);
  };
  const compareWith = (answer: (id: number) => unknown) => withUrl('/?ids=1,2', () =>
    spyOn(TestBed.inject(SchoolService), 'getSchool').and.callFake(answer as never));
  const compareProgramsWith = (answer: (id: number) => unknown) => withUrl('/?ids=1,2', () =>
    spyOn(TestBed.inject(ProgramService), 'getProgram').and.callFake(answer as never));
  const compareCoursesWith = (answer: (id: number) => unknown) => withUrl('/?ids=1,2', () =>
    spyOn(TestBed.inject(CourseService), 'getCourse').and.callFake(answer as never));
  const rankingWith = (answer: (page: number) => unknown) => () => {
    spyOn(TestBed.inject(SchoolService), 'getSchools').and.callFake(answer as never);
  };
  const programRankingWith = (answer: (page: number) => unknown) => () => {
    spyOn(TestBed.inject(ProgramService), 'getPrograms').and.callFake(answer as never);
  };
  const comparisonCases: [string, Type<unknown>, (c: any) => void, string][] = [
    [
      'schools page with a full comparison selection and the limit message',
      SchoolsPageComponent,
      withUrl('/?compare=1,2,3', (c) => {
        c.schools.set([school, secondSchool]);
        c.status.set('loaded');
        c.limitReached.set(true);
      }),
      '[data-testid="compare-limit"]',
    ],
    [
      'compare page loaded',
      SchoolsComparePageComponent,
      compareWith((id) => of({ ...detailedSchool, id, rating: id === 2 ? undefined : 4 })),
      'table',
    ],
    ['compare page loading', SchoolsComparePageComponent, compareWith(() => NEVER), '[aria-busy="true"]'],
    ['compare page error', SchoolsComparePageComponent, compareWith(() => throwError(() => new Error('x'))), 'app-error-state'],
    [
      'compare page with an unknown school',
      SchoolsComparePageComponent,
      compareWith((id) => (id === 2 ? throwError(() => new HttpErrorResponse({ status: 404 })) : of(detailedSchool))),
      '[role="alert"] a',
    ],
    ['compare page with too few schools', SchoolsComparePageComponent, withUrl('/?ids=1'), 'a[href="/en/schools"]'],
    [
      'programs page with a full comparison selection and the limit message',
      ProgramsPageComponent,
      withUrl('/?compare=1,2,3', (c) => {
        c.programs.set([{ id: 1, name: 'Data' }, { id: 4, name: 'Web' }]);
        c.status.set('loaded');
        c.limitReached.set(true);
      }),
      '[data-testid="compare-limit"]',
    ],
    [
      'programs compare page loaded',
      ProgramsComparePageComponent,
      compareProgramsWith((id) => of({ id, name: `P${id}`, code: 'C', duration: 2, rating: id === 2 ? undefined : 4, schoolId: 1, schoolName: 'S', courses: [] })),
      'table',
    ],
    ['programs compare page loading', ProgramsComparePageComponent, compareProgramsWith(() => NEVER), '[aria-busy="true"]'],
    ['programs compare page error', ProgramsComparePageComponent, compareProgramsWith(() => throwError(() => new Error('x'))), 'app-error-state'],
    [
      'programs compare page with an unknown program',
      ProgramsComparePageComponent,
      compareProgramsWith((id) => (id === 2 ? throwError(() => new HttpErrorResponse({ status: 404 })) : of({ id, name: 'P' }))),
      '[role="alert"] a',
    ],
    ['programs compare page with too few programs', ProgramsComparePageComponent, withUrl('/?ids=1'), 'a[href="/en/programs"]'],
    [
      'courses page with a full comparison selection and the limit message',
      CoursesPageComponent,
      withUrl('/?compare=1,2,3', (c) => {
        const content = [{ id: 1, name: 'Algorithms' }, { id: 4, name: 'Web' }];
        spyOn(TestBed.inject(CourseService), 'listCourses').and.returnValue(of({ content, last: true, totalElements: 2 }) as never);
        c.limitReached.set(true);
      }),
      '[data-testid="compare-limit"]',
    ],
    [
      'courses compare page loaded',
      CoursesComparePageComponent,
      compareCoursesWith((id) => of({ id, name: `C${id}`, code: 'C', programName: 'P', averageRate: id === 2 ? null : 4 })),
      'table',
    ],
    ['courses compare page loading', CoursesComparePageComponent, compareCoursesWith(() => NEVER), '[aria-busy="true"]'],
    ['courses compare page error', CoursesComparePageComponent, compareCoursesWith(() => throwError(() => new Error('x'))), 'app-error-state'],
    [
      'courses compare page with an unknown course',
      CoursesComparePageComponent,
      compareCoursesWith((id) => (id === 2 ? throwError(() => new HttpErrorResponse({ status: 404 })) : of({ id, name: 'C' }))),
      '[role="alert"] a',
    ],
    [
      'ranking page loaded with more pages to come',
      SchoolsRankingPageComponent,
      rankingWith(() => of({ content: [{ id: 1, name: 'A', rating: 4, reviewCount: 2 }, { id: 2, name: 'B' }], last: false, totalElements: 12 })),
      '[data-testid="rank-more"]',
    ],
    ['ranking page loading', SchoolsRankingPageComponent, rankingWith(() => NEVER), '[aria-busy="true"]'],
    ['ranking page empty', SchoolsRankingPageComponent, rankingWith(() => of({ content: [], last: true, totalElements: 0 })), '[data-testid="rank-empty"]'],
    ['ranking page error', SchoolsRankingPageComponent, rankingWith(() => throwError(() => new Error('x'))), 'app-error-state'],
    ['ranking page switch', SchoolsRankingPageComponent, rankingWith(() => of({ content: [], last: true, totalElements: 0 })), '[data-testid="ranking-switch"] a[aria-current="page"]'],
    [
      'programmes ranking page loaded with more pages to come',
      ProgramsRankingPageComponent,
      programRankingWith(() =>
        of({
          content: [{ id: 1, name: 'A', rating: 4, schoolName: 'S', duration: 2, code: 'X' }, { id: 2, name: 'B' }],
          last: false,
          totalElements: 12,
        }),
      ),
      '[data-testid="rank-more"]',
    ],
    ['programmes ranking page loading', ProgramsRankingPageComponent, programRankingWith(() => NEVER), '[aria-busy="true"]'],
    ['programmes ranking page empty', ProgramsRankingPageComponent, programRankingWith(() => of({ content: [], last: true, totalElements: 0 })), '[data-testid="rank-empty"]'],
    ['programmes ranking page error', ProgramsRankingPageComponent, programRankingWith(() => throwError(() => new Error('x'))), 'app-error-state'],
    ['programmes ranking page switch', ProgramsRankingPageComponent, programRankingWith(() => of({ content: [], last: true, totalElements: 0 })), '[data-testid="ranking-switch"] a[aria-current="page"]'],
    ['courses compare page with too few courses', CoursesComparePageComponent, withUrl('/?ids=1'), 'a[href="/en/courses"]'],
  ];

  for (const [name, type, setup, shown] of comparisonCases) {
    it(`${name} has none`, async () => {
      const root = await render(type, setup);
      expect(root.querySelector(shown)).withContext(shown).not.toBeNull();
      expect(lightOnlyClasses(root)).toEqual([]);
    });
  }

  it('ranking page with a failed continuation has none', async () => {
    rankingWith((page) =>
      page === 0 ? of({ content: [{ id: 1, name: 'A', rating: 4 }], last: false, totalElements: 12 }) : throwError(() => new Error('x')),
    )();
    const fixture = TestBed.createComponent(SchoolsRankingPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-testid="rank-more"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="rank-more-error"]')).not.toBeNull();
    expect(lightOnlyClasses(root)).toEqual([]);
  });

  it('programmes ranking page with a failed continuation has none', async () => {
    programRankingWith((page) =>
      page === 0 ? of({ content: [{ id: 1, name: 'A', rating: 4 }], last: false, totalElements: 12 }) : throwError(() => new Error('x')),
    )();
    const fixture = TestBed.createComponent(ProgramsRankingPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-testid="rank-more"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="rank-more-error"]')).not.toBeNull();
    expect(lightOnlyClasses(root)).toEqual([]);
  });

  it('star rating has none', async () => {
    const root = await render(StarRatingComponent, (c, f) => {
      f.componentRef.setInput('itemId', 1);
      f.componentRef.setInput('itemType', 'school');
      c.rating.set(3);
    });
    expect(lightOnlyClasses(root)).toEqual([]);
  });

  it('puts the theme toggle on every screen a visitor can reach', async () => {
    for (const type of [PublicShellComponent]) {
      const root = await render(type as Type<unknown>);
      expect(root.querySelector('app-theme-toggle button')).withContext(type.name).not.toBeNull();
    }
  });

});
