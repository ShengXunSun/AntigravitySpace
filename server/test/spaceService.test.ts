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

      // Move block via targetDate and query multi-day range via space_get_range.
      const firstBlockId = (await svc.getSnapshot('2026-12-17')).plan.blocks[0]?.id;
      expect(firstBlockId).toBeTruthy();
      const moveRes = await fetch(`http://127.0.0.1:${port}/mcp/space`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer secret-token',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: {
            name: 'space_upsert_time_block',
            arguments: {
              date: '2026-12-17',
              targetDate: '2026-12-19',
              block: { id: firstBlockId, startTime: '11:00', endTime: '12:00', title: 'Code review' },
            },
          },
        }),
      });
      expect(moveRes.status).toBe(200);

      const rangeRes = await fetch(`http://127.0.0.1:${port}/mcp/space`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer secret-token',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: {
            name: 'space_get_range',
            arguments: { startDate: '2026-12-17', endDate: '2026-12-19' },
          },
        }),
      });
      expect(rangeRes.status).toBe(200);
      const rangeBody = (await rangeRes.json()) as {
        result: { structuredContent: { days: Array<{ date: string; plan: { blocks: Array<{ title: string }> } }> } };
      };
      expect(rangeBody.result.structuredContent.days).toHaveLength(3);
      expect(rangeBody.result.structuredContent.days[0]?.plan.blocks).toEqual([]);
      expect(rangeBody.result.structuredContent.days[2]?.plan.blocks[0]?.title).toBe('Code review');
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('syncs multi-day Google Calendar ranges in a single API call, expanding multi-day all-day events without disturbing Today summary when outside range', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-cal-range-'));
    const fixedNow = new Date('2026-12-21T08:00:00Z');
    let apiCalls = 0;
    const rangeUpdates: number[] = [];
    const snapshotUpdates: string[] = [];

    const svc = new SpaceService({
      dataDir: dir,
      now: () => fixedNow,
      isCalendarConnected: () => true,
      onRangeChange: (range) => rangeUpdates.push(range.days.length),
      onSnapshotChange: (snap) => snapshotUpdates.push(snap.date),
      calendarApis: {
        gcalListEvents: async () => {
          apiCalls += 1;
          return {
            events: [
              {
                id: 'ev-tue',
                summary: 'Tuesday Design Review',
                start: '2026-12-22T10:00:00Z',
                end: '2026-12-22T11:00:00Z',
                location: 'Studio',
                htmlLink: '',
              },
              {
                id: 'ev-conf',
                summary: 'Two-Day Summit',
                start: '2026-12-23',
                end: '2026-12-25',
                location: 'Tokyo',
                htmlLink: '',
              },
            ],
          };
        },
      },
    });

    try {
      await svc.mutate({ kind: 'update_settings', settings: { timezone: 'UTC' } });
      snapshotUpdates.length = 0;

      const range = await svc.syncCalendarRangeFromGoogle('2026-12-22', '2026-12-25');
      expect(apiCalls).toBe(1);
      expect(rangeUpdates).toEqual([4]);
      // Today (2026-12-21) is outside 2026-12-22..2026-12-25 so snapshot broadcast was not overwritten.
      expect(snapshotUpdates).toEqual([]);
      expect(range.days[0]?.plan.calendarEvents.map((e) => e.summary)).toEqual([
        'Tuesday Design Review',
      ]);
      expect(range.days[1]?.plan.calendarEvents.map((e) => e.summary)).toEqual(['Two-Day Summit']);
      expect(range.days[2]?.plan.calendarEvents.map((e) => e.summary)).toEqual(['Two-Day Summit']);
      expect(range.days[3]?.plan.calendarEvents).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
