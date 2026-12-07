import '@angular/compiler';
import { DestroyRef, Injector, runInInjectionContext, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminContentService, formatAdminError } from '../../../core/services/admin-content';
import { normalizeWhatsAppPhone } from '../../../core/models/social-link';
import { LocaleService } from '../../../core/services/locale';
import { COLLECTIONS } from '../admin-content';
import { ContentManager, normalizeOptionalProjectUrl, normalizeSocialUrl, normalizeWhatsAppSetting, optionalProjectUrlValidator, projectSlugValidator, projectTechnologiesValidator, projectTitleLengthValidator, socialUrlValidator, whatsappPhoneValidator, WhatsAppSettingValidationError } from './content-manager';

describe('optional project URL normalization', () => {
  it('allows empty optional URLs', () => {
    expect(normalizeOptionalProjectUrl('')).toBe('');
    expect(normalizeOptionalProjectUrl('   ')).toBe('');
    expect(optionalProjectUrlValidator({ value: '' } as never)).toBeNull();
  });

  it.each([
    ['github.com/user/project', 'https://github.com/user/project'],
    ['www.example.com', 'https://www.example.com'],
  ])('adds HTTPS to a valid URL without a protocol: %s', (input, expected) => {
    expect(normalizeOptionalProjectUrl(input)).toBe(expected);
  });

  it.each(['https://github.com/user/project', 'http://example.com'])('preserves an existing protocol: %s', input => {
    expect(normalizeOptionalProjectUrl(input)).toBe(input);
  });

  it('trims surrounding whitespace and adds the protocol exactly once', () => {
    expect(normalizeOptionalProjectUrl('  github.com/user/project  ')).toBe('https://github.com/user/project');
    expect(normalizeOptionalProjectUrl('https://github.com/user/project')).toBe('https://github.com/user/project');
  });

  it.each(['not a url', 'ftp://example.com', 'https://https://example.com', 'https://'])('rejects malformed or unsupported URLs: %s', input => {
    expect(() => normalizeOptionalProjectUrl(input)).toThrow();
    expect(optionalProjectUrlValidator({ value: input } as never)).toEqual({ url: true });
  });
});

describe('social link and WhatsApp setting validation', () => {
  it('configures all supported social platforms with bilingual labels and publication states', () => {
    const platform = COLLECTIONS.socialLinks.fields.find(field => field.key === 'platform');
    const label = COLLECTIONS.socialLinks.fields.find(field => field.key === 'label');
    expect(platform?.type).toBe('select');
    expect(platform?.options).toEqual(['linkedin', 'github', 'facebook', 'instagram', 'whatsapp', 'x', 'youtube', 'website']);
    expect(label?.localized).toBe(true);
    expect(COLLECTIONS.socialLinks.fields.some(field => field.key === 'order')).toBe(true);
    expect(COLLECTIONS.socialLinks.statusOptions).toEqual(['active', 'inactive']);
  });

  it('normalizes only valid external social URLs', () => {
    expect(normalizeSocialUrl(' https://example.com/profile ')).toBe('https://example.com/profile');
    expect(socialUrlValidator({ value: 'https://example.com' } as never)).toBeNull();
    expect(socialUrlValidator({ value: 'javascript:alert(1)' } as never)).toEqual({ url: true });
    expect(() => normalizeSocialUrl('https://user:pass@example.com')).toThrow();
  });

  it('accepts formatted WhatsApp phones and extracts numbers from legacy links', () => {
    expect(normalizeWhatsAppPhone('+216 12 345 678')).toBe('21612345678');
    expect(normalizeWhatsAppPhone('https://wa.me/21612345678')).toBe('21612345678');
    expect(normalizeWhatsAppPhone('https://api.whatsapp.com/send?phone=%2B21612345678&text=Hello')).toBe('21612345678');
    expect(normalizeWhatsAppPhone('216 123')).toBeNull();
    expect(whatsappPhoneValidator({ value: '+216 12 345 678' } as never)).toBeNull();
    expect(whatsappPhoneValidator({ value: '216 123' } as never)).toEqual({ whatsappPhone: true });
  });

  it('requires WhatsApp setting values to match their key and always publishes display settings', () => {
    const phone = { settingKey: 'whatsapp_phone', value: '"+33 6 12 34 56 78"', isPublic: 'No' };
    normalizeWhatsAppSetting(phone, 'en');
    expect(phone.isPublic).toBe('Yes');

    expect(() => normalizeWhatsAppSetting({
      settingKey: 'whatsapp_enabled', value: '"true"', isPublic: 'No',
    }, 'fr')).toThrow(WhatsAppSettingValidationError);
    expect(() => normalizeWhatsAppSetting({
      settingKey: 'whatsapp_message_en', value: '""', isPublic: 'No',
    }, 'en')).toThrow(WhatsAppSettingValidationError);
  });
});

