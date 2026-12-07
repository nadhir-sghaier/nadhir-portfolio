import { Component, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LocaleService } from '../../../core/services/locale';
import { Project } from '../../../core/models/project';
import { PortfolioDataService, projectBySlug } from '../../../core/services/portfolio-data';

@Component({ selector: 'app-project-detail', imports: [RouterLink], templateUrl: './project-detail.html', styleUrl: './project-detail.css' })
export class ProjectDetail {
  readonly i18n = inject(LocaleService);
  readonly data = inject(PortfolioDataService);
  readonly route = inject(ActivatedRoute);
  readonly slug = signal(this.route.snapshot.paramMap.get('slug'));
  readonly metadata = effect(() => {
    const locale = this.i18n.locale();
    const title = this.project ? this.data.text(this.project.title, locale) : (locale === 'en' ? 'Project details' : 'Détails du projet');
    const description = this.project ? this.data.text(this.project.description, locale) : '';
    const metadata = this.data.pageMetadata('project', locale, title, description);
    this.i18n.setPageMetadata(metadata.title, metadata.description);
  });
  get projects(): Project[] { return this.data.projects(); }
  get project(): Project | undefined { return projectBySlug(this.projects, this.slug()); }
  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(params => this.slug.set(params.get('slug')));
    void this.data.load();
  }
}
