import { Component, inject, signal, type WritableSignal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ClientAuth, safeClientReturnUrl } from '../../core/services/client-auth';
import { LocaleService } from '../../core/services/locale';
import { togglePasswordVisibility as toggleVisibility } from '../../core/utils/toggle-password-visibility';
import {
  isStrongPassword as passwordIsStrong,
  passwordCriteria as passwordRules,
  passwordRegex,
} from '../../core/validators/password-rules';

@Component({
  selector: 'app-update-password',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './update-password.html',
  styleUrl: './auth-page.css',
})
export class UpdatePassword {
  readonly i18n = inject(LocaleService);
  readonly clientAuth = inject(ClientAuth);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly submitted = signal(false);
  readonly sessionVerificationFailed = signal(false);
  readonly passwordVisibility = {
    password: signal(false),
    confirmation: signal(false),
  };
  readonly passwordCriteria = passwordRules;
  readonly returnTo = safeClientReturnUrl(this.route.snapshot.queryParamMap.get('returnTo'), '/');
  readonly form = this.fb.nonNullable.group({
    password: ['', [Validators.required, Validators.pattern(passwordRegex)]],
    confirmPassword: ['', [Validators.required]],
  });

  constructor() {
    void this.clientAuth.refreshUser().catch(() => this.sessionVerificationFailed.set(true));
  }

  async submit(): Promise<void> {
    this.submitted.set(true); this.clientAuth.clearFeedback(); this.form.markAllAsTouched();
    if (this.submitDisabled()) return;
    if (await this.clientAuth.updatePassword(this.form.controls.password.value)) {
      await this.router.navigate(['/auth/login'], { queryParams: { reason: 'password-updated', returnUrl: this.returnTo } });
    }
  }

  togglePasswordVisibility(visibility: WritableSignal<boolean>): void {
    toggleVisibility(visibility);
  }

  passwordCriteriaMetCount(): number {
    return this.passwordCriteria.filter(criterion => criterion.test(this.form.controls.password.value)).length;
  }

  passwordsMatch(): boolean {
    const password = this.form.controls.password.value;
    const confirmation = this.form.controls.confirmPassword.value;
    return confirmation.length > 0 && password === confirmation;
  }

  confirmationInvalid(): boolean {
    const confirmation = this.form.controls.confirmPassword;
    return (confirmation.value.length > 0 && !this.passwordsMatch()) ||
      ((this.submitted() || confirmation.touched) && confirmation.invalid);
  }

  confirmationDescribedBy(): string | null {
    const confirmation = this.form.controls.confirmPassword;
    const descriptions: string[] = [];
    if (confirmation.value.length > 0) descriptions.push('confirm-password-status');
    if ((this.submitted() || confirmation.touched) && confirmation.invalid) descriptions.push('confirm-password-error');
    return descriptions.length > 0 ? descriptions.join(' ') : null;
  }

  submitDisabled(): boolean {
    const password = this.form.controls.password.value;
    return this.clientAuth.loading() || this.form.invalid || !passwordIsStrong(password) || !this.passwordsMatch();
  }

  errorMessage(): string {
    if (this.sessionVerificationFailed()) {
      return this.i18n.locale() === 'en'
        ? 'The reset session could not be verified. Check your connection and try again.'
        : 'Impossible de vérifier la session de réinitialisation. Vérifiez votre connexion et réessayez.';
    }
    const error = this.clientAuth.error().toLowerCase();
    if (error.includes('recovery-session-missing')) return this.i18n.locale() === 'en' ? 'This reset link is invalid or expired. Request another link.' : 'Ce lien a expiré ou est invalide. Demandez un nouveau lien.';
    return error ? (this.i18n.locale() === 'en' ? 'Your password could not be updated. Request a fresh reset link and try again.' : 'Le mot de passe n’a pas pu être modifié. Demandez un nouveau lien et réessayez.') : '';
  }
}
