export interface SocialLink {
  id: string;
  platform: Platform;
  label_en: string;
  label_fr: string;
  url: string;
  status: 'active' | 'inactive';
  order: number;
  icon: string;
}
export type Platform = 
  | 'linkedin' 
  | 'github' 
  | 'facebook' 
  | 'instagram' 
  | 'whatsapp' 
  | 'x' 
  | 'youtube' 
  | 'website';

export function normalizeWhatsAppPhone(value: string): string | null {
  const input = value.trim();
  if (!input) return null;

  let phone = input;
  if (/^https?:\/\//i.test(input)) {
    try {
      const url = new URL(input);
      if (url.username || url.password) return null;
      if (url.hostname.toLowerCase() === 'wa.me') {
        const path = url.pathname.match(/^\/([^/]+)\/?$/);
        if (!path) return null;
        phone = decodeURIComponent(path[1]);
      } else if (url.hostname.toLowerCase() === 'api.whatsapp.com' && /^\/send\/?$/i.test(url.pathname)) {
        phone = url.searchParams.get('phone') ?? '';
      } else {
        return null;
      }
    } catch {
      return null;
    }
  }

  if (!/^[+\d().\s-]+$/.test(phone)) return null;
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 ? digits : null;
}

export function normalizeWhatsAppSocialUrl(value: string): string | null {
  const phone = normalizeWhatsAppPhone(value);
  return phone ? `https://wa.me/${phone}` : null;
}