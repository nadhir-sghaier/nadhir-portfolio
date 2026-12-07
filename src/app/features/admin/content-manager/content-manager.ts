import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { AbstractControl, FormControl, FormRecord, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AdminContentService, AssetLifecycleError, UploadedAsset, formatAdminError, withNewAssetCleanup } from '../../../core/services/admin-content';
import { normalizeWhatsAppPhone } from '../../../core/models/social-link';
import { COLLECTIONS, CollectionKey, AdminField, AdminRecord, messageSubject } from '../admin-content';
import { LocaleService } from '../../../core/services/locale';

export function normalizeOptionalProjectUrl(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return '';
  if (/\s/.test(trimmed) || trimmed.startsWith('//')) throw new TypeError('Enter a valid URL.');

  const hasHttpProtocol = /^https?:\/\//i.test(trimmed);
  const looksLikeOtherProtocol = !hasHttpProtocol && /^[a-z][a-z\d+.-]*:/i.test(trimmed)
    && !/^[a-z0-9.-]+:\d+(?:\/|$)/i.test(trimmed);
  if (looksLikeOtherProtocol) throw new TypeError('Enter a valid HTTP or HTTPS URL.');

  const protocolLess = !hasHttpProtocol;
  const candidate = protocolLess ? `https://${trimmed}` : trimmed;
  if (/^https?:\/\/https?:\/\//i.test(candidate)) throw new TypeError('Enter a valid URL.');
  try {
    const parsed = new URL(candidate);
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) throw new TypeError('Enter a valid URL.');
  } catch {
    throw new TypeError('Enter a valid URL.');
  }
  return protocolLess ? candidate : trimmed;
}

export function optionalProjectUrlValidator(control: AbstractControl): ValidationErrors | null {
  try {
    normalizeOptionalProjectUrl(typeof control.value === 'string' ? control.value : '');
    return null;
  } catch {
    return { url: true };
  }
}

export function projectSlugValidator(control: AbstractControl): ValidationErrors | null {
  return typeof control.value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(control.value)
    ? null : { projectSlug: true };
}

export function projectTitleLengthValidator(control: AbstractControl): ValidationErrors | null {
  const actual = typeof control.value === 'string' ? control.value.trim().length : 0;
  return actual <= 180 ? null : { projectTitleTooLong: { max: 180, actual } };
}

export function projectTechnologiesValidator(control: AbstractControl): ValidationErrors | null {
  const count = typeof control.value === 'string'
    ? control.value.split(',').map(item => item.trim()).filter(Boolean).length : 0;
  return count <= 30 ? null : { tooManyTechnologies: { max: 30, actual: count } };
}

export function allowedStatusValidator(options: readonly string[]) {
  return (control: AbstractControl): ValidationErrors | null => options.includes(String(control.value))
    ? null : { invalidStatus: true };
}

export function normalizeSocialUrl(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed || /\s/.test(trimmed)) throw new TypeError('Enter a valid URL.');
  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
      throw new TypeError('Enter a valid URL.');
    }
    return parsed.href;
  } catch {
    throw new TypeError('Enter a valid URL.');
  }
}

export function socialUrlValidator(control: AbstractControl): ValidationErrors | null {
  try {
    normalizeSocialUrl(typeof control.value === 'string' ? control.value : '');
    return null;
  } catch {
    return { url: true };
  }
}

export function whatsappPhoneValidator(control: AbstractControl): ValidationErrors | null {
  return typeof control.value === 'string' && normalizeWhatsAppPhone(control.value)
    ? null : { whatsappPhone: true };
}

export class WhatsAppSocialPhoneError extends Error {}

const WHATSAPP_SETTING_KEYS = new Set(['whatsapp_phone', 'whatsapp_message_fr', 'whatsapp_message_en', 'whatsapp_enabled']);

export class WhatsAppSettingValidationError extends Error {}

