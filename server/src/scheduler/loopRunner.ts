import { randomUUID } from 'node:crypto';
import { Cron } from 'croner';
import {
  AutomationCreateInputSchema,
  normalizeAutomationNotification,
  type AutomationCreateInput,
  type AutomationJob,
  type AutomationNotification,
  type AutomationRun,
  type AutomationRunner,
  type AutomationUpdateInput,
  type AvatarMood,
  type CompanionCue,
  type ServerEvent,
} from '@antigravity-space/shared';
import { logEvent } from '../logger.js';
import { AutomationRunStore } from './automationRunStore.js';
import { LoopStore } from './loopStore.js';

export interface BackgroundPromptOptions {
  readonly sessionId?: string | null;
  readonly reuseSession?: boolean;
  readonly model?: string;
  readonly runner?: AutomationRunner;
  readonly jobId?: string;
  readonly jobName?: string;
}

export interface BackgroundPromptResult {
  readonly output: string;
  readonly sessionId?: string | null;
  readonly model?: string;
  readonly spokenText?: string;
  readonly subtitle?: string;
  readonly styleCaption?: string;
  readonly mood?: AvatarMood;
  readonly cue?: CompanionCue;
}

export interface AutomationRunFinishedEvent {
  readonly jobId: string;
  readonly jobName: string;
  readonly runner: AutomationRunner;
  readonly trigger: 'scheduled' | 'manual';
  readonly status: 'ok' | 'error';
  readonly summary: string;
  readonly announceAudio: boolean;
  readonly notification?: AutomationNotification;
  readonly ranAt: string;
  readonly spokenText?: string;
  readonly subtitle?: string;
  readonly styleCaption?: string;
  readonly mood?: AvatarMood;
  readonly cue?: CompanionCue;
}

export interface LoopRunnerOptions {
  readonly dataDir: string;
  readonly executePrompt: (
    prompt: string,
    opts?: BackgroundPromptOptions,
  ) => Promise<string | BackgroundPromptResult>;
  readonly onEvent: (event: ServerEvent) => void;
  readonly onRunFinished?: (outcome: AutomationRunFinishedEvent) => void;
  readonly onRemoved?: (job: AutomationJob) => void;
  readonly onChanged?: () => void;
}

export function previewCronRuns(
  cron: string,
  timezone: string,
  count = 3,
): { readonly ok: boolean; readonly runs: string[]; readonly error?: string } {
  try {
    const probe = new Cron(cron, { timezone, paused: true });
    const dates = probe.nextRuns(Math.max(1, Math.min(10, count)));
    probe.stop();
    return { ok: true, runs: dates.map((d) => d.toISOString()) };
  } catch (err) {
    return { ok: false, runs: [], error: err instanceof Error ? err.message : String(err) };
  }
}

export class LoopRunner {
  private readonly store: LoopStore;
  private readonly runStore: AutomationRunStore;
  private readonly executePrompt: LoopRunnerOptions['executePrompt'];
  private readonly onEvent: (event: ServerEvent) => void;
  private readonly onRunFinished?: (outcome: AutomationRunFinishedEvent) => void;
  private readonly onRemoved?: (job: AutomationJob) => void;
  private readonly onChanged?: () => void;
  private jobs: AutomationJob[] = [];
  private readonly timers = new Map<string, Cron>();

  public constructor(options: LoopRunnerOptions) {
    this.store = new LoopStore(options.dataDir);
    this.runStore = new AutomationRunStore(options.dataDir);
    this.executePrompt = options.executePrompt;
    this.onEvent = options.onEvent;
    this.onRunFinished = options.onRunFinished;
    this.onRemoved = options.onRemoved;
    this.onChanged = options.onChanged;
  }

  public async init(): Promise<void> {
    this.jobs = await this.store.load();
    for (const job of this.jobs) {
      if (job.enabled) {
        this.armCron(job);
      }
    }
  }

  public getAll(): readonly AutomationJob[] {
    return this.jobs.map((job) => this.withNextRun(job));
  }

  public getRuns(id: string, limit = 100): Promise<AutomationRun[]> {
    return this.runStore.list(id, limit);
  }

  public findMatching(cron: string, prompt: string): AutomationJob | undefined {
    const normCron = cron.trim().replace(/\s+/g, ' ');
    const normPrompt = prompt.trim().toLowerCase();
    const match = this.jobs.find(
      (job) =>
        job.cron.trim().replace(/\s+/g, ' ') === normCron &&
        job.prompt.trim().toLowerCase() === normPrompt,
    );
    return match ? this.withNextRun(match) : undefined;
  }

