import { LanguageService } from '@services/language.service';
import { StaffAccess } from '@services/staff-access.service';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { SiteSettings } from '@models/site-settings';
import { MailTestResult, MailTestService, MailTestStatus } from '@services/mail-test.service';
import { SiteSettingsService } from '@services/site-settings.service';
import { Alert } from '@shared/components/alert/alert';
import { fieldErrorsFrom, messageFrom, validationMessage } from '@shared/utils/http-errors';

type LinkName = 'whatsappUrl' | 'telegramUrl' | 'discordUrl' | 'facebookUrl' | 'twitterUrl' | 'instagramUrl' | 'tiktokUrl';
type FieldName = 'contactEmail' | 'aboutFr' | 'aboutEn' | LinkName;

const LINK_LIMIT = 255;
const LIMITS: Record<FieldName, number> = {
  contactEmail: 255,
  aboutFr: 5000,
  aboutEn: 5000,
  whatsappUrl: LINK_LIMIT,
  telegramUrl: LINK_LIMIT,
  discordUrl: LINK_LIMIT,
  facebookUrl: LINK_LIMIT,
  twitterUrl: LINK_LIMIT,
  instagramUrl: LINK_LIMIT,
  tiktokUrl: LINK_LIMIT,
};

/** `Validators.required` lets whitespace through; no setting may be blank. */
const notBlank = (control: AbstractControl<string>): ValidationErrors | null =>
  control.value.trim() ? null : { required: true };

/**
 * A social link is optional (empty is allowed, it erases the link) but, once filled, must be a
 * full `https://` URL with a host and no blank inside. Mirrors the API, which has the last word.
 */
const httpsUrl = (control: AbstractControl<string>): ValidationErrors | null => {
  const value = control.value.trim();
  if (!value) return null;
  if (!value.startsWith('https://') || /[\s\p{Z}\p{Cc}\p{Cf}]/u.test(value)) return { httpsUrl: true };
  try {
    const parsed = new URL(value);
    return parsed.hostname && !parsed.username && !parsed.password ? null : { httpsUrl: true };
  } catch {
    return { httpsUrl: true };
  }
};

const MAIL_TEST_MESSAGES: Record<Exclude<MailTestStatus, 'COOLDOWN'>, [string, string]> = {
  SENT: [
    'E-mail de test envoyé : vérifiez votre boîte de réception',
    'Test email sent. Check your inbox.',
  ],
  LOGGED: [
    "Mode développement : l'e-mail a seulement été écrit dans les journaux de l'API, rien n'a été envoyé",
    'Development mode. The email was written to the API logs only. No email was sent.',
  ],
  DISABLED: [
    "L'envoi d'e-mails est désactivé (MAIL_ENABLED=false)",
    'Email delivery is disabled (MAIL_ENABLED=false).',
  ],
  AUTH_FAILED: [
    'Identifiants SMTP refusés : vérifiez SPRING_MAIL_USERNAME et SPRING_MAIL_PASSWORD',
    'SMTP credentials rejected. Check SPRING_MAIL_USERNAME and SPRING_MAIL_PASSWORD.',
  ],
  CONNECTION_FAILED: [
    'Serveur SMTP injoignable : vérifiez SPRING_MAIL_HOST et SPRING_MAIL_PORT',
    'Unable to reach the SMTP server. Check SPRING_MAIL_HOST and SPRING_MAIL_PORT.',
  ],
  TLS_FAILED: [
    'Échec TLS/STARTTLS : vérifiez le port et les options STARTTLS/SSL',
    'TLS/STARTTLS failed. Check the port and the STARTTLS/SSL settings.',
  ],
  REJECTED: [
    'Adresse refusée par le serveur SMTP : vérifiez MAIL_FROM (expéditeur validé chez le fournisseur) et votre adresse',
    'The SMTP server rejected an address. Check MAIL_FROM (a sender verified by your provider) and your own address.',
  ],
  FAILED: [
    "Échec de l'envoi (cause non précisée) : consultez les journaux de l'API",
    'Email delivery failed for an unknown reason. Check the API logs.',
  ],
};

