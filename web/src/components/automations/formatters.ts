import type { AutomationJob, AutomationStatus } from '@antigravity-space/shared';

export const COMMON_TIMEZONES: readonly string[] = [
  'UTC',
  'America/Los_Angeles',
  'America/Denver',
  'America/Chicago',
  'America/New_York',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Australia/Sydney',
  'Pacific/Auckland',
];

export function getHostTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export function formatRelativeTime(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return 'Never';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Unknown';
  const diffSec = Math.round((ts - nowMs) / 1000);
  const abs = Math.abs(diffSec);
  const past = diffSec < 0;

  if (abs < 45) return past ? 'Just now' : 'In a moment';
  if (abs < 3600) {
    const m = Math.round(abs / 60);
    return past ? `${m}m ago` : `in ${m}m`;
  }
  if (abs < 86_400) {
    const h = Math.round(abs / 3600);
    return past ? `${h}h ago` : `in ${h}h`;
  }
  if (abs < 86_400 * 7) {
    const d = Math.round(abs / 86_400);
    return past ? `${d}d ago` : `in ${d}d`;
  }
  try {
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(ts));
  } catch {
    return iso.slice(0, 10);
  }
}

export function formatDateTime(
  iso: string | null | undefined,
  timezone?: string,
  opts?: { readonly includeSeconds?: boolean },
): string {
  if (!iso) return 'None';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || undefined,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      ...(opts?.includeSeconds ? { second: '2-digit' } : {}),
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString('en-US', { hourCycle: 'h23' });
  }
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export type JobVisualTone = 'running' | 'error' | 'active' | 'paused';

export function getJobVisualStatus(job: Pick<AutomationJob, 'enabled' | 'lastStatus'>): {
  readonly tone: JobVisualTone;
  readonly label: string;
} {
  if (job.lastStatus === 'running') {
    return { tone: 'running', label: 'Running' };
  }
  if (!job.enabled) {
    return { tone: 'paused', label: 'Paused' };
  }
  if (job.lastStatus === 'error') {
    return { tone: 'error', label: 'Error' };
  }
  return { tone: 'active', label: 'Active' };
}

export function formatLastStatusLabel(status: AutomationStatus): string {
  switch (status) {
    case 'ok':
      return 'Completed';
    case 'error':
      return 'Failed';
    case 'running':
      return 'Running';
    case 'never':
      return 'Never run';
    default: {
      const _exhaustive: never = status;
      return String(_exhaustive);
    }
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through.
  }
  return false;
}
