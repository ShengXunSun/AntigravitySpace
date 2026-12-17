import type { ReactNode } from 'react';

export interface LauncherItem {
  readonly id: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly badgeCount?: number;
  readonly badgeText?: string;
  readonly dot?: 'accent' | 'alert' | 'online';
  readonly active?: boolean;
  readonly onClick: () => void;
}

export interface LauncherRailProps {
  readonly side: 'left' | 'right';
  readonly ariaLabel: string;
  readonly items: readonly LauncherItem[];
}

export function LauncherRail({ side, ariaLabel, items }: LauncherRailProps) {
  return (
    <nav className={`launcher-rail launcher-rail--${side}`} aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`launcher-btn ${item.active ? 'is-active' : ''}`}
          aria-pressed={item.active}
          aria-label={item.badgeText ? `${item.label} (${item.badgeText})` : item.label}
          onClick={item.onClick}
        >
          <span className="launcher-tile">
            {item.icon}
            {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
              <span className="launcher-badge ds-tabular">
                {item.badgeCount > 99 ? '99+' : item.badgeCount}
              </span>
            )}
            {item.badgeText && (
              <span className="launcher-badge-text">{item.badgeText}</span>
            )}
            {item.dot && !item.badgeCount && !item.badgeText && (
              <span className={`launcher-dot launcher-dot--${item.dot}`} />
            )}
          </span>
          <span className="launcher-label">{item.label}</span>
        </button>
      ))}
    </nav>
  );
}
