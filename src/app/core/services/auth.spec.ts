import { Injector, runInInjectionContext } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SupabaseClientService } from './supabase-client';
import { Auth } from './auth';

describe('Auth administrator authorization', () => {
  const userId = 'a8f82120-c96c-4c63-8d90-a743bc8cc307';
  let service: Auth;
  let backend: any;
  let userIdFilter: ReturnType<typeof vi.fn>;
  let queryResult: { data: { user_id: string } | null; error: { code: string; message: string } | null };
  let injector: ReturnType<typeof Injector.create>;

  const createService = () => {
    injector = Injector.create({ providers: [{ provide: SupabaseClientService, useValue: backend }] });
    service = runInInjectionContext(injector, () => new Auth());
  };

  beforeEach(() => {
    queryResult = { data: { user_id: userId }, error: null };
    userIdFilter = vi.fn(() => ({ maybeSingle: vi.fn().mockImplementation(async () => queryResult) }));
    backend = {
      client: {
        auth: {
          getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: userId } } } }),
          getUser: vi.fn().mockResolvedValue({ data: { user: { id: userId } }, error: null }),
          signInWithPassword: vi.fn().mockResolvedValue({ data: { user: { id: userId } }, error: null }),
          signOut: vi.fn().mockResolvedValue({ error: null }),
          onAuthStateChange: vi.fn(),
        },
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: userIdFilter,
          })),
        })),
      },
      configurationError: vi.fn(() => 'Supabase configuration is missing.'),
    };
    createService();
  });

  afterEach(() => injector.destroy());

  it('authorizes only the UUID returned by the authenticated session', async () => {
    expect(await service.signIn('admin@example.test', 'password')).toBe(true);
    expect(backend.client.from).toHaveBeenCalledWith('admin_users');
    expect(userIdFilter).toHaveBeenCalledWith('user_id', userId);
    expect(service.isAdmin()).toBe(true);
    expect(service.authorizationState()).toBe('admin');
  });

  it('rejects an authenticated user when their UUID is absent from the allowlist', async () => {
    queryResult = { data: null, error: null };
    expect(await service.signIn('user@example.test', 'password')).toBe(false);
    expect(backend.client.auth.signOut).toHaveBeenCalledOnce();
    expect(service.error()).toContain(userId);
    expect(service.isAdmin()).toBe(false);
  });

  it('reports authorization query errors separately from a missing allowlist row', async () => {
    queryResult = { data: null, error: { code: '42P01', message: 'relation does not exist' } };
    expect(await service.signIn('admin@example.test', 'password')).toBe(false);
    expect(service.error()).toContain('42P01');
    expect(service.error()).toContain('authorization policy');
    expect(service.isAdmin()).toBe(false);
  });

  it('denies authorization when there is no active session', async () => {
    backend.client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect(await service.checkAdmin()).toBe(false);
    expect(service.user()).toBeNull();
    expect(service.isAdmin()).toBe(false);
    expect(backend.client.from).not.toHaveBeenCalled();
  });

  it('fails closed and exposes a retryable error when authenticated identity lookup fails', async () => {
    backend.client.auth.getUser.mockResolvedValue({ data: { user: null }, error: { code: 'NETWORK', message: 'offline' } });
    expect(await service.checkAdmin()).toBe(false);
    expect(service.isAdmin()).toBe(false);
    expect(service.authorizationState()).toBe('error');
    expect(service.authorizationError()).toContain('Could not verify administrator access');
    expect(backend.client.from).not.toHaveBeenCalled();
  });

  it('clears local authorization state after logout', async () => {
    service.user.set({ id: userId } as never);
    service.isAdmin.set(true);
    await service.signOut();
    expect(backend.client.auth.signOut).toHaveBeenCalledOnce();
    expect(service.user()).toBeNull();
    expect(service.isAdmin()).toBe(false);
    expect(service.authorizationState()).toBe('unknown');
  });

  it('preserves authorization state and reports an error when Supabase sign-out fails', async () => {
    service.user.set({ id: userId } as never);
    service.isAdmin.set(true);
    backend.client.auth.signOut.mockResolvedValue({ error: { message: 'Network error' } });

    await service.signOut();

    expect(service.user()?.id).toBe(userId);
    expect(service.isAdmin()).toBe(true);
    expect(service.error()).toBe('Network error');
  });

  it('restores a mocked persisted session and rechecks administrator authorization', async () => {
    await service.initialize();
    expect(backend.client.auth.getSession).toHaveBeenCalled();
    expect(backend.client.auth.onAuthStateChange).toHaveBeenCalledOnce();
    expect(service.user()?.id).toBe(userId);
    expect(service.isAdmin()).toBe(true);
    expect(service.authorizationState()).toBe('admin');
  });

  it('clears authorization when session restoration finds an expired session', async () => {
    backend.client.auth.getSession.mockResolvedValue({ data: { session: null } });
    service.isAdmin.set(true);
    await service.initialize();
    expect(service.user()).toBeNull();
    expect(service.isAdmin()).toBe(false);
    expect(service.authorizationState()).toBe('unknown');
  });
});
