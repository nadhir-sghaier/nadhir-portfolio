
export interface Project {
  id: string;
  title: {
    fr: string;
    en: string;
  };
  slug: string;
  description: {
    fr: string;
    en: string;
  };
  category?: { fr: string; en: string };
  image: string;
  imageMediaId?: string;
  technologies: string[];
  githubUrl?: string;
  demoUrl?: string;
  featured: boolean;
  status: 'draft' | 'published';
  order: number;
  createdAt?: string;
  updatedAt?: string;
}
