import { Injectable, inject, signal } from '@angular/core';
import { Certification } from '../models/certification';
import { Education } from '../models/education';
import { Experience } from '../models/experience';
import { Project } from '../models/project';
import { Skill } from '../models/skill';
import { normalizeWhatsAppSocialUrl } from '../models/social-link';
import { SupabaseClientService } from './supabase-client';

export type PortfolioLocale = 'en' | 'fr';
export interface LocalizedText { en: string; fr: string; }
export interface PublicProfile { name: string; headline: LocalizedText; bio: LocalizedText; location: LocalizedText; avatarUrl: string; cvUrl: string; avatarMediaId?: string; cvMediaId?: string; }
export interface PublicContact { email: string; phone: string; location: LocalizedText; website: string; }
export interface PublicSocialLink { platform: string; label: LocalizedText; url: string; }
export interface PublicSkillCategory { id: string; slug: Skill['category']; name: LocalizedText; order: number; }
export interface PortfolioRows {
  profile: Row[]; skillCategories: Row[]; skills: Row[]; projects: Row[]; experiences: Row[];
  education: Row[]; certifications: Row[]; contacts: Row[]; socialLinks: Row[]; settings: Row[];
}
export interface PublicPortfolioSnapshot {
  profile: PublicProfile | null; skillCategories: PublicSkillCategory[]; skills: Skill[]; projects: Project[];
  experiences: Experience[]; education: Education[]; certifications: Certification[]; contact: PublicContact | null;
  socialLinks: PublicSocialLink[]; settings: Record<string, unknown>;
}
// Supabase rows are dynamically selected across several ungenerated tables.
type Row = any;

export function localizedPair(en: unknown, fr: unknown): LocalizedText {
  const english = typeof en === 'string' ? en.trim() : '';
  const french = typeof fr === 'string' ? fr.trim() : '';
  return { en: english || french, fr: french || english };
}

const SKILL_CATEGORIES = new Set<Skill['category']>(['frontend', 'backend', 'mobile', 'database', 'tools', 'other']);
const rowsWithStatus = (rows: Row[], status: string): Row[] => rows.filter(row => row.status === status);

