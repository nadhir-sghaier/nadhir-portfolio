import { describe, expect, it, vi } from 'vitest';
import {
  adminColumnToField,
  adminFieldToColumn,
  adminLoadError,
  adminMessageUpdateError,
  AssetLifecycleError,
  deleteMediaInSafeOrder,
  loadCollectionsIndependently,
  shouldLoadCollection,
  updateMessageStatusOnly,
  UploadedAsset,
  uploadWithMetadataCleanup,
  withNewAssetCleanup,
} from './admin-content';
import { messageSubject } from '../../features/admin/admin-content';

describe('admin bilingual field mapping', () => {
  const localizedFields = [
    'headline_en', 'headline_fr', 'name_en', 'name_fr', 'description_en',
    'description_fr', 'title_en', 'title_fr', 'position_en', 'position_fr',
    'category_en', 'category_fr', 'bio_en', 'bio_fr', 'location_en',
    'location_fr', 'degree_en', 'degree_fr', 'field_en', 'field_fr',
    'label_en', 'label_fr',
  ];

  it('keeps bilingual form keys as valid database column names', () => {
    for (const key of localizedFields) {
      expect(adminFieldToColumn(key)).toBe(key);
      expect(adminFieldToColumn(key)).not.toContain('__');
    }
  });

  it('converts bilingual database columns back to the exact form keys', () => {
    for (const column of localizedFields) {
      expect(adminColumnToField(column)).toBe(column);
    }
  });

  it('preserves optional empty English and French values during key mapping', () => {
    const input = { location_en: '', location_fr: '', description_en: '', description_fr: '' };
    const serialized = Object.fromEntries(
      Object.entries(input).map(([key, value]) => [adminFieldToColumn(key), value]),
    );
    const formValues = Object.fromEntries(
      Object.entries(serialized).map(([column, value]) => [adminColumnToField(column), value]),
    );

    expect(formValues).toEqual(input);
  });

  it('keeps existing non-localized camelCase and snake_case conversions', () => {
    expect(adminFieldToColumn('githubUrl')).toBe('github_url');
    expect(adminFieldToColumn('startDate')).toBe('start_date');
    expect(adminColumnToField('github_url')).toBe('githubUrl');
    expect(adminColumnToField('start_date')).toBe('startDate');
    expect(adminFieldToColumn('image_media_id')).toBe('image_media_id');
  });
});