export function normalizeWhatsAppSetting(values: Record<string, string>, locale: 'en' | 'fr'): void {
  const key = values['settingKey'];
  if (!WHATSAPP_SETTING_KEYS.has(key)) return;

  let value: unknown;
  try {
    value = JSON.parse(values['value']);
  } catch {
    throw new WhatsAppSettingValidationError(locale === 'en' ? 'Enter a valid JSON value for this WhatsApp setting.' : 'Saisissez une valeur JSON valide pour ce paramètre WhatsApp.');
  }

  if (key === 'whatsapp_phone') {
    const phone = typeof value === 'string' ? value.trim() : '';
    const digits = phone.replace(/\D/g, '');
    if (!/^[+\d().\s-]+$/.test(phone) || digits.length < 7 || digits.length > 15) {
      throw new WhatsAppSettingValidationError(locale === 'en'
        ? 'Enter a WhatsApp number with its country code (7–15 digits).'
        : 'Saisissez un numéro WhatsApp avec son indicatif de pays (7 à 15 chiffres).');
    }
  } else if (key === 'whatsapp_enabled' && typeof value !== 'boolean') {
    throw new WhatsAppSettingValidationError(locale === 'en'
      ? 'Use the JSON boolean true or false for whatsapp_enabled.'
      : 'Utilisez la valeur booléenne JSON true ou false pour whatsapp_enabled.');
  } else if (key !== 'whatsapp_enabled' && (typeof value !== 'string' || !value.trim())) {
    throw new WhatsAppSettingValidationError(locale === 'en'
      ? 'Enter a non-empty JSON string for the WhatsApp message.'
      : 'Saisissez une chaîne JSON non vide pour le message WhatsApp.');
  }

  values['isPublic'] = 'Yes';
}

