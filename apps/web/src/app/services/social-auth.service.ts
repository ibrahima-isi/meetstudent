import { isPlatformBrowser } from '@angular/common';
import { HttpBackend, HttpClient } from '@angular/common/http';
import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { map, of, switchMap, tap } from 'rxjs';
import { LoginResponse } from '@models/entities';
import { environment } from '../../environments/environment';
import { AuthService, RegisterPayload } from './auth.service';
import { TokenService } from './token.service';

export const providerNames = { google: 'Google', microsoft: 'Microsoft' };
export type Provider = keyof typeof providerNames;
type Purpose = 'login' | 'link' | 'reauth';
interface Pending {
  provider: Provider;
  purpose: Purpose;
  returnUrl: string;
  state: string;
  verifier: string;
  session: string | null;
  expires: number;
}
interface Evidence {
  provider: Provider;
  proof: string;
  email?: string;
  expires: number;
  session: string | null;
}
interface Methods {
  hasPassword: boolean;
  linked: Provider[];
  suspended: Provider[];
}
type Exchange = ({ status: 'authenticated'; email: string } & LoginResponse)
  | { status: 'register' | 'link' | 'reauth'; proof: string; email?: string };

const pendingKey = 'meetstudent:web:authorization';
const linkKey = 'meetstudent:web:link';
const isProvider = (name: string): name is Provider => name === 'google' || name === 'microsoft';

@Injectable({ providedIn: 'root' })
export class SocialAuthService {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly tokens = inject(TokenService);
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly anonymous = new HttpClient(inject(HttpBackend));
  private readonly base = environment.apiUrl + '/auth/social';
  private fetchedProviders = false;
  readonly providers = signal<Provider[]>([]);
  readonly methods = signal<Methods | null>(null);
  readonly passwordless = computed(() => this.methods()?.hasPassword === false);
  readonly registration = signal<Evidence | null>(null);
  readonly link = signal<Evidence | null>(null);
  readonly verified = signal<Evidence | null>(null);
  readonly notice = signal('');

  loadProviders() {
    if (!this.browser || this.fetchedProviders) return;
    this.fetchedProviders = true;
    this.anonymous.get<string[]>(this.base + '/providers').subscribe({
      next: names => this.providers.set(names.filter(isProvider)),
      error: () => {
        this.fetchedProviders = false;
        this.providers.set([]);
      },
    });
  }

  loadMethods() {
    this.methods.set(null);
    const current = this.tokens.user()?.id;
    const pending = this.link();
    if (pending && !this.valid(pending)) this.link.set(null);
    const verified = this.verified();
    if (verified && !this.valid(verified)) this.verified.set(null);
    this.http.get<Methods>(this.base + '/methods').subscribe({
      next: methods => {
        if (this.tokens.user()?.id === current) this.methods.set(methods);
      },
      error: () => this.notice.set('auth.social.failed'),
    });
  }

  start(provider: Provider, lang: string, purpose: Purpose, returnUrl: string) {
    const current = this.tokens.captureSession();
    const client = purpose === 'login' ? this.anonymous : this.http;
    return client.post<{ url: string; state: string; verifier: string }>(
      this.base + '/start', { provider, lang, purpose },
    ).pipe(tap(({ url, state, verifier }) => {
      if (!current() || !state || !verifier || new URL(url).protocol !== 'https:') throw new Error('Invalid authorization');
      const pending: Pending = {
        provider, purpose, returnUrl, state, verifier,
        session: this.tokens.sessionId(), expires: Date.now() + 10 * 60_000,
      };
      sessionStorage.setItem(pendingKey, JSON.stringify(pending));
      sessionStorage.removeItem(linkKey);
      const link = this.link();
      if (link && this.valid(link)) sessionStorage.setItem(linkKey, JSON.stringify(link));
    }));
  }

  consume(provider: string, state: string): Pending {
    const raw = sessionStorage.getItem(pendingKey);
    sessionStorage.removeItem(pendingKey);
    const previous = sessionStorage.getItem(linkKey);
    sessionStorage.removeItem(linkKey);
    const pending: Pending | null = raw ? JSON.parse(raw) : null;
    if (!pending || !isProvider(provider) || provider !== pending.provider || !state ||
        state !== pending.state || !pending.verifier || pending.expires <= Date.now() ||
        pending.session !== this.tokens.sessionId() || !this.tokens.captureSession()()) {
      throw new Error('Invalid authorization state');
    }
    if (previous) {
      const link: Evidence = JSON.parse(previous);
      if (this.valid(link)) this.link.set(link);
    }
    return pending;
  }

  exchange(pending: Pending, code: string) {
    const { provider, state, verifier, purpose } = pending;
    const current = this.tokens.captureSession();
    const client = purpose === 'login' ? this.anonymous : this.http;
    return client.post<Exchange>(this.base + '/exchange', { provider, state, verifier, code }).pipe(
      switchMap(result => {
        if (!current()) throw new Error('Session changed');
        if (result.status === 'authenticated' && purpose === 'login') {
          return this.auth.completeLogin(result.email, of(result)).pipe(
            map(() => this.afterLogin() ? 'settings' : 'home'),
          );
        }
        if (result.status === 'authenticated' || !result.proof) throw new Error('Missing proof');
        const evidence: Evidence = {
          provider, proof: result.proof, email: result.email, expires: Date.now() + (result.status === 'reauth' ? 3 : 10) * 60_000,
          session: pending.session,
        };
        if (result.status === 'register' && purpose === 'login' && !this.link()) {
          this.registration.set(evidence);
          return of('register');
        }
        if (result.status === 'link' && purpose !== 'reauth' && !this.link()) {
          this.link.set(evidence);
          return of(purpose === 'login' ? 'login' : 'settings');
        }
        if (result.status === 'reauth' && purpose === 'reauth') {
          this.verified.set(evidence);
          return of('settings');
        }
        throw new Error('Unexpected provider response');
      }),
    );
  }

  afterLogin() {
    this.registration.set(null);
    this.verified.set(null);
    const link = this.link();
    if (!link || link.session || link.expires <= Date.now()) {
      this.link.set(null);
      return false;
    }
    this.link.set({ ...link, session: this.tokens.sessionId() });
    return true;
  }

  private valid(evidence: Evidence) {
    return evidence.expires > Date.now() && evidence.session === this.tokens.sessionId();
  }

  register(data: RegisterPayload) {
    const registration = this.registration();
    if (!registration || !this.valid(registration)) throw new Error('Expired registration');
    return this.auth.completeLogin(data.email, this.anonymous.post<LoginResponse>(this.base + '/register', {
      ...data, proof: registration.proof, termsAccepted: true,
      password: data.password || null, confirmedPassword: data.confirmedPassword || null,
    })).pipe(tap(() => this.registration.set(null)));
  }

  takeProof() {
    const evidence = this.verified();
    this.verified.set(null);
    if (evidence && this.valid(evidence)) return evidence.proof;
    this.notice.set('auth.social.verify');
    return '';
  }

  update(provider: Provider, currentPassword: string, remove: boolean) {
    const link = this.link();
    if (remove) return this.http.post<void>(this.base + '/unlink', { provider, currentPassword });
    if (!link || !this.valid(link) || link.provider !== provider) throw new Error('Expired link');
    return this.http.post<void>(this.base + '/link', { proof: link.proof, currentPassword });
  }
}