describe('admin asset lifecycle', () => {
  const newAsset: UploadedAsset = { id: 'new-id', storagePath: 'admin/new.pdf' };

  it('keeps a successfully uploaded asset when the parent save succeeds', async () => {
    const cleanup = vi.fn().mockResolvedValue(undefined);
    const result = await withNewAssetCleanup(async register => {
      register(newAsset);
      return 'saved';
    }, cleanup);
    expect(result).toBe('saved');
    expect(cleanup).not.toHaveBeenCalled();
  });

  it('cleans only newly registered assets when a parent save fails', async () => {
    const cleanup = vi.fn().mockResolvedValue(undefined);
    const original = new Error('parent insert failed');
    let caught: unknown;
    try {
      await withNewAssetCleanup(async register => {
        register(newAsset);
        throw original;
      }, cleanup);
    } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(AssetLifecycleError);
    expect((caught as AssetLifecycleError).operationError).toBe(original);
    expect(cleanup).toHaveBeenCalledExactlyOnceWith(newAsset);
  });

  it('cleans an earlier upload when a later upload in the same operation fails', async () => {
    const cleanup = vi.fn().mockResolvedValue(undefined);
    const uploadFailure = new Error('second file upload failed');
    let caught: unknown;
    try {
      await withNewAssetCleanup(async register => {
        register(newAsset);
        throw uploadFailure;
      }, cleanup);
    } catch (error) { caught = error; }
    expect((caught as AssetLifecycleError).operationError).toBe(uploadFailure);
    expect(cleanup).toHaveBeenCalledExactlyOnceWith(newAsset);
  });

  it('cleans up the storage object when metadata insertion fails', async () => {
    const operationFailure = new Error('metadata insert failed');
    const upload = vi.fn().mockResolvedValue(undefined);
    const insertMetadata = vi.fn().mockRejectedValue(operationFailure);
    const cleanupStorage = vi.fn().mockResolvedValue(undefined);
    await expect(uploadWithMetadataCleanup(upload, insertMetadata, cleanupStorage)).rejects.toMatchObject({ operationError: operationFailure, cleanupErrors: [] });
    expect(upload).toHaveBeenCalledOnce();
    expect(cleanupStorage).toHaveBeenCalledOnce();
  });

  it('preserves the original save error and reports cleanup failure separately', async () => {
    const original = new Error('parent update failed');
    const cleanupFailure = new Error('storage unavailable');
    let caught: unknown;
    try {
      await withNewAssetCleanup(async register => {
        register(newAsset);
        throw original;
      }, async () => { throw cleanupFailure; });
    } catch (error) { caught = error; }
    expect((caught as AssetLifecycleError).operationError).toBe(original);
    expect((caught as AssetLifecycleError).cleanupErrors).toHaveLength(1);
    expect((caught as AssetLifecycleError).cleanupErrors[0]).toMatchObject({ message: 'admin/new.pdf: storage unavailable' });
  });

  it('does not clean up earlier existing assets when an edit fails', async () => {
    const existingAsset = { id: 'existing-id', storagePath: 'admin/existing.pdf' };
    const cleanup = vi.fn().mockResolvedValue(undefined);
    let caught: unknown;
    try {
      await withNewAssetCleanup(async register => {
        register(newAsset);
        throw new Error('edit failed');
      }, cleanup);
    } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(AssetLifecycleError);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(cleanup).not.toHaveBeenCalledWith(existingAsset);
  });

  it('deletes metadata before storage on media deletion', async () => {
    const order: string[] = [];
    await deleteMediaInSafeOrder(
      async () => false,
      async () => { order.push('metadata'); },
      async () => { order.push('storage'); },
    );
    expect(order).toEqual(['metadata', 'storage']);
  });

  it('retains storage when metadata deletion fails', async () => {
    const failure = new Error('database delete failed');
    const deleteStorage = vi.fn();
    await expect(deleteMediaInSafeOrder(async () => false, async () => { throw failure; }, deleteStorage)).rejects.toBe(failure);
    expect(deleteStorage).not.toHaveBeenCalled();
  });

  it('leaves only a recoverable storage orphan when storage deletion fails', async () => {
    const order: string[] = [];
    await expect(deleteMediaInSafeOrder(
      async () => false,
      async () => { order.push('metadata-deleted'); },
      async () => { order.push('storage-delete-failed'); throw new Error('storage unavailable'); },
    )).rejects.toThrow('storage unavailable');
    expect(order).toEqual(['metadata-deleted', 'storage-delete-failed']);
  });

  it('refuses to delete an asset that is already referenced', async () => {
    const deleteMetadata = vi.fn();
    const deleteStorage = vi.fn();
    await expect(deleteMediaInSafeOrder(async () => true, deleteMetadata, deleteStorage)).rejects.toThrow('still referenced');
    expect(deleteMetadata).not.toHaveBeenCalled();
    expect(deleteStorage).not.toHaveBeenCalled();
  });
});

describe('admin collection loading', () => {
  it('keeps successful collections loaded when one collection fails', async () => {
    const loaded: string[] = [];
    const failed = await loadCollectionsIndependently(['profile', 'projects', 'messages'], async collection => {
      if (collection === 'projects') throw new Error('query failure');
      loaded.push(collection);
    });
    expect(loaded).toEqual(['profile', 'messages']);
    expect(failed).toEqual(['projects']);
  });

  it('retries only a collection with an error when explicitly requested', async () => {
    const loaded = new Set(['profile']);
    const errors = new Set(['projects']);
    expect(shouldLoadCollection('projects', loaded, errors)).toBe(false);
    expect(shouldLoadCollection('projects', loaded, errors, true)).toBe(true);
    expect(shouldLoadCollection('profile', loaded, errors)).toBe(false);
  });

  it('maps authentication, permission, and database failures to safe messages', () => {
    expect(adminLoadError({ status: 401, code: 'PGRST301', message: 'token expired' })).toContain('session');
    expect(adminLoadError({ status: 403, code: '42501', message: 'private table RLS' })).toContain('Access');
    expect(adminLoadError({ code: '42P01', message: 'relation private_table missing' })).not.toContain('private_table');
  });
});

describe('admin contact messages', () => {
  it('persists message status with a status-only payload', async () => {
    const update = vi.fn().mockResolvedValue({ id: 'm-1', status: 'replied' });
    await updateMessageStatusOnly('replied', update);
    expect(update).toHaveBeenCalledExactlyOnceWith({ status: 'replied' });
  });

  it('rejects unsupported message statuses', async () => {
    await expect(updateMessageStatusOnly('deleted', async () => undefined)).rejects.toThrow('Invalid contact message status');
  });

  it('shows the subject in the message list, with a fallback when absent', () => {
    expect(messageSubject({ subject: 'Project inquiry' }, 'en')).toBe('Project inquiry');
    expect(messageSubject({ subject: '' }, 'fr')).toBe('Sans sujet');
  });

  it('reports unauthorized message updates without exposing database details', () => {
    const error = adminMessageUpdateError({ status: 403, code: '42501', message: 'contact_messages RLS denied' });
    expect(error).toContain('not authorized');
    expect(error).not.toContain('42501');
    expect(error).not.toContain('RLS');
  });
});
