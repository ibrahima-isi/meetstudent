import { HttpErrorResponse, HttpInterceptorFn, HttpRequest, HttpResponse } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import { Injector, PLATFORM_ID, inject } from '@angular/core';
import { Router } from '@angular/router';
import { EMPTY, catchError, filter, map, of, switchMap, tap, throwError } from 'rxjs';
import { AuthService } from '@services/auth.service';
import { LocaleService } from '@services/locale.service';
import { TokenService } from '@services/token.service';
import { environment } from '../../environments/environment';

const AUTH_URL = `${environment.apiUrl}/auth`;

/**
 * Login and refresh answer 401 for bad credentials; refreshing there would loop.
 * The password-reset calls are public: a 401 there is never about our session.
 * Everything else under `/auth` (the verification resend, say) is an ordinary
 * authenticated call and is refreshed like any other.
 */
const isAuthEndpoint = (req: HttpRequest<unknown>): boolean =>
  req.url === AUTH_URL ||
  req.url === `${AUTH_URL}/refresh` ||
  req.url === `${AUTH_URL}/logout` ||
  req.url.startsWith(`${AUTH_URL}/password-reset/`);

// Keep only a route and a non-sensitive target, never a draft, file, or query string.
function target(req: HttpRequest<unknown>, path: string) {
  const route = `${req.method} ${path}`;
  const body = req.body;
  if (body && typeof body === 'object') {
    for (const field of ['programId', 'courseId', 'schoolId'] as const) {
      const id = (body as Record<string, unknown>)[field];
      if (Number.isSafeInteger(id)) return `${route} ${field}=${id}`;
    }
  }
  const category = req.params.get('category');
  return category ? `${route} ${category}` : route;
}

function temporary(error: unknown): boolean {
  if (!(error instanceof HttpErrorResponse)) return false;
  // The profile form explains disabled email delivery. Reloading cannot enable it.
  if (error.status === 503 && error.error?.message === 'Email delivery is not available') return false;
  return error.status === 0 || error.status >= 500;
}

/** Expiration is local. Only an explicit logout may revoke a session. */
function endSession(tokens: TokenService, injector: Injector): void {
  tokens.clear();
  const router = injector.get(Router);
  const locale = injector.get(LocaleService).active();
  const onAuthScreen = /\/(login|register|auth\/callback\/[^/?#]+)([?#]|$)/.test(router.url);
  const commands = ['/', locale, 'login'];
  const queryParams = { reason: 'expired', ...(onAuthScreen ? {} : { returnUrl: router.url }) };
  const transition = { expired: router.serializeUrl(router.createUrlTree(commands, { queryParams })) };
  tokens.transition.set(transition);
  void router.navigate(commands, { queryParams }).then(() => {
    if (router.url === transition.expired && tokens.transition() === transition) {
      tokens.transition.set(null);
    }
  }).catch(() => { /* The neutral screen retains a full-page login link. */ });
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
  const injector = inject(Injector);

  if (isAuthEndpoint(req)) return next(req);

  const sentRefresh = tokens.refreshToken();
  const active = tokens.captureSession();
  const path = req.url.split('?')[0];
  const operation = tokens.beginRequest(target(req, path));
  const protectedWrite = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) &&
    path.startsWith(`${environment.apiUrl}/`) && path !== `${environment.apiUrl}/contact` &&
    path !== `${environment.apiUrl}/users` &&
    (!path.startsWith(`${AUTH_URL}/`) || path === `${AUTH_URL}/email-verification/resend`);
  if (!active()) return EMPTY;
  return next(req).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse) || error.status !== 401 || !active()) {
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
            operation.failed();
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
    // Observe the original operation and any single retry after a successful rotation.
    filter(active),
    tap({
      next: event => {
        if (event instanceof HttpResponse) operation.completed();
      },
      error: (error: unknown) => {
        if (protectedWrite && temporary(error) && active() && tokens.token()) {
          operation.failed();
        }
      },
    }),
  );
};
