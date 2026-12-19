import {
  cronToCadence,
  describeCron,
  type AutomationJob,
  type AutomationStatus,
  type AutomationTemplate,
  type UiLanguage,
} from '@antigravity-space/shared';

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

const DAY_LABELS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

const TEMPLATE_ZH_COPY: Readonly<
  Record<
    string,
    { readonly name: string; readonly description: string; readonly prompt: string }
  >
> = {
  'morning-brief': {
    name: '每日晨间日程简报',
    description: '汇总今日日程事件、时间冲突与待完成目标。',
    prompt:
      '查看我今天的 Google 日历事件和 Daily Space 目标。用简洁的项目符号列出最重要的 3 项优先事项、任何日程冲突，以及一个切实可行的首要任务。',
  },
  'email-digest': {
    name: '每日邮件摘要',
    description: '筛选过去 24 小时内需要回复的未读邮件。',
    prompt:
      '搜索我过去 24 小时内的未读 Gmail 邮件，按“需要处理”和“仅供参考”分组。每条用一行列出发件人与主题，不要发送任何回复。',
  },
  'weekly-goals': {
    name: '每周目标回顾',
    description: '复盘本周完成情况并规划下周重点。',
    prompt:
      '查看我的 Daily Space 目标和已完成的日程块。总结本周进展，列出值得顺延到周一的未完成事项，并为下周建议 3 个核心聚焦目标。',
  },
  'hourly-check': {
    name: '每小时会议提醒',
    description: '检查未来 90 分钟内即将开始的会议。',
    prompt:
      '检查 Google 日历中未来 90 分钟内即将开始的会议。如有会议，请列出标题、开始时间和关键链接；如果没有，请回复“暂无即将开始的会议。”',
  },
  'character-checkin': {
    name: '两小时角色问候',
    description: '当前角色每两小时自然地向你打招呼并关心你的近况。',
    prompt: '结合当前时段自然地打个招呼，关心一下现在进展如何，并送上一句简短温暖的鼓励。',
  },
};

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

export function localizeAutomationTemplate(
  template: AutomationTemplate,
  lang: UiLanguage = 'en',
): AutomationTemplate {
  if (lang !== 'zh') return template;
  const zh = TEMPLATE_ZH_COPY[template.id];
  if (!zh) return template;
  return {
    ...template,
    name: zh.name,
    description: zh.description,
    prompt: zh.prompt,
  };
}

export function formatScheduleSummary(
  cron: string,
  timezone?: string,
  lang: UiLanguage = 'en',
): string {
  if (lang !== 'zh') return describeCron(cron, timezone);
  const c = cronToCadence(cron);
  const timeStr = `${pad2(c.hour)}:${pad2(c.minute)}`;
  const tzSuffix = timezone ? `（${timezone}）` : '';
  switch (c.kind) {
    case 'hourly':
      if (c.intervalHours === 1) {
        return c.minute === 0
          ? `每小时${tzSuffix}`
          : `每小时第 ${pad2(c.minute)} 分${tzSuffix}`;
      }
      return c.minute === 0
        ? `每 ${c.intervalHours} 小时${tzSuffix}`
        : `每 ${c.intervalHours} 小时第 ${pad2(c.minute)} 分${tzSuffix}`;
    case 'daily':
      return `每天 ${timeStr}${tzSuffix}`;
    case 'weekdays':
      return `工作日 ${timeStr}${tzSuffix}`;
    case 'weekly': {
      const names = c.daysOfWeek.map((d) => DAY_LABELS_ZH[d] ?? '周一').join('、');
      return `每周${names} ${timeStr}${tzSuffix}`;
    }
    case 'custom':
      return `Cron ${c.customCron}${tzSuffix}`;
    default: {
      const _exhaustive: never = c.kind;
      return String(_exhaustive);
    }
  }
}

