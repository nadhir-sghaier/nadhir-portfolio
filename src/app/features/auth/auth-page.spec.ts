import '@angular/compiler';
import { FormBuilder } from '@angular/forms';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Auth } from '../../core/services/auth';
import { ClientAuth } from '../../core/services/client-auth';
import { LocaleService } from '../../core/services/locale';
import { SupabaseClientService } from '../../core/services/supabase-client';
import { AuthPage } from './auth-page';

describe('shared login role redirection', () => {
  let injector: ReturnType<typeof Injector.create> | undefined;
  let page: AuthPage;
  let clientAuth: any;
  let auth: any;
  let router: { navigateByUrl: ReturnType<typeof vi.fn> };
  let query: Record<string, string>;
  let nextAuthorization: 'admin' | 'client' | 'error';

  const createPage = (
    initialUser: { id: string } | null = null,
    queryValues: Record<string, string> = {},
    authorization: 'admin' | 'client' | 'error' = 'client',
    authMode: 'login' | 'register' = 'login',
  ) => {
    if (injector) {
      injector.destroy();
      injector = undefined;
    }
    query = { ...queryValues };
    nextAuthorization = authorization;
    clientAuth = {
      user: signal(initialUser),
      loading: signal(false),
      error: signal(''),
      confirmationEmail: signal(''),
      confirmationPending: signal(false),
      feedback: signal(''),
      clearFeedback: vi.fn(() => clientAuth.error.set('')),
      login: vi.fn().mockImplementation(async () => {
        clientAuth.user.set({ id: 'authenticated-user' });
        return true;
      }),
      signOut: vi.fn().mockImplementation(async () => clientAuth.user.set(null)),
    };
    auth = {
      user: signal(initialUser),
      isAdmin: signal(false),
      authorizationState: signal(initialUser ? 'checking' : 'unknown'),
      authorizationError: signal(''),
      checkAdmin: vi.fn().mockImplementation(async () => {
        auth.user.set(clientAuth.user());
        auth.authorizationState.set(nextAuthorization);
        auth.isAdmin.set(nextAuthorization === 'admin');
        if (nextAuthorization === 'error') auth.authorizationError.set('verification unavailable');
        return nextAuthorization === 'admin';
      }),
    };
    router = { navigateByUrl: vi.fn().mockResolvedValue(true) };
    const queryParamMap = {
      get: (name: string) => query[name] ?? null,
      has: (name: string) => name in query,
    };
    injector = Injector.create({ providers: [
      { provide: FormBuilder, useValue: new FormBuilder() },
      { provide: ActivatedRoute, useValue: { snapshot: { data: { authMode }, queryParamMap } } },
      { provide: Router, useValue: router },
      { provide: ClientAuth, useValue: clientAuth },
      { provide: Auth, useValue: auth },
      { provide: LocaleService, useValue: { locale: signal('en'), toggle: vi.fn() } },
      { provide: SupabaseClientService, useValue: { configured: signal(true), configurationError: signal('') } },
    ] });
    page = runInInjectionContext(injector, () => new AuthPage());
  };

  const fillValidLogin = () => {
    page.loginForm.setValue({ email: 'person@example.test', password: 'valid-password' });
  };

  beforeEach(() => {
    createPage();
  });

  afterEach(() => {
    injector?.destroy();
    injector = undefined;
  });

  it('sends an allowlisted administrator to the admin dashboard after shared login', async () => {
    fillValidLogin();
    nextAuthorization = 'admin';
    await page.submitLogin();
    expect(auth.checkAdmin).toHaveBeenCalledOnce();
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/admin', { replaceUrl: true });
  });

  it('preserves the existing public destination for a normal client', async () => {
    createPage(null, { returnUrl: '/contact' });
    fillValidLogin();
    nextAuthorization = 'client';
    await page.submitLogin();
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/contact', { replaceUrl: true });
  });

  it('keeps invalid-credential feedback and does not perform role redirection', async () => {
    fillValidLogin();
    clientAuth.login.mockImplementation(async () => {
      clientAuth.error.set('Invalid login credentials');
      return false;
    });
    await page.submitLogin();
    expect(page.errorMessage()).toBe('Email or password is incorrect.');
    expect(auth.checkAdmin).not.toHaveBeenCalled();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('toggles password visibility through the reusable field state', () => {
    const visibility = page.passwordVisibility.login;
    expect(visibility()).toBe(false);
    page.togglePasswordVisibility(visibility);
    expect(visibility()).toBe(true);
    page.togglePasswordVisibility(visibility);
    expect(visibility()).toBe(false);
  });

  it('keeps register password visibility toggles independent', () => {
    createPage(null, {}, 'client', 'register');
    const passwordVisibility = page.passwordVisibility.register;
    const confirmationVisibility = page.passwordVisibility.registerConfirmation;

    page.togglePasswordVisibility(passwordVisibility);
    expect(passwordVisibility()).toBe(true);
    expect(confirmationVisibility()).toBe(false);

    page.togglePasswordVisibility(confirmationVisibility);
    expect(passwordVisibility()).toBe(true);
    expect(confirmationVisibility()).toBe(true);
  });

  it('updates registration criteria and blocks submission until confirmation matches', () => {
    createPage(null, {}, 'client', 'register');
    page.registerForm.setValue({
      name: 'Client Name',
      email: 'client@example.test',
      password: 'Pass',
      confirmPassword: 'Pass',
    });

    expect(page.passwordCriteriaMetCount(page.registerForm.controls.password.value)).toBe(2);
    expect(page.registrationSubmitDisabled()).toBe(true);

    page.registerForm.controls.password.setValue('Password123!');
    page.registerForm.controls.confirmPassword.setValue('Password123?');
    expect(page.passwordCriteriaMetCount(page.registerForm.controls.password.value)).toBe(5);
    expect(page.registerPasswordsMatch()).toBe(false);
    expect(page.registrationSubmitDisabled()).toBe(true);

    page.registerForm.controls.confirmPassword.setValue('Password123!');
    expect(page.registerPasswordsMatch()).toBe(true);
    expect(page.registrationSubmitDisabled()).toBe(false);
  });

  it('associates a touched empty confirmation with its validation message', () => {
    createPage(null, {}, 'client', 'register');
    page.registerForm.controls.confirmPassword.markAsTouched();

    expect(page.registerConfirmationInvalid()).toBe(true);
    expect(page.registerConfirmationDescribedBy()).toBe('register-confirm-password-error');
  });

  it('automatically redirects an already authenticated administrator away from login', async () => {
    createPage({ id: 'existing-admin' }, {}, 'admin');
    await page.initialRedirect;
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/admin', { replaceUrl: true });
  });

  it('automatically redirects an already authenticated client to the safe public destination', async () => {
    createPage({ id: 'existing-client' }, { returnUrl: '/auth/login' }, 'client');
    await page.initialRedirect;
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/', { replaceUrl: true });
  });

  it('keeps the user on login and offers retry when admin authorization cannot be checked', async () => {
    fillValidLogin();
    nextAuthorization = 'error';
    await page.submitLogin();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(page.showRoleCheckError()).toBe(true);

    nextAuthorization = 'admin';
    await page.retryAuthorization();
    expect(auth.checkAdmin).toHaveBeenLastCalledWith(true);
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/admin', { replaceUrl: true });
  });
});
