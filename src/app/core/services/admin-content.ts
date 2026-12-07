import { Injectable, computed, inject, isDevMode, signal } from '@angular/core';
import { AdminRecord, CollectionKey, COLLECTION_ORDER } from '../../features/admin/admin-content';
import { LocaleService } from './locale';
import { SupabaseClientService } from './supabase-client';

const TABLES: Record<CollectionKey, string> = {
  profile: 'profile', skills: 'skills', skillCategories: 'skill_categories', projects: 'projects', experiences: 'experiences', education: 'education',
  certifications: 'certifications', media: 'media_assets', contact: 'contact_settings', socialLinks: 'social_links', settings: 'site_settings', messages: 'contact_messages',
};
const SINGLETONS = new Set<CollectionKey>(['profile', 'contact']);
const BOOL_FIELDS = new Set(['featured', 'current', 'doesNotExpire', 'isPublic']);
/** Keep the locale suffix intact while converting the field name before it. */
export const adminFieldToColumn = (key: string): string => {
  const localized = key.match(/^(.*)_(en|fr)$/);
  const field = localized?.[1] ?? key;
  const column = field.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
  return localized ? `${column}_${localized[2]}` : column;
};

/** Convert snake_case columns to form keys while retaining `_en` / `_fr`. */
export const adminColumnToField = (column: string): string => {
  const localized = column.match(/^(.*)_(en|fr)$/);
  const field = localized?.[1] ?? column;
  const key = field.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
  return localized ? `${key}_${localized[2]}` : key;
};

export class AssetLifecycleError extends Error {
  constructor(readonly operationError: unknown, readonly cleanupErrors: unknown[] = []) {
    super(operationError instanceof Error ? operationError.message : String(operationError));
    this.name = 'AssetLifecycleError';
  }
}

