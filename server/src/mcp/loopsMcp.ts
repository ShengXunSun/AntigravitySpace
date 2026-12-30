import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import {
  AutomationCreateInputSchema,
  AutomationUpdateInputSchema,
} from '@antigravity-space/shared';
import type { LoopRunner } from '../scheduler/loopRunner.js';

export const SPACE_AUTOMATIONS_MCP_SERVER_NAME = 'space-automations';
export const SPACE_AUTOMATIONS_MCP_TOOLS = [
  'list_automations',
  'create_automation',
  'update_automation',
  'toggle_automation',
  'delete_automation',
] as const;

export interface LoopsMcpHandlerOptions {
  readonly loops: LoopRunner;
  readonly authToken?: string;
  readonly version?: string;
}

const JsonRpcRequestSchema = z.object({
  jsonrpc: z.literal('2.0').optional(),
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string(),
  params: z.unknown().optional(),
});

const ToggleLoopArgsSchema = z.object({
  id: z.string().trim().min(1),
  enabled: z.boolean(),
});

const DeleteLoopArgsSchema = z.object({
  id: z.string().trim().min(1),
});

const TIMEZONE_ALIASES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(hong\s*kong|hkt)\b/i, 'Asia/Hong_Kong'],
  [/\b(taipei|taiwan)\b/i, 'Asia/Taipei'],
  [/\b(shanghai|beijing|china|cst|utc\+?8|gmt\+?8)\b/i, 'Asia/Shanghai'],
  [/\b(singapore|sgt)\b/i, 'Asia/Singapore'],
  [/\b(tokyo|japan|jst)\b/i, 'Asia/Tokyo'],
  [/\b(seoul|korea|kst)\b/i, 'Asia/Seoul'],
  [/\b(new\s*york|eastern|est|edt)\b/i, 'America/New_York'],
  [/\b(los\s*angeles|pacific|pst|pdt|san\s*francisco)\b/i, 'America/Los_Angeles'],
  [/\b(chicago|central|cdt)\b/i, 'America/Chicago'],
  [/\b(london|uk|bst|gmt)\b/i, 'Europe/London'],
  [/\b(paris|berlin|cet|cest)\b/i, 'Europe/Paris'],
  [/\b(sydney|aest|aedt)\b/i, 'Australia/Sydney'],
  [/\b(utc)\b/i, 'UTC'],
];

export function isValidIanaTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function getHostTimezone(): string {
  const host = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return host && isValidIanaTimezone(host) ? host : 'UTC';
}

export function normalizeTimezone(raw?: string, fallbackText?: string): string {
  if (raw && raw.trim().length > 0) {
    const trimmed = raw.trim();
    if (isValidIanaTimezone(trimmed)) return trimmed;
    for (const [pattern, iana] of TIMEZONE_ALIASES) {
      if (pattern.test(trimmed)) return iana;
    }
  }
  if (fallbackText) {
    for (const [pattern, iana] of TIMEZONE_ALIASES) {
      if (pattern.test(fallbackText)) return iana;
    }
  }
  return getHostTimezone();
}

