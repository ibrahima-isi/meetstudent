import { ChangeDetectionStrategy, Component, inject, input, OnDestroy, OnInit, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { defer } from 'rxjs';
import { LocaleService } from '@services/locale.service';
import { Provider, providerNames, SocialAuthService } from '@services/social-auth.service';

@Component({
  selector: 'app-social-access',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective],
  templateUrl: './social-access.component.html',
})
export class SocialAccessComponent implements OnInit, OnDestroy {
  private readonly locale = inject(LocaleService);
  private readonly router = inject(Router);
  protected readonly social = inject(SocialAuthService);
  protected readonly names = providerNames;
  protected readonly password = new FormControl('', { nonNullable: true });
  protected readonly busy = signal(false);
  protected readonly remove = signal<Provider | null>(null);
  readonly settings = input(false);

  ngOnInit() {
    this.social.loadProviders();
    if (this.settings()) this.social.loadMethods();
  }

  ngOnDestroy() {
    if (this.settings()) {
      this.social.link.set(null);
      this.social.verified.set(null);
      this.social.methods.set(null);
    }
  }

  protected start(provider: Provider, purpose: 'login' | 'link' | 'reauth') {
    this.busy.set(true);
    this.social.notice.set('');
    this.social.start(provider, this.locale.active(), purpose, this.router.url).subscribe({
      next: ({ url }) => window.location.assign(url),
      error: () => this.failed(),
    });
  }

  protected confirm(provider: Provider) {
    const password = this.social.passwordless() ? this.social.takeProof() : this.password.value;
    if (this.busy() || !password) return;
    this.busy.set(true);
    this.password.reset();
    defer(() => this.social.update(provider, password, !!this.remove())).subscribe({
      next: () => {
        this.cancel();
        this.social.loadMethods();
        this.social.notice.set('auth.social.updated');
        this.busy.set(false);
      },
      error: () => this.failed(),
    });
  }

  protected cancel() {
    this.password.reset();
    this.remove.set(null);
    this.social.link.set(null);
    this.social.registration.set(null);
    this.social.verified.set(null);
    this.social.notice.set('');
  }

  private failed() {
    this.busy.set(false);
    this.social.notice.set('auth.social.failed');
  }
}
