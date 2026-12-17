export interface OriginGuardOptions {
  readonly allowDevOrigin?: boolean;
}

const DEV_ORIGINS = new Set([
  'http://127.0.0.1:5173',
  'http://localhost:5173',
]);

export function isAllowedOrigin(
  origin: string | undefined,
  expectedPort: number,
  options: OriginGuardOptions = {},
): boolean {
  if (origin === undefined || origin === '') {
    return true;
  }
  const normalized = origin.trim();
  if (normalized === '' || normalized === 'null') {
    return false;
  }
  if (
    normalized === `http://127.0.0.1:${expectedPort}` ||
    normalized === `http://localhost:${expectedPort}`
  ) {
    return true;
  }
  if (options.allowDevOrigin && DEV_ORIGINS.has(normalized)) {
    return true;
  }
  return false;
}

export function buildCorsHeaders(
  origin: string | undefined,
  expectedPort: number,
  options: OriginGuardOptions = {},
): Record<string, string> {
  if (origin && isAllowedOrigin(origin, expectedPort, options)) {
    return {
      'Access-Control-Allow-Origin': origin.trim(),
      Vary: 'Origin',
    };
  }
  return {};
}
