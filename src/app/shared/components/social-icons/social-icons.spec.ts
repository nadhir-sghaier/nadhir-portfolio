import { describe, expect, it } from 'vitest';
import { PublicSocialLink } from '../../../core/services/portfolio-data';
import { prepareSocialIconItems } from './social-icons';

const link = (platform: string, label: { en: string; fr: string }, url: string): PublicSocialLink => ({ platform, label, url });

describe('social icon link preparation', () => {
  it('uses the localized label and drops unsafe and duplicate URLs', () => {
    const items = prepareSocialIconItems([
      link('linkedin', { en: 'LinkedIn', fr: 'Mon profil' }, 'https://linkedin.example/me'),
      link('github', { en: 'GitHub', fr: 'Code' }, 'https://github.example/me'),
      link('website', { en: 'Site', fr: 'Site' }, 'javascript:alert(1)'),
      link('website', { en: 'Duplicate', fr: 'Doublon' }, 'https://linkedin.example/me'),
    ], 'fr');

    expect(items).toEqual([
      { platform: 'linkedin', label: 'Mon profil', url: 'https://linkedin.example/me', isWhatsAppCta: false },
      { platform: 'github', label: 'Code', url: 'https://github.example/me', isWhatsAppCta: false },
    ]);
  });

  it('includes the WhatsApp CTA once and ignores malformed external links', () => {
    const whatsappUrl = 'https://wa.me/123456789?text=Bonjour';
    const items = prepareSocialIconItems([
      link('whatsapp', { en: 'WhatsApp', fr: 'WhatsApp' }, whatsappUrl),
      link('website', { en: 'Bad link', fr: 'Lien invalide' }, 'https://'),
    ], 'en', whatsappUrl);

    expect(items).toEqual([
      { platform: 'whatsapp', label: 'WhatsApp', url: whatsappUrl, isWhatsAppCta: true },
    ]);
  });
});
