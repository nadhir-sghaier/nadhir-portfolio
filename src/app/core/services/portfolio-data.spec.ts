import { Injector, runInInjectionContext } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { localizedPair, mapPublicPortfolioRows, PortfolioDataService, projectBySlug, publicLoadError, publicMediaReferences, RetryableLoadState, runRetryableLoad, settingText, whatsappContactUrl, type PortfolioRows } from './portfolio-data';
import { SupabaseClientService } from './supabase-client';

const emptyRows = (): PortfolioRows => ({ profile: [], skillCategories: [], skills: [], projects: [], experiences: [], education: [], certifications: [], contacts: [], socialLinks: [], settings: [] });

describe('public portfolio loading', () => {
  it('marks an initial successful load ready and avoids another request', async () => {
    const state: RetryableLoadState = { ready: false, failed: false, request: null };
    const loader = vi.fn().mockResolvedValue(undefined);
    await runRetryableLoad(state, loader);
    await runRetryableLoad(state, loader);
    expect(state.ready).toBe(true);
    expect(loader).toHaveBeenCalledOnce();
  });

  it('coalesces concurrent requests instead of issuing duplicates', async () => {
    const state: RetryableLoadState = { ready: false, failed: false, request: null };
    let resolveLoad!: () => void;
    const loader = vi.fn(() => new Promise<void>(resolve => { resolveLoad = resolve; }));
    const first = runRetryableLoad(state, loader);
    const second = runRetryableLoad(state, loader);
    expect(loader).toHaveBeenCalledOnce();
    resolveLoad();
    await Promise.all([first, second]);
  });

  it('allows retry after a temporary network failure', async () => {
    const state: RetryableLoadState = { ready: false, failed: false, request: null };
    const loader = vi.fn().mockRejectedValueOnce(new TypeError('network failed')).mockResolvedValueOnce(undefined);
    await expect(runRetryableLoad(state, loader)).rejects.toThrow('network failed');
    expect(state.ready).toBe(false);
    await runRetryableLoad(state, loader, true);
    expect(state.ready).toBe(true);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('preserves previously loaded data when a refresh fails', async () => {
    const state: RetryableLoadState = { ready: true, failed: false, request: null };
    let data = ['previously loaded'];
    const fetchSnapshot = vi.fn().mockRejectedValueOnce(new Error('temporary query failure')).mockResolvedValueOnce(['refreshed']);
    const refresh = () => runRetryableLoad(state, async () => {
      const snapshot = await fetchSnapshot();
      data = snapshot;
    }, true);
    await expect(refresh()).rejects.toThrow('temporary query failure');
    expect(data).toEqual(['previously loaded']);
    expect(state.ready).toBe(false);
    await refresh();
    expect(data).toEqual(['refreshed']);
  });

  it('returns safe public messages for authentication and permission errors', () => {
    expect(publicLoadError({ status: 401, code: 'PGRST301', message: 'token expired' })).not.toContain('PGRST301');
    expect(publicLoadError({ status: 403, code: '42501', message: 'RLS policy denied table' })).not.toContain('RLS');
  });
});

describe('contact attachment cleanup', () => {
  it('reports an uploaded attachment that could not be removed after message insertion fails', async () => {
    const remove = vi.fn().mockResolvedValue({ error: { message: 'cleanup failed' } });
    const client = {
      auth: { getUser: vi.fn().mockResolvedValue({
        data: { user: { id: 'client-id', email: 'client@example.test', email_confirmed_at: '2026-01-01' } },
        error: null,
      }) },
      storage: { from: vi.fn().mockReturnValue({
        upload: vi.fn().mockResolvedValue({ error: null }),
        remove,
      }) },
      from: vi.fn().mockReturnValue({
        insert: vi.fn().mockResolvedValue({ error: { message: 'insert failed' } }),
      }),
    };
    const injector = Injector.create({
      providers: [{ provide: SupabaseClientService, useValue: { client } }],
    });

    try {
      const service = runInInjectionContext(injector, () => new PortfolioDataService());
      const attachment = new File(['attachment'], 'portfolio.pdf', { type: 'application/pdf' });
      await expect(service.submitMessage({
        name: 'Client',
        subject: 'Portfolio question',
        content: 'Please see the attached document.',
        attachment,
      })).rejects.toThrow('Message insert failed (insert failed); attachment cleanup also failed: cleanup failed');
      expect(remove).toHaveBeenCalledOnce();
    } finally {
      injector.destroy();
    }
  });
});

describe('public portfolio mapping', () => {
  it('creates a locale-specific WhatsApp URL only for a valid enabled configuration', () => {
    const settings = {
      whatsapp_enabled: true,
      whatsapp_phone: '+33 (6) 12-34-56-78',
      whatsapp_message_en: 'Hello, I would like to talk.',
      whatsapp_message_fr: 'Bonjour, parlons du projet.',
    };

    expect(whatsappContactUrl(settings, 'en')).toBe('https://wa.me/33612345678?text=Hello%2C%20I%20would%20like%20to%20talk.');
    expect(whatsappContactUrl(settings, 'fr')).toBe('https://wa.me/33612345678?text=Bonjour%2C%20parlons%20du%20projet.');
    expect(whatsappContactUrl({ ...settings, whatsapp_enabled: false }, 'en')).toBe('');
    expect(whatsappContactUrl({ ...settings, whatsapp_phone: '123' }, 'en')).toBe('');
    expect(whatsappContactUrl({ ...settings, whatsapp_message_fr: '' }, 'fr')).toBe('');
    expect(whatsappContactUrl({ ...settings, whatsapp_phone: { en: '123456789' } }, 'en')).toBe('');
    expect(whatsappContactUrl({}, 'en')).toBe('');
  });

  it('maps published profile fields and falls back to the available translation', () => {
    const rows = emptyRows();
    rows.profile = [{ id: 'profile', name: 'Ada', headline_en: 'Engineer', headline_fr: '', bio_en: '', bio_fr: 'Biographie', location_en: 'Lagos', location_fr: 'Lagos', status: 'published' }];
    const profile = mapPublicPortfolioRows(rows).profile!;
    expect(profile.name).toBe('Ada');
    expect(localizedPair(profile.headline.en, profile.headline.fr)).toEqual({ en: 'Engineer', fr: 'Engineer' });
    expect(profile.bio).toEqual({ en: 'Biographie', fr: 'Biographie' });
  });

  it('maps active skill categories and skills in display order and ignores inactive records', () => {
    const rows = emptyRows();
    rows.skillCategories = [{ id: 'cat', slug: 'frontend', name_en: 'Frontend', name_fr: 'Interface', status: 'active', display_order: 2 }, { id: 'off', slug: 'tools', status: 'inactive' }];
    rows.skills = [{ id: 's1', name: 'Angular', category: 'frontend', description_en: 'Apps', description_fr: '', level: 80, status: 'active', display_order: 3 }, { id: 's2', name: 'Hidden', category: 'tools', status: 'active' }, { id: 's3', name: 'Inactive', category: 'frontend', status: 'inactive' }];
    const snapshot = mapPublicPortfolioRows(rows);
    expect(snapshot.skillCategories.map(item => item.slug)).toEqual(['frontend']);
    expect(snapshot.skills.map(item => item.name)).toEqual(['Angular']);
    expect(snapshot.skills[0].description).toEqual({ en: 'Apps', fr: 'Apps' });
  });

  it('returns only published projects and resolves detail by published slug', () => {
    const rows = emptyRows();
    rows.projects = [{ id: 'p1', slug: 'live', title_en: 'Live', title_fr: 'Actif', description_en: '', description_fr: 'Texte', category_en: 'Web', category_fr: '', technologies: ['Angular'], status: 'published', display_order: 1 }, { id: 'p2', slug: 'draft', status: 'draft' }];
    const projects = mapPublicPortfolioRows(rows).projects;
    expect(projects.map(project => project.slug)).toEqual(['live']);
    expect(projectBySlug(projects, 'live')?.title).toEqual({ en: 'Live', fr: 'Actif' });
    expect(projectBySlug(projects, 'draft')).toBeUndefined();
    expect(projectBySlug(projects, 'missing-slug')).toBeUndefined();
    expect(projectBySlug(projects, null)).toBeUndefined();
  });

  it('maps active experience, education and certifications and tolerates missing media', () => {
    const rows = emptyRows();
    rows.experiences = [{ id: 'x', company: 'Org', position_en: 'Role', position_fr: '', description_en: '', description_fr: '', start_date: '2024-01-01', status: 'active', logo_media_id: 'missing' }];
    rows.education = [{ id: 'e', institution: 'School', degree_en: 'Degree', degree_fr: '', field_en: '', field_fr: '', start_date: '2020-01-01', status: 'active' }];
    rows.certifications = [{ id: 'c', name: 'Certificate', organization: 'Issuer', issue_date: '2023-01-01', description_en: 'Verified', description_fr: '', status: 'active', image_media_id: 'missing' }];
    const snapshot = mapPublicPortfolioRows(rows);
    expect(snapshot.experiences[0].position).toEqual({ en: 'Role', fr: 'Role' });
    expect(snapshot.experiences[0].logo).toBeUndefined();
    expect(snapshot.education[0].degree).toEqual({ en: 'Degree', fr: 'Degree' });
    expect(snapshot.certifications[0].image).toBeUndefined();
    expect(publicMediaReferences(rows)).toEqual(['missing']);
  });

  it('maps contact settings, active social links and public site settings only', () => {
    const rows = emptyRows();
    rows.contacts = [{ status: 'active', public_email: 'hello@example.com', phone: '', location_en: 'Here', location_fr: '', website_url: 'https://example.com', github_url: 'https://github.com/example', linkedin_url: '', other_links: [] }];
    rows.socialLinks = [{ platform: 'Mastodon', label_en: 'Profile', label_fr: '', url: 'https://social.example/@ada', status: 'active' }, { platform: 'Hidden', url: 'https://example.com/private', status: 'inactive' }];
    rows.settings = [{ setting_key: 'site.tagline', value: { en: 'Hello', fr: '' }, is_public: true }, { setting_key: 'private', value: 'secret', is_public: false }];
    const snapshot = mapPublicPortfolioRows(rows);
    expect(snapshot.contact?.email).toBe('hello@example.com');
    expect(snapshot.socialLinks.map(link => link.platform)).toContain('Mastodon');
    expect(snapshot.socialLinks.map(link => link.platform)).not.toContain('Hidden');
    expect(settingText(snapshot.settings, 'site.tagline', 'fr')).toBe('Hello');
    expect(settingText(snapshot.settings, 'settings.not-configured', 'en', 'Safe fallback')).toBe('Safe fallback');
    expect(settingText({ empty: '' }, 'empty', 'fr', 'French fallback')).toBe('French fallback');
    expect(snapshot.settings).not.toHaveProperty('private');
  });

  it('omits unsafe external URLs from public portfolio records', () => {
    const rows = emptyRows();
    rows.contacts = [{ status: 'active', website_url: 'javascript:alert(1)' }];
    rows.projects = [{
      status: 'published', slug: 'project', github_url: 'https://user:password@example.com',
      demo_url: 'https://demo.example.test',
    }];
    rows.certifications = [{ status: 'active', credential_url: 'javascript:alert(1)' }];

    const snapshot = mapPublicPortfolioRows(rows);
    expect(snapshot.contact?.website).toBe('');
    expect(snapshot.projects[0].githubUrl).toBeUndefined();
    expect(snapshot.projects[0].demoUrl).toBe('https://demo.example.test/');
    expect(snapshot.certifications[0].credentialUrl).toBeUndefined();
  });

  it('normalizes active WhatsApp social links without changing other platforms', () => {
    const rows = emptyRows();
    rows.contacts = [{
      status: 'active', github_url: 'https://github.com/example',
      linkedin_url: 'https://example.com/profile',
      other_links: ['https://example.com/profile', 'javascript:alert(1)'],
    }];
    rows.socialLinks = [
      { platform: 'whatsapp', label_en: 'Chat', label_fr: 'Discuter', url: 'https://wa.me/21612345678', status: 'active', display_order: 1 },
      { platform: 'whatsapp', label_en: 'Chat', label_fr: 'Discuter', url: 'https://api.whatsapp.com/send?phone=%2B21612345678&text=Hello', status: 'active', display_order: 2 },
      { platform: 'whatsapp', label_en: 'Chat', label_fr: 'Discuter', url: '+216 12 345 678', status: 'active', display_order: 3 },
      { platform: 'github', label_en: 'GitHub', label_fr: 'GitHub', url: 'https://github.com/example', status: 'active', display_order: 4 },
      { platform: 'linkedin', label_en: 'LinkedIn', label_fr: 'LinkedIn', url: 'https://example.com/profile', status: 'active', display_order: 5 },
      { platform: 'website', label_en: 'Invalid', label_fr: 'Invalide', url: 'https://user:password@example.com', status: 'active', display_order: 6 },
      { platform: 'whatsapp', label_en: 'Hidden', label_fr: 'Masqué', url: 'https://wa.me/21612345678', status: 'inactive', display_order: 5 },
    ];

    const links = mapPublicPortfolioRows(rows).socialLinks;
    expect(links.filter(link => link.platform === 'whatsapp').map(link => link.url)).toEqual([
      'https://wa.me/21612345678',
    ]);
    expect(links.find(link => link.platform === 'github')?.url).toBe('https://github.com/example');
    expect(links.filter(link => link.url === 'https://example.com/profile')).toHaveLength(1);
    expect(links.some(link => link.label.en === 'Invalid')).toBe(false);
    expect(links.some(link => link.label.en === 'Hidden')).toBe(false);
  });

  it('handles empty database responses without inventing records', () => {
    const snapshot = mapPublicPortfolioRows(emptyRows());
    expect(snapshot.profile).toBeNull();
    expect(snapshot.projects).toEqual([]);
    expect(snapshot.skills).toEqual([]);
    expect(snapshot.contact).toBeNull();
    expect(snapshot.settings).toEqual({});
  });
});
