import '@angular/compiler';
import { FormBuilder } from '@angular/forms';
import { describe, expect, it, vi } from 'vitest';
import { contactLoginRedirect, createContactForm, sendContactMessage, submitOnce } from './contact';

describe('public contact form', () => {
  it('requires the message fields while taking email from the authenticated session', () => {
    const form = createContactForm(new FormBuilder());
    expect(form.invalid).toBe(true);
    expect(form.controls.subject.hasError('required')).toBe(true);
    expect(form.controls.name.hasError('required')).toBe(true);
    expect(form.controls.email.valid).toBe(true);
    expect(form.controls.message.hasError('required')).toBe(true);
  });

  it('does not treat the editable contact form email as authentication', () => {
    const form = createContactForm(new FormBuilder());
    form.controls.name.setValue('Nadhir');
    form.controls.email.setValue('not-an-email');
    form.controls.subject.setValue('Project request');
    form.controls.message.setValue('I would like to discuss a project.');
    expect(form.controls.email.valid).toBe(true);
    expect(form.invalid).toBe(false);
  });

  it('requires a non-blank subject and enforces its maximum length', () => {
    const form = createContactForm(new FormBuilder());
    form.controls.subject.setValue('   ');
    expect(form.controls.subject.invalid).toBe(true);
    expect(form.controls.subject.hasError('pattern')).toBe(true);
    form.controls.subject.setValue('s'.repeat(201));
    expect(form.controls.subject.hasError('maxlength')).toBe(true);
  });

  it('submits the subject and resets only after success', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const reset = vi.fn();
    await sendContactMessage({ name: 'Nadhir', email: 'n@example.com', subject: 'App project', content: 'Project details here.' }, send, reset);
    expect(send).toHaveBeenCalledExactlyOnceWith({ name: 'Nadhir', email: 'n@example.com', subject: 'App project', content: 'Project details here.' });
    expect(reset).toHaveBeenCalledOnce();
  });

  it('preserves entered values when submission fails', async () => {
    const form = createContactForm(new FormBuilder());
    form.setValue({ name: 'Nadhir', email: 'n@example.com', subject: 'App project', message: 'Project details here.' });
    const reset = vi.fn();
    await expect(sendContactMessage(
      { name: form.controls.name.value, email: form.controls.email.value, subject: form.controls.subject.value, content: form.controls.message.value },
      async () => { throw new Error('network failed'); },
      reset,
    )).rejects.toThrow('network failed');
    expect(reset).not.toHaveBeenCalled();
    expect(form.getRawValue()).toEqual({ name: 'Nadhir', email: 'n@example.com', subject: 'App project', message: 'Project details here.' });
  });

  it('prevents duplicate submissions while the first request is pending', async () => {
    const lock = { active: false };
    let resolveFirst!: () => void;
    const send = vi.fn(() => new Promise<void>(resolve => { resolveFirst = resolve; }));
    const first = submitOnce(lock, send);
    const second = await submitOnce(lock, send);
    expect(second).toBeUndefined();
    expect(send).toHaveBeenCalledOnce();
    resolveFirst();
    await first;
    expect(lock.active).toBe(false);
  });

  it('uses the login route with Contact as the post-auth destination', () => {
    expect(contactLoginRedirect()).toEqual({
      commands: ['/auth/login'],
      extras: { queryParams: { reason: 'contact', returnUrl: '/contact' } },
    });
  });
});
