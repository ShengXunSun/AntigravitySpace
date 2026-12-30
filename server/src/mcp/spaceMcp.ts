import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  CalendarEventInputSchema,
  GoalDraftSchema,
  GoalStatusSchema,
  LocalDateSchema,
  NewsLinkDraftSchema,
  SpaceSettingsSchema,
  TimeBlockDraftSchema,
  TimedItemNotificationSchema,
  WidgetIdSchema,
  WidgetSpanSchema,
  formatLocalDate,
  type SpaceMutation,
  type TimedItemNotification,
} from '@daily-space/core';
import {
  ClockReminderInputSchema,
  CountdownControlActionSchema,
  MAX_CLOCK_SECONDS,
  StopwatchControlActionSchema,
  computeCountdownRemainingMs,
  computeStopwatchElapsedMs,
  formatClockCheckpointLabel,
  formatClockDigits,
  formatClockDurationShort,
  type ClockSnapshot,
} from '@antigravity-space/shared';
import type { ClockTimerService } from '../scheduler/clockTimerService.js';
import type { SpaceService } from '../space/spaceService.js';
import { formatSnapshotText } from '../space/summary.js';

export const SPACE_DAILY_MCP_SERVER_NAME = 'space-daily';
export const SPACE_DAILY_MCP_TOOLS = [
  'space_get_today',
  'space_get_range',
  'space_set_goals',
  'space_upsert_goal',
  'space_set_goal_status',
  'space_delete_goal',
  'space_toggle_goal',
  'space_upsert_time_block',
  'space_delete_time_block',
  'space_plan_day',
  'space_sync_calendar',
  'space_set_calendar_notification',
  'space_configure_layout',
  'space_clock_get',
  'space_clock_set_timer',
  'space_clock_set_stopwatch',
] as const;

const JsonRpcRequestSchema = z.object({
  jsonrpc: z.literal('2.0').optional(),
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string(),
  params: z.unknown().optional(),
});