export function formatRelativeTime(
  iso: string | null | undefined,
  nowMs = Date.now(),
  lang: UiLanguage = 'en',
): string {
  const isZh = lang === 'zh';
  if (!iso) return isZh ? '从未' : 'Never';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return isZh ? '未知' : 'Unknown';
  const diffSec = Math.round((ts - nowMs) / 1000);
  const abs = Math.abs(diffSec);
  const past = diffSec < 0;

  if (abs < 45) {
    if (isZh) return past ? '刚刚' : '即将开始';
    return past ? 'Just now' : 'In a moment';
  }
  if (abs < 3600) {
    const m = Math.round(abs / 60);
    if (isZh) return past ? `${m} 分钟前` : `${m} 分钟后`;
    return past ? `${m}m ago` : `in ${m}m`;
  }
  if (abs < 86_400) {
    const h = Math.round(abs / 3600);
    if (isZh) return past ? `${h} 小时前` : `${h} 小时后`;
    return past ? `${h}h ago` : `in ${h}h`;
  }
  if (abs < 86_400 * 7) {
    const d = Math.round(abs / 86_400);
    if (isZh) return past ? `${d} 天前` : `${d} 天后`;
    return past ? `${d}d ago` : `in ${d}d`;
  }
  try {
    return new Intl.DateTimeFormat(isZh ? 'zh-CN' : 'en-US', {
      month: 'short',
      day: 'numeric',
    }).format(new Date(ts));
  } catch {
    return iso.slice(0, 10);
  }
}

export function formatDateTime(
  iso: string | null | undefined,
  timezone?: string,
  opts?: { readonly includeSeconds?: boolean; readonly lang?: UiLanguage },
  langParam?: UiLanguage,
): string {
  const lang: UiLanguage = langParam ?? opts?.lang ?? 'en';
  const isZh = lang === 'zh';
  if (!iso) return isZh ? '无' : 'None';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const locale = isZh ? 'zh-CN' : 'en-US';
  try {
    return new Intl.DateTimeFormat(locale, {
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
    return new Date(ts).toLocaleString(locale, { hourCycle: 'h23' });
  }
}

export function formatDuration(
  ms: number | null | undefined,
  lang: UiLanguage = 'en',
): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '';
  const isZh = lang === 'zh';
  if (ms < 1000) return isZh ? `${Math.round(ms)} 毫秒` : `${Math.round(ms)} ms`;
  if (ms < 60_000) {
    const secs = (ms / 1000).toFixed(ms < 10_000 ? 1 : 0);
    return isZh ? `${secs} 秒` : `${secs} s`;
  }
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (isZh) return secs > 0 ? `${mins}分${secs}秒` : `${mins}分钟`;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export type JobVisualTone = 'running' | 'error' | 'active' | 'paused';

export function getJobVisualStatus(
  job: Pick<AutomationJob, 'enabled' | 'lastStatus'>,
  lang: UiLanguage = 'en',
): {
  readonly tone: JobVisualTone;
  readonly label: string;
} {
  const isZh = lang === 'zh';
  if (job.lastStatus === 'running') {
    return { tone: 'running', label: isZh ? '运行中' : 'Running' };
  }
  if (!job.enabled) {
    return { tone: 'paused', label: isZh ? '已暂停' : 'Paused' };
  }
  if (job.lastStatus === 'error') {
    return { tone: 'error', label: isZh ? '错误' : 'Error' };
  }
  return { tone: 'active', label: isZh ? '已启用' : 'Active' };
}

export function formatLastStatusLabel(
  status: AutomationStatus,
  lang: UiLanguage = 'en',
): string {
  const isZh = lang === 'zh';
  switch (status) {
    case 'ok':
      return isZh ? '已完成' : 'Completed';
    case 'error':
      return isZh ? '失败' : 'Failed';
    case 'running':
      return isZh ? '运行中' : 'Running';
    case 'never':
      return isZh ? '从未运行' : 'Never run';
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
