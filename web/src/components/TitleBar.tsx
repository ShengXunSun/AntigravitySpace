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

const LIGHTING_LABEL: Record<LightingSetting, string> = {
  auto: 'Auto',
  day: 'Day',
  night: 'Night',
};

export function TitleBar(props: TitleBarProps) {
  const isElectron = typeof window !== 'undefined' && window.antigravitySpaceWindow !== undefined;

  return (
    <header className="titlebar stage-titlebar">
      <div className="titlebar-left">
        <span
          className={`status-dot ${props.connected ? 'online' : 'offline'}`}
          title={props.connected ? 'Connected to agy acp' : 'Reconnecting'}
        />
        <span className="brand-name">AntigravitySpace</span>
        {props.geminiBusy && <span className="pill phase-pill phase-thinking">Gemini active</span>}
      </div>

      <div className="titlebar-actions">
        <div className="tb-segmented" role="group" aria-label="View mode">
          <button
            type="button"
            className={`tb-seg-btn ${props.viewMode === 'stage' ? 'active' : ''}`}
            aria-pressed={props.viewMode === 'stage'}
            onClick={() => props.onChangeViewMode('stage')}
          >
            Stage
          </button>
          <button
            type="button"
            className={`tb-seg-btn ${props.viewMode === 'grid' ? 'active' : ''}`}
            aria-pressed={props.viewMode === 'grid'}
            onClick={() => props.onChangeViewMode('grid')}
          >
            Grid
          </button>
        </div>

        <button
          type="button"
          className="tb-btn"
          onClick={props.onCycleLighting}
          title={`Stage lighting: ${LIGHTING_LABEL[props.lighting]} (currently ${props.resolvedLighting})`}
          aria-label={`Cycle lighting mode, current ${LIGHTING_LABEL[props.lighting]}`}
        >
          {props.lighting === 'auto'
            ? `Auto (${props.resolvedLighting === 'day' ? 'Day' : 'Night'})`
            : LIGHTING_LABEL[props.lighting]}
        </button>

        <button
          type="button"
          className={`tb-btn ${props.muted ? 'active-warn' : ''}`}
          onClick={props.onToggleMute}
          aria-pressed={props.muted}
          title="Mute or unmute companion voice"
        >
          {props.muted ? 'Muted' : 'Audio'}
        </button>

        {isElectron && (
          <div className="win-controls">
            <button
              type="button"
              className="win-btn"
              onClick={() => window.antigravitySpaceWindow?.minimize()}
              aria-label="Minimize"
            >
              _
            </button>
            <button
              type="button"
              className="win-btn"
              onClick={() => window.antigravitySpaceWindow?.toggleMaximize()}
              aria-label="Maximize"
            >
              []
            </button>
            <button
              type="button"
              className="win-btn win-close"
              onClick={() => window.antigravitySpaceWindow?.close()}
              aria-label="Close"
            >
              X
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
