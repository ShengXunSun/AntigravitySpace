import { useI18n } from '../i18n/index.js';

interface AntigravitySpaceWindowBridge {
  minimize(): void;
  toggleMaximize(): void;
  close(): void;
}

declare global {
  interface Window {
    antigravitySpaceWindow?: AntigravitySpaceWindowBridge;
  }
}

export type LightingSetting = 'auto' | 'day' | 'night';

export interface TitleBarProps {
  readonly connected: boolean;
  readonly viewMode: 'stage' | 'grid';
  readonly lighting: LightingSetting;
  readonly resolvedLighting: 'day' | 'night';
  readonly muted: boolean;
  readonly geminiBusy: boolean;
  onChangeViewMode(mode: 'stage' | 'grid'): void;
  onCycleLighting(): void;
  onToggleMute(): void;
}

export function TitleBar(props: TitleBarProps) {
  const { t, pick } = useI18n();
  const isElectron = typeof window !== 'undefined' && window.antigravitySpaceWindow !== undefined;
  const lightingLabels: Record<LightingSetting, string> = {
    auto: t('titlebar.auto'),
    day: t('titlebar.day'),
    night: t('titlebar.night'),
  };
  const resolvedLabel = props.resolvedLighting === 'day' ? t('titlebar.day') : t('titlebar.night');

  return (
    <header className="titlebar stage-titlebar">
      <div className="titlebar-left">
        <span
          className={`status-dot ${props.connected ? 'online' : 'offline'}`}
          title={
            props.connected
              ? pick('Connected to agy acp', '已连接到 agy acp')
              : t('titlebar.reconnecting')
          }
        />
        <span className="brand-name">AntigravitySpace</span>
        {props.geminiBusy && (
          <span className="pill phase-pill phase-thinking">
            {pick('Gemini active', 'Gemini 处理中')}
          </span>
        )}
      </div>

      <div className="titlebar-actions">
        <div className="tb-segmented" role="group" aria-label={t('titlebar.viewMode')}>
          <button
            type="button"
            className={`tb-seg-btn ${props.viewMode === 'stage' ? 'active' : ''}`}
            aria-pressed={props.viewMode === 'stage'}
            onClick={() => props.onChangeViewMode('stage')}
          >
            {t('titlebar.stage')}
          </button>
          <button
            type="button"
            className={`tb-seg-btn ${props.viewMode === 'grid' ? 'active' : ''}`}
            aria-pressed={props.viewMode === 'grid'}
            onClick={() => props.onChangeViewMode('grid')}
          >
            {t('titlebar.grid')}
          </button>
        </div>

        <button
          type="button"
          className="tb-btn"
          onClick={props.onCycleLighting}
          title={pick(
            `Stage lighting: ${lightingLabels[props.lighting]} (currently ${props.resolvedLighting})`,
            `舞台光照：${lightingLabels[props.lighting]}（当前：${resolvedLabel}）`,
          )}
          aria-label={t('titlebar.cycleLighting', { mode: lightingLabels[props.lighting] })}
        >
          {props.lighting === 'auto'
            ? pick(`Auto (${resolvedLabel})`, `自动 (${resolvedLabel})`)
            : lightingLabels[props.lighting]}
        </button>

        <button
          type="button"
          className={`tb-btn ${props.muted ? 'active-warn' : ''}`}
          onClick={props.onToggleMute}
          aria-pressed={props.muted}
          title={t('titlebar.muteToggle')}
        >
          {props.muted ? t('titlebar.muted') : t('titlebar.audio')}
        </button>

        {isElectron && (
          <div className="win-controls">
            <button
              type="button"
              className="win-btn"
              onClick={() => window.antigravitySpaceWindow?.minimize()}
              aria-label={pick('Minimize', '最小化')}
            >
              _
            </button>
            <button
              type="button"
              className="win-btn"
              onClick={() => window.antigravitySpaceWindow?.toggleMaximize()}
              aria-label={pick('Maximize', '最大化')}
            >
              []
            </button>
            <button
              type="button"
              className="win-btn win-close"
              onClick={() => window.antigravitySpaceWindow?.close()}
              aria-label={t('common.close')}
            >
              X
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
