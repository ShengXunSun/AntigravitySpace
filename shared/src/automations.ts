import { z } from 'zod';
import { AutomationNotificationSchema } from './notifications.js';

export const AutomationStatusSchema = z.enum(['never', 'running', 'ok', 'error']);
export type AutomationStatus = z.infer<typeof AutomationStatusSchema>;

export const AutomationRunnerSchema = z.enum(['gemini', 'character']);
export type AutomationRunner = z.infer<typeof AutomationRunnerSchema>;

export const AutomationJobSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().max(400).default(''),
  runner: AutomationRunnerSchema.default('gemini'),
  cron: z.string().min(1),
  timezone: z.string().min(1),
  prompt: z.string().min(1),
  enabled: z.boolean().default(false),
  reuseConversation: z.boolean().default(false),
  conversationId: z.string().nullable().default(null),
  model: z.string().max(120).default(''),
  announceAudio: z.boolean().default(false),
  notification: AutomationNotificationSchema.optional(),
  createdAt: z.string().default(() => new Date().toISOString()),
  updatedAt: z.string().default(() => new Date().toISOString()),
  lastRunAt: z.string().nullable().default(null),
  lastStatus: AutomationStatusSchema.default('never'),
  lastSummary: z.string().default(''),
  lastDurationMs: z.number().int().min(0).nullable().default(null),
  nextRunAt: z.string().nullable().optional(),
  nextRuns: z.array(z.string()).optional(),
});
export type AutomationJob = z.infer<typeof AutomationJobSchema>;

export const AutomationCreateInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(400).default(''),
  runner: AutomationRunnerSchema.default('gemini'),
  cron: z.string().trim().min(5).max(80),
  timezone: z.string().trim().min(1).max(60),
  prompt: z.string().trim().min(1).max(4000),
  enabled: z.boolean().default(false),
  reuseConversation: z.boolean().default(false),
  model: z.string().trim().max(120).default(''),
  announceAudio: z.boolean().default(false),
  notification: AutomationNotificationSchema.optional(),
});
export type AutomationCreateInput = z.infer<typeof AutomationCreateInputSchema>;

export const AutomationUpdateInputSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(400).optional(),
  runner: AutomationRunnerSchema.optional(),
  cron: z.string().trim().min(5).max(80).optional(),
  timezone: z.string().trim().min(1).max(60).optional(),
  prompt: z.string().trim().min(1).max(4000).optional(),
  enabled: z.boolean().optional(),
  reuseConversation: z.boolean().optional(),
  model: z.string().trim().max(120).optional(),
  announceAudio: z.boolean().optional(),
  notification: AutomationNotificationSchema.optional(),
});
export type AutomationUpdateInput = z.infer<typeof AutomationUpdateInputSchema>;

export const AutomationRunSchema = z.object({
  id: z.string().min(1),
  jobId: z.string().min(1),
  trigger: z.enum(['scheduled', 'manual']),
  status: z.enum(['running', 'ok', 'error']),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  durationMs: z.number().int().min(0).nullable(),
  model: z.string().default(''),
  conversationId: z.string().nullable().default(null),
  output: z.string().default(''),
  error: z.string().nullable().default(null),
});
export type AutomationRun = z.infer<typeof AutomationRunSchema>;

export type CadenceKind = 'hourly' | 'daily' | 'weekdays' | 'weekly' | 'custom';

export interface AutomationCadence {
  readonly kind: CadenceKind;
  readonly minute: number;
  readonly hour: number;
  readonly intervalHours: number;
  readonly daysOfWeek: readonly number[]; // 0=Sun..6=Sat
  readonly customCron: string;
}

const DAY_LABELS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function parseIntStrict(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isInteger(n) ? n : null;
}

export function cronToCadence(cron: string): AutomationCadence {
  const clean = cron.trim().replace(/\s+/g, ' ');
  const parts = clean.split(' ');
  const fallback: AutomationCadence = {
    kind: 'custom',
    minute: 0,
    hour: 9,
    intervalHours: 1,
    daysOfWeek: [1, 3, 5],
    customCron: clean || '0 9 * * *',
  };
  if (parts.length !== 5) return fallback;
  const [minStr, hourStr, dom, mon, dow] = parts as [string, string, string, string, string];
  if (dom !== '*' || mon !== '*') return fallback;

  const minute = parseIntStrict(minStr);
  if (minute === null || minute < 0 || minute > 59) return fallback;

  if (dow === '*' && (hourStr === '*' || /^\*\/(\d+)$/.test(hourStr))) {
    const interval = hourStr === '*' ? 1 : Number(hourStr.slice(2));
    if (interval >= 1 && interval <= 12) {
      return {
        kind: 'hourly',
        minute,
        hour: 9,
        intervalHours: interval,
        daysOfWeek: [1, 3, 5],
        customCron: clean,
      };
    }
    return fallback;
  }

  const hour = parseIntStrict(hourStr);
  if (hour === null || hour < 0 || hour > 23) return fallback;

  if (dow === '*') {
    return {
      kind: 'daily',
      minute,
      hour,
      intervalHours: 1,
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      customCron: clean,
    };
  }
  if (dow === '1-5') {
    return {
      kind: 'weekdays',
      minute,
      hour,
      intervalHours: 1,
      daysOfWeek: [1, 2, 3, 4, 5],
      customCron: clean,
    };
  }
  if (/^[0-7](,[0-7])*$/.test(dow)) {
    const nums = [...new Set(dow.split(',').map((d) => (d === '7' ? 0 : Number(d))))].sort(
      (a, b) => a - b,
    );
    if (nums.length === 5 && nums.join(',') === '1,2,3,4,5') {
      return {
        kind: 'weekdays',
        minute,
        hour,
        intervalHours: 1,
        daysOfWeek: nums,
        customCron: clean,
      };
    }
    if (nums.length > 0 && nums.length < 7) {
      return {
        kind: 'weekly',
        minute,
        hour,
        intervalHours: 1,
        daysOfWeek: nums,
        customCron: clean,
      };
    }
  }
  return fallback;
}

