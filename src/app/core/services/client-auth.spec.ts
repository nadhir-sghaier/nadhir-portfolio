import { Injector, runInInjectionContext } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientAuth, safeClientReturnUrl } from './client-auth';
import { SupabaseClientService } from './supabase-client';

describe('ClientAuth', () => {
  const user = { id: 'client-uuid', email: 'client@example.test', email_confirmed_at: '2026-01-01' };
  let service: ClientAuth;
  let backend: any;
  let injector: ReturnType<typeof Injector.create>;

  beforeEach(() => {
    backend = {
      configured: { },
      client: { auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
        getUser: vi.fn().mockResolvedValue({ data: { user }, error: null }),
        onAuthStateChange: vi.fn(),
        signUp: vi.fn().mockResolvedValue({ data: { user: { ...user, email_confirmed_at: null }, session: null }, error: null }),
        signInWithPassword: vi.fn().mockResolvedValue({ data: { user }, error: null }),
        signOut: vi.fn().mockResolvedValue({ error: null }),
        resend: vi.fn().mockResolvedValue({ error: null }),
        resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
        updateUser: vi.fn().mockResolvedValue({ data: { user }, error: null }),
      } },
      configurationError: () => 'Supabase configuration is missing.',
    };
    injector = Injector.create({ providers: [{ provide: SupabaseClientService, useValue: backend }] });
    service = runInInjectionContext(injector, () => new ClientAuth());
    vi.stubGlobal('window', { location: { origin: 'https://portfolio.example.test' } });
  });
  afterEach(() => { injector.destroy(); vi.unstubAllGlobals(); });

  it('allows only same-site public return destinations', () => {
    expect(safeClientReturnUrl('/contact')).toBe('/contact');
    expect(safeClientReturnUrl('//evil.test')).toBe('/');
    expect(safeClientReturnUrl('/admin')).toBe('/');
    expect(safeClientReturnUrl('/auth/login')).toBe('/');
  });

  it('registers a client with confirmation redirect and never treats an unverified signup as verified', async () => {
    expect(await service.register('Client Name', 'client@example.test', 'Long!Password123', '/contact')).toBe('pending');
    const args = backend.client.auth.signUp.mock.calls[0][0];
    expect(args.options.data.full_name).toBe('Client Name');
    expect(args.options.emailRedirectTo).toContain('/auth/callback');
    expect(args.options.emailRedirectTo).toContain('returnTo=%2Fcontact');
    expect(service.confirmationPending()).toBe(true);
    expect(service.user()).toBeNull();
  });

  it('accepts a registration without confirmation only when Supabase returns a verified session', async () => {
    backend.client.auth.signUp.mockResolvedValue({ data: { user, session: { user } }, error: null });
    expect(await service.register('Client Name', user.email, 'Long!Password123', '/contact')).toBe('confirmed');
    expect(service.user()?.id).toBe(user.id);
    expect(service.confirmationPending()).toBe(false);
  });

  it('refuses an unverified login and signs out any unexpected session', async () => {
    backend.client.auth.signInWithPassword.mockResolvedValue({ data: { user: { ...user, email_confirmed_at: null } }, error: null });
    expect(await service.login(user.email, 'password')).toBe(false);
    expect(backend.client.auth.signOut).toHaveBeenCalledOnce();
    expect(service.confirmationPending()).toBe(true);
    expect(service.user()).toBeNull();
  });

  it('supports verified login, session restoration, and logout', async () => {
    expect(await service.login(user.email, 'password')).toBe(true);
    expect(service.user()?.id).toBe(user.id);
    await service.initialize();
    expect(backend.client.auth.onAuthStateChange).toHaveBeenCalledOnce();
    await service.signOut();
    expect(service.user()).toBeNull();
  });

  it('clears an invalid session but preserves it when verification fails transiently', async () => {
    expect(await service.refreshUser()).toEqual(user);

    backend.client.auth.getUser.mockRejectedValueOnce(new TypeError('Network unavailable'));
    await expect(service.refreshUser()).rejects.toThrow('Network unavailable');
    expect(service.user()?.id).toBe(user.id);
    expect(service.error()).toBe('Network unavailable');

    backend.client.auth.getUser.mockResolvedValueOnce({
      data: { user: null }, error: { status: 400, name: 'AuthSessionMissingError', message: 'Auth session missing!' },
    });
    expect(await service.refreshUser()).toBeNull();
    expect(service.user()).toBeNull();
    expect(service.error()).toBe('');

    expect(await service.refreshUser()).toEqual(user);
    backend.client.auth.getUser.mockResolvedValueOnce({
      data: { user: null }, error: { status: 401, code: 'bad_jwt', message: 'Invalid token' },
    });
    expect(await service.refreshUser()).toBeNull();
    expect(service.user()).toBeNull();
  });

  it('sends confirmation and password reset requests to the dedicated routes', async () => {
    expect(await service.resendConfirmation(user.email, '/contact')).toBe(true);
    expect(backend.client.auth.resend.mock.calls[0][0].options.emailRedirectTo).toContain('/auth/callback');
    expect(backend.client.auth.resend.mock.calls[0][0].options.emailRedirectTo).toContain('returnTo=%2Fcontact');
    expect(await service.requestPasswordReset(user.email, '/contact')).toBe(true);
    expect(backend.client.auth.resetPasswordForEmail.mock.calls[0][1].redirectTo).toContain('/auth/update-password');
  });

  it('requires an active recovery session before updating the password', async () => {
    backend.client.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    expect(await service.updatePassword('Long!Password123')).toBe(false);
    expect(backend.client.auth.updateUser).not.toHaveBeenCalled();
    backend.client.auth.getSession.mockResolvedValue({ data: { session: { user } }, error: null });
    expect(await service.updatePassword('Long!Password123')).toBe(true);
    expect(backend.client.auth.updateUser).toHaveBeenCalledOnce();
  });
});
