import { Injector, runInInjectionContext, signal } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminContentService } from './admin-content';
import { LocaleService } from './locale';
import { SupabaseClientService } from './supabase-client';

type QueryResult = { data?: any; error?: any };

function query(result: QueryResult) {
  const calls: Record<string, any[][]> = {};
  const builder: any = {};
  for (const method of ['select', 'order', 'upsert', 'insert', 'update', 'delete', 'eq', 'limit', 'in']) {
    calls[method] = [];
    builder[method] = vi.fn((...args: any[]) => { calls[method].push(args); return builder; });
  }
  builder.single = vi.fn(async () => result);
  builder.maybeSingle = vi.fn(async () => result);
  builder.then = (resolve: (value: QueryResult) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject);
  return { builder, calls };
}

function setup(responses: Record<string, QueryResult[]> = {}) {
  const used: Record<string, ReturnType<typeof query>[]> = {};
  const storageBucket = {
    upload: vi.fn().mockResolvedValue({ error: null }),
    remove: vi.fn().mockResolvedValue({ error: null }),
  };
  const client: any = {
    from: vi.fn((table: string) => {
      const result = responses[table]?.shift() ?? { data: null, error: null };
      const next = query(result);
      (used[table] ??= []).push(next);
      return next.builder;
    }),
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'local-test-user' } }, error: null }) },
    storage: {
      from: vi.fn(() => storageBucket),
    },
  };
  const backend = { client, configured: signal(true), configurationError: vi.fn(() => 'Not configured') };
  const locale = { locale: signal<'en' | 'fr'>('en') };
  const injector = Injector.create({ providers: [
    { provide: SupabaseClientService, useValue: backend },
    { provide: LocaleService, useValue: locale },
  ] });
  const service = runInInjectionContext(injector, () => new AdminContentService());
  return { service, client, used, injector, storageBucket };
}

const savedAt = '2026-12-01T00:00:00.000Z';

