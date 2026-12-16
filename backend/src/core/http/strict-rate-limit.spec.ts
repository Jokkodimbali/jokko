import { Controller, Get, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { StrictRateLimit } from './strict-rate-limit';

@Controller('probe')
class ProbeController {
  @Get('strict')
  @StrictRateLimit(2)
  strict() {
    return { ok: true };
  }

  @Get('ignored')
  @Throttle({ default: { limit: 2, ttl: 60_000 } })
  ignored() {
    return { ok: true };
  }
}

describe('StrictRateLimit', () => {
  let app: INestApplication;

  beforeAll(async () => {
    // Same named throttlers as CoreModule: there is no `default` one.
    const moduleRef = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([
          { name: 'short', ttl: 1_000, limit: 100 },
          { name: 'medium', ttl: 60_000, limit: 1_200 },
          { name: 'long', ttl: 600_000, limit: 10_000 },
        ]),
      ],
      controllers: [ProbeController],
      providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 429 once the per-route limit is exceeded', async () => {
    const server = app.getHttpServer();

    await request(server).get('/probe/strict').expect(200);
    await request(server).get('/probe/strict').expect(200);
    await request(server).get('/probe/strict').expect(429);
  });

  it('shows why the old decorator never protected anything', async () => {
    const server = app.getHttpServer();

    // `default` is not a registered throttler name, so this limit is ignored.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await request(server).get('/probe/ignored').expect(200);
    }
  });
});
