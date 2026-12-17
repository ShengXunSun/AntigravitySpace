import { describe, expect, it } from 'vitest';
import { buildCorsHeaders, isAllowedOrigin } from '../src/ws/originGuard.js';

describe('originGuard', () => {
  it('allows missing or empty origin for same-origin Electron requests', () => {
    expect(isAllowedOrigin(undefined, 4177)).toBe(true);
    expect(isAllowedOrigin('', 4177)).toBe(true);
  });

  it('allows matching loopback IPv4 and localhost origins for the active port', () => {
    expect(isAllowedOrigin('http://127.0.0.1:4177', 4177)).toBe(true);
    expect(isAllowedOrigin('http://localhost:4177', 4177)).toBe(true);
  });

  it('rejects external origins, wrong ports, https, and sandboxed null origins', () => {
    expect(isAllowedOrigin('https://evil.example', 4177)).toBe(false);
    expect(isAllowedOrigin('http://127.0.0.1:9999', 4177)).toBe(false);
    expect(isAllowedOrigin('https://127.0.0.1:4177', 4177)).toBe(false);
    expect(isAllowedOrigin('http://127.0.0.1:4177.evil.example', 4177)).toBe(false);
    expect(isAllowedOrigin('null', 4177)).toBe(false);
  });

  it('allows Vite dev origin only when explicitly opted in', () => {
    expect(isAllowedOrigin('http://127.0.0.1:5173', 4177)).toBe(false);
    expect(isAllowedOrigin('http://127.0.0.1:5173', 4177, { allowDevOrigin: true })).toBe(true);
    expect(isAllowedOrigin('http://localhost:5173', 4177, { allowDevOrigin: true })).toBe(true);
  });

  it('echoes only allowed origin with Vary header and never wildcard', () => {
    expect(buildCorsHeaders('http://127.0.0.1:4177', 4177)).toEqual({
      'Access-Control-Allow-Origin': 'http://127.0.0.1:4177',
      Vary: 'Origin',
    });
    expect(buildCorsHeaders('https://evil.example', 4177)).toEqual({});
    expect(buildCorsHeaders(undefined, 4177)).toEqual({});
  });
});
