import {
  buildCorsOptionsFromValues,
  effectiveCorsOrigins,
} from './cors.config';

describe('buildCorsOptionsFromValues', () => {
  it('allows only configured frontend origins', () => {
    expect(
      buildCorsOptionsFromValues({
        nodeEnv: 'production',
        corsOrigins: 'https://jokko.app, https://admin.jokko.app',
      }),
    ).toEqual({
      origin: ['https://jokko.app', 'https://admin.jokko.app'],
      credentials: true,
    });
  });

  it('allows every origin when the wildcard marker is configured', () => {
    expect(
      buildCorsOptionsFromValues({
        nodeEnv: 'production',
        corsOrigins: '*',
      }),
    ).toEqual({
      origin: true,
      credentials: true,
    });
  });

  it('keeps local Angular origins available in development', () => {
    expect(
      buildCorsOptionsFromValues({
        nodeEnv: 'development',
        corsOrigins: 'https://staging.jokko.app',
      }),
    ).toEqual({
      origin: [
        'https://staging.jokko.app',
        'http://localhost:4200',
        'http://127.0.0.1:4200',
      ],
      credentials: true,
    });
  });

  it('closes CORS by default in production', () => {
    expect(
      buildCorsOptionsFromValues({
        nodeEnv: 'production',
        corsOrigins: '',
      }),
    ).toEqual({ origin: false });
  });

  it('ignores trailing slashes, which browsers never send', () => {
    expect(
      buildCorsOptionsFromValues({
        nodeEnv: 'production',
        corsOrigins: 'https://site.example/, https://admin.site.example//',
      }),
    ).toEqual({
      origin: ['https://site.example', 'https://admin.site.example'],
      credentials: true,
    });
  });
});

describe('effectiveCorsOrigins', () => {
  it('adds the local front outside production', () => {
    expect(
      effectiveCorsOrigins({
        nodeEnv: 'development',
        corsOrigins: 'https://jokko-dimbali.vercel.app/',
      }),
    ).toEqual([
      'https://jokko-dimbali.vercel.app',
      'http://localhost:4200',
      'http://127.0.0.1:4200',
    ]);
  });

  it('keeps only the configured origins in production', () => {
    expect(
      effectiveCorsOrigins({
        nodeEnv: 'production',
        corsOrigins: 'https://jokko-dimbali.vercel.app',
      }),
    ).toEqual(['https://jokko-dimbali.vercel.app']);
  });

  it('trusts every origin in development when none is configured', () => {
    expect(
      effectiveCorsOrigins({ nodeEnv: 'development', corsOrigins: '' }),
    ).toEqual(['*']);
  });
});