function normalizePublicUrl(value: string): string | null {
  if (!value || /\s/.test(value)) return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

function publicUrl(value: unknown): string | undefined {
  return typeof value === 'string' ? normalizePublicUrl(value) ?? undefined : undefined;
}

export function publicMediaReferences(rows: PortfolioRows): string[] {
  const profile = rowsWithStatus(rows.profile, 'published')[0];
  const references = [profile?.avatar_media_id, profile?.cv_media_id];
  for (const row of rowsWithStatus(rows.projects, 'published')) references.push(row.image_media_id);
  for (const row of rowsWithStatus(rows.experiences, 'active')) references.push(row.logo_media_id);
  for (const row of rowsWithStatus(rows.education, 'active')) references.push(row.logo_media_id);
  for (const row of rowsWithStatus(rows.certifications, 'active')) references.push(row.image_media_id);
  return [...new Set(references.filter((id): id is string => typeof id === 'string' && id.length > 0))];
}

export function mapPublicPortfolioRows(rows: PortfolioRows, mediaUrls: ReadonlyMap<string, string> = new Map()): PublicPortfolioSnapshot {
  const image = (id: unknown): string => typeof id === 'string' ? mediaUrls.get(id) ?? '' : '';
  const profileRow = rowsWithStatus(rows.profile, 'published')[0];
  const categoryRows = rowsWithStatus(rows.skillCategories, 'active');
  const categories = categoryRows.map((row): PublicSkillCategory => ({
    id: String(row.id), slug: SKILL_CATEGORIES.has(row.slug) ? row.slug : 'other',
    name: localizedPair(row.name_en, row.name_fr), order: Number(row.display_order) || 0,
  }));
  const categorySlugs = new Set(categories.map(category => category.slug));
  const contactRow = rowsWithStatus(rows.contacts, 'active')[0];
  const links: PublicSocialLink[] = [];
  const knownUrls = new Set<string>();
  for (const row of rowsWithStatus(rows.socialLinks, 'active')) {
    const platform = String(row.platform ?? '');
    const storedUrl = String(row.url ?? '');
    const candidate = platform.toLowerCase() === 'whatsapp'
      ? normalizeWhatsAppSocialUrl(storedUrl)
      : normalizePublicUrl(storedUrl);
    const url = candidate ? normalizePublicUrl(candidate) : null;
    if (!url || knownUrls.has(url)) continue;
    knownUrls.add(url);
    links.push({ platform, label: localizedPair(row.label_en, row.label_fr), url });
  }
  const contactUrls = contactRow
    ? [contactRow.github_url, contactRow.linkedin_url, ...(Array.isArray(contactRow.other_links) ? contactRow.other_links : [])]
    : [];
  for (const url of contactUrls) {
    if (typeof url !== 'string') continue;
    const normalizedUrl = normalizePublicUrl(url);
    if (!normalizedUrl || knownUrls.has(normalizedUrl)) continue;
    let platform = normalizedUrl;
    try { platform = new URL(normalizedUrl).hostname.replace(/^www\./, '') || normalizedUrl; } catch { /* Keep the normalized URL as its label. */ }
    links.push({ platform, label: { en: platform, fr: platform }, url: normalizedUrl });
    knownUrls.add(normalizedUrl);
  }

  return {
    profile: profileRow ? {
      name: String(profileRow.name ?? ''), headline: localizedPair(profileRow.headline_en, profileRow.headline_fr),
      bio: localizedPair(profileRow.bio_en, profileRow.bio_fr), location: localizedPair(profileRow.location_en, profileRow.location_fr),
      avatarUrl: image(profileRow.avatar_media_id), cvUrl: image(profileRow.cv_media_id),
      avatarMediaId: profileRow.avatar_media_id ?? undefined, cvMediaId: profileRow.cv_media_id ?? undefined,
    } : null,
    skillCategories: categories,
    skills: rowsWithStatus(rows.skills, 'active').filter(row => categorySlugs.has(row.category)).map((row): Skill => ({
      id: String(row.id), name: String(row.name ?? ''), category: row.category, description: localizedPair(row.description_en, row.description_fr),
      level: Number(row.level) || 0, featured: !!row.featured, status: 'active', order: Number(row.display_order) || 0,
      icon: row.icon || undefined, createdAt: row.created_at, updatedAt: row.updated_at,
    })),
    projects: rowsWithStatus(rows.projects, 'published').map((row): Project => ({
      id: String(row.id), slug: String(row.slug ?? ''), title: localizedPair(row.title_en, row.title_fr),
      description: localizedPair(row.description_en, row.description_fr), category: localizedPair(row.category_en, row.category_fr),
      image: image(row.image_media_id), imageMediaId: row.image_media_id ?? undefined,
      technologies: Array.isArray(row.technologies) ? row.technologies : [], githubUrl: publicUrl(row.github_url),
      demoUrl: publicUrl(row.demo_url), featured: !!row.featured, status: 'published', order: Number(row.display_order) || 0,
      createdAt: row.created_at, updatedAt: row.updated_at,
    })),
    experiences: rowsWithStatus(rows.experiences, 'active').map((row): Experience => ({
      id: String(row.id), company: String(row.company ?? ''), position: localizedPair(row.position_en, row.position_fr),
      description: localizedPair(row.description_en, row.description_fr), location: row.location || undefined,
      employmentType: row.employment_type, startDate: String(row.start_date ?? ''), endDate: row.end_date || undefined,
      current: !!row.current, logo: image(row.logo_media_id) || undefined, logoMediaId: row.logo_media_id ?? undefined,
      technologies: Array.isArray(row.technologies) ? row.technologies : [], status: 'active', order: Number(row.display_order) || 0,
    })),
    education: rowsWithStatus(rows.education, 'active').map((row): Education => ({
      id: String(row.id), institution: String(row.institution ?? ''), degree: localizedPair(row.degree_en, row.degree_fr),
      field: localizedPair(row.field_en, row.field_fr), description: localizedPair(row.description_en, row.description_fr),
      location: row.location || undefined, startDate: String(row.start_date ?? ''), endDate: row.end_date || undefined,
      current: !!row.current, logo: image(row.logo_media_id) || undefined, logoMediaId: row.logo_media_id ?? undefined,
      status: 'active', order: Number(row.display_order) || 0,
    })),
    certifications: rowsWithStatus(rows.certifications, 'active').map((row): Certification => ({
      id: String(row.id), name: String(row.name ?? ''), organization: String(row.organization ?? ''),
      credentialId: row.credential_id || undefined, credentialUrl: publicUrl(row.credential_url),
      issueDate: String(row.issue_date ?? ''), expirationDate: row.expiration_date || undefined, doesNotExpire: !!row.does_not_expire,
      image: image(row.image_media_id) || undefined, imageMediaId: row.image_media_id ?? undefined,
      description: localizedPair(row.description_en, row.description_fr), status: 'active', order: Number(row.display_order) || 0,
    })),
    contact: contactRow ? {
      email: String(contactRow.public_email ?? ''), phone: String(contactRow.phone ?? ''),
      location: localizedPair(contactRow.location_en, contactRow.location_fr), website: publicUrl(contactRow.website_url) ?? '',
    } : null,
    socialLinks: links,
    settings: Object.fromEntries(rows.settings.filter(row => row.is_public === true).map(row => [String(row.setting_key), row.value])),
  };
}

export function projectBySlug(projects: readonly Project[], slug: string | null | undefined): Project | undefined {
  return slug ? projects.find(project => project.slug === slug && project.status === 'published') : undefined;
}

export function settingText(settings: Readonly<Record<string, unknown>>, key: string, locale: PortfolioLocale, fallback = ''): string {
  const value = settings[key];
  if (typeof value === 'string') return value.trim() || fallback;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const localized = value as Record<string, unknown>;
    return localizedPair(localized['en'], localized['fr'])[locale] || fallback;
  }
  return fallback;
}

