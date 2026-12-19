import type { SpaceMutation, SpaceProfile, WidgetId, WidgetPlacement } from '@daily-space/core/browser';
import { useEffect, useMemo, type ReactElement } from 'react';
import { useI18n } from '../../i18n/index.js';
import { formatWeekdays, getWidgetMeta } from '../../utils/format.js';
import { ArrowDownIcon, ArrowUpIcon, WidgetIcon, XIcon } from './Icons';

export interface CustomizeDrawerProps {
  readonly open: boolean;
  readonly activeProfile: SpaceProfile;
  readonly profiles: readonly SpaceProfile[];
  readonly autoSwitchProfileByDay: boolean;
  readonly onClose: () => void;
  readonly onMutate: (mutation: SpaceMutation) => Promise<boolean>;
}

export function CustomizeDrawer({
  open,
  activeProfile,
  profiles,
  autoSwitchProfileByDay,
  onClose,
  onMutate,
}: CustomizeDrawerProps): ReactElement | null {
  const { lang, pick } = useI18n();
  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const sortedWidgets = useMemo<readonly WidgetPlacement[]>(
    () => [...activeProfile.widgets].sort((left, right) => left.order - right.order),
    [activeProfile.widgets],
  );

  if (!open) {
    return null;
  }

  const handleMove = (index: number, delta: -1 | 1): void => {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= sortedWidgets.length) {
      return;
    }
    const reordered: WidgetId[] = sortedWidgets.map((widget) => widget.id);
    const current = reordered[index];
    const swap = reordered[targetIndex];
    if (current === undefined || swap === undefined) {
      return;
    }
    reordered[index] = swap;
    reordered[targetIndex] = current;
    void onMutate({
      kind: 'reorder_widgets',
      profileId: activeProfile.id,
      orderedIds: reordered,
    });
  };

  const handleToggleWidget = (widget: WidgetPlacement): void => {
    void onMutate({
      kind: 'update_widget',
      profileId: activeProfile.id,
      widgetId: widget.id,
      enabled: !widget.enabled,
    });
  };

  const handleToggleSpan = (widget: WidgetPlacement): void => {
    void onMutate({
      kind: 'update_widget',
      profileId: activeProfile.id,
      widgetId: widget.id,
      span: widget.span === 'half' ? 'full' : 'half',
    });
  };

  return (
    <div className="ds-drawer-backdrop" onClick={onClose} data-testid="customize-backdrop">
      <aside
        className="ds-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ds-customize-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="ds-drawer-head">
          <div>
            <h2 id="ds-customize-title" className="ds-drawer-title">
              {pick('Customize Space', '自定义空间')}
            </h2>
            <p className="ds-drawer-sub">
              {pick('Changes save automatically to your Space.', '更改会自动保存到你的空间。')}
            </p>
          </div>
          <button
            type="button"
            className="ds-icon-btn"
            onClick={onClose}
            aria-label={pick('Close customize drawer', '关闭自定义抽屉')}
          >
            <XIcon size={16} />
          </button>
        </div>

        <div className="ds-drawer-body">
          <section className="ds-drawer-section">
            <h3 className="ds-section-label">{pick('Space profile', '空间配置方案')}</h3>
            <div className="ds-profile-list">
              {profiles.map((profile) => {
                const isActive = profile.id === activeProfile.id;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    className={isActive ? 'ds-profile-btn is-active' : 'ds-profile-btn'}
                    aria-pressed={isActive}
                    onClick={() => {
                      if (!isActive) {
                        void onMutate({
                          kind: 'set_active_profile',
                          profileId: profile.id,
                          disableAutoSwitch: true,
                        });
                      }
                    }}
                  >
                    <span className="ds-profile-name">{profile.name}</span>
                    <span className="ds-profile-days">
                      {formatWeekdays(profile.activeDays, lang)}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="ds-switch-row">
              <div className="ds-switch-copy">
                <span id="ds-autoswitch-label" className="ds-switch-title">
                  {pick('Auto-switch profile by day of week', '按星期自动切换配置方案')}
                </span>
                <span className="ds-switch-hint">
                  {pick('Pick a profile above to override manually.', '点击上方方案即可手动覆盖。')}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoSwitchProfileByDay}
                aria-labelledby="ds-autoswitch-label"
                className={autoSwitchProfileByDay ? 'ds-switch is-on' : 'ds-switch'}
                onClick={() =>
                  void onMutate({
                    kind: 'set_auto_switch_profile',
                    enabled: !autoSwitchProfileByDay,
                  })
                }
              >
                <span className="ds-switch-thumb" />
              </button>
            </div>
          </section>

          <section className="ds-drawer-section">
            <h3 className="ds-section-label">
              {pick('Widgets', '组件')} · {activeProfile.name}
            </h3>
            <ul className="ds-widget-config-list">
              {sortedWidgets.map((widget, index) => {
                const meta = getWidgetMeta(widget.id, lang);
                const isFirst = index === 0;
                const isLast = index === sortedWidgets.length - 1;
                return (
                  <li
                    key={widget.id}
                    className={widget.enabled ? 'ds-widget-row' : 'ds-widget-row is-disabled'}
                  >
                    <div className="ds-widget-row-left">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={widget.enabled}
                        aria-label={pick(`Toggle ${meta.label}`, `开关 ${meta.label}`)}
                        className={widget.enabled ? 'ds-switch is-on' : 'ds-switch'}
                        onClick={() => handleToggleWidget(widget)}
                      >
                        <span className="ds-switch-thumb" />
                      </button>
                      <WidgetIcon id={widget.id} size={15} className="ds-card-icon" />
                      <span className="ds-widget-row-label">{meta.label}</span>
                    </div>

                    <div className="ds-widget-row-right">
                      <button
                        type="button"
                        className="ds-span-pill"
                        onClick={() => handleToggleSpan(widget)}
                        aria-label={pick(
                          `${meta.label} width: ${widget.span}. Switch width`,
                          `${meta.label} 宽度：${widget.span === 'full' ? '全宽' : '半宽'}。切换宽度`,
                        )}
                        title={pick('Toggle half or full width', '切换半宽或全宽')}
                      >
                        {widget.span === 'full' ? pick('Full', '全宽') : pick('Half', '半宽')}
                      </button>
                      <button
                        type="button"
                        className="ds-icon-btn ds-icon-btn--sm"
                        disabled={isFirst}
                        onClick={() => handleMove(index, -1)}
                        aria-label={pick(`Move ${meta.label} up`, `将 ${meta.label} 上移`)}
                        title={pick('Move up', '上移')}
                      >
                        <ArrowUpIcon size={14} />
                      </button>
                      <button
                        type="button"
                        className="ds-icon-btn ds-icon-btn--sm"
                        disabled={isLast}
                        onClick={() => handleMove(index, 1)}
                        aria-label={pick(`Move ${meta.label} down`, `将 ${meta.label} 下移`)}
                        title={pick('Move down', '下移')}
                      >
                        <ArrowDownIcon size={14} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </aside>
    </div>
  );
}