describe('project editor URL validation and save flow', () => {
  let injector: ReturnType<typeof Injector.create> | undefined;

  afterEach(() => { injector?.destroy(); injector = undefined; });

  function createManager() {
    const data = {
      loading: signal(false), error: signal(''), notice: signal(''),
      list: vi.fn().mockReturnValue([]), load: vi.fn().mockResolvedValue(undefined),
      clearFeedback: vi.fn(), save: vi.fn().mockResolvedValue({ id: 'project-local' }),
      uploadAsset: vi.fn().mockResolvedValue({ id: 'asset-local', storagePath: 'local/image.png' }),
      cleanupUploadedAsset: vi.fn().mockResolvedValue(undefined),
      setAssetPublication: vi.fn().mockResolvedValue(undefined),
    };
    const route = { paramMap: of({ get: (key: string) => key === 'collection' ? 'projects' : null }) };
    const router = { navigateByUrl: vi.fn().mockResolvedValue(true) };
    const destroyRef = { onDestroy: vi.fn(() => () => undefined) };
    const locale = signal<'en' | 'fr'>('en');
    injector = Injector.create({ providers: [
      { provide: AdminContentService, useValue: data },
      { provide: ActivatedRoute, useValue: route },
      { provide: Router, useValue: router },
      { provide: LocaleService, useValue: { locale } },
      { provide: DestroyRef, useValue: destroyRef },
    ] });
    const component = runInInjectionContext(injector, () => new ContentManager());
    component.openCreate();
    return { component, data, locale };
  }

  function fillRequiredProjectFields(component: ContentManager): void {
    component.form.controls['title_en'].setValue('Local project');
    component.form.controls['title_fr'].setValue('Projet local');
    component.form.controls['slug'].setValue('local-project');
    component.form.controls['description_en'].setValue('An isolated test project.');
    component.form.controls['description_fr'].setValue('Un projet de test isolé.');
  }

  it('keeps both URL fields optional and reports malformed values as URL errors', () => {
    const { component, locale } = createManager();
    const githubField = COLLECTIONS.projects.fields.find(field => field.key === 'githubUrl')!;
    component.form.controls['githubUrl'].setValue('https://bad host');
    component.form.controls['githubUrl'].markAsTouched();
    expect(component.form.controls['demoUrl'].valid).toBe(true);
    expect(component.hasError('githubUrl')).toBe(true);
    expect(component.validationMessage('githubUrl', githubField)).toContain('valid URL');
    expect(component.validationMessage('githubUrl', githubField)).not.toContain('required');
    locale.set('fr');
    expect(component.validationMessage('githubUrl', githubField)).toContain('URL valide');
  });

  it('uses the required message only when the control has a required error', () => {
    const { component } = createManager();
    const titleField = COLLECTIONS.projects.fields.find(field => field.key === 'title')!;
    component.form.controls['title_en'].markAsTouched();
    expect(component.form.controls['title_en'].hasError('required')).toBe(true);
    expect(component.validationMessage('title_en', titleField)).toBe('This field is required.');
  });

  it.each(['my-project1', 'a', '2026-release'])('accepts database-valid project slug %s', slug => {
    expect(projectSlugValidator({ value: slug } as never)).toBeNull();
  });

  it.each(['My-project', 'my--project', '-project', 'project-', 'project name', ''])('rejects a project slug outside the database pattern: %s', slug => {
    expect(projectSlugValidator({ value: slug } as never)).toEqual({ projectSlug: true });
  });

  it('accepts trimmed project titles up to 180 characters and rejects 181', () => {
    expect(projectTitleLengthValidator({ value: ` ${'x'.repeat(180)} ` } as never)).toBeNull();
    expect(projectTitleLengthValidator({ value: 'x'.repeat(181) } as never)).toEqual({
      projectTitleTooLong: { max: 180, actual: 181 },
    });
  });

  it('counts only trimmed non-empty technology entries, allowing 30 but rejecting 31', () => {
    const thirty = Array.from({ length: 30 }, (_, index) => ` tech-${index} `).join(', ,');
    expect(projectTechnologiesValidator({ value: `, ${thirty}, ,` } as never)).toBeNull();
    expect(projectTechnologiesValidator({ value: Array.from({ length: 31 }, (_, index) => `tech-${index}`).join(',') } as never)).toEqual({
      tooManyTechnologies: { max: 30, actual: 31 },
    });
  });

  it('accepts only the existing project publication statuses', () => {
    const { component } = createManager();
    const status = component.form.controls['status'];
    expect(status.valid).toBe(true);
    status.setValue('published');
    expect(status.valid).toBe(true);
    status.setValue('active');
    expect(status.invalid).toBe(true);
  });

  it('provides localized messages for each project check', () => {
    const { component, locale } = createManager();
    const slugField = COLLECTIONS.projects.fields.find(field => field.key === 'slug')!;
    const titleField = COLLECTIONS.projects.fields.find(field => field.key === 'title')!;
    const technologiesField = COLLECTIONS.projects.fields.find(field => field.key === 'technologies')!;
    component.form.controls['slug'].setValue('Invalid slug');
    component.form.controls['title_en'].setValue('x'.repeat(181));
    component.form.controls['technologies'].setValue(Array.from({ length: 31 }, () => 'tech').join(','));
    expect(component.validationMessage('slug', slugField)).toContain('lowercase');
    expect(component.validationMessage('title_en', titleField)).toContain('180');
    expect(component.validationMessage('technologies', technologiesField)).toContain('30');
    locale.set('fr');
    expect(component.validationMessage('slug', slugField)).toContain('minuscules');
    expect(component.validationMessage('title_en', titleField)).toContain('180');
    expect(component.validationMessage('technologies', technologiesField)).toContain('30');
  });

  it('does not upload or save when the project form is invalid', async () => {
    const { component, data } = createManager();
    fillRequiredProjectFields(component);
    component.form.controls['githubUrl'].setValue('https://bad host');
    component.selectedFiles.set({ image: { name: 'fixture.png', type: 'image/png', size: 20 } as File });

    await component.submit();

    expect(component.form.invalid).toBe(true);
    expect(data.uploadAsset).not.toHaveBeenCalled();
    expect(data.save).not.toHaveBeenCalled();
  });

  it('normalizes optional URLs before upload and passes them with the project to save', async () => {
    const { component, data } = createManager();
    fillRequiredProjectFields(component);
    component.form.controls['githubUrl'].setValue('  github.com/user/project  ');
    component.form.controls['demoUrl'].setValue(' http://example.com ');
    component.form.controls['technologies'].setValue('Angular, Supabase');
    component.selectedFiles.set({ image: { name: 'fixture.png', type: 'image/png', size: 20 } as File });

    await component.submit();

    expect(data.uploadAsset).toHaveBeenCalledOnce();
    expect(data.save).toHaveBeenCalledOnce();
    expect(data.save.mock.calls[0][0]).toBe('projects');
    expect(data.save.mock.calls[0][1]).toMatchObject({
      githubUrl: 'https://github.com/user/project', demoUrl: 'http://example.com',
      title_en: 'Local project', title_fr: 'Projet local', image: 'asset-local',
      technologies: 'Angular, Supabase', status: 'draft',
    });
  });

  it('saves a project when both optional URL fields are empty', async () => {
    const { component, data } = createManager();
    fillRequiredProjectFields(component);

    expect(component.form.controls['githubUrl'].valid).toBe(true);
    expect(component.form.controls['demoUrl'].valid).toBe(true);
    await component.submit();

    expect(data.uploadAsset).not.toHaveBeenCalled();
    expect(data.save).toHaveBeenCalledOnce();
    expect(data.save.mock.calls[0][1]).toMatchObject({ githubUrl: '', demoUrl: '' });
  });

  it('switches between a normalized WhatsApp phone and a GitHub profile URL', async () => {
    const { component, data } = createManager();
    component.collection.set('socialLinks');

    component.openCreate();
    component.form.controls['platform'].setValue('whatsapp');
    component.onFieldChange('platform', 'whatsapp');
    component.form.controls['label_en'].setValue('WhatsApp');
    component.form.controls['label_fr'].setValue('WhatsApp');
    component.form.controls['url'].setValue('+216 12 345 678');
    expect(component.form.controls['url'].valid).toBe(true);
    await component.submit();
    expect(data.save.mock.calls[0][1]).toMatchObject({
      platform: 'whatsapp', url: 'https://wa.me/21612345678', label_en: 'WhatsApp', label_fr: 'WhatsApp',
    });

    component.openCreate();
    component.form.controls['platform'].setValue('github');
    component.onFieldChange('platform', 'github');
    component.form.controls['label_en'].setValue('GitHub');
    component.form.controls['label_fr'].setValue('GitHub');
    component.form.controls['url'].setValue('https://github.com/example');
    expect(component.form.controls['url'].valid).toBe(true);
    await component.submit();
    expect(data.save.mock.calls[1][1]).toMatchObject({
      platform: 'github', url: 'https://github.com/example',
    });
  });

  it('opens and saves an existing WhatsApp URL record as its normalized phone number', async () => {
    const { component, data } = createManager();
    component.collection.set('socialLinks');
    data.list.mockReturnValue([{
      id: 'whatsapp-record',
      values: {
        platform: 'whatsapp',
        label_en: 'WhatsApp',
        label_fr: 'WhatsApp',
        url: 'https://api.whatsapp.com/send?phone=%2B21612345678&text=Hello',
        order: '4',
        status: 'active',
      },
      createdAt: '2026-12-01',
      updatedAt: '2026-12-01',
    }]);

    component.openEdit('whatsapp-record');
    expect(component.form.controls['url'].value).toBe('21612345678');
    expect(component.form.controls['url'].valid).toBe(true);
    await component.submit();

    expect(data.save).toHaveBeenCalledWith('socialLinks', expect.objectContaining({
      platform: 'whatsapp', url: 'https://wa.me/21612345678', order: '4', status: 'active',
    }), 'whatsapp-record');
  });

  it('exposes the existing language API used by the template in both locales', () => {
    const { component, locale } = createManager();
    expect(component.language()).toBe('en');
    expect((component as unknown as { locale?: unknown }).locale).toBeUndefined();
    locale.set('fr');
    expect(component.language()).toBe('fr');
  });

  it('automatically saves WhatsApp settings as public through the existing settings collection', async () => {
    const { component, data } = createManager();
    component.collection.set('settings');
    component.openCreate();
    component.form.controls['settingKey'].setValue('whatsapp_enabled');
    component.form.controls['value'].setValue('true');
    component.form.controls['isPublic'].setValue('No');

    await component.submit();

    expect(data.save).toHaveBeenCalledWith('settings', expect.objectContaining({
      settingKey: 'whatsapp_enabled', value: 'true', isPublic: 'Yes',
    }), undefined);
  });
});

