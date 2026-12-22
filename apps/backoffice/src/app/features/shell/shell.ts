import { AccountAvatar } from '@shared/components/account-avatar';
import { LanguageSwitch } from '@shared/components/language-switch';
import { LanguageService } from '@services/language.service';
import { StaffAccess } from '@services/staff-access.service';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { WEB_URL } from '@services/api-config';
import { AuthService } from '@services/auth.service';
import { ThemeService } from '@services/theme.service';
import { TokenService } from '@services/token.service';
import { version } from '../../../../package.json';

@Component({
  selector: 'app-shell',
  imports: [LanguageSwitch, AccountAvatar, RouterOutlet, RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(keydown.escape)': 'closeMenu(true)' },
  template: `
    <div class="flex min-h-screen flex-col bg-background text-foreground">
      <header class="sticky top-0 z-20 flex h-16 items-center gap-1 border-b border-border bg-card px-2 sm:gap-3 sm:px-5">
        <button #menuToggle type="button" data-menu-toggle aria-controls="main-sidebar"
          [attr.aria-expanded]="menuOpen()" aria-label="Menu" (click)="toggleMenu()"
          class="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-accent md:hidden">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>
        </button>
        <div class="mr-auto flex min-w-0 items-center gap-2">
          <span aria-hidden="true" class="hidden size-8 place-items-center rounded-xl bg-brand font-bold text-brand-foreground sm:grid">M</span>
          <span class="truncate font-semibold tracking-tight sm:text-lg">MeetStudent</span>
          <span class="hidden text-xs font-medium text-muted-foreground sm:inline">Admin</span>
        </div>
        <app-language-switch />
        <button type="button" data-theme-toggle [attr.aria-label]="lang.t('Basculer le thème', 'Toggle theme')"
          [attr.aria-pressed]="theme.resolved() === 'dark'" (click)="theme.toggle()"
          class="grid size-9 shrink-0 place-items-center rounded-full hover:bg-accent">
          <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
            @if (theme.resolved() === 'dark') {
              <circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>
            } @else {
              <path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z"/>
            }
          </svg>
        </button>
        <button type="button" data-logout (click)="logout()" class="btn btn-secondary shrink-0 max-sm:w-9 max-sm:px-0">
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5"/></svg>
          <span class="max-sm:sr-only">{{ lang.t('Se déconnecter', 'Sign out') }}</span>
        </button>
      </header>
      <div class="flex min-w-0 flex-1">
        @if (menuOpen()) {
          <div data-backdrop (click)="closeMenu()" class="fixed inset-0 z-30 bg-foreground/40 md:hidden" aria-hidden="true"></div>
        }
        <aside
          id="main-sidebar"
          #sidebar
          (keydown)="keepFocus($event)"
          [attr.aria-label]="lang.t('Menu du compte', 'Account menu')"
          [class.hidden]="!menuOpen()"
          class="fixed inset-y-0 left-0 z-40 w-64 max-w-[90vw] shrink-0 border-r border-border bg-card md:sticky md:top-16 md:z-auto md:block md:h-[calc(100dvh-4rem)]"
        >
          <div class="flex h-full flex-col">
            <nav [attr.aria-label]="lang.t('Navigation principale', 'Main navigation')" class="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-4">
              @for (item of nav(); track item.path) {
                <a [routerLink]="item.path" ariaCurrentWhenActive="page"
                  routerLinkActive="bg-brand-soft text-brand-soft-foreground"
                  class="block rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-accent focus-visible:outline-2 focus-visible:outline-brand">
                  {{ lang.t(item.label, item.english) }}
                </a>
              }
            </nav>
            <div class="border-t border-border p-3">
              <a routerLink="/profile" routerLinkActive="bg-brand-soft text-brand-soft-foreground"
                (click)="closeMenu()" ariaCurrentWhenActive="page"
                class="flex items-center gap-3 rounded-xl p-2.5 hover:bg-accent focus-visible:outline-2 focus-visible:outline-brand">
                <app-account-avatar [name]="displayName()" class="size-10 text-sm" />
                <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span class="truncate text-sm font-semibold">{{ displayName() || lang.t('Mon compte', 'My account') }}</span>
                  <span class="text-xs font-medium text-brand-soft-foreground">{{ lang.t('Mon profil', 'My profile') }}</span>
                </span>
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="m9 6 6 6-6 6"/></svg>
              </a>
            </div>
          </div>
        </aside>
        <div class="flex min-w-0 flex-1 flex-col">
          <main class="min-w-0 flex-1 p-4 md:p-6"><router-outlet /></main>
          <footer class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border bg-card px-4 py-3 text-sm text-muted-foreground md:px-6">
            <span>© MeetStudent · v{{ version }}</span>
            <a data-public-site [href]="webUrl" class="underline hover:text-foreground">{{ lang.t('Site public', 'Public site') }}</a>
          </footer>
        </div>
      </div>
    </div>
  `,
})
export class Shell {
  readonly lang = inject(LanguageService);
  protected readonly theme = inject(ThemeService);
  private readonly injector = inject(Injector);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly tokens = inject(TokenService);
  private readonly toggleButton = viewChild<ElementRef<HTMLButtonElement>>('menuToggle');
  private readonly sidebar = viewChild<ElementRef<HTMLElement>>('sidebar');

  protected readonly webUrl = inject(WEB_URL);
  protected readonly version = version;
  readonly menuOpen = signal(false);

  readonly nav = inject(StaffAccess).navigation;
  readonly displayName = this.tokens.displayName;

  constructor() {
    const sub = this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd) this.menuOpen.set(false);
    });
    const desktop = window.matchMedia('(min-width: 48rem)');
    const closeOnResize = () => this.closeMenu();
    desktop.addEventListener('change', closeOnResize);
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      desktop.removeEventListener('change', closeOnResize);
    });
  }

  toggleMenu() {
    this.menuOpen.update((open) => !open);
    if (this.menuOpen()) {
      afterNextRender(() => {
        if (this.menuOpen()) this.sidebar()?.nativeElement.querySelector('a')?.focus();
      }, { injector: this.injector });
    }
  }

  keepFocus(event: KeyboardEvent) {
    if (event.key !== 'Tab' || !this.menuOpen()) return;
    const links = this.sidebar()?.nativeElement.querySelectorAll('a');
    if (!links?.length) return;
    const first = links[0];
    const last = links[links.length - 1];
    if (event.target === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }

  closeMenu(restoreFocus = false) {
    if (!this.menuOpen()) return;
    this.menuOpen.set(false);
    if (restoreFocus) this.toggleButton()?.nativeElement.focus();
  }

  logout() {
    this.auth.logout();
    this.tokens.showLogin(this.router);
  }
}