  public async create(
    rawInput: Partial<AutomationCreateInput> & Pick<AutomationCreateInput, 'name' | 'cron' | 'timezone' | 'prompt'>,
  ): Promise<AutomationJob> {
    const input = AutomationCreateInputSchema.parse(rawInput);
    const probe = new Cron(input.cron, { timezone: input.timezone, paused: true });
    probe.stop();

    const now = new Date().toISOString();
    const notification =
      input.notification !== undefined
        ? normalizeAutomationNotification(input.notification)
        : normalizeAutomationNotification(undefined, input.announceAudio);
    const effectiveAnnounceAudio =
      input.notification?.speakInCharacter !== undefined
        ? input.notification.speakInCharacter
        : input.announceAudio;
    const job: AutomationJob = {
      id: randomUUID(),
      name: input.name,
      description: input.description,
      runner: input.runner,
      cron: input.cron,
      timezone: input.timezone,
      prompt: input.prompt,
      enabled: input.enabled,
      reuseConversation: input.reuseConversation,
      conversationId: null,
      model: input.model,
      announceAudio: effectiveAnnounceAudio,
      notification,
      createdAt: now,
      updatedAt: now,
      lastRunAt: null,
      lastStatus: 'never',
      lastSummary: '',
      lastDurationMs: null,
    };

    this.jobs = [...this.jobs, job];
    await this.store.save(this.jobs);
    if (job.enabled) {
      this.armCron(job);
    }
    this.emitList();
    this.onChanged?.();
    return this.withNextRun(job);
  }

  public async update(idOrName: string, patch: AutomationUpdateInput): Promise<AutomationJob | null> {
    const target = this.findByIdOrName(idOrName);
    if (!target) return null;

    const nextCron = patch.cron !== undefined ? patch.cron.trim() : target.cron;
    const nextTz = patch.timezone !== undefined ? patch.timezone.trim() : target.timezone;
    if (patch.cron !== undefined || patch.timezone !== undefined) {
      const probe = new Cron(nextCron, { timezone: nextTz, paused: true });
      probe.stop();
    }

    const nextRunner = patch.runner !== undefined ? patch.runner : target.runner;
    const nextReuse =
      patch.reuseConversation !== undefined ? patch.reuseConversation : target.reuseConversation;
    const baseNotification = normalizeAutomationNotification(
      target.notification,
      target.announceAudio,
    );
    const nextNotification =
      patch.notification !== undefined
        ? normalizeAutomationNotification(patch.notification)
        : patch.announceAudio !== undefined
          ? normalizeAutomationNotification({
              ...baseNotification,
              speakInCharacter: patch.announceAudio,
            })
          : target.notification;
    const nextAnnounceAudio =
      patch.notification !== undefined
        ? patch.notification.speakInCharacter !== undefined
          ? patch.notification.speakInCharacter
          : target.announceAudio
        : patch.announceAudio !== undefined
          ? patch.announceAudio
          : target.announceAudio;

    const updatedJob: AutomationJob = {
      ...target,
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.description !== undefined ? { description: patch.description.trim() } : {}),
      runner: nextRunner,
      cron: nextCron,
      timezone: nextTz,
      ...(patch.prompt !== undefined ? { prompt: patch.prompt.trim() } : {}),
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
      reuseConversation: nextReuse,
      conversationId: nextRunner === 'gemini' && nextReuse ? target.conversationId : null,
      ...(patch.model !== undefined ? { model: patch.model.trim() } : {}),
      announceAudio: nextAnnounceAudio,
      ...(nextNotification !== undefined ? { notification: nextNotification } : {}),
      updatedAt: new Date().toISOString(),
    };

    this.jobs = this.jobs.map((job) => (job.id === target.id ? updatedJob : job));
    await this.store.save(this.jobs);

