import '@angular/compiler';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminLayout } from './admin-layout';
import { Auth } from '../../core/services/auth';
import { LocaleService } from '../../core/services/locale';

describe('AdminLayout', () => {
  let injector: ReturnType<typeof Injector.create> | undefined;
  afterEach(() => injector?.destroy());

  it('signs out and returns to the shared login route', async () => {
    const auth = { error: signal(''), signOut: vi.fn().mockResolvedValue(undefined) };
    const router = { navigateByUrl: vi.fn().mockResolvedValue(true) };
    injector = Injector.create({ providers: [
      { provide: Auth, useValue: auth },
      { provide: Router, useValue: router },
      { provide: LocaleService, useValue: { locale: signal<'en' | 'fr'>('en') } },
    ] });
    const layout = runInInjectionContext(injector, () => new AdminLayout());

    await layout.signOut();

    expect(auth.signOut).toHaveBeenCalledOnce();
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/auth/login');
    expect(layout.contentLinks.map(link => link.key)).toContain('messages');
  });

  it('stays in the admin area and exposes an error when sign-out fails', async () => {
    const auth = {
      error: signal(''),
      signOut: vi.fn().mockImplementation(async () => auth.error.set('Network error')),
    };
    const router = { navigateByUrl: vi.fn().mockResolvedValue(true) };
    injector = Injector.create({ providers: [
      { provide: Auth, useValue: auth },
      { provide: Router, useValue: router },
      { provide: LocaleService, useValue: { locale: signal<'en' | 'fr'>('en') } },
    ] });
    const layout = runInInjectionContext(injector, () => new AdminLayout());

    await layout.signOut();

    expect(auth.error()).toBe('Network error');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });
});
