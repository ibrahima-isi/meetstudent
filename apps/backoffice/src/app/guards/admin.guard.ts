import { StaffAccess } from '@services/staff-access.service';
import { inject } from '@angular/core';
import { CanActivateChildFn, CanActivateFn, Router } from '@angular/router';
import { TokenService } from '@services/token.service';

/**
 * Only ROLE_ADMIN gets in. Anonymous visitors go to the login with the wanted
 * URL in `returnUrl`; a signed-in non-admin is logged out and sent to the
 * login with `reason=forbidden`, which the login page explains.
 */
export const adminGuard: CanActivateFn = (_route, state) => {
  const tokens = inject(TokenService);
  const router = inject(Router);

  if (!tokens.isAuthenticated()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  if (!tokens.isAdmin()) {
    tokens.clear();
    return router.createUrlTree(['/login'], { queryParams: { reason: 'forbidden' } });
  }
  return true;
};

/** Navigation and direct links share the same allowlist. Every admin retains their own profile. */
export const staffGuard: CanActivateChildFn = route => {
  const path = route.routeConfig?.path;
  if (path === 'profile') return true;
  const allowed = inject(StaffAccess).navigation();
  return allowed.some(item => item.path === '/' + path)
    || inject(Router).parseUrl(allowed[0]?.path ?? '/profile');
};
