import { UpperCasePipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AdminContentService } from '../../../core/services/admin-content';
import { CollectionKey } from '../admin-content';
import { LocaleService } from '../../../core/services/locale';

@Component({ selector: 'app-dashboard', imports: [UpperCasePipe, RouterLink], templateUrl: './dashboard.html', styleUrl: './dashboard.css' })
export class Dashboard {
  readonly i18n = inject(LocaleService);
  readonly data = inject(AdminContentService);
  readonly collectionCount = computed(() => Object.values(this.data.records()).reduce((sum, records) => sum + records.length, 0));
  readonly projectCount = computed(() => this.data.list('projects').length);
  readonly messageCount = computed(() => this.data.list('messages').filter(message => message.values['status'] === 'unread').length);
  readonly failedSections = computed(() => this.sections.filter(section => this.data.collectionErrors()[section.key as CollectionKey]));
  readonly sections = [
    { key: 'profile', en: 'Profile & About', fr: 'Profil & À propos', detailEn: 'Biography and profile details', detailFr: 'Biographie et profil', icon: '◉' },
    { key: 'skills', en: 'Skills', fr: 'Compétences et niveaux', detailEn: 'Skills and proficiency', detailFr: 'Compétences et niveaux', icon: '◇' },
    { key: 'skillCategories', en: 'Skill categories', fr: 'Catégories de compétences', detailEn: 'Bilingual skill taxonomy', detailFr: 'Taxonomie des compétences', icon: '▦' },
    { key: 'projects', en: 'Projects', fr: 'Projets', detailEn: 'Case studies and technology tags', detailFr: 'Études de cas et technologies', icon: '▧' },
    { key: 'experiences', en: 'Experience', fr: 'Expérience', detailEn: 'Employment and internships', detailFr: 'Emplois et stages', icon: '▤' },
    { key: 'education', en: 'Education', fr: 'Formation', detailEn: 'Study history', detailFr: 'Parcours de formation', icon: '⌑' },
    { key: 'certifications', en: 'Certifications', fr: 'Certifications', detailEn: 'Credentials and verification', detailFr: 'Diplômes et vérification', icon: '✳' },
    { key: 'media', en: 'CV & Media', fr: 'CV & Médias', detailEn: 'CV files and portfolio media', detailFr: 'CV et médias du portfolio', icon: '⇧' },
    { key: 'contact', en: 'Contact information', fr: 'Coordonnées', detailEn: 'Public contact and location', detailFr: 'Coordonnées et localisation', icon: '◎' },
    { key: 'socialLinks', en: 'Social links', fr: 'Réseaux sociaux', detailEn: 'Public profile URLs', detailFr: 'Liens de profils publics', icon: '↗' },
    { key: 'settings', en: 'Website settings', fr: 'Paramètres du site', detailEn: 'Public website configuration', detailFr: 'Configuration du site public', icon: '⚙' },
    { key: 'messages', en: 'Messages', fr: 'Messages', detailEn: 'Inbox and message statuses', detailFr: 'Boîte de réception et statuts', icon: '✉' },
  ];
  constructor() { void this.data.loadAll(); }
  retry(key: string): void { void this.data.retryCollection(key as CollectionKey); }
  sectionError(key: string): string { return this.data.collectionErrors()[key as CollectionKey] ?? ''; }
  dateLabel(): string { return new Intl.DateTimeFormat(this.i18n.locale() === 'en' ? 'en' : 'fr', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date()); }
}
