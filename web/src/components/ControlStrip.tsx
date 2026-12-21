import type { ContextUsage, ModelOption, PlanQuota } from '@antigravity-space/shared';
import { useI18n } from '../i18n/index.js';
import { ensureModelOptions } from '../utils/modelLabels.js';

const THOUGHT_LABELS_ZH: Readonly<Record<string, string>> = {
  off: '关',
  none: '无',
  auto: '自动',
  minimal: '极低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最高',
};

function localizeThoughtLabel(option: ModelOption, isZh: boolean): string {
  if (!isZh) return option.name;
  return THOUGHT_LABELS_ZH[option.value.trim().toLowerCase()] ?? option.name;
}

export interface ControlStripProps {
  readonly currentModel: string;
  readonly models: readonly ModelOption[];
  readonly currentThoughtLevel: string;
  readonly thoughtLevels: readonly ModelOption[];
  readonly contextUsage: ContextUsage;
  readonly quota: PlanQuota | null;
  readonly glassOpacity: number;
  readonly usageOpen: boolean;
  onSetModel(model: string): void;
  onSetThoughtLevel(level: string): void;
  onOpenUsage(): void;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 100_000 && n % 1_000 === 0) return `${Math.round(n / 1_000)}k`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

export function findActiveQuotaGroup(quota: PlanQuota | null, currentModel: string) {
  if (!quota || !quota.available || quota.groups.length === 0) return null;
  const isThirdParty = /claude|gpt/i.test(currentModel);
  const match = quota.groups.find((g) =>
    isThirdParty ? /claude|gpt/i.test(g.name) : /gemini/i.test(g.name),
  );
  return match ?? quota.groups[0] ?? null;
}

function ProgressRing({ fraction, color }: { readonly fraction: number; readonly color: string }) {
  const clamped = Math.max(0, Math.min(1, fraction));
  const r = 5.5;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - clamped);

  return (
    <svg className="mini-ring" viewBox="0 0 16 16" aria-hidden="true">
      <circle className="mini-ring-track" cx="8" cy="8" r={r} />
      <circle
        className="mini-ring-fill"
        cx="8"
        cy="8"
        r={r}
        stroke={color}
        strokeDasharray={circ}
        strokeDashoffset={offset}
      />
    </svg>
  );
}

export function ControlStrip(props: ControlStripProps) {
  const { isZh, pick } = useI18n();
  const ctxFrac =
    props.contextUsage.size > 0
      ? Math.min(1, props.contextUsage.used / props.contextUsage.size)
      : 0;
  const ctxPct = Math.round(ctxFrac * 100);
  const ctxColor = ctxPct >= 80 ? '#f87171' : ctxPct >= 60 ? '#fbbf24' : '#a78bfa';

  const activeGroup = findActiveQuotaGroup(props.quota, props.currentModel);
  const bucket5h = activeGroup?.buckets.find((b) => b.window === '5h');
  const bucketWk = activeGroup?.buckets.find((b) => b.window === 'weekly');
  const primaryFrac = bucket5h?.remainingFraction ?? bucketWk?.remainingFraction ?? 1;
  const quotaColor =
    primaryFrac <= 0.15 ? '#f87171' : primaryFrac <= 0.35 ? '#fbbf24' : '#34d399';

  const modelOptions = ensureModelOptions(props.models, props.currentModel);
  const thoughtOptions = ensureModelOptions(props.thoughtLevels, props.currentThoughtLevel);

  return (
    <div
      className="control-strip"
      style={{
        backgroundColor: `rgba(12, 16, 34, ${Math.min(0.9, props.glassOpacity + 0.08).toFixed(2)})`,
      }}
    >
      <div className="control-strip-selectors">
        <select
          className="compact-select"
          aria-label={pick('Gemini Assistant model', 'Gemini 助手模型')}
          value={props.currentModel}
          onChange={(e) => props.onSetModel(e.target.value)}
        >
          {modelOptions.map((m) => (
            <option key={m.value} value={m.value}>
              {m.name}
            </option>
          ))}
        </select>

        <select
          className="compact-select thinking-select"
          aria-label={pick('Gemini Assistant thinking level', 'Gemini 助手思考深度')}
          value={props.currentThoughtLevel}
          onChange={(e) => props.onSetThoughtLevel(e.target.value)}
        >
          {thoughtOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {pick(`Think: ${opt.name}`, `思考：${localizeThoughtLabel(opt, isZh)}`)}
            </option>
          ))}
        </select>
      </div>

      <div className="control-strip-meters">
        <button
          type="button"
          className={`meter-pill ${props.usageOpen ? 'active' : ''}`}
          onClick={props.onOpenUsage}
          title={pick('View context window and token breakdown', '查看上下文窗口与 Token 明细')}
        >
          <ProgressRing fraction={ctxFrac} color={ctxColor} />
          <span>
            {pick('ctx', '上下文')} {formatTokens(props.contextUsage.used)}/
            {formatTokens(props.contextUsage.size)} ({ctxPct}%)
          </span>
        </button>

        <button
          type="button"
          className={`meter-pill ${props.usageOpen ? 'active' : ''}`}
          onClick={props.onOpenUsage}
          title={pick('View plan quota limits and reset timers', '查看方案额度限制与重置倒计时')}
        >
          <ProgressRing fraction={primaryFrac} color={quotaColor} />
          {activeGroup ? (
            <span>
              {bucket5h
                ? pick(
                    `5h ${Math.round(bucket5h.remainingFraction * 100)}%`,
                    `5小时 ${Math.round(bucket5h.remainingFraction * 100)}%`,
                  )
                : ''}
              {bucket5h && bucketWk ? ' · ' : ''}
              {bucketWk
                ? pick(
                    `wk ${Math.round(bucketWk.remainingFraction * 100)}%`,
                    `每周 ${Math.round(bucketWk.remainingFraction * 100)}%`,
                  )
                : ''}
            </span>
          ) : (
            <span>{pick('Quota', '额度')}</span>
          )}
        </button>
      </div>
    </div>
  );
}
