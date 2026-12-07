
export interface Message {
  id: string;
  name: string;
  email: string;
  subject: string;
  content: string;
  status: 'unread' | 'read' | 'replied' | 'archived';
  createdAt: string;
}
