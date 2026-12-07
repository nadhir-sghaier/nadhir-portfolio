import { Injector, runInInjectionContext, signal } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientAuth } from '../../core/services/client-auth';
import { LocaleService } from '../../core/services/locale';
import { UpdatePassword } from './update-password';

describe('UpdatePassword', () => {
  let injector: ReturnType<typeof Injector.create> | undefined;
  let component: UpdatePassword;

  beforeEach(() => {
    const clientAuth = {
      loading: signal(false),
      error: signal(''),
      refreshUser: vi.fn().mockResolvedValue(null),
      clearFeedback: vi.fn(),
      updatePassword: vi.fn().mockResolvedValue(true),
    };
    injector = Injector.create({ providers: [
      { provide: FormBuilder, useValue: new FormBuilder() },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
      { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true) } },
      { provide: ClientAuth, useValue: clientAuth },
      { provide: LocaleService, useValue: { locale: signal('en') } },
    ] });
    component = runInInjectionContext(injector, () => new UpdatePassword());
  });

  afterEach(() => {
    injector?.destroy();
    injector = undefined;
  });

  it('keeps new-password and confirmation visibility independent', () => {
    component.togglePasswordVisibility(component.passwordVisibility.password);
    expect(component.passwordVisibility.password()).toBe(true);
    expect(component.passwordVisibility.confirmation()).toBe(false);

    component.togglePasswordVisibility(component.passwordVisibility.confirmation);
    expect(component.passwordVisibility.password()).toBe(true);
    expect(component.passwordVisibility.confirmation()).toBe(true);
  });

  it('updates criteria and enables submit only when the confirmation matches', () => {
    component.form.setValue({ password: 'Pass', confirmPassword: 'Pass' });
    expect(component.passwordCriteriaMetCount()).toBe(2);
    expect(component.submitDisabled()).toBe(true);

    component.form.setValue({ password: 'Password123!', confirmPassword: 'Password123?' });
    expect(component.passwordCriteriaMetCount()).toBe(5);
    expect(component.passwordsMatch()).toBe(false);
    expect(component.submitDisabled()).toBe(true);

    component.form.controls.confirmPassword.setValue('Password123!');
    expect(component.passwordsMatch()).toBe(true);
    expect(component.submitDisabled()).toBe(false);
  });

  it('associates a touched empty confirmation with its validation message', () => {
    component.form.controls.confirmPassword.markAsTouched();

    expect(component.confirmationInvalid()).toBe(true);
    expect(component.confirmationDescribedBy()).toBe('confirm-password-error');
  });
});