const TOOL_DEFINITIONS = [
  {
    name: 'space_get_today',
    description: 'Read the Daily Space snapshot (goals, time blocks, calendar events, weather, conflicts) for today or a given YYYY-MM-DD date.',
    inputSchema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'Optional local date YYYY-MM-DD.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'space_get_range',
    description: 'Read Daily Space schedules and synced calendar events across a multi-day range (up to 42 days, YYYY-MM-DD inclusive).',
    inputSchema: {
      type: 'object',
      properties: {
        startDate: { type: 'string', description: 'Start local date YYYY-MM-DD.' },
        endDate: { type: 'string', description: 'End local date YYYY-MM-DD (at most 42 days from startDate).' },
      },
      required: ['startDate', 'endDate'],
      additionalProperties: false,
    },
  },
  {
    name: 'space_set_goals',
    description:
      'Add/update persistent goals (with replace: false) or replace the persistent goals list (default replace: true). Goals persist across days with status active, future, or done.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string' },
        replace: {
          type: 'boolean',
          description: 'Set false to append or update goals without removing existing ones.',
        },
        goals: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              priority: { type: 'string', enum: ['high', 'medium', 'low'] },
              status: { type: 'string', enum: ['active', 'future', 'done'] },
              done: { type: 'boolean' },
              targetDate: { type: ['string', 'null'], description: 'Optional YYYY-MM-DD target date.' },
              notes: { type: 'string' },
            },
            required: ['title'],
          },
        },
      },
      required: ['goals'],
      additionalProperties: false,
    },
  },
  {
    name: 'space_upsert_goal',
    description:
      'Create or update one persistent goal (title, priority, status active/future/done, optional targetDate YYYY-MM-DD, notes) without affecting other goals.',
    inputSchema: {
      type: 'object',
      properties: {
        goal: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            priority: { type: 'string', enum: ['high', 'medium', 'low'] },
            status: { type: 'string', enum: ['active', 'future', 'done'] },
            done: { type: 'boolean' },
            targetDate: { type: ['string', 'null'] },
            notes: { type: 'string' },
          },
          required: ['title'],
        },
      },
      required: ['goal'],
      additionalProperties: false,
    },
  },
  {
    name: 'space_set_goal_status',
    description:
      'Set a persistent goal status to active, future (push to future), or done, with optional targetDate.',
    inputSchema: {
      type: 'object',
      properties: {
        goalId: { type: 'string' },
        status: { type: 'string', enum: ['active', 'future', 'done'] },
        targetDate: { type: ['string', 'null'] },
      },
      required: ['goalId', 'status'],
      additionalProperties: false,
    },
  },
  {
    name: 'space_delete_goal',
    description: 'Delete a persistent goal by goalId.',
    inputSchema: {
      type: 'object',
      properties: {
        goalId: { type: 'string' },
      },
      required: ['goalId'],
      additionalProperties: false,
    },
  },
  {
    name: 'space_toggle_goal',
    description: 'Mark a persistent goal done or active.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string' },
        goalId: { type: 'string' },
        done: { type: 'boolean' },
      },
      required: ['goalId'],
      additionalProperties: false,
    },
  },
  {
    name: 'space_upsert_time_block',
    description: 'Create or update a time-blocked task with startTime/endTime (HH:mm 24-hour), optional instruction, and optional targetDate (YYYY-MM-DD) to move an existing block to another day.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string' },
        targetDate: { type: 'string', description: 'Optional destination YYYY-MM-DD when moving an existing block to another date.' },
        block: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            startTime: { type: 'string' },
            endTime: { type: 'string' },
            title: { type: 'string' },
            instruction: { type: 'string' },
            status: { type: 'string', enum: ['planned', 'active', 'done', 'skipped'] },
            goalId: { type: ['string', 'null'] },
            remindLeadMinutes: { type: 'number', enum: [0, 5, 10, 15, 30] },
            notification: {
              type: 'object',
              description:
                'Independent per-block notification timings. Defaults to { leadMinutes: [0] } (Now only). Pass e.g. [15, 0] for 15m before + Now, or [] for off.',
              properties: {
                leadMinutes: { type: 'array', items: { type: 'number', minimum: 0, maximum: 120 } },
                windowsPopup: { type: 'boolean' },
                speakInCharacter: { type: 'boolean' },
                speechMode: { type: 'string', enum: ['llm', 'template'] },
              },
            },
          },
          required: ['startTime', 'endTime', 'title'],
        },
      },
      required: ['block'],
      additionalProperties: false,
    },
  },
  {
    name: 'space_delete_time_block',
    description: 'Delete a time block by id.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string' },
        blockId: { type: 'string' },
      },
      required: ['blockId'],
      additionalProperties: false,
    },
  },
  {
    name: 'space_plan_day',
    description: 'Set or replace a full day schedule of time blocks in one call.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string' },
        replace: { type: 'boolean' },
        blocks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              startTime: { type: 'string' },
              endTime: { type: 'string' },
              title: { type: 'string' },
              instruction: { type: 'string' },
              status: { type: 'string', enum: ['planned', 'active', 'done', 'skipped'] },
              remindLeadMinutes: { type: 'number', enum: [0, 5, 10, 15, 30] },
              notification: {
                type: 'object',
                description:
                  'Independent per-block notification timings. Defaults to { leadMinutes: [0] } (Now).',
                properties: {
                  leadMinutes: { type: 'array', items: { type: 'number', minimum: 0, maximum: 120 } },
                  windowsPopup: { type: 'boolean' },
                  speakInCharacter: { type: 'boolean' },
                  speechMode: { type: 'string', enum: ['llm', 'template'] },
                },
              },
            },
            required: ['startTime', 'endTime', 'title'],
          },
        },
      },
      required: ['blocks'],
      additionalProperties: false,
    },
  },
  {
    name: 'space_sync_calendar',
    description: 'Sync calendar events into Daily Space from connected Google Calendar (when events omitted) or from an explicit array.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string' },
        events: { type: 'array', items: { type: 'object' } },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'space_set_calendar_notification',
    description:
      'Set independent local notification timings for a specific synced Google Calendar event (survives re-syncs). Pass null to reset to default Now ([0]).',
    inputSchema: {
      type: 'object',
      properties: {
        eventId: { type: 'string' },
        startIso: { type: 'string', description: 'Exact startIso of the calendar event.' },
        notification: {
          type: ['object', 'null'],
          properties: {
            leadMinutes: { type: 'array', items: { type: 'number', minimum: 0, maximum: 120 } },
            windowsPopup: { type: 'boolean' },
            speakInCharacter: { type: 'boolean' },
            speechMode: { type: 'string', enum: ['llm', 'template'] },
          },
        },
      },
      required: ['eventId', 'startIso', 'notification'],
      additionalProperties: false,
    },
  },
  {
    name: 'space_configure_layout',
    description: 'Update Daily Space settings (timezone, locationName, latitude, longitude, tempUnit, reminderLeadMinutes), widgets, or news links.',
    inputSchema: {
      type: 'object',
      properties: {
        activeProfileId: { type: 'string' },
        autoSwitchProfileByDay: { type: 'boolean' },
        updateWidget: {
          type: 'object',
          properties: {
            widgetId: { type: 'string' },
            enabled: { type: 'boolean' },
            span: { type: 'string', enum: ['half', 'full'] },
          },
          required: ['widgetId'],
        },
        reorderWidgets: { type: 'array', items: { type: 'string' } },
        settings: { type: 'object' },
        addNewsLink: { type: 'object' },
        deleteNewsLinkId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'space_clock_get',
    description:
      'Read the current in-memory Countdown Timer and Count-up Stopwatch state (status, remaining or elapsed time, label, laps, and scheduled character reminders).',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'space_clock_set_timer',
    description:
      'Configure and/or control the Countdown Timer. Defaults to one reminder (atSec: 0, Time up). Pass reminders array with exact remaining seconds (e.g. [{ atSec: 600 }, { atSec: 300 }, { atSec: 30 }, { atSec: 0 }]) or addReminders to append checkpoints. State is one-time in memory and resets when the app closes.',
    inputSchema: {
      type: 'object',
      properties: {
        durationSec: {
          type: 'integer',
          minimum: 1,
          maximum: 86399,
          description: 'Total countdown duration in seconds (1 to 86399).',
        },
        label: {
          type: 'string',
          description: 'Optional short label such as "Laundry" or "Oven".',
        },
        reminders: {
          type: 'array',
          description:
            'Replace the countdown reminder list. Each item has atSec (exact seconds remaining, 0 = Time up), optional enabled (default true), and optional note.',
          items: {
            type: 'object',
            properties: {
              atSec: { type: 'integer', minimum: 0, maximum: 86399 },
              enabled: { type: 'boolean' },
              note: { type: 'string' },
            },
            required: ['atSec'],
          },
        },
        addReminders: {
          type: 'array',
          description: 'Append/enable one or more remaining-time reminders without removing existing ones.',
          items: {
            type: 'object',
            properties: {
              atSec: { type: 'integer', minimum: 0, maximum: 86399 },
              note: { type: 'string' },
            },
            required: ['atSec'],
          },
        },
        action: {
          type: 'string',
          enum: ['configure', 'start', 'pause', 'resume', 'reset', 'add_minute'],
          description:
            'Action to perform after applying settings. Defaults to "start" when durationSec is given and action is omitted; otherwise "configure".',
        },
        windowsPopup: { type: ['boolean', 'null'] },
        speakInCharacter: { type: ['boolean', 'null'] },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'space_clock_set_stopwatch',
    description:
      'Configure and/or control the Count-up Stopwatch. Pass reminders or addReminders with exact elapsed seconds (atSec >= 1, e.g. [{ atSec: 900 }, { atSec: 1800 }]) so the character reminds the user when elapsed time reaches each milestone.',
    inputSchema: {
      type: 'object',
      properties: {
        label: {
          type: 'string',
          description: 'Optional short label for the stopwatch.',
        },
        reminders: {
          type: 'array',
          description:
            'Replace the stopwatch elapsed-time milestone reminders. Each item has atSec (>= 1 second), optional enabled (default true), and optional note.',
          items: {
            type: 'object',
            properties: {
              atSec: { type: 'integer', minimum: 1, maximum: 86399 },
              enabled: { type: 'boolean' },
              note: { type: 'string' },
            },
            required: ['atSec'],
          },
        },
        addReminders: {
          type: 'array',
          description: 'Append/enable elapsed-time milestone reminders without removing existing ones.',
          items: {
            type: 'object',
            properties: {
              atSec: { type: 'integer', minimum: 1, maximum: 86399 },
              note: { type: 'string' },
            },
            required: ['atSec'],
          },
        },
        action: {
          type: 'string',
          enum: ['configure', 'start', 'pause', 'resume', 'reset', 'lap'],
          description: 'Action to perform after applying settings.',
        },
        windowsPopup: { type: ['boolean', 'null'] },
        speakInCharacter: { type: ['boolean', 'null'] },
      },
      additionalProperties: false,
    },
  },
] as const;

const ClockSetTimerArgsSchema = z.object({
  durationSec: z.number().int().min(1).max(MAX_CLOCK_SECONDS).optional(),
  label: z.string().max(80).optional(),
  reminders: z.array(ClockReminderInputSchema).max(32).optional(),
  addReminders: z.array(ClockReminderInputSchema).max(32).optional(),
  action: z.union([z.literal('configure'), CountdownControlActionSchema]).optional(),
  windowsPopup: z.boolean().nullable().optional(),
  speakInCharacter: z.boolean().nullable().optional(),
});

const ClockSetStopwatchArgsSchema = z.object({
  label: z.string().max(80).optional(),
  reminders: z.array(ClockReminderInputSchema).max(32).optional(),
  addReminders: z.array(ClockReminderInputSchema).max(32).optional(),
  action: z.union([z.literal('configure'), StopwatchControlActionSchema]).optional(),
  windowsPopup: z.boolean().nullable().optional(),
  speakInCharacter: z.boolean().nullable().optional(),
});

function formatClockSnapshotText(snap: ClockSnapshot): string {
  const cdRemMs = computeCountdownRemainingMs(snap.countdown, snap.serverNowMs);
  const swElMs = computeStopwatchElapsedMs(snap.stopwatch, snap.serverNowMs);
  const cdReminders = snap.countdown.reminders
    .filter((r) => r.enabled)
    .map((r) => `${formatClockCheckpointLabel('countdown', r.atSec, 'en')}${r.fired ? ' (fired)' : ''}`)
    .join(', ');
  const swReminders = snap.stopwatch.reminders
    .filter((r) => r.enabled)
    .map((r) => `${formatClockCheckpointLabel('stopwatch', r.atSec, 'en')}${r.fired ? ' (fired)' : ''}`)
    .join(', ');
  return [
    `Countdown Timer (${snap.countdown.status}): ${formatClockDigits(cdRemMs, { ceilSeconds: true })} / ${formatClockDurationShort(snap.countdown.durationSec, 'en')}${snap.countdown.label ? ` — "${snap.countdown.label}"` : ''}`,
    `  Reminders: ${cdReminders || 'none'}`,
    `Stopwatch (${snap.stopwatch.status}): ${formatClockDigits(swElMs)}${snap.stopwatch.label ? ` — "${snap.stopwatch.label}"` : ''} (${snap.stopwatch.laps.length} laps)`,
    `  Milestones: ${swReminders || 'none'}`,
  ].join('\n');
}

const ConfigureLayoutSchema = z.object({
  activeProfileId: z.string().trim().min(1).optional(),
  autoSwitchProfileByDay: z.boolean().optional(),
  updateWidget: z
    .object({
      widgetId: WidgetIdSchema,
      enabled: z.boolean().optional(),
      span: WidgetSpanSchema.optional(),
    })
    .optional(),
  reorderWidgets: z.array(WidgetIdSchema).min(1).optional(),
  settings: SpaceSettingsSchema.partial().optional(),
  addNewsLink: NewsLinkDraftSchema.optional(),
  deleteNewsLinkId: z.string().trim().min(1).optional(),
});

function readJsonBody(req: IncomingMessage, maxBytes = 1_048_576): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendRpcJson(res: ServerResponse, status: number, body: unknown, sessionId: string): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Mcp-Session-Id': sessionId,
  });
  res.end(JSON.stringify(body));
}

