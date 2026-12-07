import { Injector, runInInjectionContext, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClientAuth } from '../../core/services/client-auth';
import { LocaleService } from '../../core/services/locale';
import { AuthCallback } from './auth-callback';

describe('AuthCallback', () => {
  let injector: ReturnType<typeof Injector.create> | undefined;

  afterEach(() => {
    injector?.destroy();
    injector = undefined;
    vi.useRealTimers();
  });

  it('shows confirmation success for 1.5 seconds before navigating to the return route', async () => {
    vi.useFakeTimers();
    const clientAuth = {
      refreshUser: vi.fn().mockResolvedValue({ email_confirmed_at: '2026-01-01' }),
    };
    const router = { navigateByUrl: vi.fn().mockResolvedValue(true) };
    const route = { snapshot: { queryParamMap: { get: () => '/contact' } } };
    injector = Injector.create({ providers: [
      { provide: ClientAuth, useValue: clientAuth },
      { provide: Router, useValue: router },
      { provide: ActivatedRoute, useValue: route },
      { provide: LocaleService, useValue: { locale: signal('fr') } },
    ] });

    const component = runInInjectionContext(injector, () => new AuthCallback());
    await Promise.resolve();

    expect(component.success()).toBe(true);
    expect(component.checking()).toBe(false);
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1499);
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/contact');
  });
});
