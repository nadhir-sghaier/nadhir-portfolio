import { Component, inject, signal, type WritableSignal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ClientAuth, ClientAuthMode, safeClientReturnUrl } from '../../core/services/client-auth';
import { Auth } from '../../core/services/auth';
import { LocaleService } from '../../core/services/locale';
import { SupabaseClientService } from '../../core/services/supabase-client';
import { togglePasswordVisibility as toggleVisibility } from '../../core/utils/toggle-password-visibility';
import {
  isStrongPassword as passwordIsStrong,
  passwordCriteria as passwordRules,
  passwordRegex,
} from '../../core/validators/password-rules';

@Component({
  selector: 'app-auth-page',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './auth-page.html',
  styleUrl: './auth-page.css',
})
export class AuthPage {
  readonly i18n = inject(LocaleService);
  readonly clientAuth = inject(ClientAuth);
  readonly auth = inject(Auth);
  readonly backend = inject(SupabaseClientService);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  readonly route = inject(ActivatedRoute);
  readonly mode = this.route.snapshot.data['authMode'] as ClientAuthMode;
  readonly returnTo = safeClientReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl'), '/');
  readonly submitted = signal(false);
  readonly roleChecking = signal(false);
  readonly roleVerificationFailed = signal(false);
  readonly passwordVisibility = {
    login: signal(false),
    register: signal(false),
    registerConfirmation: signal(false),
  };
  readonly passwordCriteria = passwordRules;
  readonly initialRedirect: Promise<void> | null;

