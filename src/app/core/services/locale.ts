import { Injectable, signal } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';

export type Locale = 'en' | 'fr';

@Injectable({ providedIn: 'root' })
export class LocaleService {
  readonly locale = signal<Locale>(this.readInitialLocale());

  constructor(private readonly title: Title, private readonly meta: Meta) { this.applyDocumentLocale(this.locale()); }

  setPageMetadata(title: string, description: string): void {
    this.title.setTitle(title);
    this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ property: 'og:title', content: title }, 'property="og:title"');
    this.meta.updateTag({ property: 'og:description', content: description }, 'property="og:description"');
    this.meta.updateTag({ name: 'twitter:title', content: title });
    this.meta.updateTag({ name: 'twitter:description', content: description });
  }

  set(locale: Locale): void {
    this.locale.set(locale);
    this.applyDocumentLocale(locale);
    try { localStorage.setItem('portfolio-locale', locale); } catch { /* Locale still works without storage. */ }
  }

  toggle(): void { this.set(this.locale() === 'en' ? 'fr' : 'en'); }

  private readInitialLocale(): Locale {
    try {
      const saved = localStorage.getItem('portfolio-locale');
      if (saved === 'en' || saved === 'fr') return saved;
    } catch { /* Use English when storage is unavailable. */ }
    return 'en';
  }

  private applyDocumentLocale(locale: Locale): void {
    document.documentElement.lang = locale;
    this.setPageMetadata('Nadhir | Portfolio', locale === 'en' ? 'Nadhir’s portfolio.' : 'Le portfolio de Nadhir.');
  }
}
