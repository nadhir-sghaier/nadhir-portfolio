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
      { provide: ActivatedRoute, useValue: { snapshot: { data: { authMode: 'login' }, queryParamMap } } },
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
