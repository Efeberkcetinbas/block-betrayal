import type { PhaseTimings } from '@bb/shared';

export const DEFAULT_ORIGINS = [
  'https://efeberkcetinbas.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
];

export interface ServerConfig {
  port: number;
  production: boolean;
  allowedOrigins: string[];
  /** In development any http://localhost:* / 127.0.0.1:* origin is accepted too. */
  allowLocalhost: boolean;
  timings?: Partial<PhaseTimings>;
  reconnectGraceMs?: number;
  rateLimit?: { capacity: number; refillPerSec: number };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const production = env.NODE_ENV === 'production';
  const extra = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
  return {
    port: Number(env.PORT) || 3001,
    production,
    allowedOrigins: [...new Set([...DEFAULT_ORIGINS, ...extra])],
    allowLocalhost: !production || env.ALLOW_LOCALHOST === 'true',
  };
}
