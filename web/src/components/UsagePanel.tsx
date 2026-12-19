import type { ContextUsage, PlanQuota } from '@antigravity-space/shared';
import { useI18n, type I18nContextValue } from '../i18n/index.js';
import { findActiveQuotaGroup, formatTokens } from './ControlStrip.js';

export interface UsagePanelProps {
  readonly tierName: string;
  readonly currentModel: string;
  readonly contextUsage: ContextUsage;
  readonly quota: PlanQuota | null;
  readonly refreshingQuota: boolean;
  onRefreshQuota(): void;
  onClose(): void;
}

function formatResetTime(iso: string, pick: I18nContextValue['pick']): string {
  if (!iso || iso.startsWith('1970-01-01')) return pick('Full / no active timer', '已满 / 无倒计时');
  const target = Date.parse(iso);
  if (Number.isNaN(target)) return iso;
  const diffMs = target - Date.now();
  if (diffMs <= 0) return pick('Refreshing soon', '即将刷新');
  const totalMin = Math.round(diffMs / 60_000);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remH = hours % 24;
    return pick(`Resets in ${days}d ${remH}h`, `${days} 天 ${remH} 小时后重置`);
  }
  if (hours > 0) return pick(`Resets in ${hours}h ${mins}m`, `${hours} 小时 ${mins} 分钟后重置`);
  return pick(`Resets in ${mins}m`, `${mins} 分钟后重置`);
}

function barColorForRemaining(fraction: number): string {
  if (fraction <= 0.15) return '#f87171';
  if (fraction <= 0.35) return '#fbbf24';
  return '#34d399';
}

export function UsagePanel(props: UsagePanelProps) {
  const { locale, t, pick } = useI18n();
  const { contextUsage, quota } = props;
  const ctxPct =
    contextUsage.size > 0
      ? Math.min(100, (contextUsage.used / contextUsage.size) * 100)
      : 0;
  const ctxBarColor = ctxPct >= 80 ? '#f87171' : ctxPct >= 60 ? '#fbbf24' : '#a78bfa';
  const activeGroup = findActiveQuotaGroup(quota, props.currentModel);

  return (
    <aside className="dock-card" aria-label={pick('Context and Plan Usage', '上下文与方案用量')}>
      <div className="drawer-header">
        <h2>{pick('Context & Plan Usage', '上下文与方案用量')}</h2>
        <div className="drawer-header-actions">
          <button
            type="button"
            className="btn-secondary"
            disabled={props.refreshingQuota}
            onClick={props.onRefreshQuota}
          >
            {props.refreshingQuota ? pick('Refreshing...', '刷新中...') : t('common.refresh')}
          </button>
          <button type="button" className="btn-ghost" onClick={props.onClose}>
            {t('common.close')}
          </button>
        </div>
      </div>

      <div className="drawer-body">
        <section className="usage-section">
          <div className="usage-head-row">
            <strong>{pick('Context Window', '上下文窗口')}</strong>
            <span className="usage-mono">
              {formatTokens(contextUsage.used)} / {formatTokens(contextUsage.size)} ({ctxPct.toFixed(1)}%)
            </span>
          </div>
          <div className="usage-bar-track">
            <div
              className="usage-bar-fill"
              style={{ width: `${Math.max(1.5, ctxPct).toFixed(1)}%`, backgroundColor: ctxBarColor }}
            />
          </div>

          <div className="usage-stat-grid">
            <div className="usage-stat-box">
              <span className="usage-stat-label">{pick('Cache Hit', '缓存命中率')}</span>
              <strong className="usage-stat-val">{contextUsage.cacheHitRate.toFixed(1)}%</strong>
            </div>
            <div className="usage-stat-box">
              <span className="usage-stat-label">{pick('Last Speed', '上次速度')}</span>
              <strong className="usage-stat-val">
                {contextUsage.outputTokensPerSec > 0 ? `${contextUsage.outputTokensPerSec} tok/s` : '--'}
              </strong>
            </div>
            <div className="usage-stat-box">
              <span className="usage-stat-label">{pick('Turns', '轮数')}</span>
              <strong className="usage-stat-val">{contextUsage.turnCount}</strong>
            </div>
            <div className="usage-stat-box">
              <span className="usage-stat-label">{pick('Session Total', '本会话总计')}</span>
              <strong className="usage-stat-val">{formatTokens(contextUsage.sessionTotalTokens)}</strong>
            </div>
          </div>

          <div className="usage-breakdown">
            <span>{pick('Last Input', '上次输入')}: {formatTokens(contextUsage.inputTokens)}</span>
            <span>{pick('Cached Read', '缓存读取')}: {formatTokens(contextUsage.cachedReadTokens)}</span>
            <span>{pick('Thought', '思考')}: {formatTokens(contextUsage.thoughtTokens)}</span>
            <span>{pick('Output', '输出')}: {formatTokens(contextUsage.outputTokens)}</span>
          </div>
        </section>

        <section className="usage-section">
          <div className="usage-head-row">
            <strong>{pick('Plan Quota', '方案额度')}</strong>
            <span className="pill subtle">{props.tierName}</span>
          </div>

          {!quota ? (
            <p className="hint-text">
              {pick('Loading plan quota from agy CLI...', '正在从 agy CLI 加载方案额度...')}
            </p>
          ) : !quota.available ? (
            <p className="hint-text">
              {quota.note ?? pick('Plan quota unavailable.', '方案额度暂不可用。')}
            </p>
          ) : (
            <div className="quota-group-list">
              {quota.groups.map((group) => {
                const isActive = activeGroup?.name === group.name;
                return (
                  <div
                    key={group.name}
                    className={`quota-card ${isActive ? 'quota-card-active' : ''}`}
                  >
                    <div className="usage-head-row">
                      <strong>{group.name}</strong>
                      {isActive && <span className="pill cap-pill">{pick('Active', '当前使用')}</span>}
                    </div>
                    {group.description && <p className="quota-desc">{group.description}</p>}

                    {group.buckets.map((b) => {
                      const pct = Math.round(b.remainingFraction * 100);
                      return (
                        <div key={b.id} className="quota-bucket">
                          <div className="usage-head-row">
                            <span className="quota-bucket-label">{b.name}</span>
                            <span className="usage-mono">{pct}%</span>
                          </div>
                          <div className="usage-bar-track">
                            <div
                              className="usage-bar-fill"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: barColorForRemaining(b.remainingFraction),
                              }}
                            />
                          </div>
                          <div className="quota-reset-line">{formatResetTime(b.resetTime, pick)}</div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
              <p className="hint-text">
                {pick(
                  `Updated ${new Date(quota.fetchedAt).toLocaleTimeString(locale)}`,
                  `更新于 ${new Date(quota.fetchedAt).toLocaleTimeString(locale)}`,
                )}
              </p>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
