import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { LocaleService } from '../../core/services/locale';
import { Auth } from '../../core/services/auth';
import { Router } from '@angular/router';

@Component({ selector: 'app-admin-layout', imports: [RouterLink, RouterLinkActive, RouterOutlet], templateUrl: './admin-layout.html', styleUrl: './admin-layout.css' })
export class AdminLayout {
  readonly i18n = inject(LocaleService);
  readonly auth = inject(Auth);
  private readonly router = inject(Router);
  async signOut(): Promise<void> {
    await this.auth.signOut();
    if (!this.auth.error()) await this.router.navigateByUrl('/auth/login');
  }
  readonly contentLinks = [
    { key: 'profile', en: 'Profile & About', fr: 'Profil & À propos', icon: '◉' },
    { key: 'skills', en: 'Skills', fr: 'Compétences', icon: '◇' },
    { key: 'skillCategories', en: 'Skill categories', fr: 'Catégories de compétences', icon: '▦' },
    { key: 'projects', en: 'Projects', fr: 'Projets', icon: '▧' },
    { key: 'experiences', en: 'Experience', fr: 'Expérience', icon: '▤' },
    { key: 'education', en: 'Education', fr: 'Formation', icon: '⌑' },
    { key: 'certifications', en: 'Certifications', fr: 'Certifications', icon: '✳' },
    { key: 'media', en: 'CV & Media', fr: 'CV & Médias', icon: '⇧' },
    { key: 'contact', en: 'Contact & Social', fr: 'Contact & Réseaux', icon: '◎' },
    { key: 'socialLinks', en: 'Social links', fr: 'Réseaux sociaux', icon: '↗' },
    { key: 'settings', en: 'Website settings', fr: 'Paramètres du site', icon: '⚙' },
    { key: 'messages', en: 'Messages', fr: 'Messages', icon: '✉' },
  ];
}
