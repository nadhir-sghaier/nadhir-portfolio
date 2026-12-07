import { inject } from '@angular/core';
import { CanActivateChildFn, Router } from '@angular/router';
import { SupabaseClientService } from '../services/supabase-client';
import { Auth } from '../services/auth';

export const adminGuard: CanActivateChildFn = async (_route, state) => {
  const router = inject(Router);
  const backend = inject(SupabaseClientService);
  const auth = inject(Auth);
  if (!backend.configured()) return router.createUrlTree(['/auth/login'], { queryParams: { setup: 'supabase', returnUrl: state.url } });
  if (await auth.checkAdmin(true)) return true;
  if (auth.authorizationState() === 'error') {
    return router.createUrlTree(['/auth/login'], { queryParams: { reason: 'authorization', returnUrl: state.url } });
  }
  if (!auth.user()) return router.createUrlTree(['/auth/login'], { queryParams: { returnUrl: state.url } });
  return router.createUrlTree(['/']);
};