export interface SpaceMcpHandlerOptions {
  readonly space: SpaceService;
  readonly clock?: ClockTimerService;
  readonly authToken?: string;
  readonly version?: string;
  readonly onSetCalendarNotification?: (
    eventId: string,
    startIso: string,
    notification: TimedItemNotification | null,
  ) => void;
}

export function createSpaceMcpHandler(
  options: SpaceMcpHandlerOptions,
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const version = options.version ?? '2.0.0';

  const resolveDate = async (explicit?: unknown): Promise<string> => {
    if (typeof explicit === 'string' && explicit.trim().length > 0) {
      return LocalDateSchema.parse(explicit.trim());
    }
    const state = await options.space.store.loadState();
    return formatLocalDate(new Date(), state.settings.timezone);
  };

  return async (req, res) => {
    if (options.authToken) {
      const authHeader = req.headers.authorization ?? '';
      if (authHeader !== `Bearer ${options.authToken}`) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }
    }

    const sessionId =
      typeof req.headers['mcp-session-id'] === 'string' && req.headers['mcp-session-id'].trim()
        ? req.headers['mcp-session-id'].trim()
        : randomUUID();

    if (req.method === 'DELETE') {
      sendRpcJson(res, 200, { ok: true }, sessionId);
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST, DELETE' });
      res.end();
      return;
    }

    let rawBody = '';
    try {
      rawBody = await readJsonBody(req);
    } catch (err) {
      sendRpcJson(
        res,
        400,
        { jsonrpc: '2.0', id: null, error: { code: -32700, message: String(err) } },
        sessionId,
      );
      return;
    }

    if (!rawBody.trim()) {
      res.writeHead(202);
      res.end();
      return;
    }

    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      sendRpcJson(
        res,
        400,
        { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
        sessionId,
      );
      return;
    }

    const parsed = JsonRpcRequestSchema.safeParse(json);
    if (!parsed.success) {
      sendRpcJson(
        res,
        400,
        { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid JSON-RPC request' } },
        sessionId,
      );
      return;
    }

    const msg = parsed.data;
    if (msg.id === undefined || msg.method.startsWith('notifications/')) {
      res.writeHead(202);
      res.end();
      return;
    }

    if (msg.method === 'initialize') {
      const p = (typeof msg.params === 'object' && msg.params !== null
        ? msg.params
        : {}) as Record<string, unknown>;
      const protocolVersion =
        typeof p.protocolVersion === 'string' && p.protocolVersion ? p.protocolVersion : '2025-03-26';
      sendRpcJson(
        res,
        200,
        {
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: SPACE_DAILY_MCP_SERVER_NAME, version },
            instructions: 'Use space_* tools to inspect and manage Daily Space goals, time blocks, calendar sync, weather settings, and news links.',
          },
        },
        sessionId,
      );
      return;
    }

    if (msg.method === 'tools/list') {
      sendRpcJson(res, 200, { jsonrpc: '2.0', id: msg.id, result: { tools: TOOL_DEFINITIONS } }, sessionId);
      return;
    }

    if (msg.method !== 'tools/call') {
      sendRpcJson(
        res,
        200,
        { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Unknown method: ${msg.method}` } },
        sessionId,
      );
      return;
    }

    const callParams = (typeof msg.params === 'object' && msg.params !== null
      ? msg.params
      : {}) as Record<string, unknown>;
    const toolName = typeof callParams.name === 'string' ? callParams.name : '';
    const args = (typeof callParams.arguments === 'object' && callParams.arguments !== null
      ? callParams.arguments
      : {}) as Record<string, unknown>;

    try {
      let snapshot;
      switch (toolName) {
        case 'space_get_today': {
          const date = args.date ? LocalDateSchema.parse(args.date) : undefined;
          snapshot = await options.space.getSnapshot(date);
          break;
        }
        case 'space_set_goals': {
          const date = await resolveDate(args.date);
          const goals = z.array(GoalDraftSchema).max(200).parse(args.goals);
          const replace = typeof args.replace === 'boolean' ? args.replace : undefined;
          snapshot = await options.space.mutate({ kind: 'set_goals', date, goals, replace }, date);
          break;
        }
        case 'space_upsert_goal': {
          const goal = GoalDraftSchema.parse(args.goal);
          snapshot = await options.space.mutate({ kind: 'upsert_goal', goal });
          break;
        }
        case 'space_set_goal_status': {
          const goalId = z.string().trim().min(1).parse(args.goalId);
          const status = GoalStatusSchema.parse(args.status);
          const targetDate =
            args.targetDate === undefined
              ? undefined
              : args.targetDate === null
                ? null
                : LocalDateSchema.parse(args.targetDate);
          snapshot = await options.space.mutate({
            kind: 'set_goal_status',
            goalId,
            status,
            ...(targetDate !== undefined ? { targetDate } : {}),
          });
          break;
        }
        case 'space_delete_goal': {
          const goalId = z.string().trim().min(1).parse(args.goalId);
          snapshot = await options.space.mutate({ kind: 'delete_goal', goalId });
          break;
        }
        case 'space_toggle_goal': {
          const date = await resolveDate(args.date);
          const goalId = z.string().trim().min(1).parse(args.goalId);
          const done = typeof args.done === 'boolean' ? args.done : undefined;
          snapshot = await options.space.mutate({ kind: 'toggle_goal', date, goalId, done }, date);
          break;
        }
        case 'space_get_range': {
          const startDate = LocalDateSchema.parse(args.startDate);
          const endDate = LocalDateSchema.parse(args.endDate);
          const range = await options.space.getRangeSnapshot(startDate, endDate);
          const lines = [
            `Daily Space Range (${range.startDate} to ${range.endDate}, today is ${range.todayDate}, ${range.timezone}):`,
          ];
          for (const day of range.days) {
            if (day.plan.blocks.length === 0 && day.plan.calendarEvents.length === 0) continue;
            lines.push(`\n${day.date}${day.date === range.todayDate ? ' (today)' : ''}:`);
            for (const b of day.plan.blocks) {
              lines.push(`  [Block ${b.status}] ${b.startTime}-${b.endTime} ${b.title} (id=${b.id})`);
            }
            for (const ev of day.plan.calendarEvents) {
              lines.push(`  [Calendar] ${ev.allDay ? 'All day' : ev.startIso} ${ev.summary}`);
            }
          }
          if (lines.length === 1) {
            lines.push('No scheduled blocks or synced calendar events in this date range.');
          }
          sendRpcJson(
            res,
            200,
            {
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                content: [{ type: 'text', text: lines.join('\n') }],
                structuredContent: range,
              },
            },
            sessionId,
          );
          return;
        }
        case 'space_upsert_time_block': {
          const date = await resolveDate(args.date);
          const targetDate =
            typeof args.targetDate === 'string' && args.targetDate.trim()
              ? LocalDateSchema.parse(args.targetDate)
              : undefined;
          const block = TimeBlockDraftSchema.parse(args.block);
          snapshot = await options.space.mutate(
            { kind: 'upsert_block', date, ...(targetDate ? { targetDate } : {}), block },
            targetDate ?? date,
          );
          break;
        }
        case 'space_delete_time_block': {
          const date = await resolveDate(args.date);
          const blockId = z.string().trim().min(1).parse(args.blockId);
          snapshot = await options.space.mutate({ kind: 'delete_block', date, blockId }, date);
          break;
        }
        case 'space_plan_day': {
          const date = await resolveDate(args.date);
          const blocks = z.array(TimeBlockDraftSchema).max(100).parse(args.blocks);
          const replace = typeof args.replace === 'boolean' ? args.replace : undefined;
          snapshot = await options.space.mutate({ kind: 'plan_day', date, blocks, replace }, date);
          break;
        }
        case 'space_sync_calendar': {
          const date = await resolveDate(args.date);
          if (Array.isArray(args.events)) {
            const events = z.array(CalendarEventInputSchema).max(200).parse(args.events);
            snapshot = await options.space.syncCalendarEvents(date, events);
          } else {
            snapshot = await options.space.syncCalendarFromGoogle(date);
          }
          break;
        }
        case 'space_set_calendar_notification': {
          const eventId = z.string().trim().min(1).parse(args.eventId);
          const startIso = z.string().trim().min(1).parse(args.startIso);
          const notification =
            args.notification === null
              ? null
              : TimedItemNotificationSchema.parse(args.notification);
          options.onSetCalendarNotification?.(eventId, startIso, notification);
          snapshot = await options.space.getSnapshot();
          break;
        }
        case 'space_configure_layout': {
          const input = ConfigureLayoutSchema.parse(args);
          const mutations: SpaceMutation[] = [];
          if (input.activeProfileId) {
            mutations.push({ kind: 'set_active_profile', profileId: input.activeProfileId });
          }
          if (typeof input.autoSwitchProfileByDay === 'boolean') {
            mutations.push({ kind: 'set_auto_switch_profile', enabled: input.autoSwitchProfileByDay });
          }
          if (input.updateWidget) {
            mutations.push({ kind: 'update_widget', ...input.updateWidget });
          }
          if (input.reorderWidgets) {
            mutations.push({ kind: 'reorder_widgets', orderedIds: input.reorderWidgets });
          }
          if (input.settings) {
            mutations.push({ kind: 'update_settings', settings: input.settings });
          }
          if (input.addNewsLink) {
            mutations.push({ kind: 'add_news_link', link: input.addNewsLink });
          }
          if (input.deleteNewsLinkId) {
            mutations.push({ kind: 'delete_news_link', linkId: input.deleteNewsLinkId });
          }
          snapshot = await options.space.mutateMany(mutations);
          break;
        }
        case 'space_clock_get': {
          if (!options.clock) {
            throw new Error('Clock service is not available');
          }
          const clockSnap = options.clock.getSnapshot();
          sendRpcJson(
            res,
            200,
            {
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                content: [{ type: 'text', text: formatClockSnapshotText(clockSnap) }],
                structuredContent: clockSnap,
              },
            },
            sessionId,
          );
          return;
        }
        case 'space_clock_set_timer': {
          if (!options.clock) {
            throw new Error('Clock service is not available');
          }
          const input = ClockSetTimerArgsSchema.parse(args);
          const hasConfig =
            input.label !== undefined ||
            input.durationSec !== undefined ||
            input.reminders !== undefined ||
            input.windowsPopup !== undefined ||
            input.speakInCharacter !== undefined;
          let clockSnap = options.clock.getSnapshot();
          if (hasConfig) {
            clockSnap = options.clock.configureCountdown({
              ...(input.label !== undefined ? { label: input.label } : {}),
              ...(input.durationSec !== undefined ? { durationSec: input.durationSec } : {}),
              ...(input.reminders !== undefined ? { reminders: input.reminders } : {}),
              ...(input.windowsPopup !== undefined ? { windowsPopup: input.windowsPopup } : {}),
              ...(input.speakInCharacter !== undefined
                ? { speakInCharacter: input.speakInCharacter }
                : {}),
            });
          }
          if (input.addReminders && input.addReminders.length > 0) {
            for (const rem of input.addReminders) {
              clockSnap = options.clock.addCountdownReminder(rem.atSec, rem.note);
            }
          }
          const effectiveAction =
            input.action ?? (input.durationSec !== undefined ? 'start' : 'configure');
          if (effectiveAction !== 'configure') {
            clockSnap = options.clock.controlCountdown(effectiveAction);
          }
          sendRpcJson(
            res,
            200,
            {
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                content: [{ type: 'text', text: formatClockSnapshotText(clockSnap) }],
                structuredContent: clockSnap,
              },
            },
            sessionId,
          );
          return;
        }
        case 'space_clock_set_stopwatch': {
          if (!options.clock) {
            throw new Error('Clock service is not available');
          }
          const input = ClockSetStopwatchArgsSchema.parse(args);
          const hasConfig =
            input.label !== undefined ||
            input.reminders !== undefined ||
            input.windowsPopup !== undefined ||
            input.speakInCharacter !== undefined;
          let clockSnap = options.clock.getSnapshot();
          if (hasConfig) {
            clockSnap = options.clock.configureStopwatch({
              ...(input.label !== undefined ? { label: input.label } : {}),
              ...(input.reminders !== undefined ? { reminders: input.reminders } : {}),
              ...(input.windowsPopup !== undefined ? { windowsPopup: input.windowsPopup } : {}),
              ...(input.speakInCharacter !== undefined
                ? { speakInCharacter: input.speakInCharacter }
                : {}),
            });
          }
          if (input.addReminders && input.addReminders.length > 0) {
            for (const rem of input.addReminders) {
              if (rem.atSec >= 1) {
                clockSnap = options.clock.addStopwatchReminder(rem.atSec, rem.note);
              }
            }
          }
          const effectiveAction = input.action ?? 'configure';
          if (effectiveAction !== 'configure') {
            clockSnap = options.clock.controlStopwatch(effectiveAction);
          }
          sendRpcJson(
            res,
            200,
            {
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                content: [{ type: 'text', text: formatClockSnapshotText(clockSnap) }],
                structuredContent: clockSnap,
              },
            },
            sessionId,
          );
          return;
        }
        default:
          sendRpcJson(
            res,
            200,
            {
              jsonrpc: '2.0',
              id: msg.id,
              result: { isError: true, content: [{ type: 'text', text: `Unknown tool: ${toolName}` }] },
            },
            sessionId,
          );
          return;
      }

      sendRpcJson(
        res,
        200,
        {
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            content: [{ type: 'text', text: formatSnapshotText(snapshot) }],
            structuredContent: snapshot,
          },
        },
        sessionId,
      );
    } catch (err) {
      sendRpcJson(
        res,
        200,
        {
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            isError: true,
            content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
          },
        },
        sessionId,
      );
    }
  };
}
