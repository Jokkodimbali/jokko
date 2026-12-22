import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import type { ConfigService } from '@nestjs/config';

export type CorsRuntimeConfig = {
  nodeEnv: string;
  corsOrigins: string;
};

const DEVELOPMENT_CORS_ORIGINS = [
  'http://localhost:4200',
  'http://127.0.0.1:4200',
];

export function parseCorsOrigins(value: string): string[] {
  return (
    value
      .split(',')
      // A browser never sends a trailing slash in the Origin header.
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter((origin) => origin.length > 0)
  );
}

/**
 * The origins actually trusted, shared by CORS and the cookie CSRF check so
 * they never disagree. Outside production the local front (port 4200) is
 * always trusted; with nothing configured, every origin is ('*').
 */
export function effectiveCorsOrigins(config: CorsRuntimeConfig): string[] {
  const configured = parseCorsOrigins(config.corsOrigins);
  if (configured.includes('*')) return ['*'];
  if (config.nodeEnv === 'production') return configured;
  if (configured.length === 0) return ['*'];
  return Array.from(new Set([...configured, ...DEVELOPMENT_CORS_ORIGINS]));
}

export function buildCorsOptionsFromValues(
  config: CorsRuntimeConfig,
): CorsOptions {
  const configuredOrigins = parseCorsOrigins(config.corsOrigins);

  if (configuredOrigins.includes('*')) {
    return {
      origin: true,
      credentials: true,
    };
  }

  if (configuredOrigins.length > 0) {
    const allowedOrigins =
      config.nodeEnv === 'production'
        ? configuredOrigins
        : Array.from(
            new Set([...configuredOrigins, ...DEVELOPMENT_CORS_ORIGINS]),
          );

    return {
      origin: allowedOrigins,
      credentials: true,
    };
  }

  if (config.nodeEnv === 'production') {
    return { origin: false };
  }

  return { origin: true, credentials: true };
}

export function buildCorsOptions(configService: ConfigService): CorsOptions {
  return buildCorsOptionsFromValues({
    nodeEnv: configService.get<string>('NODE_ENV', 'development'),
    corsOrigins: configService.get<string>('CORS_ORIGINS', ''),
  });
}

export function buildSocketCorsOptionsFromProcessEnv(): CorsOptions {
  return buildCorsOptionsFromValues({
    nodeEnv: process.env.NODE_ENV ?? 'development',
    corsOrigins: process.env.CORS_ORIGINS ?? '',
  });
}
