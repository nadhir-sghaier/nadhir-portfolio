import { Injectable, inject, signal } from '@angular/core';
import { User } from '@supabase/supabase-js';
import { SupabaseClientService } from './supabase-client';

export type AdminAuthorizationState = 'unknown' | 'checking' | 'admin' | 'client' | 'error';

@Injectable({ providedIn: 'root' })
export class Auth {
  private readonly backend = inject(SupabaseClientService);
  readonly user = signal<User | null>(null);
  readonly isAdmin = signal(false);
  readonly authorizationState = signal<AdminAuthorizationState>('unknown');
  readonly loading = signal(false);
  readonly error = signal('');
  readonly authorizationError = signal('');
  private listening = false;
  private authorizationRevision = 0;
  private authorizationRequest: Promise<boolean> | null = null;
  private checkedUserId: string | null = null;

  async initialize(): Promise<void> {
    const client = this.backend.client;
    if (!client) return;
    if (!this.listening) {
      this.listening = true;
      client.auth.onAuthStateChange((event, session) => {
        const user = session?.user ?? null;
        const identityChanged = this.user()?.id !== user?.id;
        this.setCurrentUser(user, identityChanged || event === 'SIGNED_IN' || event === 'SIGNED_OUT');
        if (user && (identityChanged || event === 'SIGNED_IN')) queueMicrotask(() => void this.checkAdmin(true));
      });
    }
    try {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      const user = data.session?.user ?? null;
      this.setCurrentUser(user);
      if (user) await this.checkAdmin();
    } catch {
      this.isAdmin.set(false);
      this.authorizationState.set('error');
      this.authorizationError.set('Could not restore the Supabase session. Retry access verification or sign in again.');
    }
  }

  async signIn(email: string, password: string): Promise<boolean> {
    const client = this.backend.client;
    if (!client) { this.error.set(this.backend.configurationError()); return false; }
    this.loading.set(true); this.error.set(''); this.authorizationError.set('');
    try {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      this.setCurrentUser(data.user);
      const allowed = await this.checkAdmin();
      if (!allowed) {
        const reason = this.authorizationError() || 'This account is not authorized as the portfolio administrator.';
        await client.auth.signOut();
        this.setCurrentUser(null, true);
        this.error.set(reason);
        return false;
      }
      return true;
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Sign-in failed.');
      return false;
    } finally { this.loading.set(false); }
  }

  async signOut(): Promise<void> {
    const client = this.backend.client;
    if (!client) return;
    this.error.set('');
    try {
      const { error } = await client.auth.signOut();
      if (error) throw error;
      this.setCurrentUser(null, true);
    } catch (error) {
      const message = error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
        ? error.message : 'Sign-out failed.';
      this.error.set(message);
    }
  }

  async checkAdmin(force = false): Promise<boolean> {
    const client = this.backend.client;
    if (!client) {
      this.isAdmin.set(false);
      this.authorizationState.set('error');
      this.authorizationError.set(this.backend.configurationError() || 'Supabase is not configured.');
      return false;
    }
    const userId = this.user()?.id;
    if (!force && userId && this.checkedUserId === userId && ['admin', 'client'].includes(this.authorizationState())) {
      return this.isAdmin();
    }
    if (this.authorizationRequest) return this.authorizationRequest;

    let request: Promise<boolean>;
    request = this.verifyAdminAccess(client).finally(() => {
      if (this.authorizationRequest === request) this.authorizationRequest = null;
    });
    this.authorizationRequest = request;
    return request;
  }

  private async verifyAdminAccess(client: NonNullable<SupabaseClientService['client']>): Promise<boolean> {
    this.isAdmin.set(false);
    this.authorizationState.set('checking');
    this.authorizationError.set('');
    let revision = this.authorizationRevision;
    try {
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError) throw userError;
      if (revision !== this.authorizationRevision) return false;
      const current = userData.user ?? null;
      this.setCurrentUser(current);
      revision = this.authorizationRevision;
      if (!current) {
        this.authorizationState.set('unknown');
        this.checkedUserId = null;
        return false;
      }

      const { data, error } = await client.from('admin_users')
        .select('user_id').eq('user_id', current.id).maybeSingle();
      if (revision !== this.authorizationRevision) return false;
      if (error) throw error;

      const allowed = data?.user_id === current.id;
      this.isAdmin.set(allowed);
      this.authorizationState.set(allowed ? 'admin' : 'client');
      this.checkedUserId = current.id;
      if (!allowed) {
        this.authorizationError.set(`This Supabase user is not allowlisted. Add Auth user UUID ${current.id} to public.admin_users using the Supabase SQL Editor.`);
      }
      return allowed;
    } catch (error) {
      if (revision === this.authorizationRevision) {
        this.isAdmin.set(false);
        this.authorizationState.set('error');
        const detail = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
          ? ` (${error.code})` : '';
        this.authorizationError.set(`Could not verify administrator access${detail}. Check your connection and the admin_users authorization policy, then retry.`);
      }
      return false;
    }
  }

  private setCurrentUser(user: User | null, force = false): void {
    const changed = force || this.user()?.id !== user?.id;
    this.user.set(user);
    if (!changed) {
      if (!user) {
        this.isAdmin.set(false);
        this.checkedUserId = null;
        if (this.authorizationState() !== 'error') this.authorizationState.set('unknown');
      }
      return;
    }
    this.authorizationRevision++;
    this.authorizationRequest = null;
    this.checkedUserId = null;
    this.isAdmin.set(false);
    this.authorizationState.set(user ? 'checking' : 'unknown');
    this.authorizationError.set('');
  }
}