describe('content manager locale template and error formatting', () => {
  it('formats JavaScript Error objects without exposing arbitrary details', () => {
    expect(formatAdminError(new Error('Enter a valid URL.'), 'en', false)).toContain('Enter a valid URL');
    expect(formatAdminError(new Error('secret access_token=private-value'), 'en', false)).toBe('An error prevented saving. Check the fields, then retry.');
  });

  it('formats Supabase errors using safe localized text and development-only codes', () => {
    const error = { message: 'permission denied for table projects', details: 'private backend detail', hint: 'secret hint', code: '42501' };
    expect(formatAdminError(error, 'en', false)).toContain('Access was denied');
    expect(formatAdminError(error, 'fr', false)).toContain('Accès refusé');
    expect(formatAdminError(error, 'en', true)).toContain('42501');
    expect(formatAdminError(error, 'en', true)).not.toContain('private backend detail');
    expect(formatAdminError(error, 'en', true)).not.toContain('secret hint');
  });

  it('extracts only safe PostgreSQL code and constraint diagnostics in development', () => {
    const error = {
      code: '23514',
      message: 'new row for relation "projects" violates check constraint "projects_technology_limit"',
      details: 'Failing row contains private user content and values.',
      hint: 'private backend hint',
    };
    const developmentMessage = formatAdminError(error, 'en', true);
    expect(developmentMessage).toContain('code: 23514');
    expect(developmentMessage).toContain('constraint: projects_technology_limit');
    expect(developmentMessage).not.toContain('private user content');
    expect(developmentMessage).not.toContain('private backend hint');
    expect(formatAdminError(error, 'en', false)).not.toContain('23514');
    expect(formatAdminError({ code: '23514', constraint: 'Bad constraint name!' }, 'en', true)).not.toContain('Bad constraint name');
  });

  it('formats safe string errors and unknown values', () => {
    expect(formatAdminError('Enter a valid HTTP or HTTPS URL.', 'en', false)).toContain('HTTP or HTTPS');
    expect(formatAdminError('unrecognized failure', 'fr', false)).toContain('Une erreur');
    expect(formatAdminError({ details: 'sensitive details', hint: 'secret' }, 'en', false)).toBe('An error prevented saving. Check the fields, then retry.');
  });
});
