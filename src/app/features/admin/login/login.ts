import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { SupabaseClientService } from '../../../core/services/supabase-client';
import { Auth } from '../../../core/services/auth';
import { LocaleService } from '../../../core/services/locale';

@Component({ selector: 'app-admin-login', imports: [ReactiveFormsModule, RouterLink], templateUrl: './login.html', styleUrl: './login.css' })
export class AdminLogin {
  readonly i18n = inject(LocaleService);
  readonly backend = inject(SupabaseClientService);
  readonly auth = inject(Auth);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly submitted = signal(false);
  readonly form = this.fb.nonNullable.group({ email: ['', [Validators.required, Validators.email]], password: ['', Validators.required] });
  readonly setupRequired = this.route.snapshot.queryParamMap.has('setup');

  async submit(): Promise<void> {
    this.submitted.set(true); this.form.markAllAsTouched();
    if (this.form.invalid || this.auth.loading()) return;
    if (await this.auth.signIn(this.form.controls.email.value.trim(), this.form.controls.password.value)) {
      const target = this.route.snapshot.queryParamMap.get('returnUrl') ?? '/admin';
      await this.router.navigateByUrl(target.startsWith('/admin') && !target.startsWith('//') ? target : '/admin');
    }
  }
}
