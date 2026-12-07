
export interface Certification {
  id: string;
  name: string;
  organization: string;
  credentialId?: string;
  credentialUrl?: string;
  issueDate: string;
  expirationDate?: string;
  doesNotExpire: boolean;
  image?: string;
  imageMediaId?: string;
  description?: {
    fr: string;
    en: string;
  };
  status: 'active' | 'inactive';
  order: number;
}
