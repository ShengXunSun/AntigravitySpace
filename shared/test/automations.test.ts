import { describe, expect, it } from 'vitest';
import {
  AUTOMATION_TEMPLATES,
  AutomationCreateInputSchema,
  buildSidecarJson,
  cadenceToCron,
  cronToCadence,
  describeCron,
} from '../src/automations.js';

describe('automations cadence, description, and sidecar export', () => {
  it('round-trips hourly, daily, weekdays, weekly, and custom cron expressions', () => {
    const cases: readonly (readonly [string, string])[] = [
      ['0 * * * *', 'hourly'],
      ['15 */3 * * *', 'hourly'],
      ['30 8 * * *', 'daily'],
      ['0 9 * * 1-5', 'weekdays'],
      ['45 17 * * 1,3,5', 'weekly'],
      ['*/10 9-17 * * 1-5', 'custom'],
    ];

    for (const [cron, expectedKind] of cases) {
      const cadence = cronToCadence(cron);
      expect(cadence.kind).toBe(expectedKind);
      expect(cadenceToCron(cadence)).toBe(cron);
    }

    // Normalizes 1,2,3,4,5 to weekdays and day 7 to Sunday (0).
    expect(cadenceToCron(cronToCadence('0 8 * * 1,2,3,4,5'))).toBe('0 8 * * 1-5');
    expect(cadenceToCron(cronToCadence('0 10 * * 7,2'))).toBe('0 10 * * 0,2');
  });

  it('formats readable schedule descriptions with optional timezone', () => {
    expect(describeCron('0 * * * *')).toBe('Every hour');
    expect(describeCron('30 */2 * * *', 'UTC')).toBe('Every 2 hours at :30 (UTC)');
    expect(describeCron('15 8 * * *')).toBe('Daily at 08:15');
    expect(describeCron('0 9 * * 1-5', 'Asia/Tokyo')).toBe('Weekdays at 09:00 (Asia/Tokyo)');
    expect(describeCron('0 17 * * 5')).toBe('Weekly on Fri at 17:00');
    expect(describeCron('0 9 1 * *')).toBe('Cron 0 9 1 * *');
  });

  it('builds Antigravity Desktop sidecar.json with optional reuse-conversation and model flags', () => {
    const simple = buildSidecarJson({
      name: 'Morning Brief',
      description: 'Check today.',
      cron: '0 8 * * 1-5',
      timezone: 'America/Los_Angeles',
      prompt: 'Summarize today.',
      reuseConversation: false,
      model: '',
    });
    expect(simple).toEqual({
      builtin: 'schedule',
      args: [
        'CRON_TZ=America/Los_Angeles 0 8 * * 1-5',
        'agentapi',
        'new-conversation',
        '--',
        'Summarize today.',
      ],
      restart_policy: 'always',
      display_name: 'Morning Brief',
      description: 'Check today.',
      agent_permissions: { access_grants: [] },
    });

    const full = buildSidecarJson({
      name: 'Weekly Review',
      description: '',
      cron: '0 17 * * 5',
      timezone: 'Asia/Tokyo',
      prompt: 'Review goals.',
      reuseConversation: true,
      model: 'gemini-4-neon-high',
    });
    expect(full.args).toEqual([
      'CRON_TZ=Asia/Tokyo 0 17 * * 5',
      '--reuse-conversation',
      'agentapi',
      'new-conversation',
      '--model=gemini-4-neon-high',
      '--',
      'Review goals.',
    ]);
    expect(full.description).toBe('Weekly on Fri at 17:00 (Asia/Tokyo)');
  });

  it('defaults newly parsed automations to paused and silent', () => {
    const parsed = AutomationCreateInputSchema.parse({
      name: 'Check mail',
      cron: '0 9 * * *',
      timezone: 'UTC',
      prompt: 'Summarize unread mail.',
    });
    expect(parsed.enabled).toBe(false);
    expect(parsed.runner).toBe('gemini');
    expect(parsed.reuseConversation).toBe(false);
    expect(parsed.announceAudio).toBe(false);
    expect(parsed.model).toBe('');
    expect(AUTOMATION_TEMPLATES).toHaveLength(5);
  });
});
