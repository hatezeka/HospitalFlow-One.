import { Test, TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';

describe('Application endpoints', () => {
  let app: INestApplication<App>;
  let query: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    query = vi
      .spyOn(Pool.prototype, 'query')
      .mockRejectedValue(new Error('isolated mock'));
    const settings = validateConfig({
      NODE_ENV: 'test',
      SUPABASE_URL: 'http://127.0.0.1:54321',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      TEST_DATABASE_URL: 'postgresql://127.0.0.1/hospitalflow_test',
    });
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AppConfig)
      .useValue({ settings })
      .compile();
    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    try {
      await app?.close();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('keeps the root endpoint response', async () => {
    await request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('keeps liveness independent of the database', async () => {
    const response = await request(app.getHttpServer())
      .get('/health')
      .expect(200);
    expect(response.body).toEqual({
      status: 'ok',
      service: 'hospitalflow-one-api',
      timestamp: expect.any(String),
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('returns readiness only after a successful SQL probe', async () => {
    query.mockResolvedValue({ rows: [{ allowed: true, writable: true }] });
    await request(app.getHttpServer()).get('/health/ready').expect(200, {
      status: 'ready',
      database: 'available',
    });
    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining('pg_catalog.row_security_active'),
        values: ['hospitalflow_runtime'],
        query_timeout: 1500,
      }),
    );
  });

  it('declines readiness when the runtime database is read-only', async () => {
    query.mockResolvedValue({ rows: [{ allowed: true, writable: false }] });
    await request(app.getHttpServer()).get('/health/ready').expect(503, {
      status: 'unavailable',
      database: 'unavailable',
    });
  });

  it('returns a sanitized 503 when the database query fails', async () => {
    await request(app.getHttpServer()).get('/health/ready').expect(503, {
      status: 'unavailable',
      database: 'unavailable',
    });
    await request(app.getHttpServer()).get('/health').expect(200);
  });

  it('returns a bounded 503 while a database query is stalled', async () => {
    query.mockReturnValue(new Promise(() => {}));
    await request(app.getHttpServer())
      .get('/health/ready')
      .timeout(2500)
      .expect(503, {
        status: 'unavailable',
        database: 'unavailable',
      });
  });
});
