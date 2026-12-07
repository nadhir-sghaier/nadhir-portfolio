import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { SupabaseClientService } from './core/services/supabase-client';
import { Auth } from './core/services/auth';
import { ClientAuth } from './core/services/client-auth';

import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideAppInitializer(() => {
      const backend = inject(SupabaseClientService);
      const auth = inject(Auth);
      const clientAuth = inject(ClientAuth);
      return (async () => { await backend.initialize(); await auth.initialize(); await clientAuth.initialize(); })();
    })
  ]
};
