import '@angular/compiler';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminGuard } from './admin.guard';
import { Auth } from '../services/auth';
import { SupabaseClientService } from '../services/supabase-client';

describe('admin route guard', () => {
  let injector: ReturnType<typeof Injector.create> | undefined;

  afterEach(() => injector?.destroy());

  function guard(configured: boolean, admin: boolean, authenticated = admin, authorizationState = admin ? 'admin' : authenticated ? 'client' : 'unknown') {
    const createUrlTree = vi.fn((commands: string[], extras?: unknown) => ({ commands, extras }));
    const checkAdmin = vi.fn().mockResolvedValue(admin);
    const auth = {
      checkAdmin,
      user: signal(authenticated ? { id: 'user-id' } : null),
      authorizationState: signal(authorizationState),
    };
    injector = Injector.create({ providers: [
      { provide: Router, useValue: { createUrlTree } },
      { provide: SupabaseClientService, useValue: { configured: signal(configured) } },
      { provide: Auth, useValue: auth },
    ] });
    const result = runInInjectionContext(injector, () => adminGuard({} as never, { url: '/admin/manage/projects' } as never));
    return { result, createUrlTree, checkAdmin };
  }

  it('sends an unconfigured app to the setup login and preserves the requested URL', async () => {
    const { result, createUrlTree, checkAdmin } = guard(false, false);
    await expect(result).resolves.toEqual({
      commands: ['/auth/login'],
      extras: { queryParams: { setup: 'supabase', returnUrl: '/admin/manage/projects' } },
    });
    expect(checkAdmin).not.toHaveBeenCalled();
    expect(createUrlTree).toHaveBeenCalledOnce();
  });

  it('allows a route only after administrator authorization succeeds', async () => {
    const { result, createUrlTree, checkAdmin } = guard(true, true);
    await expect(result).resolves.toBe(true);
    expect(checkAdmin).toHaveBeenCalledExactlyOnceWith(true);
    expect(createUrlTree).not.toHaveBeenCalled();
  });

  it('redirects unauthenticated visitors to the shared login with the requested URL', async () => {
    const { result, createUrlTree, checkAdmin } = guard(true, false, false);
    await expect(result).resolves.toEqual({
      commands: ['/auth/login'],
      extras: { queryParams: { returnUrl: '/admin/manage/projects' } },
    });
    expect(checkAdmin).toHaveBeenCalledOnce();
    expect(createUrlTree).toHaveBeenCalledOnce();
  });

  it('redirects authenticated clients to the public portfolio without granting admin access', async () => {
    const { result, createUrlTree, checkAdmin } = guard(true, false, true, 'client');
    await expect(result).resolves.toEqual({ commands: ['/'], extras: undefined });
    expect(checkAdmin).toHaveBeenCalledOnce();
    expect(createUrlTree).toHaveBeenCalledExactlyOnceWith(['/']);
  });

  it('redirects a failed authorization lookup to the shared login for retry', async () => {
    const { result, checkAdmin } = guard(true, false, true, 'error');
    await expect(result).resolves.toEqual({
      commands: ['/auth/login'],
      extras: { queryParams: { reason: 'authorization', returnUrl: '/admin/manage/projects' } },
    });
    expect(checkAdmin).toHaveBeenCalledOnce();
  });
});