export function cadenceToCron(cadence: AutomationCadence): string {
  const minute = Math.max(0, Math.min(59, Math.round(cadence.minute)));
  const hour = Math.max(0, Math.min(23, Math.round(cadence.hour)));
  switch (cadence.kind) {
    case 'hourly': {
      const interval = Math.max(1, Math.min(12, Math.round(cadence.intervalHours)));
      return interval === 1 ? `${minute} * * * *` : `${minute} */${interval} * * *`;
    }
    case 'daily':
      return `${minute} ${hour} * * *`;
    case 'weekdays':
      return `${minute} ${hour} * * 1-5`;
    case 'weekly': {
      const days = [...new Set(cadence.daysOfWeek.map((d) => Math.max(0, Math.min(6, Math.round(d)))))]
        .sort((a, b) => a - b);
      const list = days.length > 0 ? days.join(',') : '1';
      return `${minute} ${hour} * * ${list}`;
    }
    case 'custom':
      return cadence.customCron.trim().replace(/\s+/g, ' ');
  }
}

export function describeCron(cron: string, timezone?: string): string {
  const c = cronToCadence(cron);
  const timeStr = `${pad2(c.hour)}:${pad2(c.minute)}`;
  const tzSuffix = timezone ? ` (${timezone})` : '';
  switch (c.kind) {
    case 'hourly':
      if (c.intervalHours === 1) {
        return c.minute === 0 ? `Every hour${tzSuffix}` : `Every hour at :${pad2(c.minute)}${tzSuffix}`;
      }
      return `Every ${c.intervalHours} hours at :${pad2(c.minute)}${tzSuffix}`;
    case 'daily':
      return `Daily at ${timeStr}${tzSuffix}`;
    case 'weekdays':
      return `Weekdays at ${timeStr}${tzSuffix}`;
    case 'weekly': {
      const names = c.daysOfWeek.map((d) => DAY_LABELS_SHORT[d] ?? 'Mon').join(', ');
      return `Weekly on ${names} at ${timeStr}${tzSuffix}`;
    }
    case 'custom':
      return `Cron ${c.customCron}${tzSuffix}`;
  }
}

export function buildSidecarJson(
  job: Pick<AutomationJob, 'name' | 'description' | 'cron' | 'timezone' | 'prompt' | 'reuseConversation' | 'model'>,
): Record<string, unknown> {
  const args: string[] = [`CRON_TZ=${job.timezone} ${job.cron}`];
  if (job.reuseConversation) {
    args.push('--reuse-conversation');
  }
  args.push('agentapi', 'new-conversation');
  if (job.model.trim().length > 0) {
    args.push(`--model=${job.model.trim()}`);
  }
  args.push('--', job.prompt);

  return {
    builtin: 'schedule',
    args,
    restart_policy: 'always',
    display_name: job.name,
    description: job.description || describeCron(job.cron, job.timezone),
    agent_permissions: {
      access_grants: [],
    },
  };
}

export interface AutomationTemplate {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly runner?: AutomationRunner;
  readonly cron: string;
  readonly prompt: string;
  readonly reuseConversation: boolean;
}

export const AUTOMATION_TEMPLATES: readonly AutomationTemplate[] = [
  {
    id: 'morning-brief',
    name: 'Morning Calendar Brief',
    description: "Summarize today's events, conflicts, and open goals.",
    cron: '0 8 * * 1-5',
    prompt:
      'Review my Google Calendar events for today and my Daily Space goals. List the top 3 priorities, any schedule conflicts, and one realistic first task in a concise bullet list.',
    reuseConversation: false,
  },
  {
    id: 'email-digest',
    name: 'Daily Email Digest',
    description: 'Highlight unread messages that need a reply.',
    cron: '30 9 * * *',
    prompt:
      'Search my unread Gmail messages from the last 24 hours. Group them into Action needed and FYI. Keep each item to one line with sender and topic. Do not send replies.',
    reuseConversation: false,
  },
  {
    id: 'weekly-goals',
    name: 'Weekly Goal Review',
    description: 'Reflect on completed work and plan next week.',
    cron: '0 17 * * 5',
    prompt:
      'Check my Daily Space goals and completed blocks. Summarize what moved forward, list unfinished items worth carrying into Monday, and suggest 3 focus goals for next week.',
    reuseConversation: true,
  },
  {
    id: 'hourly-check',
    name: 'Hourly Meeting Check',
    description: 'Spot upcoming meetings in the next 90 minutes.',
    cron: '45 * * * *',
    prompt:
      'Check Google Calendar for any meeting starting within the next 90 minutes. If there is one, list its title, start time, and key link. If none, reply with "No upcoming meetings."',
    reuseConversation: false,
  },
  {
    id: 'character-checkin',
    name: 'Two-Hour Check-In',
    description: 'Active character greets you naturally every two hours and checks how you are doing.',
    runner: 'character',
    cron: '0 */2 * * *',
    prompt:
      'Say hi naturally for the current time of day, ask how things are going, and give one brief warm line of encouragement.',
    reuseConversation: false,
  },
];