  readonly loginForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required]],
  });
  readonly registerForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(100)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required, Validators.pattern(passwordRegex)]],
    confirmPassword: ['', [Validators.required]],
  });
  readonly forgotForm = this.fb.nonNullable.group({ email: ['', [Validators.required, Validators.email, Validators.maxLength(254)] ] });

  constructor() {
    const hasSession = !!(this.auth.user() || this.clientAuth.user());
    this.initialRedirect = this.mode === 'login' && hasSession
      ? this.resolveAuthenticatedDestination()
      : null;
  }

  async submitLogin(): Promise<void> {
    this.submitted.set(true); this.clientAuth.clearFeedback(); this.loginForm.markAllAsTouched();
    if (this.loginForm.invalid || this.clientAuth.loading()) return;
    const ok = await this.clientAuth.login(this.loginForm.controls.email.value, this.loginForm.controls.password.value);
    if (ok) await this.resolveAuthenticatedDestination();
  }

  async retryAuthorization(): Promise<void> {
    if (this.roleChecking()) return;
    await this.resolveAuthenticatedDestination(true);
  }

  async signOutAfterAuthorizationFailure(): Promise<void> {
    await this.clientAuth.signOut();
    if (!this.clientAuth.user()) await this.router.navigateByUrl('/', { replaceUrl: true });
  }

  showRoleCheckError(): boolean {
    return this.roleVerificationFailed() ||
      (this.auth.authorizationState() === 'error' && !!(this.auth.user() || this.clientAuth.user()));
  }

  private async resolveAuthenticatedDestination(force = false): Promise<void> {
    if (this.roleChecking()) return;
    this.roleChecking.set(true);
    this.roleVerificationFailed.set(false);
    try {
      const isAdmin = await this.auth.checkAdmin(force);
      const state = this.auth.authorizationState();
      if (state === 'admin' && isAdmin) {
        await this.router.navigateByUrl('/admin', { replaceUrl: true });
      } else if (state === 'client') {
        await this.router.navigateByUrl(this.returnTo, { replaceUrl: true });
      } else if (state !== 'error') {
        this.roleVerificationFailed.set(true);
      }
    } finally {
      this.roleChecking.set(false);
    }
  }

  async submitRegistration(): Promise<void> {
    this.submitted.set(true); this.clientAuth.clearFeedback(); this.registerForm.markAllAsTouched();
    if (this.registrationSubmitDisabled()) return;
    const result = await this.clientAuth.register(
      this.registerForm.controls.name.value,
      this.registerForm.controls.email.value,
      this.registerForm.controls.password.value,
      this.returnTo,
    );
    if (result === 'confirmed') await this.router.navigateByUrl(this.returnTo);
  }

  async submitForgotPassword(): Promise<void> {
    this.submitted.set(true); this.clientAuth.clearFeedback(); this.forgotForm.markAllAsTouched();
    if (this.forgotForm.invalid || this.clientAuth.loading()) return;
    await this.clientAuth.requestPasswordReset(this.forgotForm.controls.email.value, this.returnTo);
  }

  async resendConfirmation(): Promise<void> {
    await this.clientAuth.resendConfirmation(this.clientAuth.confirmationEmail() || this.registerForm.controls.email.value || this.loginForm.controls.email.value, this.returnTo);
  }

  toggleLocale(): void { this.i18n.toggle(); }
  togglePasswordVisibility(visibility: WritableSignal<boolean>): void {
    toggleVisibility(visibility);
  }

  passwordCriteriaMetCount(password: string): number {
    return this.passwordCriteria.filter(criterion => criterion.test(password)).length;
  }

  registerPasswordsMatch(): boolean {
    const password = this.registerForm.controls.password.value;
    const confirmation = this.registerForm.controls.confirmPassword.value;
    return confirmation.length > 0 && password === confirmation;
  }

  registerConfirmationInvalid(): boolean {
    const confirmation = this.registerForm.controls.confirmPassword;
    return (confirmation.value.length > 0 && !this.registerPasswordsMatch()) ||
      ((this.submitted() || confirmation.touched) && confirmation.invalid);
  }

  registerConfirmationDescribedBy(): string | null {
    const confirmation = this.registerForm.controls.confirmPassword;
    const descriptions: string[] = [];
    if (confirmation.value.length > 0) descriptions.push('register-confirm-password-status');
    if ((this.submitted() || confirmation.touched) && confirmation.invalid) descriptions.push('register-confirm-password-error');
    return descriptions.length > 0 ? descriptions.join(' ') : null;
  }

  registrationSubmitDisabled(): boolean {
    const password = this.registerForm.controls.password.value;
    return this.clientAuth.loading() || !this.backend.configured() || this.registerForm.invalid ||
      !passwordIsStrong(password) || !this.registerPasswordsMatch();
  }

  errorMessage(): string {
    const value = this.clientAuth.error();
    if (!value) return '';
    const text = value.toLowerCase();
    if (value === 'email-unverified') return this.i18n.locale() === 'en'
      ? 'Confirm your email before signing in. You can resend the confirmation email below.'
      : 'Confirmez votre adresse e-mail avant de vous connecter. Vous pouvez renvoyer l’e-mail ci-dessous.';
    if (text.includes('invalid login') || text.includes('invalid credentials') || text.includes('email or password')) return this.i18n.locale() === 'en' ? 'Email or password is incorrect.' : 'Adresse e-mail ou mot de passe incorrect.';
    if (text.includes('already registered') || text.includes('user already exists')) return this.i18n.locale() === 'en' ? 'An account may already exist for this email. Try signing in or resetting your password.' : 'Un compte existe peut-être déjà pour cette adresse. Essayez de vous connecter ou de réinitialiser le mot de passe.';
    if (text.includes('password') && (text.includes('weak') || text.includes('strength') || text.includes('character'))) return this.i18n.locale() === 'en' ? 'Choose a stronger password with 12 characters, upper and lower case letters, a number, and a symbol.' : 'Choisissez un mot de passe de 12 caractères avec majuscule, minuscule, chiffre et symbole.';
    if (text.includes('rate limit') || text.includes('too many')) return this.i18n.locale() === 'en' ? 'Too many requests. Please wait a little and try again.' : 'Trop de demandes. Patientez un peu avant de réessayer.';
    if (text.includes('recovery-session-missing')) return this.i18n.locale() === 'en' ? 'This password reset link is invalid or expired. Request a new one.' : 'Ce lien de réinitialisation est invalide ou expiré. Demandez-en un nouveau.';
    return this.i18n.locale() === 'en' ? 'Authentication could not be completed. Check your details and try again.' : 'L’authentification a échoué. Vérifiez vos informations et réessayez.';
  }
}
