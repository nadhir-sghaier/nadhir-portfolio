import { describe, expect, it } from 'vitest';
import { isStrongPassword, passwordCriteria } from './password-rules';

describe('password rules', () => {
  it('accepts a password meeting every existing criterion', () => {
    const password = 'Password123!';
    expect(isStrongPassword(password)).toBe(true);
    expect(passwordCriteria.every(criterion => criterion.test(password))).toBe(true);
  });

  it.each([
    ['minLength', 'Pass1!'],
    ['lowercase', 'PASSWORD123!'],
    ['uppercase', 'password123!'],
    ['number', 'PasswordAbc!'],
    ['special', 'Password1234'],
  ])('rejects a password that fails the %s criterion', (criterionId, password) => {
    expect(passwordCriteria.find(criterion => criterion.id === criterionId)?.test(password)).toBe(false);
    expect(isStrongPassword(password)).toBe(false);
  });
});
