
export interface Experience {
  id: string;
  company: string;
  position: {
    fr: string;
    en: string;
  };
  description: {
    fr: string;
    en: string;
  };
  location?: string;
  employmentType: 'full-time' | 'part-time' | 'internship' | 'freelance';
  startDate: string;
  endDate?: string;
  current: boolean;
  logo?: string;
  logoMediaId?: string;
  technologies: string[];
  status: 'active' | 'inactive';
  order: number;
}
