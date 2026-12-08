import { describe, expect, it } from 'vitest';
import { newInviteCode, messageSchema, registerSchema } from '../src/utils/validation';

describe('assignment input validation', () => {
  it('normalizes email addresses and enforces password length', () => {
    expect(registerSchema.parse({ name: '  Ada ', email: 'ADA@example.com', password: '12345678' })).toMatchObject({ name: 'Ada', email: 'ada@example.com' });
    expect(() => registerSchema.parse({ name: 'Ada', email: 'ada@example.com', password: 'short' })).toThrow();
  });

  it('rejects empty messages and messages longer than 1000 characters', () => {
    const groupId = '0123456789abcdef01234567';
    expect(() => messageSchema.parse({ groupId, content: '   ' })).toThrow();
    expect(() => messageSchema.parse({ groupId, content: 'x'.repeat(1001) })).toThrow();
    expect(messageSchema.parse({ groupId, content: ' hello ' }).content).toBe('hello');
  });

  it('creates unique URL-safe invite codes with sufficient entropy', () => {
    const first = newInviteCode();
    const second = newInviteCode();
    expect(first).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(second).not.toBe(first);
  });
});