describe('AdminContentService mocked Supabase operations', () => {
  let cleanup: (() => void) | undefined;
  afterEach(() => { cleanup?.(); cleanup = undefined; });

  it('upserts the singleton profile using localized database columns and maps the response back', async () => {
    const { service, used, injector } = setup({ profile: [{ data: {
      id: 'profile-1', singleton: true, name: 'Ada', headline_en: 'Engineer', headline_fr: 'Ingénieure',
      location_en: '', location_fr: '', status: 'published', created_at: savedAt, updated_at: savedAt,
    }, error: null }] });
    cleanup = () => injector.destroy();

    const record = await service.save('profile', {
      name: 'Ada', headline_en: 'Engineer', headline_fr: 'Ingénieure', location_en: '', location_fr: '', status: 'published',
    });

    expect(used['profile'][0].calls['upsert'][0][0]).toMatchObject({
      name: 'Ada', headline_en: 'Engineer', headline_fr: 'Ingénieure', location_en: '', location_fr: '', status: 'published', singleton: true,
    });
    expect(used['profile'][0].calls['upsert'][0][0]).not.toHaveProperty('headline__en');
    expect(used['profile'][0].calls['upsert'][0][1]).toEqual({ onConflict: 'singleton' });
    expect(record.values['headline_en']).toBe('Engineer');
    expect(record.values['headline_fr']).toBe('Ingénieure');
  });

  it('constructs project insert and update queries with serialized fields', async () => {
    const response = { id: 'project-1', slug: 'test-project', title_en: 'Test', title_fr: 'Essai', technologies: ['Angular', 'Supabase'], featured: true, display_order: 4, status: 'draft', created_at: savedAt, updated_at: savedAt };
    const first = setup({ projects: [{ data: response, error: null }] });
    cleanup = () => first.injector.destroy();
    await first.service.save('projects', { slug: 'test-project', title_en: 'Test', title_fr: 'Essai', technologies: 'Angular, Supabase', featured: 'Yes', order: '4', status: 'draft' });
    expect(first.used['projects'][0].calls['insert'][0][0]).toMatchObject({
      title_en: 'Test', title_fr: 'Essai', technologies: ['Angular', 'Supabase'], featured: true, display_order: 4,
    });
    first.injector.destroy();

    const second = setup({ projects: [{ data: { ...response, title_en: 'Updated' }, error: null }] });
    cleanup = () => second.injector.destroy();
    await second.service.save('projects', { title_en: 'Updated', title_fr: 'Essai', status: 'published' }, 'project-1');
    expect(second.used['projects'][0].calls['update'][0][0]).toEqual({ title_en: 'Updated', title_fr: 'Essai', status: 'published' });
    expect(second.used['projects'][0].calls['eq'][0]).toEqual(['id', 'project-1']);
  });

  it('looks up the category foreign key before inserting a skill', async () => {
    const { service, used, injector } = setup({
      skill_categories: [{ data: { id: 'category-id' }, error: null }],
      skills: [{ data: { id: 'skill-1', name: 'Angular', category: 'frontend', category_id: 'category-id', status: 'active', created_at: savedAt, updated_at: savedAt }, error: null }],
    });
    cleanup = () => injector.destroy();
    await service.save('skills', { name: 'Angular', category: 'frontend', status: 'active' });
    expect(used['skill_categories'][0].calls['eq'][0]).toEqual(['slug', 'frontend']);
    expect(used['skills'][0].calls['insert'][0][0]).toMatchObject({ category: 'frontend', category_id: 'category-id' });
  });

  it('maps contact form fields to the contact_settings column names', async () => {
    const { service, used, injector } = setup({ contact_settings: [{ data: {
      id: 'contact-1', singleton: true, public_email: 'hello@example.test', website_url: 'https://example.test',
      github_url: 'https://github.com/example', location_en: 'Lagos', location_fr: 'Lagos', status: 'active', created_at: savedAt, updated_at: savedAt,
    }, error: null }] });
    cleanup = () => injector.destroy();
    await service.save('contact', { email: 'hello@example.test', website: 'https://example.test', github: 'https://github.com/example', location_en: 'Lagos', location_fr: 'Lagos', status: 'active' });
    expect(used['contact_settings'][0].calls['upsert'][0][0]).toMatchObject({
      public_email: 'hello@example.test', website_url: 'https://example.test', github_url: 'https://github.com/example', singleton: true,
    });
  });

  it('serializes public site setting JSON into the database value column', async () => {
    const { service, used, injector } = setup({ site_settings: [{ data: {
      id: 'setting-1', setting_key: 'site.tagline', value: { en: 'Portfolio', fr: 'Portfolio' }, is_public: true, created_at: savedAt, updated_at: savedAt,
    }, error: null }] });
    cleanup = () => injector.destroy();
    await service.save('settings', { settingKey: 'site.tagline', value: '{"en":"Portfolio","fr":"Portfolio"}', isPublic: 'Yes' });
    expect(used['site_settings'][0].calls['insert'][0][0]).toEqual({
      setting_key: 'site.tagline', value: { en: 'Portfolio', fr: 'Portfolio' }, is_public: true,
    });
  });

  it('saves and reloads a public WhatsApp setting through the existing settings record format', async () => {
    const { service, used, injector } = setup({ site_settings: [{ data: {
      id: 'setting-phone', setting_key: 'whatsapp_phone', value: '+33 6 12 34 56 78', is_public: true, created_at: savedAt, updated_at: savedAt,
    }, error: null }] });
    cleanup = () => injector.destroy();

    const record = await service.save('settings', {
      settingKey: 'whatsapp_phone', value: '"+33 6 12 34 56 78"', isPublic: 'Yes',
    });

    expect(used['site_settings'][0].calls['insert'][0][0]).toEqual({
      setting_key: 'whatsapp_phone', value: '+33 6 12 34 56 78', is_public: true,
    });
    expect(record.values).toMatchObject({
      settingKey: 'whatsapp_phone', value: '"+33 6 12 34 56 78"', isPublic: 'Yes',
    });
  });

  it('constructs a non-media delete query and removes the local record after success', async () => {
    const { service, used, injector } = setup({ projects: [{ data: null, error: null }] });
    cleanup = () => injector.destroy();
    await service.remove('projects', 'local-project');
    expect(used['projects'][0].calls['delete']).toHaveLength(1);
    expect(used['projects'][0].calls['eq'][0]).toEqual(['id', 'local-project']);
    expect(service.list('projects')).toEqual([]);
  });

  it('loads ordered records, records a collection error, and retries only on request', async () => {
    const { service, used, injector } = setup({ projects: [
      { data: null, error: new TypeError('network fetch failed') },
      { data: [{ id: 'p1', slug: 'local-fixture', title_en: 'Local', title_fr: 'Local', status: 'published', display_order: 2, created_at: savedAt, updated_at: savedAt }], error: null },
    ] });
    cleanup = () => injector.destroy();

    await expect(service.load('projects')).rejects.toThrow('network fetch failed');
    expect(service.collectionErrors()['projects']).toContain('connection problem');
    await service.retryCollection('projects');
    expect(used['projects']).toHaveLength(2);
    expect(used['projects'][0].calls['order'][0]).toEqual(['display_order', { ascending: true }]);
    expect(service.list('projects')[0].values['title_en']).toBe('Local');
    expect(service.collectionErrors()['projects']).toBeUndefined();
  });

  it('sends a status-only message update and maps the returned message', async () => {
    const { service, used, injector } = setup({ contact_messages: [{ data: {
      id: 'message-1', name: 'Sender', email: 'sender@example.test', subject: 'Question', content: 'A local test message.',
      status: 'read', created_at: savedAt, updated_at: savedAt,
    }, error: null }] });
    cleanup = () => injector.destroy();
    service.records.update(records => ({ ...records, messages: [{ id: 'message-1', values: { name: 'Sender', email: 'sender@example.test', subject: 'Question', content: 'A local test message.', status: 'unread' }, createdAt: savedAt, updatedAt: savedAt }] }));
    await service.updateMessageStatus('message-1', 'read');
    expect(used['contact_messages'][0].calls['update'][0][0]).toEqual({ status: 'read' });
    expect(service.list('messages')[0].values).toMatchObject({ name: 'Sender', subject: 'Question', content: 'A local test message.', status: 'read' });
  });

  it('uploads a local file before inserting its media metadata', async () => {
    const file = { name: 'fixture.pdf', type: 'application/pdf', size: 128 } as File;
    const { service, client, used, injector } = setup({ media_assets: [{ data: { id: 'asset-1', storage_path: 'local-test-user/cv/path-fixture.pdf' }, error: null }] });
    cleanup = () => injector.destroy();
    const result = await service.uploadAsset(file, 'cv', 'Local fixture', '', '', 'draft');
    expect(client.auth.getUser).toHaveBeenCalledOnce();
    expect(client.storage.from).toHaveBeenCalledWith('portfolio-assets');
    expect(used['media_assets'][0].calls['insert'][0][0]).toMatchObject({
      title: 'Local fixture', asset_type: 'cv', mime_type: 'application/pdf', byte_size: 128,
      status: 'draft', is_public: false,
    });
    expect(result.id).toBe('asset-1');
  });

  it('cleans up the newly uploaded object when media metadata insertion fails', async () => {
    const file = { name: 'fixture.pdf', type: 'application/pdf', size: 128 } as File;
    const metadataError = { code: '42501', message: 'local mocked insert denied' };
    const { service, client, used, injector, storageBucket } = setup({ media_assets: [
      { data: null, error: metadataError },
      { data: null, error: null },
    ] });
    cleanup = () => injector.destroy();
    await expect(service.uploadAsset(file, 'cv', 'Local fixture')).rejects.toMatchObject({ operationError: metadataError, cleanupErrors: [] });
    expect(used['media_assets'][0].calls['insert']).toHaveLength(1);
    expect(used['media_assets'][1].calls['eq'][0][0]).toBe('storage_path');
    expect(client.storage.from).toHaveBeenCalledTimes(2);
    expect(storageBucket.remove).toHaveBeenCalledOnce();
  });

  it('retains the object when the database refuses media metadata deletion', async () => {
    const { service, client, injector } = setup({ media_assets: [
      { data: { storage_path: 'local/test.png' }, error: null },
      { data: null, error: { code: '42501', message: 'local mocked delete denied' } },
    ] });
    cleanup = () => injector.destroy();
    await expect(service.remove('media', 'asset-1')).rejects.toMatchObject({ code: '42501' });
    expect(client.storage.from).not.toHaveBeenCalled();
  });

  it('refuses to delete a referenced asset before deleting metadata or Storage', async () => {
    const { service, client, used, injector } = setup({
      media_assets: [{ data: { storage_path: 'local/referenced.png' }, error: null }],
      profile: [{ data: { id: 'profile-1' }, error: null }],
    });
    cleanup = () => injector.destroy();
    await expect(service.remove('media', 'asset-1')).rejects.toThrow('still referenced');
    expect(used['media_assets']).toHaveLength(1);
    expect(client.storage.from).not.toHaveBeenCalled();
  });

  it('reports Storage deletion failure after database metadata has been removed', async () => {
    const { service, client, used, injector } = setup({ media_assets: [
      { data: { storage_path: 'local/orphan-candidate.png' }, error: null },
      { data: { id: 'asset-1' }, error: null },
    ] });
    const bucket = { upload: vi.fn().mockResolvedValue({ error: null }), remove: vi.fn().mockResolvedValue({ error: { message: 'local mocked storage failure' } }) };
    client.storage.from.mockReturnValue(bucket);
    cleanup = () => injector.destroy();
    await expect(service.remove('media', 'asset-1')).rejects.toMatchObject({ message: 'local mocked storage failure' });
    expect(used['media_assets'][1].calls['delete']).toHaveLength(1);
    expect(bucket.remove).toHaveBeenCalledWith(['local/orphan-candidate.png']);
    expect(service.error()).toContain('Storage cleanup failed');
  });
});
