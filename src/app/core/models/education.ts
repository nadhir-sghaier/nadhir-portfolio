
export interface Education {
  id: string;
  institution: string;
  degree: {
    fr: string;
    en: string;
  };
  field: {
    fr: string;
    en: string;
  };
  description?: {
    fr: string;
    en: string;
  };
  location?: string;
  startDate: string;
  endDate?: string;
  current: boolean;
  logo?: string;
  logoMediaId?: string;
  status: 'active' | 'inactive';
  order: number;
}
