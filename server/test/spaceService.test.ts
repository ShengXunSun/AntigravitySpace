import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSpaceMcpHandler } from '../src/mcp/spaceMcp.js';
import { assertPublicHostname, isPrivateIpAddress } from '../src/space/dnsGuard.js';
import { SpaceService } from '../src/space/spaceService.js';

describe('SpaceService, DNS guard, and /mcp/space', () => {
  it('blocks private, loopback, link-local, and IPv4-mapped IPv6 addresses', async () => {
    expect(isPrivateIpAddress('127.0.0.1')).toBe(true);
    expect(isPrivateIpAddress('10.0.0.5')).toBe(true);
    expect(isPrivateIpAddress('169.254.169.254')).toBe(true);
    expect(isPrivateIpAddress('::1')).toBe(true);
    expect(isPrivateIpAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateIpAddress('93.184.216.34')).toBe(false);

    await expect(
      assertPublicHostname('localtest.me', async () => [{ address: '127.0.0.1', family: 4 }]),
    ).rejects.toThrow(/private/i);
    await expect(
      assertPublicHostname('ip6.localtest.me', async () => [{ address: '::1', family: 6 }]),
    ).rejects.toThrow(/private/i);
    await expect(
      assertPublicHostname('example.com', async () => [{ address: '93.184.216.34', family: 4 }]),
    ).resolves.toBeUndefined();
  });

  it('mutates goals/blocks, syncs Google Calendar events, and updates cached today summary', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-space-'));
    const fixedNow = new Date('2026-12-17T10:00:00Z');
    const svc = new SpaceService({
      dataDir: dir,
      now: () => fixedNow,
      isCalendarConnected: () => true,
      calendarApis: {
        gcalListEvents: async () => ({
          events: [
            {
              id: 'ev1',
              summary: 'Ship AntigravitySpace',
              start: '2026-12-17T19:30:00+08:00',
              end: '2026-12-17T20:00:00+08:00',
              location: 'Dorm',
              htmlLink: 'https://calendar.google.com/event?eid=1',
            },
            {
              id: 'ev-other-day',
              summary: 'Tomorrow',
              start: '2026-12-19',
              end: '2026-12-20',
              location: '',
              htmlLink: '',
            },
          ],
        }),
      },
    });

    try {
      await svc.mutate({
        kind: 'update_settings',
        settings: { timezone: 'Asia/Hong_Kong' },
      });
      await svc.mutate({
        kind: 'set_goals',
        date: '2026-12-17',
        goals: [{ title: 'Finish PR-M4', priority: 'high' }],
      });
      const synced = await svc.syncCalendarFromGoogle('2026-12-17');
      expect(synced.plan.calendarEvents).toHaveLength(1);
      expect(synced.plan.calendarEvents[0]?.summary).toBe('Ship AntigravitySpace');
      expect(svc.getCachedTodaySummary()).toContain('Finish PR-M4');
      expect(svc.getCachedTodaySummary()).toContain('Calendar events today: 1');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects missing bearer token with 401 and executes space_set_goals via /mcp/space', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-mcp-'));
    const svc = new SpaceService({ dataDir: dir, now: () => new Date('2026-12-17T10:00:00Z') });
    await svc.init();
    const handler = createSpaceMcpHandler({ space: svc, authToken: 'secret-token' });
    const server = createServer((req, res) => {
      void handler(req, res);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const unauth = await fetch(`http://127.0.0.1:${port}/mcp/space`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      expect(unauth.status).toBe(401);

      const ok = await fetch(`http://127.0.0.1:${port}/mcp/space`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer secret-token',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: {
            name: 'space_upsert_time_block',
            arguments: {
              date: '2026-12-17',
              block: { startTime: '21:00', endTime: '22:00', title: 'Code review' },
            },
          },
        }),
      });
      expect(ok.status).toBe(200);
      const body = (await ok.json()) as { result: { content: Array<{ text: string }> } };
      expect(body.result.content[0]?.text).toContain('Code review');
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