const TOOL_DEFINITIONS = [
  {
    name: 'list_automations',
    description:
      'List all persistent AntigravitySpace automations currently saved on disk.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'create_automation',
    description:
      'Create a persistent recurring automation in AntigravitySpace. Defaults to paused (enabled: false) unless enabled is passed as true.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Short human-friendly name, e.g. "Morning Calendar Brief".',
        },
        description: {
          type: 'string',
          description: 'Optional one-line description of what this automation checks.',
        },
        runner: {
          type: 'string',
          enum: ['gemini', 'character'],
          description:
            'Which assistant runs this automation: "gemini" for tasks and summaries (speaks a short character notice), or "character" for in-character dialogue in an isolated slot (speaks the full reply). Defaults to "gemini".',
        },
        cron: {
          type: 'string',
          description:
            'Standard 5-field cron expression (minute hour day-of-month month day-of-week), e.g. "0 9 * * *" for daily at 9:00 AM.',
        },
        timezone: {
          type: 'string',
          description:
            'IANA timezone name such as "Asia/Hong_Kong", "America/New_York", or "UTC".',
        },
        prompt: {
          type: 'string',
          description:
            'Self-contained instruction AntigravitySpace should run every time the automation fires.',
        },
        enabled: {
          type: 'boolean',
          description: 'Set true to start the schedule immediately (default false, paused).',
        },
        reuseConversation: {
          type: 'boolean',
          description: 'Set true to keep running inside the same conversation across triggers (default false).',
        },
        model: {
          type: 'string',
          description: 'Optional model identifier override.',
        },
        announceAudio: {
          type: 'boolean',
          description: 'Whether the active companion character speaks via TTS when a run finishes (default true).',
        },
        notification: {
          type: 'object',
          description:
            'Independent per-automation notification settings (notifyOnFinish defaults to true; optional preRunLeadMinutes like [15, 5], windowsPopup, speakInCharacter).',
          properties: {
            notifyOnFinish: { type: 'boolean' },
            preRunLeadMinutes: { type: 'array', items: { type: 'number', minimum: 1, maximum: 120 } },
            windowsPopup: { type: 'boolean' },
            speakInCharacter: { type: 'boolean' },
          },
        },
      },
      required: ['name', 'cron', 'timezone', 'prompt'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_automation',
    description:
      'Update fields (name, description, runner, cron, timezone, prompt, enabled, reuseConversation, model, announceAudio) on an existing automation by id or exact name.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Automation id or exact name.' },
        name: { type: 'string' },
        description: { type: 'string' },
        runner: { type: 'string', enum: ['gemini', 'character'] },
        cron: { type: 'string' },
        timezone: { type: 'string' },
        prompt: { type: 'string' },
        enabled: { type: 'boolean' },
        reuseConversation: { type: 'boolean' },
        model: { type: 'string' },
        announceAudio: { type: 'boolean' },
        notification: {
          type: 'object',
          properties: {
            notifyOnFinish: { type: 'boolean' },
            preRunLeadMinutes: { type: 'array', items: { type: 'number', minimum: 1, maximum: 120 } },
            windowsPopup: { type: 'boolean' },
            speakInCharacter: { type: 'boolean' },
          },
        },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'toggle_automation',
    description:
      'Enable or pause an existing persistent automation by id or exact name.',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'The automation id (or exact name) to enable or pause.',
        },
        enabled: {
          type: 'boolean',
          description: 'True to enable/arm the automation, false to pause it.',
        },
      },
      required: ['id', 'enabled'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_automation',
    description:
      'Permanently delete a persistent automation and its run history from disk.',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'The automation id (or exact name) to delete.',
        },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
] as const;

const MCP_INSTRUCTIONS = [
  'Use the space-automations tools to create, list, update, pause/resume, or delete recurring automations and daily briefings.',
  'Always prefer space-automations/create_automation over the built-in schedule tool so automations persist across app restarts and appear in the Automations dashboard.',
].join(' ');

function readJsonBody(req: IncomingMessage, maxBytes = 256 * 1024): Promise<string> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        rejectBody(new Error('MCP request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
    req.on('error', rejectBody);
  });
}

function sendRpcJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  sessionId = 'space-automations-1',
): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Mcp-Session-Id': sessionId,
  });
  res.end(JSON.stringify(body));
}

