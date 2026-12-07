import '@angular/compiler';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PublicLayout } from './public-layout';
import { LocaleService } from '../../core/services/locale';
import { PortfolioDataService } from '../../core/services/portfolio-data';
import { ClientAuth } from '../../core/services/client-auth';

describe('PublicLayout', () => {
  let injector: ReturnType<typeof Injector.create> | undefined;
  afterEach(() => injector?.destroy());

  it('starts the shared portfolio load and exposes the current year', () => {
    const data = { load: vi.fn().mockResolvedValue(undefined) };
    injector = Injector.create({ providers: [
      { provide: PortfolioDataService, useValue: data },
      { provide: LocaleService, useValue: { locale: signal<'en' | 'fr'>('en') } },
      { provide: ClientAuth, useValue: { user: signal(null), signOut: vi.fn() } },
    ] });

    const layout = runInInjectionContext(injector, () => new PublicLayout());

    expect(data.load).toHaveBeenCalledOnce();
    expect(layout.currentYear).toBe(new Date().getFullYear());
  });
});
