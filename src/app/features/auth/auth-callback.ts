import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ClientAuth, safeClientReturnUrl } from '../../core/services/client-auth';
import { LocaleService } from '../../core/services/locale';

@Component({
  selector: 'app-auth-callback',
  imports: [RouterLink],
  templateUrl: './auth-callback.html',
  styleUrl: './auth-page.css',
})
export class AuthCallback {
  readonly i18n = inject(LocaleService);
  readonly clientAuth = inject(ClientAuth);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly failed = signal(false);
  readonly checking = signal(true);
  readonly success = signal(false);

  constructor() { void this.complete(); }

  private async complete(): Promise<void> {
    try {
      const user = await this.clientAuth.refreshUser();
      if (!user?.email_confirmed_at) { this.failed.set(true); return; }
      this.success.set(true);
      this.checking.set(false);
      await new Promise(resolve => setTimeout(resolve, 1500));
      const returnTo = safeClientReturnUrl(this.route.snapshot.queryParamMap.get('returnTo'), '/contact');
      await this.router.navigateByUrl(returnTo);
    } catch {
      this.success.set(false);
      this.failed.set(true);
    } finally {
      this.checking.set(false);
    }
  }
}