function toolResult(payload: unknown, isError = false): {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
} {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

export function createLoopsMcpHandler(
  options: LoopsMcpHandlerOptions,
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const version = options.version ?? '0.1.6';

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (options.authToken) {
      const authHeader = req.headers.authorization ?? '';
      if (authHeader !== `Bearer ${options.authToken}`) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }
    }

    if (req.method === 'GET') {
      res.writeHead(405, { Allow: 'POST, DELETE' });
      res.end();
      return;
    }

    if (req.method === 'DELETE') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true }));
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
      sendRpcJson(res, 400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: err instanceof Error ? err.message : 'Invalid body' },
      });
      return;
    }

    if (!rawBody.trim()) {
      res.writeHead(202);
      res.end();
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody);
    } catch {
      sendRpcJson(res, 400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      });
      return;
    }

    const parsed = JsonRpcRequestSchema.safeParse(parsedJson);
    if (!parsed.success) {
      sendRpcJson(res, 400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid JSON-RPC request' },
      });
      return;
    }

    const msg = parsed.data;
    if (msg.id === undefined || msg.method.startsWith('notifications/')) {
      res.writeHead(202);
      res.end();
      return;
    }

    if (msg.method === 'initialize') {
      const params =
        typeof msg.params === 'object' && msg.params !== null
          ? (msg.params as Record<string, unknown>)
          : {};
      const protocolVersion =
        typeof params.protocolVersion === 'string' && params.protocolVersion.length > 0
          ? params.protocolVersion
          : '2025-03-26';
      sendRpcJson(res, 200, {
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: SPACE_AUTOMATIONS_MCP_SERVER_NAME, version },
          instructions: MCP_INSTRUCTIONS,
        },
      });
      return;
    }

    if (msg.method === 'ping') {
      sendRpcJson(res, 200, { jsonrpc: '2.0', id: msg.id, result: {} });
      return;
    }

    if (msg.method === 'tools/list') {
      sendRpcJson(res, 200, {
        jsonrpc: '2.0',
        id: msg.id,
        result: { tools: TOOL_DEFINITIONS },
      });
      return;
    }

    if (msg.method === 'tools/call') {
      const params =
        typeof msg.params === 'object' && msg.params !== null
          ? (msg.params as Record<string, unknown>)
          : {};
      const toolName = typeof params.name === 'string' ? params.name : '';
      const rawArgs =
        typeof params.arguments === 'object' && params.arguments !== null
          ? (params.arguments as Record<string, unknown>)
          : {};

      try {
        switch (toolName) {
          case 'list_automations': {
            sendRpcJson(res, 200, {
              jsonrpc: '2.0',
              id: msg.id,
              result: toolResult({ automations: options.loops.getAll() }),
            });
            return;
          }

          case 'create_automation': {
            const rawTz = typeof rawArgs.timezone === 'string' ? rawArgs.timezone : undefined;
            const rawPrompt = typeof rawArgs.prompt === 'string' ? rawArgs.prompt : '';
            const normalizedTz = normalizeTimezone(rawTz, rawPrompt);
            const validated = AutomationCreateInputSchema.safeParse({
              name: rawArgs.name,
              description: typeof rawArgs.description === 'string' ? rawArgs.description : '',
              runner: rawArgs.runner === 'character' ? 'character' : 'gemini',
              cron: rawArgs.cron,
              timezone: normalizedTz,
              prompt: rawArgs.prompt,
              enabled: typeof rawArgs.enabled === 'boolean' ? rawArgs.enabled : false,
              reuseConversation:
                typeof rawArgs.reuseConversation === 'boolean' ? rawArgs.reuseConversation : false,
              model: typeof rawArgs.model === 'string' ? rawArgs.model : '',
              announceAudio:
                typeof rawArgs.announceAudio === 'boolean' ? rawArgs.announceAudio : true,
            });
            if (!validated.success) {
              sendRpcJson(res, 200, {
                jsonrpc: '2.0',
                id: msg.id,
                result: toolResult(
                  { error: validated.error.issues[0]?.message ?? 'Invalid automation parameters' },
                  true,
                ),
              });
              return;
            }
            const existing = options.loops.findMatching(validated.data.cron, validated.data.prompt);
            if (existing) {
              sendRpcJson(res, 200, {
                jsonrpc: '2.0',
                id: msg.id,
                result: toolResult({ alreadyExists: true, automation: existing }),
              });
              return;
            }
            const created = await options.loops.create(validated.data);
            sendRpcJson(res, 200, {
              jsonrpc: '2.0',
              id: msg.id,
              result: toolResult({ created: true, automation: created }),
            });
            return;
          }

          case 'update_automation': {
            const id = typeof rawArgs.id === 'string' ? rawArgs.id.trim() : '';
            if (!id) {
              sendRpcJson(res, 200, {
                jsonrpc: '2.0',
                id: msg.id,
                result: toolResult({ error: 'id is required' }, true),
              });
              return;
            }
            const patchRaw: Record<string, unknown> = { ...rawArgs };
            delete patchRaw.id;
            if (typeof patchRaw.timezone === 'string') {
              patchRaw.timezone = normalizeTimezone(patchRaw.timezone);
            }
            const validated = AutomationUpdateInputSchema.safeParse(patchRaw);
            if (!validated.success) {
              sendRpcJson(res, 200, {
                jsonrpc: '2.0',
                id: msg.id,
                result: toolResult(
                  { error: validated.error.issues[0]?.message ?? 'Invalid update arguments' },
                  true,
                ),
              });
              return;
            }
            const updated = await options.loops.update(id, validated.data);
            if (!updated) {
              sendRpcJson(res, 200, {
                jsonrpc: '2.0',
                id: msg.id,
                result: toolResult({ error: `No automation found matching "${id}"` }, true),
              });
              return;
            }
            sendRpcJson(res, 200, {
              jsonrpc: '2.0',
              id: msg.id,
              result: toolResult({ updated: true, automation: updated }),
            });
            return;
          }

          case 'toggle_automation': {
            const validated = ToggleLoopArgsSchema.safeParse(rawArgs);
            if (!validated.success) {
              sendRpcJson(res, 200, {
                jsonrpc: '2.0',
                id: msg.id,
                result: toolResult(
                  { error: validated.error.issues[0]?.message ?? 'Invalid toggle arguments' },
                  true,
                ),
              });
              return;
            }
            const updated = await options.loops.toggle(validated.data.id, validated.data.enabled);
            if (!updated) {
              sendRpcJson(res, 200, {
                jsonrpc: '2.0',
                id: msg.id,
                result: toolResult({ error: `No automation found matching "${validated.data.id}"` }, true),
              });
              return;
            }
            sendRpcJson(res, 200, {
              jsonrpc: '2.0',
              id: msg.id,
              result: toolResult({ updated: true, automation: updated }),
            });
            return;
          }

          case 'delete_automation': {
            const validated = DeleteLoopArgsSchema.safeParse(rawArgs);
            if (!validated.success) {
              sendRpcJson(res, 200, {
                jsonrpc: '2.0',
                id: msg.id,
                result: toolResult(
                  { error: validated.error.issues[0]?.message ?? 'Invalid delete arguments' },
                  true,
                ),
              });
              return;
            }
            const removed = await options.loops.remove(validated.data.id);
            if (!removed) {
              sendRpcJson(res, 200, {
                jsonrpc: '2.0',
                id: msg.id,
                result: toolResult({ error: `No automation found matching "${validated.data.id}"` }, true),
              });
              return;
            }
            sendRpcJson(res, 200, {
              jsonrpc: '2.0',
              id: msg.id,
              result: toolResult({ deleted: true, id: removed.id, name: removed.name }),
            });
            return;
          }

          default:
            sendRpcJson(res, 200, {
              jsonrpc: '2.0',
              id: msg.id,
              result: toolResult({ error: `Unknown tool: ${toolName}` }, true),
            });
            return;
        }
      } catch (err) {
        sendRpcJson(res, 200, {
          jsonrpc: '2.0',
          id: msg.id,
          result: toolResult(
            { error: err instanceof Error ? err.message : String(err) },
            true,
          ),
        });
        return;
      }
    }

    sendRpcJson(res, 200, {
      jsonrpc: '2.0',
      id: msg.id,
      error: { code: -32601, message: `Method not found: ${msg.method}` },
    });
  };
}
