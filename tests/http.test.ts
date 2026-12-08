import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../src/app';

beforeAll(() => {
  process.env.JWT_SECRET = 'test-only-secret-that-is-long-enough-12345';
});

describe('HTTP security and error handling', () => {
  it('returns a successful health check without a database connection', async () => {
    const response = await request(app).get('/health');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ success: true, status: 'ok' });
  });

  it('rejects missing or invalid JWTs on protected group routes', async () => {
    expect((await request(app).get('/api/groups')).status).toBe(401);
    const response = await request(app).get('/api/groups').set('Authorization', 'Bearer not-a-valid-token');
    expect(response.status).toBe(401);
  });

  it('returns a client error for malformed JSON instead of a server error', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{ invalid json');
    expect(response.status).toBe(400);
    expect(response.body.message).toBe('Malformed JSON request body.');
  });
});
