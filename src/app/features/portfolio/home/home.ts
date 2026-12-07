import { Component, computed, effect, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LocaleService } from '../../../core/services/locale';
import { PortfolioDataService, PublicSkillCategory } from '../../../core/services/portfolio-data';
import { Skill } from '../../../core/models/skill';
import { SocialIcons } from '../../../shared/components/social-icons/social-icons';

@Component({ selector: 'app-home', imports: [RouterLink, SocialIcons], templateUrl: './home.html', styleUrl: './home.css' })
export class Home {
  readonly i18n = inject(LocaleService);
  readonly data = inject(PortfolioDataService);
  readonly categories = computed(() => this.data.skillCategories().filter(category => this.skillsFor(category).length > 0));
  readonly featuredProjects = computed(() => this.data.projects().filter(project => project.featured).slice(0, 2));
  readonly metadata = effect(() => {
    const locale = this.i18n.locale();
    const name = this.data.profile()?.name || 'Portfolio';
    const headline = this.data.text(this.data.profile()?.headline, locale);
    const bio = this.data.text(this.data.profile()?.bio, locale);
    const metadata = this.data.pageMetadata('home', locale, [name, headline].filter(Boolean).join(' | '), bio);
    this.i18n.setPageMetadata(metadata.title, metadata.description);
  });

  constructor() { void this.data.load(); }
  skillTitle(category: PublicSkillCategory): string { return this.data.text(category.name, this.i18n.locale()); }
  skillsFor(category: PublicSkillCategory): Skill[] { return this.data.skills().filter(skill => skill.category === category.slug); }
  profileText(): string { return this.data.text(this.data.profile()?.bio, this.i18n.locale()); }
  profileHeadline(): string { return this.data.text(this.data.profile()?.headline, this.i18n.locale()); }
  profileName(): string { return this.data.profile()?.name || (this.i18n.locale() === 'en' ? 'Portfolio' : 'Portfolio'); }
  location(): string { return this.data.text(this.data.profile()?.location, this.i18n.locale()); }
  dateRange(start: string, end?: string, current = false): string {
    const format = (value: string) => {
      const date = new Date(`${value}T00:00:00`);
      return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(this.i18n.locale(), { month: 'short', year: 'numeric' }).format(date);
    };
    const until = current ? (this.i18n.locale() === 'en' ? 'Present' : 'En cours') : end ? format(end) : '';
    return `${format(start)}${until ? ` — ${until}` : ''}`;
  }
}