export function whatsappContactUrl(settings: Readonly<Record<string, unknown>>, locale: PortfolioLocale): string {
  if (settings['whatsapp_enabled'] !== true) return '';
  const phoneValue = settings['whatsapp_phone'];
  const messageValue = settings[`whatsapp_message_${locale}`];
  if (typeof phoneValue !== 'string' || typeof messageValue !== 'string') return '';
  const phone = phoneValue.trim();
  const message = messageValue.trim();
  if (!/^[+\d().\s-]+$/.test(phone) || !message) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export interface RetryableLoadState { ready: boolean; failed: boolean; request: Promise<void> | null; }

export function runRetryableLoad(state: RetryableLoadState, loader: () => Promise<void>, force = false): Promise<void> {
  if (state.ready && !force) return Promise.resolve();
  if (state.failed && !force) return Promise.resolve();
  if (state.request) return state.request;
  state.request = loader().then(() => { state.ready = true; state.failed = false; }, error => {
    state.ready = false;
    state.failed = true;
    throw error;
  }).finally(() => { state.request = null; });
  return state.request;
}

export function publicLoadError(error: unknown): string {
  const value = error as { status?: number; code?: string; message?: string } | null;
  const code = value?.code?.toUpperCase() ?? '';
  const detail = value?.message?.toLowerCase() ?? '';
  if (value?.status === 401 || code.includes('JWT') || code === 'PGRST301' || detail.includes('expired')) return 'Portfolio content is temporarily unavailable. Please retry later.';
  if (value?.status === 403 || code === '42501') return 'Some portfolio content could not be loaded. Please retry later.';
  if (error instanceof TypeError || detail.includes('network') || detail.includes('fetch')) return 'Portfolio content is temporarily unavailable. Check your connection and retry.';
  return 'Portfolio content could not be loaded. Please retry later.';
}

@Injectable({ providedIn: 'root' })
export class PortfolioDataService {
  private readonly backend = inject(SupabaseClientService);
  readonly profile = signal<PublicProfile | null>(null);
  readonly skillCategories = signal<PublicSkillCategory[]>([]);
  readonly projects = signal<Project[]>([]);
  readonly skills = signal<Skill[]>([]);
  readonly experiences = signal<Experience[]>([]);
  readonly education = signal<Education[]>([]);
  readonly certifications = signal<Certification[]>([]);
  readonly contact = signal<PublicContact | null>(null);
  readonly socialLinks = signal<PublicSocialLink[]>([]);
  readonly settings = signal<Record<string, unknown>>({});
  readonly loading = signal(false);
  readonly error = signal('');
  readonly ready = signal(false);
  private loadState: RetryableLoadState = { ready: false, failed: false, request: null };
  private readonly mediaRefreshes = new Map<string, Promise<string>>();

  load(force = false): Promise<void> {
    this.loadState.ready = this.ready();
    return runRetryableLoad(this.loadState, async () => {
      this.error.set('');
      try {
        await this.fetchPublicData();
        this.ready.set(true);
      } catch (error) {
        this.ready.set(false);
        this.error.set(publicLoadError(error));
        throw error;
      }
    }, force).catch(() => undefined);
  }

  text(pair: LocalizedText | null | undefined, locale: PortfolioLocale): string { return pair ? localizedPair(pair.en, pair.fr)[locale] : ''; }
  settingText(key: string, locale: PortfolioLocale, fallback = ''): string { return settingText(this.settings(), key, locale, fallback); }
  whatsappUrl(locale: PortfolioLocale): string { return whatsappContactUrl(this.settings(), locale); }
  pageMetadata(page: string, locale: PortfolioLocale, fallbackTitle: string, fallbackDescription: string): { title: string; description: string } {
    return {
      title: this.settingText(`metadata.${page}.title`, locale, fallbackTitle),
      description: this.settingText(`metadata.${page}.description`, locale, fallbackDescription),
    };
  }

  async recoverMediaImage(mediaId: string | undefined, event: Event): Promise<void> {
    const image = event.currentTarget as HTMLImageElement | null;
    if (!image) return;
    if (!mediaId || image.dataset['retried'] === 'true') { image.hidden = true; return; }
    image.dataset['retried'] = 'true';
    const url = await this.refreshMediaAsset(mediaId);
    if (url) { image.hidden = false; image.src = url; }
    else image.hidden = true;
  }

  async refreshMediaAsset(id: string): Promise<string> {
    const pending = this.mediaRefreshes.get(id);
    if (pending) return pending;
    const request = (async () => {
      try {
        const client = this.backend.client;
        if (!client) return '';
        const { data: asset, error } = await client.from('media_assets').select('bucket_id,storage_path').eq('id', id).maybeSingle();
        if (error || !asset) return this.replaceMediaUrl(id, '');
        const { data } = await client.storage.from(asset.bucket_id).createSignedUrl(asset.storage_path, 3600);
        return this.replaceMediaUrl(id, data?.signedUrl ?? '');
      } catch { return this.replaceMediaUrl(id, ''); }
    })().finally(() => this.mediaRefreshes.delete(id));
    this.mediaRefreshes.set(id, request);
    return request;
  }

  async submitMessage(input: { name: string; subject: string; content: string; attachment?: File }, progress: (value: number) => void = () => {}): Promise<void> {
    const client = this.backend.client;
    if (!client) throw new Error('The contact service is not configured yet. Please try again later.');
    const { data: { user }, error: authError } = await client.auth.getUser();
    if (authError || !user?.id || !user.email || !user.email_confirmed_at) throw new Error('A verified sign-in is required to send a message.');
    const name = input.name.trim() || String(user.user_metadata?.['full_name'] ?? user.user_metadata?.['name'] ?? user.email.split('@')[0]);
    let attachmentPath: string | null = null;
    if (input.attachment) {
      attachmentPath = `${user.id}/${crypto.randomUUID()}-${input.attachment.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      progress(10);
      const { error } = await client.storage.from('contact-attachments').upload(attachmentPath, input.attachment, { contentType: input.attachment.type, upsert: false });
      if (error) throw error;
      progress(70);
    }
    const { error } = await client.from('contact_messages').insert({
      name, email: user.email, subject: input.subject.trim(), content: input.content.trim(),
      user_id: user.id, origin: 'client', status: 'unread', attachment_path: attachmentPath,
      attachment_name: input.attachment?.name ?? null, attachment_mime_type: input.attachment?.type ?? null,
      attachment_size: input.attachment?.size ?? null,
    });
    if (error) {
      if (attachmentPath) {
        try {
          const { error: cleanupError } = await client.storage.from('contact-attachments').remove([attachmentPath]);
          if (cleanupError) throw cleanupError;
        } catch (cleanupError) {
          const detail = cleanupError instanceof Error
            ? cleanupError.message
            : cleanupError && typeof cleanupError === 'object' && 'message' in cleanupError && typeof cleanupError.message === 'string'
              ? cleanupError.message
              : 'unknown cleanup error';
          throw new Error(`Message insert failed (${error.message}); attachment cleanup also failed: ${detail}`);
        }
      }
      throw error;
    }
    progress(100);
  }

  private async fetchPublicData(): Promise<void> {
    const client = this.backend.client;
    if (!client) throw new Error('Supabase is not configured.');
    this.loading.set(true); this.error.set('');
    try {
      const names = ['profile','skill_categories','skills','projects','experiences','education','certifications','contact_settings','social_links','site_settings'];
      const columns: Record<string, string> = {
        profile: 'id,name,headline_en,headline_fr,bio_en,bio_fr,location_en,location_fr,avatar_media_id,cv_media_id,status',
        skill_categories: 'id,slug,name_en,name_fr,status,display_order',
        skills: 'id,name,category,description_en,description_fr,icon,level,featured,status,display_order',
        projects: 'id,slug,title_en,title_fr,description_en,description_fr,category_en,category_fr,technologies,github_url,demo_url,image_media_id,featured,status,display_order',
        experiences: 'id,company,position_en,position_fr,description_en,description_fr,location,employment_type,start_date,end_date,current,logo_media_id,technologies,status,display_order',
        education: 'id,institution,degree_en,degree_fr,field_en,field_fr,description_en,description_fr,location,start_date,end_date,current,logo_media_id,status,display_order',
        certifications: 'id,name,organization,credential_id,credential_url,issue_date,expiration_date,does_not_expire,description_en,description_fr,image_media_id,status,display_order',
        contact_settings: 'public_email,phone,location_en,location_fr,website_url,github_url,linkedin_url,other_links,status',
        social_links: 'id,platform,label_en,label_fr,url,status,display_order',
        site_settings: 'setting_key,value,is_public',
      };
      const results = await Promise.all(names.map(name => {
        let query = client.from(name).select(columns[name]);
        if (['skill_categories','skills','projects','experiences','education','certifications','social_links'].includes(name)) query = query.order('display_order', { ascending: true });
        return query;
      }));
      const failure = results.find(result => result.error)?.error;
      if (failure) throw failure;
      const [profile, skillCategories, skills, projects, experiences, education, certifications, contacts, socialLinks, settings] = results.map(result => (result.data ?? []) as Row[]);
      const rows: PortfolioRows = { profile, skillCategories, skills, projects, experiences, education, certifications, contacts, socialLinks, settings };
      const mediaIds = publicMediaReferences(rows);
      const mediaUrls = new Map<string, string>();
      if (mediaIds.length) {
        const { data: media } = await client.from('media_assets').select('id,bucket_id,storage_path').in('id', mediaIds);
        await Promise.all((media ?? []).map(async (asset: Row) => {
          try {
            const { data } = await client.storage.from(asset.bucket_id).createSignedUrl(asset.storage_path, 3600);
            if (data?.signedUrl) mediaUrls.set(asset.id, data.signedUrl);
          } catch { /* Missing media stays empty; the public content itself remains usable. */ }
        }));
      }
      const snapshot = mapPublicPortfolioRows(rows, mediaUrls);
      this.profile.set(snapshot.profile);
      this.skillCategories.set(snapshot.skillCategories);
      this.skills.set(snapshot.skills);
      this.projects.set(snapshot.projects);
      this.experiences.set(snapshot.experiences);
      this.education.set(snapshot.education);
      this.certifications.set(snapshot.certifications);
      this.contact.set(snapshot.contact);
      this.socialLinks.set(snapshot.socialLinks);
      this.settings.set(snapshot.settings);
    } finally { this.loading.set(false); }
  }

  private replaceMediaUrl(id: string, url: string): string {
    this.profile.update(profile => profile ? {
      ...profile,
      avatarUrl: profile.avatarMediaId === id ? url : profile.avatarUrl,
      cvUrl: profile.cvMediaId === id ? url : profile.cvUrl,
    } : profile);
    this.projects.update(items => items.map(item => item.imageMediaId === id ? { ...item, image: url } : item));
    this.experiences.update(items => items.map(item => item.logoMediaId === id ? { ...item, logo: url || undefined } : item));
    this.education.update(items => items.map(item => item.logoMediaId === id ? { ...item, logo: url || undefined } : item));
    this.certifications.update(items => items.map(item => item.imageMediaId === id ? { ...item, image: url || undefined } : item));
    return url;
  }
}
