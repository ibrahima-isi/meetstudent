import { LanguageService } from '@services/language.service';
import { TokenService } from '@services/token.service';
import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (tokens.logoutUnconfirmed()) {
      <p role="alert" class="bg-card p-4 text-center text-foreground">
        {{ lang.t('Session fermée sur cet appareil. Le serveur n’a pas confirmé la déconnexion.', 'Signed out on this device. The server did not confirm sign-out.') }}
      </p>
    }
    @if (tokens.interrupted()) {
      <div role="alert" class="flex flex-wrap items-center justify-center gap-3 bg-card p-4 text-foreground">
        {{ lang.t('Connexion interrompue. Rechargez la page, puis relancez votre action.', 'Connection interrupted. Reload the page and try again.') }}
        <button type="button" class="btn btn-secondary" (click)="retry()">{{ lang.t('Réessayer', 'Retry') }}</button>
      </div>
    }
    @if (tokens.transition() === 'switch') {
      <main class="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-foreground">
        @if (!tokens.declined()) {
          <h1 class="text-lg font-semibold">{{ lang.t('Le compte a changé. Continuer avec le nouveau compte ?', 'The account has changed. Continue with the new account?') }}</h1>
        }
        <button type="button" class="btn btn-primary" (click)="continueWithAccount()">
          {{ lang.t('Continuer avec le nouveau compte', 'Continue with the new account') }}
        </button>
        @if (tokens.declined()) {
          <button type="button" class="btn btn-secondary" (click)="closeTab()">{{ lang.t('Fermer cet onglet', 'Close this tab') }}</button>
          <p class="text-sm">{{ lang.t('Si le navigateur bloque la fermeture, fermez cet onglet manuellement.', 'If your browser blocks this action, close the tab manually.') }}</p>
        } @else {
          <button type="button" class="btn btn-secondary" (click)="tokens.declineAccount()">{{ lang.t('Refuser', 'Decline') }}</button>
        }
      </main>
    } @else if (tokens.transition() === 'signed-out' || tokens.transition() === 'closing') {
      <main class="p-6 text-center text-foreground">
        <p>{{ lang.t('Session fermée.', 'Signed out.') }}</p>
        <a [href]="tokens.loginUrl()" class="btn btn-secondary mt-4">{{ lang.t('Se connecter', 'Sign in') }}</a>
      </main>
    } @else if (!tokens.transition()) {
      <router-outlet />
    }
  `,
})
export class App {
  readonly lang = inject(LanguageService);
  protected readonly tokens = inject(TokenService);

  constructor() {
    const router = inject(Router);
    effect(() => {
      const transition = this.tokens.transition();
      if (transition === 'signed-out') {
        this.tokens.showLogin(router);
      } else if (transition === 'reload') {
        // Recreate the entire page so delayed callbacks cannot submit old drafts.
        const url = router.parseUrl(router.url);
        const target = url.queryParamMap.get('returnUrl') ?? router.url;
        const safe = /^\/[a-z]+(?:\?|$)/.test(target) && !target.startsWith('/login');
        window.location.replace(safe ? target : '/moderation');
      }
    });
  }

  protected continueWithAccount() {
    if (this.tokens.acceptAccount()) window.location.replace('/moderation');
  }

  protected closeTab() {
    window.close();
  }

  protected retry() {
    window.location.reload();
  }
}
