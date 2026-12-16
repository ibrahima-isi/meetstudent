import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import { Injector, PLATFORM_ID, inject } from '@angular/core';
import { Router } from '@angular/router';
import { EMPTY, catchError, filter, map, of, switchMap, tap, throwError } from 'rxjs';
import { API_URL } from '@services/api-config';
import { AuthService } from '@services/auth.service';
import { TokenService } from '@services/token.service';

/** Login and refresh answer 401 for bad credentials; refreshing there would loop. */
const isAuthEndpoint = (req: HttpRequest<unknown>, apiUrl: string): boolean =>
  req.url === `${apiUrl}/auth` || req.url.startsWith(`${apiUrl}/auth/`);

function endSession(tokens: TokenService, injector: Injector): void {
  tokens.clear();
  const router = injector.get(Router);
  const onLogin = /^\/login(?:\?|$)/.test(router.url);
  void router.navigate(['/login'], {
    queryParams: { reason: 'expired', ...(onLogin ? {} : { returnUrl: router.url }) },
  });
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

  const sessionId = tokens.sessionId();
  const sentRefresh = tokens.refreshToken();
  const active = () => tokens.ownsSession(sessionId);
  if (!active()) {
    tokens.syncFromStorage();
    return EMPTY;
  }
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
            tokens.interrupted.set(true);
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
    // Observe both the original upload and a retry after a successful rotation.
    tap({
      error: (error: unknown) => {
        if (req.method === 'POST' && req.url === `${apiUrl}/media` &&
            error instanceof HttpErrorResponse && (error.status === 0 || error.status >= 500) &&
            active() && tokens.token()) {
          tokens.interrupted.set(true);
        }
      },
    }),
    filter(active),
  );
};
