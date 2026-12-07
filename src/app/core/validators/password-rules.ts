export const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9\s]).{12,}$/;

export interface PasswordCriterion {
  readonly id: string;
  readonly labelFr: string;
  readonly labelEn: string;
  readonly test: (password: string) => boolean;
}

export const passwordCriteria: readonly PasswordCriterion[] = [
  { id: 'minLength', labelFr: '12 caractères minimum', labelEn: 'At least 12 characters', test: password => password.length >= 12 },
  { id: 'lowercase', labelFr: 'Une minuscule', labelEn: 'A lowercase letter', test: password => /[a-z]/.test(password) },
  { id: 'uppercase', labelFr: 'Une majuscule', labelEn: 'An uppercase letter', test: password => /[A-Z]/.test(password) },
  { id: 'number', labelFr: 'Un chiffre', labelEn: 'A number', test: password => /\d/.test(password) },
  { id: 'special', labelFr: 'Un caractère spécial', labelEn: 'A special character', test: password => /[^A-Za-z0-9\s]/.test(password) },
];

export function isStrongPassword(password: string): boolean {
  return passwordRegex.test(password);
}
