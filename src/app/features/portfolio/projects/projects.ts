import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LocaleService } from '../../../core/services/locale';
import { Project } from '../../../core/models/project';
import { PortfolioDataService } from '../../../core/services/portfolio-data';

@Component({ selector: 'app-projects', imports: [RouterLink], templateUrl: './projects.html', styleUrl: './projects.css' })
export class Projects {
  readonly i18n = inject(LocaleService);
  readonly data = inject(PortfolioDataService);
  readonly metadata = effect(() => {
    const locale = this.i18n.locale();
    const metadata = this.data.pageMetadata('projects', locale, locale === 'en' ? 'Projects' : 'Projets', this.data.settingText('projects.intro', locale));
    this.i18n.setPageMetadata(metadata.title, metadata.description);
  });
  get projects(): Project[] { return this.data.projects(); }
  readonly selectedTechnology = signal('all');
  readonly technologies = computed(() => ['all', ...new Set(this.projects.flatMap(project => project.technologies))]);
  readonly visibleProjects = computed(() => this.selectedTechnology() === 'all' ? this.projects : this.projects.filter(project => project.technologies.includes(this.selectedTechnology())));
  projectTitle(project: Project): string { return this.data.text(project.title, this.i18n.locale()); }
  projectDescription(project: Project): string { return this.data.text(project.description, this.i18n.locale()); }
  projectCategory(project: Project): string { return this.data.text(project.category, this.i18n.locale()); }
  constructor() { void this.data.load(); }
}