@Component({ selector: 'app-content-manager', imports: [ReactiveFormsModule, DatePipe], templateUrl: './content-manager.html', styleUrl: './content-manager.css' })
export class ContentManager {
  readonly i18n = inject(LocaleService);
  readonly data = inject(AdminContentService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly collection = signal<CollectionKey>('profile');
  readonly config = computed(() => COLLECTIONS[this.collection()]);
  readonly query = signal('');
  readonly statusFilter = signal('all');
  readonly sort = signal('newest');
  readonly editingId = signal<string | null>(null);
  readonly editorOpen = signal(false);
  readonly viewingMessage = signal<AdminRecord | null>(null);
  readonly attachmentLoading = signal(false);
  readonly fileNames = signal<Record<string, string>>({});
  readonly selectedFiles = signal<Record<string, File>>({});
  form = new FormRecord<FormControl<string>>({});
  readonly records = computed(() => {
    const q = this.query().trim().toLowerCase();
    return [...this.data.list(this.collection())]
      .filter(record => this.statusFilter() === 'all' || (record.values['status'] ?? '') === this.statusFilter())
      .filter(record => !q || Object.values(record.values).some(value => value.toLowerCase().includes(q)))
      .sort((a, b) => this.sort() === 'oldest' ? a.createdAt.localeCompare(b.createdAt) : this.sort() === 'az' ? this.label(a).localeCompare(this.label(b)) : b.createdAt.localeCompare(a.createdAt));
  });

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const key = params.get('collection') as CollectionKey | null;
      if (key && key in COLLECTIONS) { this.collection.set(key); this.query.set(''); this.statusFilter.set('all'); this.sort.set('newest'); this.closeEditor(); void this.loadRecords(); }
      else if (key) void this.router.navigateByUrl('/admin');
    });
  }

  language(): 'en' | 'fr' { return this.i18n.locale(); }
  isSingleton(): boolean { return this.collection() === 'profile' || this.collection() === 'contact'; }
  t(value: { en: string; fr: string }): string { return value[this.language()]; }
  fields(): AdminField[] { return this.config().fields; }
  count(): number { return this.data.list(this.collection()).length; }
  label(record: { values: Record<string, string> }): string {
    const values = record.values;
    return values['name'] || values[`title_${this.language()}`] || values['title_en'] || values['title_fr'] || values['title'] || values['settingKey'] || values['slug'] || values['company'] || values['institution'] || values['organization'] || values['email'] || values['kind'] || this.t(this.config().singular);
  }
  sublabel(record: { values: Record<string, string> }): string {
    if (this.collection() === 'messages') return messageSubject(record.values, this.language());
    const v = record.values;
    return v[`headline_${this.language()}`] || v[`position_${this.language()}`] || v[`description_${this.language()}`] || v[`bio_${this.language()}`] || v['category'] || v['email'] || v['subject'] || v['institution'] || v['organization'] || v['kind'] || '';
  }
  async loadRecords(): Promise<void> { try { await this.data.load(this.collection()); } catch { /* Error is exposed by the data service. */ } }
  async retryLoad(): Promise<void> { await this.data.retryCollection(this.collection()); }
  async openAsset(record: { values: Record<string, string> }): Promise<void> {
    if (!record.values['file']) return;
    this.data.loading.set(true);
    const tab = globalThis.open('about:blank', '_blank');
    if (!tab) { this.data.error.set(this.language() === 'en' ? 'Allow pop-ups to open this file.' : 'Autorisez les fenêtres pop-up pour ouvrir ce fichier.'); this.data.loading.set(false); return; }
    tab.opener = null;
    try { const url = await this.data.signedAssetUrl(record.values['file']); tab.location.href = url; }
    catch (error) { this.data.error.set(formatAdminError(error, this.language())); }
    finally { this.data.loading.set(false); }
  }
  openCreate(): void { this.editingId.set(null); this.fileNames.set({}); this.selectedFiles.set({}); this.form = this.buildForm(); this.editorOpen.set(true); this.data.clearFeedback(); }
  openEdit(id: string): void {
    const record = this.data.list(this.collection()).find(item => item.id === id);
    if (!record) return;
    const values = { ...record.values };
    if (this.collection() === 'socialLinks' && values['platform']?.toLowerCase() === 'whatsapp') {
      values['url'] = normalizeWhatsAppPhone(values['url']) ?? values['url'];
    }
    this.editingId.set(id); this.fileNames.set({}); this.selectedFiles.set({}); this.form = this.buildForm(values); this.editorOpen.set(true); this.data.clearFeedback();
  }
  openMessage(record: AdminRecord): void { this.viewingMessage.set(record); this.data.clearFeedback(); }
  closeMessage(): void { this.viewingMessage.set(null); }
  async downloadMessageAttachment(record: AdminRecord): Promise<void> {
    const path = record.values['attachmentPath'];
    if (!path) return;
    this.attachmentLoading.set(true);
    try {
      const url = await this.data.signedContactAttachmentUrl(path);
      globalThis.open(url, '_blank', 'noopener,noreferrer');
    } catch (error) { this.data.error.set(formatAdminError(error, this.language())); }
    finally { this.attachmentLoading.set(false); }
  }
  closeEditor(): void { this.editorOpen.set(false); this.editingId.set(null); this.fileNames.set({}); this.selectedFiles.set({}); }
  hasError(key: string): boolean { const control = this.form.controls[key]; return !!control && control.touched && control.invalid; }
  validationMessage(key: string, field: AdminField): string {
    const control = this.form.controls[key];
    if (control?.hasError('required')) return this.language() === 'en' ? 'This field is required.' : 'Ce champ est obligatoire.';
    if (control?.hasError('projectSlug')) return this.language() === 'en'
      ? 'Use lowercase letters and numbers separated by single hyphens.'
      : 'Utilisez des minuscules et des chiffres séparés par des traits d’union simples.';
    if (control?.hasError('projectTitleTooLong')) return this.language() === 'en'
      ? 'Project titles must be 180 characters or fewer.'
      : 'Les titres du projet doivent contenir 180 caractères maximum.';
    if (control?.hasError('tooManyTechnologies')) return this.language() === 'en'
      ? 'Enter no more than 30 technologies.'
      : 'Saisissez 30 technologies maximum.';
    if (control?.hasError('invalidStatus')) return this.language() === 'en'
      ? 'Choose a valid publication status.'
      : 'Choisissez un statut de publication valide.';
    if (control?.hasError('whatsappPhone')) return this.language() === 'en'
      ? 'Enter an international phone number with 7–15 digits, for example +216 12 345 678.'
      : 'Saisissez un numéro international de 7 à 15 chiffres, par exemple +216 12 345 678.';
    if (field.type === 'url' && (control?.hasError('url') || control?.hasError('pattern'))) return this.language() === 'en'
      ? 'Enter a valid URL, such as github.com/user/project.'
      : 'Saisissez une URL valide, par exemple github.com/user/project.';
    return this.language() === 'en' ? 'Enter a valid value.' : 'Saisissez une valeur valide.';
  }
  onFieldChange(key: string, value: string): void {
    if (this.collection() !== 'socialLinks' || key !== 'platform') return;
    const url = this.form.controls['url'];
    if (!url) return;
    url.setValidators([
      Validators.required,
      Validators.pattern(/\S/),
      value.toLowerCase() === 'whatsapp' ? whatsappPhoneValidator : socialUrlValidator,
    ]);
    url.updateValueAndValidity({ emitEvent: false });
  }
  onFileChange(event: Event, key: string): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'application/pdf'];
    if (!allowed.includes(file.type) || file.size > 15 * 1024 * 1024) {
      this.data.error.set(this.language() === 'en' ? 'Choose a PDF or supported image up to 15 MB.' : 'Choisissez un PDF ou une image prise en charge de 15 Mo maximum.');
      (event.target as HTMLInputElement).value = '';
      return;
    }
    this.fileNames.update(files => ({ ...files, [key]: file.name }));
    this.selectedFiles.update(files => ({ ...files, [key]: file }));
    this.data.clearFeedback();
    this.form.controls[key]?.setValue(file.name);
  }
  async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.data.loading.set(true);
    try {
      const values: Record<string, string> = {};
      for (const [key, control] of Object.entries(this.form.controls)) values[key] = control.value;
      if (this.config().statusOptions?.length) values['status'] = values['status'] || this.config().statusOptions![0];
      if (this.collection() === 'settings') normalizeWhatsAppSetting(values, this.language());
      if (this.collection() === 'projects') {
        values['githubUrl'] = normalizeOptionalProjectUrl(values['githubUrl']);
        values['demoUrl'] = normalizeOptionalProjectUrl(values['demoUrl']);
      }
      if (this.collection() === 'socialLinks') {
        if (values['platform'].toLowerCase() === 'whatsapp') {
          const phone = normalizeWhatsAppPhone(values['url']);
          if (!phone) throw new WhatsAppSocialPhoneError(this.language() === 'en'
            ? 'Enter an international phone number with 7–15 digits, for example +216 12 345 678.'
            : 'Saisissez un numéro international de 7 à 15 chiffres, par exemple +216 12 345 678.');
          values['url'] = `https://wa.me/${phone}`;
        } else values['url'] = normalizeSocialUrl(values['url']);
      }
      const selected = this.selectedFiles();
      if (this.collection() === 'media') {
        const file = selected['file'];
        if (!file && !this.editingId()) throw new Error(this.language() === 'en' ? 'Choose a file to upload.' : 'Choisissez un fichier à envoyer.');
        if (file) {
          const assetType = ({ 'CV / résumé': 'cv', 'Portrait': 'profile_image', 'Project image': 'project_image', 'Other': 'other' } as Record<string, string>)[values['kind']] ?? 'other';
          await this.data.uploadAsset(file, assetType, values['title'], values['alt'], values['alt'], values['status'], values['notes']);
          await this.data.load('media');
          this.data.notice.set(this.language() === 'en' ? 'File uploaded and saved to Supabase.' : 'Fichier envoyé et enregistré dans Supabase.');
        } else await this.data.updateAsset(this.editingId()!, values);
      } else {
        let uploadedAssets: UploadedAsset[] = [];
        await withNewAssetCleanup(async register => {
          for (const [key, file] of Object.entries(selected)) {
            const kind = key === 'avatar' ? 'profile_image' : key === 'cv' ? 'cv' : key === 'logo' ? (this.collection() === 'education' ? 'education_logo' : 'experience_logo') : key === 'image' ? (this.collection() === 'certifications' ? 'certification_image' : 'project_image') : 'other';
            const title = values['name'] || values['title_en'] || values['company'] || values['institution'] || file.name;
            const asset = await this.data.uploadAsset(file, kind, title, values[`alt_${this.language()}`] || '', values[`alt_${this.language()}`] || '', 'draft');
            register(asset);
            uploadedAssets.push(asset);
            values[key] = asset.id;
          }
          await this.data.save(this.collection(), values, this.editingId() ?? undefined);
          return true;
        }, asset => this.data.cleanupUploadedAsset(asset));
        const published = ['published','active'].includes(values['status'] ?? '');
        for (const asset of uploadedAssets) await this.data.setAssetPublication(asset.id, published);
      }
      this.closeEditor();
    } catch (error) {
      if (error instanceof AssetLifecycleError) {
        this.data.error.set(formatAdminError(error.operationError, this.language()));
        if (error.cleanupErrors.length) {
          this.data.notice.set(this.language() === 'en' ? 'The save failed and cleanup of a newly uploaded file also failed. Contact support before retrying.' : 'L’enregistrement a échoué et le nettoyage du nouveau fichier a également échoué. Contactez le support avant de réessayer.');
        }
      } else if (error instanceof WhatsAppSettingValidationError || error instanceof WhatsAppSocialPhoneError) this.data.error.set(error.message);
      else this.data.error.set(formatAdminError(error, this.language()));
    } finally { this.data.loading.set(false); }
  }
  async remove(id: string): Promise<void> {
    const prompt = this.language() === 'en' ? 'Permanently delete this Supabase record?' : 'Supprimer définitivement cet élément de Supabase ?';
    if (globalThis.confirm(prompt)) { this.data.loading.set(true); try { await this.data.remove(this.collection(), id); } catch { /* Error is exposed by the data service. */ } finally { this.data.loading.set(false); } }
  }
  async updateStatus(id: string, status: string): Promise<void> {
    const record = this.data.list(this.collection()).find(item => item.id === id);
    if (record) {
      this.data.loading.set(true);
      try {
        if (this.collection() === 'messages') {
          await this.data.updateMessageStatus(id, status);
        } else {
          await this.data.save(this.collection(), { ...record.values, status }, id);
          const mediaKeys = ['avatar','cv','image','logo'];
          const mediaIds = mediaKeys.map(key => record.values[key]).filter((value): value is string => !!value && /^[0-9a-f-]{36}$/i.test(value));
          for (const assetId of mediaIds) await this.data.setAssetPublication(assetId, ['published','active'].includes(status));
        }
      } catch { /* The data service exposes a safe action error. */ }
      finally { this.data.loading.set(false); }
    }
  }

  private buildForm(values: Record<string, string> = {}): FormRecord<FormControl<string>> {
    const controls: Record<string, FormControl<string>> = {};
    for (const field of this.fields()) {
      const keys = field.localized ? [`${field.key}_en`, `${field.key}_fr`] : [field.key];
      const validators = [];
      if (field.required) validators.push(Validators.required, Validators.pattern(/\S/));
      if (this.collection() === 'projects') {
        if (field.key === 'slug') validators.push(projectSlugValidator);
        if (field.key === 'title') validators.push(projectTitleLengthValidator);
        if (field.key === 'technologies') validators.push(projectTechnologiesValidator);
      }
      if (field.type === 'email') validators.push(Validators.email);
      if (field.type === 'url') {
        if (this.collection() === 'projects' && ['githubUrl', 'demoUrl'].includes(field.key)) validators.push(optionalProjectUrlValidator);
        else if (this.collection() === 'socialLinks') {
          validators.push(values['platform']?.toLowerCase() === 'whatsapp' ? whatsappPhoneValidator : socialUrlValidator);
        }
        else validators.push(Validators.pattern(/^https?:\/\/.+/i));
      }
      if (field.type === 'number' && field.key === 'level') validators.push(Validators.min(0), Validators.max(100));
      if (this.collection() === 'settings' && field.key === 'settingKey') validators.push(Validators.pattern(/^[a-z][a-z0-9_.-]+$/));
      if (this.collection() === 'skillCategories' && field.key === 'slug') validators.push(Validators.pattern(/^(frontend|backend|mobile|database|tools|other)$/));
      for (const key of keys) controls[key] = new FormControl(values[key] ?? '', { nonNullable: true, validators });
    }
    if (this.config().statusOptions?.length) controls['status'] = new FormControl(values['status'] ?? this.config().statusOptions![0], {
      nonNullable: true,
      validators: [Validators.required, ...(this.collection() === 'projects' ? [allowedStatusValidator(this.config().statusOptions!)] : [])],
    });
    return new FormRecord(controls);
  }
}
