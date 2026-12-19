import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocaleService } from '@services/locale.service';
import { TokenService } from '@services/token.service';
import { SocialAuthService } from '@services/social-auth.service';

@Component({
  selector: 'app-social-callback',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective],
  template: '<p *transloco="let t" role="status" class="p-8 text-center">{{ t("auth.social.wait") }}</p>',
})
export class SocialCallbackComponent {
  private readonly social = inject(SocialAuthService);
  private readonly router = inject(Router);
  private readonly locale = inject(LocaleService);

  constructor() {
    const tokens = inject(TokenService);
    const route = inject(ActivatedRoute).snapshot;
    const query = route.queryParamMap;
    history.replaceState(history.state, '', location.pathname);
    const lang = this.locale.active();
    let origin = '/' + lang + '/login';
    const fail = (cancelled = false) => {
      if (tokens.transition()) return;
      this.social.notice.set(cancelled ? 'auth.social.cancelled' : 'auth.social.failed');
      void this.router.navigateByUrl(origin, { replaceUrl: true });
    };
    try {
      const pending = this.social.consume(route.paramMap.get('provider') ?? '', query.get('state') ?? '');
      if (pending.returnUrl.startsWith('/' + lang + '/')) origin = pending.returnUrl;
      const code = query.get('code');
      if (query.has('error') || !code) {
        fail(query.get('error') === 'access_denied');
        return;
      }
      const target = this.router.parseUrl(origin).queryParamMap.get('returnUrl');
      const safeTarget = target?.startsWith('/' + lang + '/') ? target : null;
      this.social.exchange(pending, code).subscribe({
        next: destination => {
          const path = '/' + lang + '/' + destination;
          if (destination === 'home' && safeTarget) {
            void this.router.navigateByUrl(safeTarget, { replaceUrl: true });
          } else {
            void this.router.navigate([path], {
              replaceUrl: true, queryParams: { returnUrl: destination === 'register' ? safeTarget : null },
            });
          }
        },
        error: () => fail(),
      });
    } catch {
      fail();
    }
  }
}
