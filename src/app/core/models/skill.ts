
export interface Skill {
  id: string;
  name: string;
  category: 'frontend' | 'backend' | 'mobile' | 'database' | 'tools' | 'other';
  description?: { en: string; fr: string };
  icon?: string;
  level: number;
  featured: boolean;
  status: 'active' | 'inactive';
  order: number;
  createdAt?: string;
  updatedAt?: string;
}
