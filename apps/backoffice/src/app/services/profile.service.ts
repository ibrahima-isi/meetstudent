import { LanguageService } from './language.service';
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { map, tap } from 'rxjs';
import { API_URL } from './api-config';
import { TokenService } from './token.service';

export interface Profile {
  id: number;
  firstname: string;
  lastname: string;
  email: string;
}

// Older accounts can have null or omitted names. The editor and session cache use strings.
interface ProfileResponse extends Pick<Profile, 'id' | 'email'> {
  firstname?: string | null;
  lastname?: string | null;
}

function normalizeProfile({ id, email, firstname, lastname }: ProfileResponse): Profile {
  return { id, email, firstname: firstname ?? '', lastname: lastname ?? '' };
}

@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly lang = inject(LanguageService);
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);
  private readonly profile = this.api + '/admin/profile';
  private readonly tokens = inject(TokenService);
  private readonly router = inject(Router);

  get() {
    return this.http.get<ProfileResponse>(this.profile).pipe(map(normalizeProfile));
  }

  updateName(names: Pick<Profile, 'firstname' | 'lastname'>) {
    return this.http.patch<ProfileResponse>(this.profile, names).pipe(
      map(normalizeProfile),
      tap(profile => this.tokens.updateName(profile)),
    );
  }

  changePassword(body: { currentPassword: string; newPassword: string; confirmPassword: string }) {
    const active = this.tokens.captureSession();
    return this.http.put<void>(this.profile + '/password', body).pipe(
      tap(() => {
        if (!active()) return;
        this.tokens.clear();
        this.tokens.passwordChanged.set(true);
        this.tokens.showLogin(this.router);
      }),
    );
  }

  private emailUrl(id: number) {
    return `${this.api}/users/${id}/email-change`;
  }

  pendingEmail(id: number) {
    return this.http.get<{ pendingEmail?: string }>(this.emailUrl(id));
  }

  changeEmail(id: number, newEmail: string, currentPassword: string) {
    return this.http.post<void>(this.emailUrl(id), { newEmail, currentPassword, lang: this.lang.locale() });
  }

  resend(id: number) {
    return this.http.post<void>(this.emailUrl(id) + '/resend', null, { params: { lang: this.lang.locale() } });
  }

  cancel(id: number) {
    return this.http.delete<void>(this.emailUrl(id));
  }
}
