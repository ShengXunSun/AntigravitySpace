import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { AutomationJob, ServerEvent } from '@antigravity-space/shared';
import { LoopRunner, type AutomationRunFinishedEvent, type BackgroundPromptOptions } from '../src/scheduler/loopRunner.js';

describe('LoopRunner persistence and execution', () => {
  it('persists loop jobs across restarts and executes runNow cleanly', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'agyspace-loops-'));
    try {
      const events: ServerEvent[] = [];
      const runnerA = new LoopRunner({
        dataDir: dir,
        executePrompt: async (prompt) => `Ran: ${prompt}`,
        onEvent: (ev) => events.push(ev),
      });
      await runnerA.init();

      const job = await runnerA.create({
        name: 'Morning calendar check',
        cron: '0 9 * * *',
        timezone: 'Asia/Shanghai',
        prompt: 'List today calendar events',
        announceAudio: true,
      });
      expect(job.enabled).toBe(false);

      await runnerA.runNow(job.id);
      const runs = await runnerA.getRuns(job.id);
      expect(runs).toHaveLength(1);
      expect(runs[0]?.trigger).toBe('manual');
      expect(runs[0]?.status).toBe('ok');
      expect(runs[0]?.output).toContain('List today');

      await runnerA.update(job.id, { description: 'Daily summary', enabled: true });
      runnerA.stopAll();

      expect(events.some((e) => e.kind === 'loop_fired' && e.summary.includes('List today'))).toBe(
        true,
      );

      const runnerB = new LoopRunner({
        dataDir: dir,
        executePrompt: async () => 'ok',
        onEvent: () => undefined,
      });
      await runnerB.init();

      const loaded = runnerB.getAll();
      expect(loaded).toHaveLength(1);
      expect(loaded[0]?.name).toBe('Morning calendar check');
      expect(loaded[0]?.description).toBe('Daily summary');
      expect(loaded[0]?.enabled).toBe(true);
      expect(loaded[0]?.lastStatus).toBe('ok');
      expect(loaded[0]?.runner).toBe('gemini');
      runnerB.stopAll();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('defaults legacy jobs to gemini, emits loop_fired on errors, passes runner opts, and invokes onRemoved', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'agyspace-loops-v3-'));
    try {
      await writeFile(
        join(dir, 'automations.json'),
        JSON.stringify([
          {
            id: 'legacy-1',
            name: 'Legacy job',
            cron: '0 8 * * *',
            timezone: 'UTC',
            prompt: 'Check status',
            enabled: false,
          },
        ]),
        'utf8',
      );
      const events: ServerEvent[] = [];
      const finished: AutomationRunFinishedEvent[] = [];
      const removed: AutomationJob[] = [];
      const seenOpts: Array<BackgroundPromptOptions | undefined> = [];
      let shouldFail = false;

      const runner = new LoopRunner({
        dataDir: dir,
        executePrompt: async (_prompt, opts) => {
          seenOpts.push(opts);
          if (shouldFail) throw new Error('boom');
          return {
            output: 'Hello!',
            sessionId: 'bg-sess-1',
            spokenText: '[cheerful] こんにちは！',
            subtitle: 'Hello!',
            mood: 'happy',
            cue: 'glad',
          };
        },
        onEvent: (ev) => events.push(ev),
        onRunFinished: (out) => finished.push(out),
        onRemoved: (job) => removed.push(job),
      });
      await runner.init();
      expect(runner.getAll()[0]?.runner).toBe('gemini');

      const charJob = await runner.create({
        name: 'Check-in',
        runner: 'character',
        cron: '0 */2 * * *',
        timezone: 'UTC',
        prompt: 'Say hi',
        announceAudio: true,
      });
      await runner.runNow(charJob.id);
      expect(seenOpts[0]?.runner).toBe('character');
      expect(seenOpts[0]?.jobId).toBe(charJob.id);
      expect(seenOpts[0]?.reuseSession).toBe(false);
      expect(runner.getAll().find((j) => j.id === charJob.id)?.conversationId).toBeNull();
      expect(finished[0]?.status).toBe('ok');
      expect(finished[0]?.spokenText).toBe('[cheerful] こんにちは！');

      shouldFail = true;
      await runner.runNow(charJob.id);
      expect(finished[1]?.status).toBe('error');
      expect(finished[1]?.summary).toBe('boom');
      expect(
        events.some(
          (e) =>
            e.kind === 'loop_fired' &&
            e.jobId === charJob.id &&
            e.status === 'error' &&
            e.trigger === 'manual' &&
            e.runner === 'character',
        ),
      ).toBe(true);

      const onDelete = vi.fn();
      await runner.remove(charJob.id);
      onDelete(removed.length);
      expect(removed.map((j) => j.id)).toEqual([charJob.id]);
      runner.stopAll();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
