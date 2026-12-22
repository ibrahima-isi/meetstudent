import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';

type Locale = 'fr' | 'en';
const key = 'meetstudent:backoffice:language';

@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly root = inject(DOCUMENT).documentElement;
  private readonly selected = signal<Locale>('fr');
  readonly locale = this.selected.asReadonly();
  private readonly dates = computed(() => new Intl.DateTimeFormat(this.t('fr-FR', 'en-GB'), {
    dateStyle: 'long', timeStyle: 'short',
  }));

  constructor() {
    try {
      if (localStorage.getItem(key) === 'en') this.selected.set('en');
    } catch { /* Storage may be unavailable in private browsing. */ }
    this.root.lang = this.locale();
  }

  setLocale(locale: Locale) {
    this.selected.set(locale);
    this.root.lang = locale;
    try {
      localStorage.setItem(key, locale);
    } catch { /* The current tab still uses the selected language. */ }
  }

  t(fr: string, en: string): string {
    return this.locale() === 'en' ? en : fr;
  }

  formatDate(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : this.dates().format(date);
  }

  /** Re-render a notice on language changes without repeating the action that produced it. */
  message() {
    const render = signal<() => string>(() => '');
    return Object.assign(computed(() => render()()), {
      set: (fr: string | (() => string), en?: string) => {
        render.set(typeof fr === 'function' ? fr : () => this.t(fr, en ?? fr));
      },
    });
  }
}
