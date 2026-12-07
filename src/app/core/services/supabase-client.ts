import { Injectable, signal } from '@angular/core';
import type { SupabaseClient } from '@supabase/supabase-js';

interface RuntimeSupabaseConfig { url: string; publishableKey: string; }

@Injectable({ providedIn: 'root' })
export class SupabaseClientService {
  readonly configured = signal(false);
  readonly configurationError = signal('');
  private supabase: SupabaseClient | null = null;

  get client(): SupabaseClient | null { return this.supabase; }

  async initialize(): Promise<void> {
    try {
      const response = await fetch(new URL('supabase-config.json', document.baseURI), { cache: 'no-store' });
      if (!response.ok) {
        this.configurationError.set('Supabase runtime configuration is missing.');
        return;
      }
      const config = await response.json() as Partial<RuntimeSupabaseConfig>;
      const url = config.url?.trim();
      const key = config.publishableKey?.trim();
      const legacyRole = key?.split('.')[1];
      let isLegacyAnon = false;
      if (legacyRole) {
        try {
          const payload = legacyRole.replace(/-/g, '+').replace(/_/g, '/');
          isLegacyAnon = JSON.parse(atob(payload + '='.repeat((4 - payload.length % 4) % 4))).role === 'anon';
        } catch { /* Not a legacy JWT key. */ }
      }
      const publicKey = !!key && (key.startsWith('sb_publishable_') || isLegacyAnon);
      if (!url || !key || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) || !publicKey || key.includes('service_role') || key.startsWith('sb_secret_') || key.includes('YOUR_')) {
        this.configurationError.set('Supabase URL or publishable key is missing or invalid.');
        return;
      }
      const { createClient } = await import('@supabase/supabase-js');
      this.supabase = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
      this.configured.set(true);
      this.configurationError.set('');
    } catch {
      this.configurationError.set('Could not load Supabase runtime configuration.');
    }
  }
}
