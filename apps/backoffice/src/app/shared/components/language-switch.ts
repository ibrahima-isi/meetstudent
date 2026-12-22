import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { LanguageService } from '@services/language.service';

@Component({
  selector: 'app-language-switch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex shrink-0' },
  template: `
    <div role="group" [attr.aria-label]="lang.t('Langue', 'Language')"
      class="flex rounded-full border border-border bg-muted/60 p-0.5">
      @for (option of languages; track option.code) {
        <button type="button" [attr.lang]="option.code" [attr.aria-label]="option.name"
          [attr.title]="option.name" [attr.aria-pressed]="lang.locale() === option.code"
          (click)="lang.setLocale(option.code)"
          class="h-8 min-w-9 rounded-full text-xs font-semibold uppercase text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand aria-pressed:bg-card aria-pressed:text-brand-soft-foreground aria-pressed:shadow-sm">
          {{ option.code }}
        </button>
      }
    </div>
  `,
})
export class LanguageSwitch {
  readonly lang = inject(LanguageService);
  readonly languages = [{ code: 'fr', name: 'Français' }, { code: 'en', name: 'English' }] as const;
}
