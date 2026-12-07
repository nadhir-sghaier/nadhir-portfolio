import { Component, computed, effect, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LocaleService } from '../../../core/services/locale';
import { PortfolioDataService } from '../../../core/services/portfolio-data';
import { SocialIcons } from '../../../shared/components/social-icons/social-icons';

@Component({ selector: 'app-about', imports: [RouterLink, SocialIcons], templateUrl: './about.html', styleUrl: './about.css' })
export class About {
  readonly i18n = inject(LocaleService);
  readonly data = inject(PortfolioDataService);
  readonly skillGroups = computed(() => this.data.skillCategories().map(category => ({
    category,
    names: this.data.skills().filter(skill => skill.category === category.slug).map(skill => skill.name).join(' · '),
  })).filter(group => !!group.names));
  readonly metadata = effect(() => {
    const locale = this.i18n.locale();
    const title = this.data.profile()?.name || (locale === 'en' ? 'About' : 'À propos');
    const description = this.data.text(this.data.profile()?.bio, locale);
    const metadata = this.data.pageMetadata('about', locale, title, description);
    this.i18n.setPageMetadata(metadata.title, metadata.description);
  });

  constructor() { void this.data.load(); }
  text(pair: { en: string; fr: string } | null | undefined): string { return this.data.text(pair, this.i18n.locale()); }
  name(): string { return this.data.profile()?.name || (this.i18n.locale() === 'en' ? 'About' : 'À propos'); }
  formatDate(value: string): string {
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(this.i18n.locale(), { month: 'short', year: 'numeric' }).format(date);
  }
  dateRange(start: string, end?: string, current = false): string {
    const until = current ? (this.i18n.locale() === 'en' ? 'Present' : 'En cours') : end ? this.formatDate(end) : '';
    return `${this.formatDate(start)}${until ? ` — ${until}` : ''}`;
  }
  employmentType(value: string): string {
    const labels: Record<string, { en: string; fr: string }> = {
      'full-time': { en: 'Full-time', fr: 'Temps plein' }, 'part-time': { en: 'Part-time', fr: 'Temps partiel' },
      internship: { en: 'Internship', fr: 'Stage' }, freelance: { en: 'Freelance', fr: 'Freelance' },
    };
    return labels[value]?.[this.i18n.locale()] ?? '';
  }
  openCv(event: Event): void {
    event.preventDefault();
    const profile = this.data.profile();
    if (!profile) return;
    const tab = globalThis.open('about:blank', '_blank');
    if (!tab) return;
    tab.opener = null;
    void (async () => {
      const url = profile.cvMediaId ? await this.data.refreshMediaAsset(profile.cvMediaId) : profile.cvUrl;
      if (url) tab.location.href = url;
      else tab.close();
    })();
  }
}
