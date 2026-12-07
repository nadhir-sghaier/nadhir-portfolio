import { Injectable, inject, signal } from '@angular/core';
import { User } from '@supabase/supabase-js';
import { SupabaseClientService } from './supabase-client';

export type ClientAuthMode = 'login' | 'register' | 'forgot-password';

/** Accept only same-site public destinations; admin and auth routes stay separate. */
export function safeClientReturnUrl(value: string | null | undefined, fallback = '/'): string {
  const target = value?.trim() ?? '';
  if (!target.startsWith('/') || target.startsWith('//') || target.includes('\\')) return fallback;
  let decoded = target;
  try { decoded = decodeURIComponent(target); } catch { return fallback; }
  if (!decoded.startsWith('/') || decoded.startsWith('//') || decoded.includes('\\')) return fallback;
  const path = decoded.split(/[?#]/, 1)[0].toLowerCase();
  if (path === '/admin' || path.startsWith('/admin/') || path === '/auth' || path.startsWith('/auth/')) return fallback;
  return target;
}

@Injectable({ providedIn: 'root' })
export class ClientAuth {
  private readonly backend = inject(SupabaseClientService);
  readonly user = signal<User | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly confirmationEmail = signal('');
  readonly confirmationPending = signal(false);
  readonly feedback = signal('');
  private listening = false;

  async initialize(): Promise<void> {
    const client = this.backend.client;
    if (!client) return;
    try {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      this.user.set(data.session?.user ?? null);
      if (!this.listening) {
        this.listening = true;
        client.auth.onAuthStateChange((_event, session) => this.user.set(session?.user ?? null));
      }
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Could not restore your session.');
    }
  }

  clearFeedback(): void { this.error.set(''); this.feedback.set(''); }

  async register(name: string, email: string, password: string, returnTo: string): Promise<'confirmed' | 'pending' | 'error'> {
    const client = this.backend.client;
    if (!client) { this.error.set(this.backend.configurationError()); return 'error'; }
    this.loading.set(true); this.clearFeedback(); this.confirmationPending.set(false);
    try {
      const { data, error } = await client.auth.signUp({
        email: email.trim(), password,
        options: {
          data: { full_name: name.trim() },
          emailRedirectTo: this.redirectUrl('/auth/callback', returnTo),
        },
      });
      if (error) throw error;
      const verified = !!data.user?.email_confirmed_at;
      if (verified && data.session) {
        this.user.set(data.user);
        return 'confirmed';
      }
      this.confirmationEmail.set(email.trim());
      this.confirmationPending.set(true);
      this.feedback.set('confirmation-pending');
      return 'pending';
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Registration failed.');
      return 'error';
    } finally { this.loading.set(false); }
  }

  async login(email: string, password: string): Promise<boolean> {
    const client = this.backend.client;
    if (!client) { this.error.set(this.backend.configurationError()); return false; }
    this.loading.set(true); this.clearFeedback(); this.confirmationPending.set(false);
    try {
      const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (error) {
        if (/email not confirmed|email_not_confirmed/i.test(`${error.message} ${error.code ?? ''}`)) {
          this.confirmationEmail.set(email.trim());
          this.confirmationPending.set(true);
          this.error.set('email-unverified');
          return false;
        }
        throw error;
      }
      if (!data.user?.email_confirmed_at) {
        await client.auth.signOut();
        this.confirmationEmail.set(email.trim());
        this.confirmationPending.set(true);
        this.error.set('email-unverified');
        return false;
      }
      this.user.set(data.user);
      return true;
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Sign-in failed.');
      return false;
    } finally { this.loading.set(false); }
  }

  async resendConfirmation(email = this.confirmationEmail(), returnTo = '/contact'): Promise<boolean> {
    const client = this.backend.client;
    if (!client) { this.error.set(this.backend.configurationError()); return false; }
    this.loading.set(true); this.clearFeedback();
    try {
      const { error } = await client.auth.resend({
        type: 'signup', email: email.trim(),
        options: { emailRedirectTo: this.redirectUrl('/auth/callback', returnTo) },
      });
      if (error) throw error;
      this.confirmationEmail.set(email.trim());
      this.confirmationPending.set(true);
      this.feedback.set('confirmation-resent');
      return true;
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Could not resend confirmation email.');
      return false;
    } finally { this.loading.set(false); }
  }

  async requestPasswordReset(email: string, returnTo: string): Promise<boolean> {
    const client = this.backend.client;
    if (!client) { this.error.set(this.backend.configurationError()); return false; }
    this.loading.set(true); this.clearFeedback();
    try {
      const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: this.redirectUrl('/auth/update-password', returnTo),
      });
      if (error) throw error;
      this.feedback.set('recovery-sent');
      return true;
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Could not send a password reset email.');
      return false;
    } finally { this.loading.set(false); }
  }

  async updatePassword(password: string): Promise<boolean> {
    const client = this.backend.client;
    if (!client) { this.error.set(this.backend.configurationError()); return false; }
    this.loading.set(true); this.clearFeedback();
    try {
      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) throw new Error('recovery-session-missing');
      const { data, error } = await client.auth.updateUser({ password });
      if (error) throw error;
      this.user.set(data.user);
      this.feedback.set('password-updated');
      return true;
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Could not update your password.');
      return false;
    } finally { this.loading.set(false); }
  }

  async refreshUser(): Promise<User | null> {
    const client = this.backend.client;
    if (!client) return null;
    try {
      const { data, error } = await client.auth.getUser();
      if (error) {
        if (error.status === 401 || error.code === 'session_not_found' || error.name === 'AuthSessionMissingError') {
          this.user.set(null);
          this.error.set('');
          return null;
        }
        throw error;
      }
      this.user.set(data.user);
      this.error.set('');
      return data.user;
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Could not verify your session.');
      throw error;
    }
  }

  async signOut(): Promise<void> {
    const client = this.backend.client;
    if (!client) return;
    this.loading.set(true); this.clearFeedback();
    try {
      const { error } = await client.auth.signOut();
      if (error) throw error;
      this.user.set(null);
      this.confirmationPending.set(false);
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Sign-out failed.');
    } finally { this.loading.set(false); }
  }

  private redirectUrl(path: string, returnTo: string): string {
    const target = new URL(path, window.location.origin);
    target.searchParams.set('returnTo', safeClientReturnUrl(returnTo, '/contact'));
    return target.toString();
  }
}