    this.disarmCron(target.id);
    if (updatedJob.enabled) {
      this.armCron(updatedJob);
    }
    this.emitList();
    this.onChanged?.();
    return this.withNextRun(updatedJob);
  }

  public async toggle(idOrName: string, enabled: boolean): Promise<AutomationJob | null> {
    return this.update(idOrName, { enabled });
  }

  public async remove(idOrName: string): Promise<AutomationJob | null> {
    const target = this.findByIdOrName(idOrName);
    if (!target) return null;

    this.disarmCron(target.id);
    this.jobs = this.jobs.filter((job) => job.id !== target.id);
    await this.store.save(this.jobs);
    await this.runStore.removeForJob(target.id);
    this.onRemoved?.(target);
    this.emitList();
    this.onChanged?.();
    return target;
  }

  public async runNow(id: string): Promise<void> {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return;
    await this.executeJob(job.id, 'manual');
  }

  public stopAll(): void {
    for (const timer of this.timers.values()) {
      timer.stop();
    }
    this.timers.clear();
  }

  private findByIdOrName(idOrName: string): AutomationJob | undefined {
    const trimmed = idOrName.trim();
    const byId = this.jobs.find((job) => job.id === trimmed);
    if (byId) return byId;
    const lower = trimmed.toLowerCase();
    return this.jobs.find((job) => job.name.trim().toLowerCase() === lower);
  }

  private withNextRun(job: AutomationJob): AutomationJob {
    if (!job.enabled) {
      return { ...job, nextRunAt: null, nextRuns: [] };
    }
    const activeTimer = this.timers.get(job.id);
    if (activeTimer) {
      const next = activeTimer.nextRuns(3);
      return {
        ...job,
        nextRunAt: next[0] ? next[0].toISOString() : null,
        nextRuns: next.map((d) => d.toISOString()),
      };
    }
    const preview = previewCronRuns(job.cron, job.timezone, 3);
    return {
      ...job,
      nextRunAt: preview.runs[0] ?? null,
      nextRuns: preview.runs,
    };
  }

  private armCron(job: AutomationJob): void {
    this.disarmCron(job.id);
    try {
      const timer = new Cron(
        job.cron,
        { timezone: job.timezone, protect: true },
        () => {
          void this.executeJob(job.id, 'scheduled');
        },
      );
      this.timers.set(job.id, timer);
    } catch (err) {
      logEvent('error', 'automation_cron_invalid', {
        jobId: job.id,
        cron: job.cron,
        error: String(err),
      });
    }
  }

  private disarmCron(id: string): void {
    const existing = this.timers.get(id);
    if (existing) {
      existing.stop();
      this.timers.delete(id);
    }
  }

  private async executeJob(id: string, trigger: 'scheduled' | 'manual'): Promise<void> {
    const current = this.jobs.find((j) => j.id === id);
    if (!current || current.lastStatus === 'running') return;

    this.updateJob(id, { lastStatus: 'running' });
    this.emitList();

    const runId = randomUUID();
    const startedAt = new Date().toISOString();
    const t0 = performance.now();
    try {
      const raw = await this.executePrompt(current.prompt, {
        sessionId: current.runner === 'gemini' && current.reuseConversation ? current.conversationId : null,
        reuseSession: current.runner === 'gemini' ? current.reuseConversation : false,
        model: current.model || undefined,
        runner: current.runner,
        jobId: current.id,
        jobName: current.name,
      });
      const normalized: BackgroundPromptResult =
        typeof raw === 'string' ? { output: raw } : raw;
      const output = normalized.output.length > 0 ? normalized.output : 'Completed with no output.';
      const durationMs = Math.max(0, Math.round(performance.now() - t0));
      const finishedAt = new Date().toISOString();
      const nextConversationId =
        current.runner === 'gemini' && current.reuseConversation
          ? (normalized.sessionId ?? current.conversationId)
          : null;

      await this.runStore.append({
        id: runId,
        jobId: current.id,
        trigger,
        status: 'ok',
        startedAt,
        finishedAt,
        durationMs,
        model: normalized.model ?? current.model ?? '',
        conversationId: nextConversationId,
        output,
        error: null,
      });

      this.updateJob(id, {
        lastRunAt: startedAt,
        lastStatus: 'ok',
        lastSummary: output.slice(0, 600),
        lastDurationMs: durationMs,
        conversationId: nextConversationId,
        updatedAt: finishedAt,
      });
      await this.store.save(this.jobs);
      this.emitList();
      this.onEvent({
        kind: 'loop_fired',
        jobId: current.id,
        jobName: current.name,
        runner: current.runner,
        status: 'ok',
        trigger,
        summary: output,
        announceAudio: current.announceAudio,
        ranAt: startedAt,
      });
      this.onRunFinished?.({
        jobId: current.id,
        jobName: current.name,
        runner: current.runner,
        trigger,
        status: 'ok',
        summary: output,
        announceAudio: current.announceAudio,
        ...(current.notification !== undefined ? { notification: current.notification } : {}),
        ranAt: startedAt,
        spokenText: normalized.spokenText,
        subtitle: normalized.subtitle,
        styleCaption: normalized.styleCaption,
        mood: normalized.mood,
        cue: normalized.cue,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const durationMs = Math.max(0, Math.round(performance.now() - t0));
      const finishedAt = new Date().toISOString();

      await this.runStore.append({
        id: runId,
        jobId: current.id,
        trigger,
        status: 'error',
        startedAt,
        finishedAt,
        durationMs,
        model: current.model ?? '',
        conversationId: current.conversationId,
        output: '',
        error: message,
      });

      this.updateJob(id, {
        lastRunAt: startedAt,
        lastStatus: 'error',
        lastSummary: message.slice(0, 300),
        lastDurationMs: durationMs,
        updatedAt: finishedAt,
      });
      await this.store.save(this.jobs);
      this.emitList();
      this.onEvent({
        kind: 'loop_fired',
        jobId: current.id,
        jobName: current.name,
        runner: current.runner,
        status: 'error',
        trigger,
        summary: message,
        announceAudio: current.announceAudio,
        ranAt: startedAt,
      });
      this.onRunFinished?.({
        jobId: current.id,
        jobName: current.name,
        runner: current.runner,
        trigger,
        status: 'error',
        summary: message,
        announceAudio: current.announceAudio,
        ...(current.notification !== undefined ? { notification: current.notification } : {}),
        ranAt: startedAt,
      });
    }
  }

  private updateJob(id: string, patch: Partial<AutomationJob>): void {
    this.jobs = this.jobs.map((job) => (job.id === id ? { ...job, ...patch } : job));
  }

  private emitList(): void {
    this.onEvent({
      kind: 'loops_updated',
      loops: [...this.getAll()],
    });
  }
}
