import { HttpErrorResponse, HttpInterceptorFn, HttpRequest, HttpResponse } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import { Injector, PLATFORM_ID, inject } from '@angular/core';
import { Router } from '@angular/router';
import { EMPTY, catchError, filter, map, of, switchMap, tap, throwError } from 'rxjs';
import { API_URL } from '@services/api-config';
import { isMailDiagnostic } from '@services/mail-test.service';
import { AuthService } from '@services/auth.service';
import { TAG_DRAFT } from '@services/tag.service';
import { TokenService } from '@services/token.service';

/** Login and refresh answer 401 for bad credentials; refreshing there would loop. */
const isAuthEndpoint = (req: HttpRequest<unknown>, apiUrl: string): boolean =>
  req.url === `${apiUrl}/auth` || req.url.startsWith(`${apiUrl}/auth/`);

function actionTargets(req: HttpRequest<unknown>, apiUrl: string): string[] {
  const action = `${req.method} ${req.urlWithParams}`;
  const draft = req.context.get(TAG_DRAFT);
  if (draft) return [`${action}#${draft}`];
  if (req.method === 'PATCH' && req.url === `${apiUrl}/site-settings` && req.body && typeof req.body === 'object') {
    const keys = Object.keys(req.body);
    if (keys.length) return keys.map(key => `${action}#${key}`);
  }
  return [action];
}

function expectedMailResponse(req: HttpRequest<unknown>, apiUrl: string, error: HttpErrorResponse): boolean {
  if (req.method !== 'POST' || !req.url.startsWith(apiUrl)) return false;
  const path = req.url.slice(apiUrl.length);
  if (path === '/admin/mail/test') return isMailDiagnostic(error);
  const mailAction = /^\/admin\/messages\/\d+\/resend$/.test(path) ||
    /^\/users\/\d+\/email-change(\/resend)?$/.test(path);
  return mailAction &&
    error.status === 503 && error.error?.message === 'Email delivery is not available';
}

function endSession(tokens: TokenService, injector: Injector): void {
  tokens.clear();
  const router = injector.get(Router);
  const onLogin = /^\/login(?:\?|$)/.test(router.url);
  tokens.showLogin(router, { reason: 'expired', ...(onLogin ? {} : { returnUrl: router.url }) });
}

/**
 * On a 401, refreshes the access token once (concurrent 401s share that single
 * refresh). Only that same session may retry once. A refusal expires it locally.
 * Must come after `jwtInterceptor` in the chain.
 */
export const refreshInterceptor: HttpInterceptorFn = (req, next) => {
  // A server render has no browser session or storage to refresh or clear.
  if (!isPlatformBrowser(inject(PLATFORM_ID))) return next(req);
  const auth = inject(AuthService);
  const tokens = inject(TokenService);
  const apiUrl = inject(API_URL);
  const injector = inject(Injector);

  if (isAuthEndpoint(req, apiUrl)) return next(req);

  const sentRefresh = tokens.refreshToken();
  const active = tokens.captureSession();
  const attempt = tokens.trackRequest(actionTargets(req, apiUrl));
  const write = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.url !== `${apiUrl}/contact`;
  if (!active()) {
    tokens.syncFromStorage();
    return EMPTY;
  }
  return next(req).pipe(
    catchError((error: unknown) => {
      if (!active()) {
        tokens.syncFromStorage();
        return throwError(() => error);
      }
      if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        return throwError(() => error);
      }

      if (!tokens.syncFromStorage()) return throwError(() => error);
      const stored = tokens.refreshToken();
      if (!stored) {
        if (tokens.token()) endSession(tokens, injector);
        return throwError(() => error);
      }

      const current = tokens.token();
      const rotated = current && (stored !== sentRefresh || req.headers.get('Authorization') !== `Bearer ${current}`);
      const access = rotated ? of(current) : auth.refreshToken(stored).pipe(
        map((res) => res.accessToken),
        catchError((refreshError: unknown) => {
          if (!active() || !tokens.syncFromStorage()) return throwError(() => refreshError);
          const winner = tokens.token();
          const refused = refreshError instanceof HttpErrorResponse && [400, 401, 403].includes(refreshError.status);
          // A concurrent rotation recovers reads. An outage still requires a manual retry for writes.
          if (winner && tokens.refreshToken() !== stored && (refused || ['GET', 'HEAD', 'OPTIONS'].includes(req.method))) {
            return of(winner);
          }
          if (refused) {
            endSession(tokens, injector);
          } else {
            attempt.failed();
          }
          return throwError(() => refreshError);
        }),
      );

      return access.pipe(
        switchMap((accessToken) => {
          if (!active()) return EMPTY;
          const retryRefresh = tokens.refreshToken();
          return next(req.clone({ setHeaders: { Authorization: `Bearer ${accessToken}` } })).pipe(
            catchError((retryError: unknown) => {
              if (retryError instanceof HttpErrorResponse && retryError.status === 401 &&
                  active() && tokens.syncFromStorage() && tokens.refreshToken() === retryRefresh &&
                  tokens.token() === accessToken) {
                endSession(tokens, injector);
              }
              return throwError(() => retryError);
            }),
          );
        }),
      );
    }),
    // A successful retry of the same action dismisses its warning. Never retain the draft.
    filter(active),
    tap({
      next: event => {
        if (event instanceof HttpResponse) attempt.recovered();
      },
      error: (error: unknown) => {
        if (write &&
            error instanceof HttpErrorResponse && (error.status === 0 || error.status >= 500) &&
            active() && tokens.token()) {
          if (expectedMailResponse(req, apiUrl, error)) {
            attempt.recovered();
          } else {
            attempt.failed();
          }
        }
      },
    }),
  );
};
