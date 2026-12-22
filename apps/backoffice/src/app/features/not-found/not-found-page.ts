import { LanguageService } from '@services/language.service';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-4">
      <h1 class="text-2xl font-semibold text-foreground">{{ lang.t('Page introuvable', 'Page not found') }}</h1>
      <p class="text-sm text-muted-foreground">{{ lang.t('Cette adresse n’existe pas.', 'This address does not exist.') }}</p>
      <a routerLink="/" class="text-sm font-medium text-brand hover:underline">{{ lang.t('Retour à l’accueil', 'Back to home') }}</a>
    </main>
  `,
})
export class NotFoundPage {
  readonly lang = inject(LanguageService);
}
