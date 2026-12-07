import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { PortfolioLocale, PublicSocialLink } from '../../../core/services/portfolio-data';

export interface SocialIconItem {
  platform: string;
  label: string;
  url: string;
  isWhatsAppCta: boolean;
}

export function normalizeExternalSocialUrl(value: string): string | null {
  if (!value || /\s/.test(value)) return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

function platformLabel(platform: string, locale: PortfolioLocale): string {
  const known: Record<string, string> = {
    linkedin: 'LinkedIn',
    github: 'GitHub',
    facebook: 'Facebook',
    instagram: 'Instagram',
    whatsapp: 'WhatsApp',
    x: 'X',
    youtube: 'YouTube',
    website: locale === 'en' ? 'Website' : 'Site web',
  };
  return known[platform.toLowerCase()] ?? platform.replace(/[-_]/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());
}

export function prepareSocialIconItems(
  links: readonly PublicSocialLink[],
  locale: PortfolioLocale,
  whatsappUrl = '',
): SocialIconItem[] {
  const items: SocialIconItem[] = [];
  const seen = new Set<string>();
  const add = (platform: string, label: string, value: string, isWhatsAppCta: boolean): void => {
    const url = normalizeExternalSocialUrl(value);
    if (!url || seen.has(url)) return;
    seen.add(url);
    items.push({ platform, label, url, isWhatsAppCta });
  };

  add('whatsapp', 'WhatsApp', whatsappUrl, true);
  for (const link of links) {
    const platform = link.platform.toLowerCase();
    add(platform, link.label[locale].trim() || platformLabel(platform, locale), link.url, false);
  }
  return items;
}

@Component({
  selector: 'app-social-icons',
  templateUrl: './social-icons.html',
  styleUrl: './social-icons.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SocialIcons {
  readonly links = input<readonly PublicSocialLink[]>([]);
  readonly locale = input<PortfolioLocale>('en');
  readonly whatsappUrl = input('');
  readonly items = computed(() => prepareSocialIconItems(this.links(), this.locale(), this.whatsappUrl()));
}