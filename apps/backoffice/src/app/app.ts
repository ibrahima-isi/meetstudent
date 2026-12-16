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
        Session fermée sur cet appareil. Le serveur n’a pas confirmé la déconnexion.
      </p>
    }
    @if (tokens.interrupted()) {
      <div role="alert" class="flex flex-wrap items-center justify-center gap-3 bg-card p-4 text-foreground">
        Connexion interrompue. Rechargez la page, puis relancez votre action.
        <button type="button" class="btn btn-secondary" (click)="retry()">Réessayer</button>
      </div>
    }
    @if (tokens.transition() === 'switch') {
      <main class="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-foreground">
        @if (!tokens.declined()) {
          <h1 class="text-lg font-semibold">Le compte a changé. Continuer avec le nouveau compte ?</h1>
        }
        <button type="button" class="btn btn-primary" (click)="continueWithAccount()">
          Continuer avec le nouveau compte
        </button>
        @if (tokens.declined()) {
          <button type="button" class="btn btn-secondary" (click)="closeTab()">Fermer cet onglet</button>
          <p class="text-sm">Si le navigateur bloque la fermeture, fermez cet onglet manuellement.</p>
        } @else {
          <button type="button" class="btn btn-secondary" (click)="tokens.declineAccount()">Refuser</button>
        }
      </main>
    } @else if (tokens.transition() === 'signed-out' || tokens.transition() === 'closing') {
      <main class="p-6 text-center text-foreground">
        <p>Session fermée.</p>
        <a [href]="tokens.loginUrl()" class="btn btn-secondary mt-4">Se connecter</a>
      </main>
    } @else if (!tokens.transition()) {
      <router-outlet />
    }
  `,
})
export class App {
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