/** Contact address, About text and social links of the public site. Only the fields that changed are sent. */
@Component({
  selector: 'app-settings-page',
  imports: [ReactiveFormsModule, Alert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="mb-1 text-2xl font-semibold text-foreground">{{ lang.t('Paramètres du site', 'Site settings') }}</h1>
    <p class="mb-4 text-sm text-muted-foreground">{{ lang.t('Ce que les visiteurs lisent sur les pages « À propos » et « Contact ».', 'What visitors see on the About and Contact pages.') }}</p>

    <app-alert class="mb-3" [message]="error()" />
    @if (loadFailed()) {
      <button
        type="button"
        data-retry
        (click)="load()"
        class="btn btn-secondary h-9 px-3"
      >
        {{ lang.t('Réessayer', 'Retry') }}
      </button>
    }
    @if (loading()) {
      <p class="text-sm text-muted-foreground">{{ lang.t('Chargement…', 'Loading…') }}</p>
    }

    @if (current()) {
      <form data-form [formGroup]="form" (ngSubmit)="submit()" novalidate class="max-w-3xl space-y-4 rounded-lg border border-border bg-card p-4">
        <div class="space-y-1">
          <label for="settings-contactEmail" class="text-sm font-medium text-foreground">{{ lang.t('Adresse e-mail de contact', 'Contact email address') }}</label>
          <input
            [readOnly]="!access.has('SETTINGS_EDIT')"
            id="settings-contactEmail"
            type="email"
            formControlName="contactEmail"
            autocomplete="off"
            [attr.aria-invalid]="errorOf('contactEmail') ? 'true' : null"
            class="field-input "
          />
          @if (errorOf('contactEmail'); as message) {
            <p class="text-xs text-destructive" data-error="contactEmail">{{ message }}</p>
          }
        </div>

        @for (f of texts; track f.name) {
          <div class="space-y-1">
            <label [for]="'settings-' + f.name" class="text-sm font-medium text-foreground">{{ lang.t(f.fr, f.en) }}</label>
            <textarea
              [readOnly]="!access.has('SETTINGS_EDIT')"
              [id]="'settings-' + f.name"
              rows="9"
              [formControlName]="f.name"
              [attr.lang]="f.lang"
              [attr.aria-invalid]="errorOf(f.name) ? 'true' : null"
              [attr.aria-describedby]="'settings-' + f.name + '-hint'"
              class="field-input "
            ></textarea>
            <p [id]="'settings-' + f.name + '-hint'" class="flex justify-between gap-3 text-xs text-muted-foreground">
              <span>{{ lang.t('Texte simple. Une ligne vide sépare deux paragraphes.', 'Plain text. Leave a blank line between paragraphs.') }}</span>
              <span [attr.data-count]="f.name">{{ form.controls[f.name].value.length }} / {{ limits[f.name] }}</span>
            </p>
            @if (errorOf(f.name); as message) {
              <p class="text-xs text-destructive" [attr.data-error]="f.name">{{ message }}</p>
            }
          </div>
        }

        <fieldset class="space-y-4">
          <legend class="mb-1 text-sm font-semibold text-foreground">{{ lang.t('Réseaux sociaux', 'Social media') }}</legend>
          @for (l of links; track l.name) {
            <div class="space-y-1">
              <label [for]="'settings-' + l.name" class="text-sm font-medium text-foreground">{{ l.label }}</label>
              <input
                [readOnly]="!access.has('SETTINGS_EDIT')"
                [id]="'settings-' + l.name"
                type="url"
                inputmode="url"
                [formControlName]="l.name"
                autocomplete="off"
                placeholder="https://"
                [attr.aria-invalid]="errorOf(l.name) ? 'true' : null"
                [attr.aria-describedby]="'settings-' + l.name + '-hint'"
                class="field-input "
              />
              <p [id]="'settings-' + l.name + '-hint'" class="text-xs text-muted-foreground">{{ lang.t('URL complète en https, vide pour retirer', 'Enter a full HTTPS URL or leave blank to remove the link.') }}</p>
              @if (errorOf(l.name); as message) {
                <p class="text-xs text-destructive" [attr.data-error]="l.name">{{ message }}</p>
              }
            </div>
          }
        </fieldset>

        @if (access.has('SETTINGS_EDIT')) {
          <div class="flex items-center gap-3">
            <button
              type="submit"
              [disabled]="saving()"
              class="btn btn-primary"
            >
              {{ lang.t('Enregistrer', 'Save') }}
            </button>
            @if (notice()) {
              <p role="status" class="text-sm text-foreground">{{ notice() }}</p>
            }
          </div>
        }
      </form>
    }

    @if (access.has('SETTINGS_TEST_MAIL')) {
      <section data-mail-test-section aria-labelledby="mail-test-title" class="mt-6 max-w-3xl space-y-3 rounded-lg border border-border bg-card p-4">
        <h2 id="mail-test-title" class="text-base font-semibold text-foreground">{{ lang.t("Tester l'envoi d'e-mails", 'Test email delivery') }}</h2>
        <p class="text-sm text-muted-foreground">
          {{ lang.t('Envoie un e-mail de test à votre propre adresse (celle du compte connecté) pour vérifier la configuration SMTP du serveur.', 'Send a test email to your own account address to check the server’s SMTP settings.') }}
        </p>
        <div class="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-mail-test
            [disabled]="mailTesting()"
            [attr.aria-busy]="mailTesting() ? 'true' : null"
            (click)="sendMailTest()"
            class="btn btn-secondary"
          >
            {{ lang.t('Envoyer un e-mail de test', 'Send a test email') }}
          </button>
          @if (mailTesting()) {
            <span class="text-sm text-muted-foreground">{{ lang.t('Envoi en cours…', 'Sending…') }}</span>
          }
        </div>
        @if (mailTestResult(); as r) {
          <p
            data-mail-test-result
            [attr.role]="r.ok ? 'status' : 'alert'"
            class="rounded-md border px-3 py-2 text-sm"
            [class]="r.ok ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200'"
          >
            {{ r.text() }}
          </p>
        }
      </section>
    }
  `,
})
export class SettingsPage {
  readonly lang = inject(LanguageService);
  protected readonly access = inject(StaffAccess);
  private readonly service = inject(SiteSettingsService);
  private readonly mailTest = inject(MailTestService);
  private readonly fb = inject(FormBuilder).nonNullable;

  readonly limits = LIMITS;
  readonly texts: { name: 'aboutFr' | 'aboutEn'; fr: string; en: string; lang: string }[] = [
    { name: 'aboutFr', fr: '« À propos » en français', en: 'About page in French', lang: 'fr' },
    { name: 'aboutEn', fr: '« À propos » en anglais', en: 'About page in English', lang: 'en' },
  ];

  readonly links: { name: LinkName; label: string }[] = [
    { name: 'whatsappUrl', label: 'WhatsApp' },
    { name: 'telegramUrl', label: 'Telegram' },
    { name: 'discordUrl', label: 'Discord' },
    { name: 'facebookUrl', label: 'Facebook' },
    { name: 'twitterUrl', label: 'X (Twitter)' },
    { name: 'instagramUrl', label: 'Instagram' },
    { name: 'tiktokUrl', label: 'TikTok' },
  ];

  readonly form = this.fb.group({
    contactEmail: ['', [notBlank, Validators.email, Validators.maxLength(LIMITS.contactEmail)]],
    aboutFr: ['', [notBlank, Validators.maxLength(LIMITS.aboutFr)]],
    aboutEn: ['', [notBlank, Validators.maxLength(LIMITS.aboutEn)]],
    whatsappUrl: ['', [httpsUrl, Validators.maxLength(LINK_LIMIT)]],
    telegramUrl: ['', [httpsUrl, Validators.maxLength(LINK_LIMIT)]],
    discordUrl: ['', [httpsUrl, Validators.maxLength(LINK_LIMIT)]],
    facebookUrl: ['', [httpsUrl, Validators.maxLength(LINK_LIMIT)]],
    twitterUrl: ['', [httpsUrl, Validators.maxLength(LINK_LIMIT)]],
    instagramUrl: ['', [httpsUrl, Validators.maxLength(LINK_LIMIT)]],
    tiktokUrl: ['', [httpsUrl, Validators.maxLength(LINK_LIMIT)]],
  });

  /** The values last read from or confirmed by the API; null until loaded. */
  readonly current = signal<SiteSettings | null>(null);
  readonly loading = signal(false);
  readonly loadFailed = signal(false);
  readonly saving = signal(false);
  readonly error = this.lang.message();
  readonly notice = this.lang.message();
  readonly mailTesting = signal(false);
  readonly mailTestResult = signal<{ ok: boolean; text: () => string } | null>(null);
  private readonly serverErrors = signal<Partial<Record<FieldName, string>>>({});
  private readonly submitted = signal(false);

  constructor() {
    this.load();
  }

  load() {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.error.set('');
    this.service.get().subscribe({
      next: (settings) => {
        this.loading.set(false);
        this.show(settings);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.loadFailed.set(true);
        this.error.set(() => messageFrom(err, this.lang.t('Impossible de charger les paramètres.', 'Unable to load settings.'), this.lang));
      },
    });
  }

  /** Sends a test mail to the signed-in admin; the outcome is shown as localized text, never server text. */
  sendMailTest() {
    if (!this.access.has('SETTINGS_TEST_MAIL') || this.mailTesting()) return;
    this.mailTesting.set(true);
    this.mailTestResult.set(null);
    this.mailTest.send().subscribe({
      next: (res) => {
        this.mailTesting.set(false);
        this.mailTestResult.set({ ok: res.status === 'SENT' || res.status === 'LOGGED', text: () => this.mailTestText(res) });
      },
      error: (err: unknown) => {
        this.mailTesting.set(false);
        const text = () => messageFrom(err, this.lang.t("Le test d'envoi a échoué.", 'Unable to send the test email.'), this.lang);
        this.mailTestResult.set({ ok: false, text });
      },
    });
  }

  private mailTestText(res: MailTestResult): string {
    if (res.status !== 'COOLDOWN') return this.lang.t(...MAIL_TEST_MESSAGES[res.status]);
    if (!res.retryAfter) {
      return this.lang.t('Patientez quelques secondes avant un nouvel essai', 'Wait a few seconds before trying again.');
    }
    const plural = res.retryAfter > 1 ? 's' : '';
    return this.lang.t(
      `Patientez ${res.retryAfter} seconde${plural} avant un nouvel essai`,
      `Wait ${res.retryAfter} second${plural} before trying again.`,
    );
  }

  errorOf(name: FieldName): string {
    const server = this.serverErrors()[name];
    if (server) return validationMessage(name, server, this.lang);
    const control = this.form.controls[name];
    if (!this.submitted() || !control.errors) return '';
    if (control.errors['required']) return this.lang.t('Ce champ est obligatoire.', 'This field is required.');
    if (control.errors['maxlength']) return this.lang.t(`Maximum ${LIMITS[name]} caractères.`, `Maximum ${LIMITS[name]} characters.`);
    if (control.errors['email']) return this.lang.t('Saisissez une adresse e-mail valide.', 'Enter a valid email address.');
    if (control.errors['httpsUrl']) return this.lang.t('Saisissez une URL complète en https (https://…), sans espace.', 'Enter a full HTTPS URL (https://…) without spaces.');
    return '';
  }

  submit() {
    const current = this.current();
    if (!this.access.has('SETTINGS_EDIT') || this.saving() || !current) return;
    this.submitted.set(true);
    this.serverErrors.set({});
    this.error.set('');
    this.notice.set('');
    if (this.form.invalid) return;

    const values = this.form.getRawValue();
    const changes: Partial<SiteSettings> = {};
    for (const name of Object.keys(values) as FieldName[]) {
      const value = values[name].trim();
      // A link that was never set reads as null; an emptied one is sent as '' to erase it.
      if (value !== (current[name] ?? '')) changes[name] = value;
    }
    if (!Object.keys(changes).length) {
      this.notice.set('Aucune modification à enregistrer.', 'No changes to save.');
      return;
    }

    this.saving.set(true);
    this.service.update(changes).subscribe({
      next: (settings) => {
        this.saving.set(false);
        this.show(settings);
        this.notice.set('Paramètres enregistrés.', 'Settings saved.');
      },
      error: (err: unknown) => {
        this.saving.set(false);
        const fields = fieldErrorsFrom(err);
        if (fields) {
          const mapped: Partial<Record<FieldName, string>> = {};
          for (const name of Object.keys(LIMITS) as FieldName[]) if (fields[name]) mapped[name] = fields[name];
          this.serverErrors.set(mapped);
          if (!Object.keys(mapped).length) this.error.set('Une valeur est invalide.', 'A value is invalid.');
        } else {
          this.error.set(() => messageFrom(err, this.lang.t("L'enregistrement a échoué.", 'Unable to save settings.'), this.lang));
        }
      },
    });
  }

  private show(settings: SiteSettings) {
    this.current.set(settings);
    this.form.setValue({
      contactEmail: settings.contactEmail,
      aboutFr: settings.aboutFr,
      aboutEn: settings.aboutEn,
      whatsappUrl: settings.whatsappUrl ?? '',
      telegramUrl: settings.telegramUrl ?? '',
      discordUrl: settings.discordUrl ?? '',
      facebookUrl: settings.facebookUrl ?? '',
      twitterUrl: settings.twitterUrl ?? '',
      instagramUrl: settings.instagramUrl ?? '',
      tiktokUrl: settings.tiktokUrl ?? '',
    });
    this.submitted.set(false);
  }
}
