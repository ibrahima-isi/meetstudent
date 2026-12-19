import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { TokenService } from '@services/token.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly tokens = inject(TokenService);
  private readonly router = inject(Router);

  constructor() {
    effect(() => {
      const transition = this.tokens.transition();
      if (transition === 'reload') {
        // A new login verified the same account. Discard all pending work
        // and restore only an internal, localized page.
        const url = this.router.parseUrl(this.router.url);
        const target = url.queryParamMap.get('returnUrl') ?? this.router.url;
        const safe = /^\/(fr|en)\/(?!login|register|auth\/callback\/)/.test(target);
        window.location.replace(safe ? target : this.homeUrl());
      } else if (transition === 'signed-out') {
        // Hide the page even when the lazy login chunk cannot load offline.
        void this.router.navigateByUrl(this.loginUrl()).then(() => {
          if (this.router.url === this.loginUrl() && this.tokens.transition() === 'signed-out') {
            this.tokens.transition.set(null);
          }
        }).catch(() => { /* A link remains available offline. */ });
      }
    });
  }

  protected closeTab() {
    window.close();
  }

  protected homeUrl() {
    return this.router.url.startsWith('/en/') ? '/en/home' : '/fr/home';
  }

  protected retry() {
    window.location.reload();
  }

  protected loginUrl() {
    const transition = this.tokens.transition();
    if (transition && typeof transition === 'object') return transition.expired;
    return this.router.url.startsWith('/en/') ? '/en/login' : '/fr/login';
  }
}
