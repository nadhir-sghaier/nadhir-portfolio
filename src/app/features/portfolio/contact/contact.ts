import { Component, effect, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import type { User } from '@supabase/supabase-js';
import { ClientAuth } from '../../../core/services/client-auth';
import { LocaleService } from '../../../core/services/locale';
import { PortfolioDataService } from '../../../core/services/portfolio-data';
import { SocialIcons } from '../../../shared/components/social-icons/social-icons';

export interface ContactSubmissionLock { active: boolean; }
export interface ContactMessageInput { name: string; email: string; subject: string; content: string; }

export function contactLoginRedirect() {
  return { commands: ['/auth/login'], extras: { queryParams: { reason: 'contact', returnUrl: '/contact' } } } as const;
}

export async function submitOnce<T>(lock: ContactSubmissionLock, submit: () => Promise<T>): Promise<T | undefined> {
  if (lock.active) return undefined;
  lock.active = true;
  try { return await submit(); }
  finally { lock.active = false; }
}

export function createContactForm(formBuilder: FormBuilder) {
  return formBuilder.nonNullable.group({
    name: ['', [Validators.required, Validators.pattern(/[\s\S]*\S[\s\S]*/), Validators.maxLength(100)]],
    email: [''],
    subject: ['', [Validators.required, Validators.pattern(/[\s\S]*\S[\s\S]*/), Validators.maxLength(200)]],
    message: ['', [Validators.required, Validators.pattern(/[\s\S]*\S[\s\S]*/), Validators.minLength(10), Validators.maxLength(3000)]],
  });
}

export async function sendContactMessage(
  input: ContactMessageInput,
  send: (message: ContactMessageInput) => Promise<void>,
  reset: () => void,
): Promise<void> {
  await send(input);
  reset();
}

@Component({ selector: 'app-contact', imports: [ReactiveFormsModule, RouterLink, SocialIcons], templateUrl: './contact.html', styleUrl: './contact.css' })
export class Contact {
  readonly i18n = inject(LocaleService);
  readonly data = inject(PortfolioDataService);
  readonly clientAuth = inject(ClientAuth);
  private readonly router = inject(Router);
  readonly sending = signal(false);
  readonly sent = signal(false);
  readonly sendError = signal('');
  readonly selectedFile = signal<File | null>(null);
  readonly uploadProgress = signal<number | null>(null);
  readonly fileError = signal('');
  private readonly metadata = effect(() => {
    const locale = this.i18n.locale();
    const metadata = this.data.pageMetadata('contact', locale, 'Contact', this.data.settingText('contact.intro', locale, locale === 'en' ? 'Send a message using the form below.' : 'Envoyez un message avec le formulaire ci-dessous.'));
    this.i18n.setPageMetadata(metadata.title, metadata.description);
  });
  private readonly formBuilder = inject(FormBuilder);
  readonly submitted = signal(false);
  private readonly submissionLock: ContactSubmissionLock = { active: false };
  readonly contactForm = createContactForm(this.formBuilder);

  constructor() { void this.data.load(); void this.refreshClient(); }

  async refreshClient(): Promise<void> {
    let user: User | null;
    try {
      user = await this.clientAuth.refreshUser();
    } catch {
      this.sendError.set(this.sessionVerificationError());
      return;
    }
    if (!user) return;
    this.contactForm.controls.email.setValue(user.email ?? '');
    this.contactForm.controls.email.disable({ emitEvent: false });
    const profileName = String(user.user_metadata?.['full_name'] ?? user.user_metadata?.['name'] ?? '');
    if (profileName) this.contactForm.controls.name.setValue(profileName);
  }

  onAttachmentChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.fileError.set('');
    if (!file) return;
    const allowed = new Set(['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/png','image/jpeg']);
    const extensions = /\.(pdf|doc|docx|png|jpe?g)$/i;
    if (!allowed.has(file.type) || !extensions.test(file.name)) {
      this.fileError.set(this.i18n.locale() === 'en' ? 'Choose a PDF, DOC, DOCX, PNG, or JPG file.' : 'Choisissez un fichier PDF, DOC, DOCX, PNG ou JPG.'); input.value = ''; this.selectedFile.set(null); return;
    }
    if (file.size > 15 * 1024 * 1024) {
      this.fileError.set(this.i18n.locale() === 'en' ? 'The file must be 15 MB or smaller.' : 'Le fichier doit faire 15 Mo maximum.'); input.value = ''; this.selectedFile.set(null); return;
    }
    this.selectedFile.set(file);
  }

  removeAttachment(input: HTMLInputElement): void { this.selectedFile.set(null); input.value = ''; this.fileError.set(''); }

  async submit(): Promise<void> {
    if (this.submissionLock.active) return;
    this.submitted.set(true); this.sent.set(false); this.sendError.set('');
    let user: User | null;
    try {
      user = await this.clientAuth.refreshUser();
    } catch {
      this.sendError.set(this.sessionVerificationError());
      return;
    }
    if (!user) {
      const redirect = contactLoginRedirect();
      await this.router.navigate(redirect.commands, redirect.extras);
      return;
    }
    if (!user.email_confirmed_at) {
      this.sendError.set(this.i18n.locale() === 'en'
        ? 'Confirm your email address before sending. You can resend the confirmation email below.'
        : 'Confirmez votre adresse e-mail avant l’envoi. Vous pouvez renvoyer l’e-mail de confirmation ci-dessous.');
      this.clientAuth.confirmationEmail.set(user.email ?? '');
      this.clientAuth.confirmationPending.set(true);
      return;
    }
    if (this.contactForm.invalid) { this.contactForm.markAllAsTouched(); return; }
    const input = this.contactForm.getRawValue();
    try {
      const submitted = await submitOnce(this.submissionLock, async () => {
        this.sending.set(true);
        this.contactForm.disable();
        try {
          await sendContactMessage(
            { name: input.name, email: user.email ?? '', subject: input.subject, content: input.message },
            message => this.data.submitMessage({ ...message, attachment: this.selectedFile() ?? undefined }, value => this.uploadProgress.set(value)),
            () => { this.contactForm.reset({ name: '', email: user.email ?? '', subject: '', message: '' }); this.selectedFile.set(null); this.uploadProgress.set(null); },
          );
          return true;
        } finally {
          this.contactForm.enable();
          this.sending.set(false);
        }
      });
      if (submitted) this.sent.set(true);
    } catch (error) {
      const detail = error instanceof Error ? error.message.toLowerCase() : '';
      this.sendError.set(detail.includes('network') || detail.includes('fetch')
        ? (this.i18n.locale() === 'en' ? 'Connection problem. Your message is still here; please try again.' : 'Problème de connexion. Votre message est conservé ; veuillez réessayer.')
        : (this.i18n.locale() === 'en' ? 'Message could not be sent. Your entries are preserved; please try again.' : 'Le message n’a pas pu être envoyé. Vos informations sont conservées ; veuillez réessayer.'));
    }
  }

  private sessionVerificationError(): string {
    return this.i18n.locale() === 'en'
      ? 'Your session could not be verified. Check your connection and try again.'
      : 'Impossible de vérifier votre session. Vérifiez votre connexion et réessayez.';
  }
}