/** Turn untrusted backend and runtime errors into a localized, safe admin message. */
export function formatAdminError(error: unknown, locale: 'en' | 'fr', development = isDevMode()): string {
  const source = error instanceof AssetLifecycleError ? error.operationError : error;
  const value = source && typeof source === 'object' ? source as Record<string, unknown> : undefined;
  const code = typeof value?.['code'] === 'string' && /^[a-z\d_-]{1,32}$/i.test(value['code']) ? value['code'] : undefined;
  const explicitConstraint = typeof value?.['constraint'] === 'string' ? value['constraint'] : undefined;
  const status = typeof value?.['status'] === 'number' ? value['status'] : undefined;
  const raw = source instanceof Error ? source.message : typeof source === 'string' ? source
    : typeof value?.['message'] === 'string' ? value['message'] : '';
  const detail = raw.toLowerCase();
  const diagnosticText = [raw, typeof value?.['details'] === 'string' ? value['details'] : ''].join(' ');
  const extractedConstraint = diagnosticText.match(/violates?\s+(?:check\s+)?constraint\s+["']([a-z][a-z\d_]{0,62})["']/i)?.[1];
  const constraint = [explicitConstraint, extractedConstraint].find(candidate => candidate && /^[a-z][a-z\d_]{0,62}$/i.test(candidate));
  const french = locale === 'fr';
  let message: string;

  if (status === 401 || code === 'PGRST301' || code?.includes('JWT') || /expired|jwt/.test(detail)) {
    message = french ? 'Votre session administrateur a peut-être expiré. Reconnectez-vous puis réessayez.' : 'Your administrator session may have expired. Sign in again, then retry.';
  } else if (status === 403 || code === '42501' || /permission denied|row-level security|not authorized/.test(detail)) {
    message = french ? 'Accès refusé. Vérifiez vos autorisations administrateur.' : 'Access was denied. Check your administrator permissions.';
  } else if (source instanceof TypeError || /network|fetch|connection/.test(detail)) {
    message = french ? 'Un problème de connexion a empêché l’opération. Vérifiez votre connexion puis réessayez.' : 'A connection problem prevented this operation. Check your connection, then retry.';
  } else if (code === '23505') {
    message = french ? 'Une valeur identique existe déjà. Modifiez cette valeur puis réessayez.' : 'A matching value already exists. Change it, then retry.';
  } else if (code === '23503') {
    message = french ? 'Cet élément est encore utilisé par un autre contenu.' : 'This item is still referenced by other content.';
  } else if (/enter a valid url|saisissez une url valide/.test(detail)) {
    message = french ? 'Saisissez une URL valide, par exemple github.com/user/project.' : 'Enter a valid URL, such as github.com/user/project.';
  } else if (/valid http or https url|url http ou https valide/.test(detail)) {
    message = french ? 'Saisissez une URL HTTP ou HTTPS valide.' : 'Enter a valid HTTP or HTTPS URL.';
  } else if (/choose a pdf|choisissez un pdf/.test(detail)) {
    message = french ? 'Choisissez un PDF ou une image prise en charge de 15 Mo maximum.' : 'Choose a PDF or supported image up to 15 MB.';
  } else if (/choose a file|choisissez un fichier/.test(detail)) {
    message = french ? 'Choisissez un fichier à envoyer.' : 'Choose a file to upload.';
  } else if (/valid json|json valide/.test(detail)) {
    message = french ? 'Saisissez une valeur JSON valide.' : 'Enter a valid JSON value.';
  } else if (/still referenced|encore référencé/.test(detail)) {
    message = french ? 'Ce média est encore utilisé par un contenu du portfolio.' : 'This media asset is still referenced by portfolio content.';
  } else {
    message = french ? 'Une erreur a empêché l’enregistrement. Vérifiez les champs puis réessayez.' : 'An error prevented saving. Check the fields, then retry.';
  }
  const diagnostics = development ? [code && `code: ${code}`, constraint && `constraint: ${constraint}`].filter(Boolean) : [];
  return diagnostics.length ? `${message} (${diagnostics.join(', ')})` : message;
}

/** Roll back only assets registered by this operation, retaining the original failure. */
export async function withNewAssetCleanup<T>(
  operation: (register: (asset: UploadedAsset) => void) => Promise<T>,
  cleanup: (asset: UploadedAsset) => Promise<void>,
): Promise<T> {
  const assets: UploadedAsset[] = [];
  try {
    return await operation(asset => assets.push(asset));
  } catch (operationError) {
    const cleanupErrors: unknown[] = [];
    for (const asset of assets.reverse()) {
      try { await cleanup(asset); } catch (error) {
        cleanupErrors.push(new Error(`${asset.storagePath}: ${error instanceof Error ? error.message : String(error)}`));
      }
    }
    throw new AssetLifecycleError(operationError, cleanupErrors);
  }
}

export interface UploadedAsset { id: string; storagePath: string; }

/** Upload first, then create metadata; remove the uploaded object if metadata creation fails. */
export async function uploadWithMetadataCleanup(
  upload: () => Promise<void>,
  insertMetadata: () => Promise<UploadedAsset>,
  cleanupStorage: () => Promise<void>,
): Promise<UploadedAsset> {
  await upload();
  try {
    return await insertMetadata();
  } catch (operationError) {
    const cleanupErrors: unknown[] = [];
    try { await cleanupStorage(); } catch (error) {
      cleanupErrors.push(new Error(`${error instanceof Error ? error.message : String(error)}`));
    }
    throw new AssetLifecycleError(operationError, cleanupErrors);
  }
}

/** Delete metadata before its object so failed database deletes cannot break references. */
export async function deleteMediaInSafeOrder(
  isReferenced: () => Promise<boolean>,
  deleteMetadata: () => Promise<void>,
  deleteStorage: () => Promise<void>,
): Promise<void> {
  if (await isReferenced()) throw new Error('This media asset is still referenced by portfolio content.');
  await deleteMetadata();
  await deleteStorage();
}
const toValue = (value: unknown): string => {
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

export function adminLoadError(error: unknown): string {
  const value = error as { status?: number; code?: string; message?: string } | null;
  const code = value?.code?.toUpperCase() ?? '';
  const detail = value?.message?.toLowerCase() ?? '';
  if (value?.status === 401 || code.includes('JWT') || code === 'PGRST301' || detail.includes('expired')) {
    return 'Your session may have expired. Sign in again, then retry this section.';
  }
  if (value?.status === 403 || code === '42501') return 'Access to this section was denied. Check administrator permissions.';
  if (error instanceof TypeError || detail.includes('network') || detail.includes('fetch')) {
    return 'A connection problem prevented this section from loading. Check your connection and retry.';
  }
  return 'The database could not load this section. Retry, or contact support if the problem continues.';
}

export function adminMessageUpdateError(error: unknown): string {
  const value = error as { status?: number; code?: string; message?: string } | null;
  const code = value?.code?.toUpperCase() ?? '';
  const detail = value?.message?.toLowerCase() ?? '';
  if (value?.status === 401 || code.includes('JWT') || code === 'PGRST301' || detail.includes('expired')) return 'Your administrator session may have expired. Sign in again.';
  if (value?.status === 403 || code === '42501') return 'You are not authorized to update this message.';
  if (error instanceof TypeError || detail.includes('network') || detail.includes('fetch')) return 'A connection problem prevented this message from being updated. Retry when connected.';
  return 'The message could not be updated. Please retry.';
}

export async function updateMessageStatusOnly<T>(
  status: string,
  update: (payload: { status: string }) => PromiseLike<T>,
): Promise<T> {
  if (!['unread', 'read', 'replied', 'archived'].includes(status)) throw new Error('Invalid contact message status.');
  return update({ status });
}

export async function loadCollectionsIndependently<K>(
  collections: readonly K[],
  load: (collection: K) => Promise<unknown>,
): Promise<K[]> {
  const results = await Promise.allSettled(collections.map(collection => load(collection)));
  return results.flatMap((result, index) => result.status === 'rejected' ? [collections[index]] : []);
}

export function shouldLoadCollection<K>(collection: K, loaded: ReadonlySet<K>, errors: ReadonlySet<K>, retry = false): boolean {
  return retry || (!loaded.has(collection) && !errors.has(collection));
}

@Injectable({ providedIn: 'root' })
export class AdminContentService {
  private readonly i18n = inject(LocaleService);
  private readonly supabase = inject(SupabaseClientService);
  readonly records = signal<Record<CollectionKey, AdminRecord[]>>({ profile: [], skills: [], skillCategories: [], projects: [], experiences: [], education: [], certifications: [], media: [], contact: [], socialLinks: [], settings: [], messages: [] });
  readonly loading = signal(false);
  readonly error = signal('');
  readonly collectionErrors = signal<Partial<Record<CollectionKey, string>>>({});
  readonly loadingCollections = signal<CollectionKey[]>([]);
  readonly notice = signal('');
  readonly configured = computed(() => this.supabase.configured());
  private readonly loadedCollections = new Set<CollectionKey>();
  private readonly inFlight = new Map<CollectionKey, Promise<void>>();

  list(collection: CollectionKey): AdminRecord[] { return this.records()[collection]; }

  async loadAll(): Promise<void> {
    const errors = new Set(Object.keys(this.collectionErrors()) as CollectionKey[]);
    const collections = COLLECTION_ORDER.filter(collection => shouldLoadCollection(collection, this.loadedCollections, errors));
    await loadCollectionsIndependently(collections, collection => this.load(collection));
  }

  async retryCollection(collection: CollectionKey): Promise<void> { return this.load(collection, true); }

  async load(collection: CollectionKey, retry = false): Promise<void> {
    const pending = this.inFlight.get(collection);
    if (pending) return pending;
    const currentErrors = new Set(Object.keys(this.collectionErrors()) as CollectionKey[]);
    if (!shouldLoadCollection(collection, this.loadedCollections, currentErrors, retry)) return;
    this.loadingCollections.update(items => [...items, collection]);
    this.loading.set(true);
    this.collectionErrors.update(errors => { const next = { ...errors }; delete next[collection]; return next; });
    const request = (async () => {
      try {
      const client = this.requireClient();
      let query = client.from(TABLES[collection]).select('*');
      if (['skills','skillCategories','projects','experiences','education','certifications','socialLinks','media'].includes(collection)) query = query.order('display_order', { ascending: true });
      if (collection === 'messages') query = query.order('created_at', { ascending: false });
      else if (!['skills','skillCategories','projects','experiences','education','certifications','socialLinks','media'].includes(collection)) query = query.order('created_at', { ascending: false });
      const { data, error } = await query;
      if (error) throw error;
      const records = (data ?? []).map((row: Record<string, unknown>) => this.fromRow(collection, row));
      this.records.update(store => ({ ...store, [collection]: records }));
      this.loadedCollections.add(collection);
    } catch (error) {
      this.collectionErrors.update(errors => ({ ...errors, [collection]: adminLoadError(error) }));
      throw error;
      } finally {
        this.inFlight.delete(collection);
        this.loadingCollections.update(items => items.filter(item => item !== collection));
        this.loading.set(this.loadingCollections().length > 0);
      }
    })();
    this.inFlight.set(collection, request);
    return request;
  }

  async save(collection: CollectionKey, values: Record<string, string>, id?: string): Promise<AdminRecord> {
    const client = this.requireClient();
    const row = this.toRow(collection, values);
    if (collection === 'messages' && !id) {
      const { data: { user }, error: authError } = await client.auth.getUser();
      if (authError || !user) throw authError || new Error('An authenticated administrator is required.');
      row['origin'] = 'admin';
      row['user_id'] = user.id;
    }
    if (collection === 'skills') {
      const { data: category, error: categoryError } = await client.from('skill_categories').select('id').eq('slug', values['category']).maybeSingle();
      if (categoryError) throw categoryError;
      if (!category) throw new Error(this.i18n.locale() === 'en' ? 'Choose a valid skill category.' : 'Choisissez une catégorie de compétence valide.');
      row['category_id'] = category.id;
    }
    const query = SINGLETONS.has(collection)
      ? client.from(TABLES[collection]).upsert({ ...row, singleton: true }, { onConflict: 'singleton' }).select().single()
      : id
        ? client.from(TABLES[collection]).update(row).eq('id', id).select().single()
        : client.from(TABLES[collection]).insert(row).select().single();
    const { data, error } = await query;
    if (error) { this.error.set(this.errorMessage(error)); throw error; }
    if (!data) throw new Error('Supabase returned no saved record.');
    const record = this.fromRow(collection, data as Record<string, unknown>);
    const current = this.list(collection);
    const updated = SINGLETONS.has(collection) ? [record] : id ? current.map(item => item.id === record.id ? record : item) : [...current, record];
    this.replace(collection, updated);
    this.notice.set(this.i18n.locale() === 'en' ? 'Saved to Supabase.' : 'Enregistré dans Supabase.');
    this.error.set('');
    return record;
  }

  async updateMessageStatus(id: string, status: string): Promise<void> {
    try {
      const { data, error } = await updateMessageStatusOnly(status, payload => this.requireClient().from('contact_messages')
        .update(payload).eq('id', id).select('*').single());
      if (error) throw error;
      if (!data) throw new Error('No message was updated.');
      const record = this.fromRow('messages', data as Record<string, unknown>);
      this.replace('messages', this.list('messages').map(item => item.id === id ? record : item));
      this.notice.set(this.i18n.locale() === 'en' ? 'Message status updated.' : 'Statut du message mis à jour.');
      this.error.set('');
    } catch (error) {
      this.error.set(adminMessageUpdateError(error));
      throw error;
    }
  }

  async remove(collection: CollectionKey, id: string): Promise<void> {
    const client = this.requireClient();
    const target = this.list(collection).find(record => record.id === id);
    if (target && collection !== 'media') {
      const linked = ['avatar','cv','image','logo'].map(key => target.values[key]).filter((value): value is string => !!value && /^[0-9a-f-]{36}$/i.test(value));
      for (const assetId of linked) await this.setAssetPublication(assetId, false);
    }
    if (collection === 'media') {
      const { data: media, error: mediaError } = await client.from('media_assets').select('storage_path').eq('id', id).maybeSingle();
      if (mediaError) { this.error.set(this.errorMessage(mediaError)); throw mediaError; }
      const path = media?.storage_path as string | undefined;
      let metadataDeleted = false;
      try {
        await deleteMediaInSafeOrder(
          () => this.isMediaReferenced(id),
          async () => {
            const { data, error } = await client.from('media_assets').delete().eq('id', id).select('id').maybeSingle();
            if (error) throw error;
            if (!data) throw new Error('Media metadata was not deleted; the storage object was retained.');
            metadataDeleted = true;
          },
          async () => {
            if (!path) return;
            const { error } = await client.storage.from('portfolio-assets').remove([path]);
            if (error) throw error;
          },
        );
      } catch (error) {
        if (metadataDeleted) this.replace(collection, this.list(collection).filter(record => record.id !== id));
        this.error.set(metadataDeleted
          ? `Media metadata was deleted, but Storage cleanup failed for ${path || '(unknown path)'}: ${this.errorMessage(error)}`
          : this.errorMessage(error));
        throw error;
      }
    } else {
      const { error } = await client.from(TABLES[collection]).delete().eq('id', id);
      if (error) { this.error.set(this.errorMessage(error)); throw error; }
    }
    this.replace(collection, this.list(collection).filter(record => record.id !== id));
    this.notice.set(this.i18n.locale() === 'en' ? 'Record deleted.' : 'Élément supprimé.');
  }

  async uploadAsset(file: File, assetType: string, title: string, altEn = '', altFr = '', status = 'draft', notes = ''): Promise<UploadedAsset> {
    const client = this.requireClient();
    const { data: authData, error: authError } = await client.auth.getUser();
    if (authError || !authData.user) throw authError ?? new Error('Administrator session required.');
    const safeName = file.name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(-100) || 'asset';
    const path = `${authData.user.id}/${assetType}/${crypto.randomUUID()}-${safeName}`;
    return uploadWithMetadataCleanup(
      async () => {
        const { error } = await client.storage.from('portfolio-assets').upload(path, file, { contentType: file.type, upsert: false });
        if (error) throw error;
      },
      async () => {
        const { data, error } = await client.from('media_assets').insert({ title, asset_type: assetType, storage_path: path, mime_type: file.type, byte_size: file.size, alt_en: altEn, alt_fr: altFr, notes, status, is_public: status === 'published' }).select('id,storage_path').single();
        if (error) throw error;
        return { id: data.id as string, storagePath: data.storage_path as string };
      },
      async () => {
        const { data: metadata, error: lookupError } = await client.from('media_assets').select('id').eq('storage_path', path).maybeSingle();
        if (lookupError) throw new Error(`${path}: ${lookupError.message}`);
        if (metadata) {
          await this.cleanupUploadedAsset({ id: metadata.id as string, storagePath: path });
          return;
        }
        const { error } = await client.storage.from('portfolio-assets').remove([path]);
        if (error) throw new Error(`${path}: ${error.message}`);
      },
    );
  }

  async cleanupUploadedAsset(asset: UploadedAsset): Promise<void> {
    const client = this.requireClient();
    await deleteMediaInSafeOrder(
      () => this.isMediaReferenced(asset.id),
      async () => {
        const { data: existing, error: lookupError } = await client.from('media_assets').select('id').eq('id', asset.id).maybeSingle();
        if (lookupError) throw lookupError;
        if (!existing) return; // A retry after successful metadata cleanup is safe.
        const { data, error } = await client.from('media_assets').delete().eq('id', asset.id).select('id').maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('New media metadata could not be removed; the storage object was retained.');
      },
      async () => {
        const { error } = await client.storage.from('portfolio-assets').remove([asset.storagePath]);
        if (error) throw error;
      },
    );
  }

  async signedAssetUrl(path: string): Promise<string> {
    const client = this.requireClient();
    const { data, error } = await client.storage.from('portfolio-assets').createSignedUrl(path, 300);
    if (error) throw error;
    return data.signedUrl;
  }

  async signedContactAttachmentUrl(path: string): Promise<string> {
    const { data, error } = await this.requireClient().storage.from('contact-attachments').createSignedUrl(path, 300, { download: true });
    if (error) throw error;
    return data.signedUrl;
  }

  async updateAsset(id: string, values: Record<string, string>): Promise<void> {
    const client = this.requireClient();
    const status = values['status'] || 'draft';
    const { error } = await client.from('media_assets').update({ title: values['title'], notes: values['notes'] ?? '', alt_en: values['alt'] ?? '', alt_fr: values['alt'] ?? '', status, is_public: status === 'published' }).eq('id', id);
    if (error) throw error;
    this.notice.set(this.i18n.locale() === 'en' ? 'Media metadata updated in Supabase.' : 'Métadonnées du média mises à jour dans Supabase.');
  }

  async setAssetPublication(id: string, published: boolean): Promise<void> {
    const { error } = await this.requireClient().from('media_assets').update({ status: published ? 'published' : 'draft', is_public: published }).eq('id', id);
    if (error) throw error;
  }

  clearFeedback(): void { this.error.set(''); this.notice.set(''); }

  private toRow(collection: CollectionKey, values: Record<string, string>): Record<string, unknown> {
    const row: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(values)) {
      if (key === 'status' && value === '') continue;
      if (key === 'receivedAt' && value === '') continue;
      let column = adminFieldToColumn(key);
      if (collection === 'contact') { if (key === 'email') column = 'public_email'; if (key === 'website') column = 'website_url'; if (key === 'github') column = 'github_url'; if (key === 'linkedin') column = 'linkedin_url'; }
      if (collection === 'media') { if (key === 'kind') column = 'asset_type'; if (key === 'file') column = 'storage_path'; }
      if (collection === 'profile' && key === 'avatar') column = 'avatar_media_id';
      if (collection === 'profile' && key === 'cv') column = 'cv_media_id';
      if (collection === 'projects' && key === 'image') column = 'image_media_id';
      if (collection === 'experiences' && key === 'logo') column = 'logo_media_id';
      if (collection === 'education' && key === 'logo') column = 'logo_media_id';
      if (collection === 'certifications' && key === 'image') column = 'image_media_id';
      if (collection === 'media' && key === 'title') column = 'title';
      if (collection === 'media' && key === 'alt') { row['alt_en'] = value; row['alt_fr'] = value; continue; }
      if (key === 'order') column = 'display_order';
      if (key === 'receivedAt') column = 'created_at';
      if (collection === 'media' && key === 'kind') row[column] = ({ 'CV / résumé': 'cv', 'Portrait': 'profile_image', 'Project image': 'project_image', 'Other': 'other' } as Record<string, string>)[value] ?? 'other';
      else if (collection === 'settings' && key === 'value') { try { row[column] = JSON.parse(value); } catch { throw new Error(this.i18n.locale() === 'en' ? 'Enter a valid JSON value.' : 'Saisissez une valeur JSON valide.'); } }
      else if (BOOL_FIELDS.has(key)) row[column] = value === 'Yes' || value === 'true';
      else if (['technologies', 'otherLinks'].includes(key)) row[column] = value.split(key === 'otherLinks' ? /\r?\n/ : ',').map(item => item.trim()).filter(Boolean);
      else if (key === 'level' || key === 'order') row[column] = value === '' ? 0 : Number(value);
      else if (!value && ['end_date','expiration_date','avatar_media_id','cv_media_id','image_media_id','logo_media_id'].includes(column)) row[column] = null;
      else row[column] = value;
    }
    if (SINGLETONS.has(collection)) row['singleton'] = true;
    if (collection === 'media') { row['bucket_id'] = 'portfolio-assets'; row['mime_type'] ||= 'application/octet-stream'; row['byte_size'] ||= 1; row['is_public'] = row['status'] === 'published'; }
    return row;
  }

  private fromRow(collection: CollectionKey, row: Record<string, unknown>): AdminRecord {
    const values: Record<string, string> = {};
    for (const [column, value] of Object.entries(row)) {
      if (['id', 'updated_at', 'singleton'].includes(column) || (column === 'created_at' && collection !== 'messages')) continue;
      let key = adminColumnToField(column);
      if (collection === 'contact') { if (column === 'public_email') key = 'email'; if (column === 'website_url') key = 'website'; if (column === 'github_url') key = 'github'; if (column === 'linkedin_url') key = 'linkedin'; }
      if (collection === 'media') { if (column === 'asset_type') key = 'kind'; if (column === 'storage_path') key = 'file'; }
      if (['avatar_media_id','cv_media_id','image_media_id','logo_media_id'].includes(column)) key = ({ avatar_media_id: 'avatar', cv_media_id: 'cv', image_media_id: 'image', logo_media_id: 'logo' } as Record<string, string>)[column];
      if (column === 'display_order') key = 'order';
      if (column === 'created_at' && collection === 'messages') key = 'receivedAt';
      if (collection === 'media' && key === 'kind') values[key] = ({ cv: 'CV / résumé', profile_image: 'Portrait', project_image: 'Project image', experience_logo: 'Other', education_logo: 'Other', certification_image: 'Other', other: 'Other' } as Record<string, string>)[String(value)] ?? 'Other';
      else if (collection === 'media' && ['alt_en','alt_fr'].includes(column)) values['alt'] ||= String(value);
      else if (collection === 'settings' && key === 'value') {
        const serialized = JSON.stringify(value, null, 2);
        if (serialized !== undefined) values[key] = serialized;
      }
      else if (BOOL_FIELDS.has(key)) values[key] = value ? 'Yes' : 'No';
      else if (Array.isArray(value)) values[key] = value.join(collection === 'contact' && key === 'otherLinks' ? '\n' : ', ');
      else if (value !== null && value !== undefined) values[key] = String(value);
    }
    return { id: String(row['id']), values, createdAt: String(row['created_at'] ?? ''), updatedAt: String(row['updated_at'] ?? row['created_at'] ?? '') };
  }

  private requireClient() {
    if (!this.supabase.client) throw new Error(this.supabase.configurationError() || 'Supabase is not configured.');
    return this.supabase.client;
  }
  private async isMediaReferenced(id: string): Promise<boolean> {
    const client = this.requireClient();
    const references = [
      ['profile', 'avatar_media_id'], ['profile', 'cv_media_id'], ['projects', 'image_media_id'],
      ['experiences', 'logo_media_id'], ['education', 'logo_media_id'], ['certifications', 'image_media_id'],
    ] as const;
    for (const [table, column] of references) {
      const { data, error } = await client.from(table).select('id').eq(column, id).limit(1).maybeSingle();
      if (error) throw error;
      if (data) return true;
    }
    return false;
  }
  private errorMessage(error: unknown): string {
    return formatAdminError(error, this.i18n.locale());
  }
  private replace(collection: CollectionKey, records: AdminRecord[]): void { this.records.update(store => ({ ...store, [collection]: records })); }
}
