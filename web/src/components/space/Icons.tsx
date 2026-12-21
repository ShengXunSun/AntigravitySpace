import type { WeatherIconKey, WidgetId } from '@daily-space/core/browser';
import type { ReactElement } from 'react';

export interface IconProps {
  readonly size?: number;
  readonly className?: string;
}

function Svg({
  size = 16,
  className,
  children,
}: IconProps & { readonly children: ReactElement | readonly ReactElement[] }): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  );
}

export function BrandMarkIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <rect x="3" y="3" width="8" height="8" rx="2" />
      <rect x="13" y="3" width="8" height="5" rx="1.5" />
      <rect x="13" y="10" width="8" height="11" rx="2" />
      <rect x="3" y="13" width="8" height="8" rx="2" />
    </Svg>
  );
}

export function SunIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="m17.66 17.66 1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="m6.34 17.66-1.41 1.41" />
      <path d="m19.07 4.93-1.41 1.41" />
    </Svg>
  );
}

export function PartlyCloudyIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M12 2v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="M20 12h2" />
      <path d="m19.07 4.93-1.41 1.41" />
      <path d="M15.947 12.65a4 4 0 0 0-5.925-4.128" />
      <path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z" />
    </Svg>
  );
}

export function CloudIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
    </Svg>
  );
}

export function FogIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" />
      <path d="M4 18h16" />
      <path d="M7 22h10" />
    </Svg>
  );
}

export function DrizzleIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" />
      <path d="M8 19v1" />
      <path d="M8 14v1" />
      <path d="M16 19v1" />
      <path d="M16 14v1" />
      <path d="M12 21v1" />
      <path d="M12 16v1" />
    </Svg>
  );
}

export function RainIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" />
      <path d="M16 14v6" />
      <path d="M8 14v6" />
      <path d="M12 16v6" />
    </Svg>
  );
}

export function ShowersIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" />
      <path d="m9.2 22 2.5-6.5" />
      <path d="m14.8 22 2.5-6.5" />
      <path d="m5.5 20 1.5-4" />
    </Svg>
  );
}

export function SnowIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" />
      <path d="M8 15h.01" />
      <path d="M8 19h.01" />
      <path d="M12 17h.01" />
      <path d="M12 21h.01" />
      <path d="M16 15h.01" />
      <path d="M16 19h.01" />
    </Svg>
  );
}

export function ThunderstormIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973" />
      <path d="m13 12-3 5h4l-3 5" />
    </Svg>
  );
}

export function WeatherUnknownIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <path d="M12 17h.01" />
    </Svg>
  );
}

export function WeatherIcon({
  icon,
  size = 24,
  className,
}: IconProps & { readonly icon: WeatherIconKey }): ReactElement {
  const toneClass =
    icon === 'sun' || icon === 'partly-cloudy'
      ? 'ds-weather-icon--warm'
      : icon === 'rain' || icon === 'drizzle' || icon === 'showers' || icon === 'thunderstorm'
        ? 'ds-weather-icon--cool'
        : 'ds-weather-icon--neutral';
  const merged = className ? `${toneClass} ${className}` : toneClass;

  switch (icon) {
    case 'sun':
      return <SunIcon size={size} className={merged} />;
    case 'partly-cloudy':
      return <PartlyCloudyIcon size={size} className={merged} />;
    case 'cloud':
      return <CloudIcon size={size} className={merged} />;
    case 'fog':
      return <FogIcon size={size} className={merged} />;
    case 'drizzle':
      return <DrizzleIcon size={size} className={merged} />;
    case 'rain':
      return <RainIcon size={size} className={merged} />;
    case 'snow':
      return <SnowIcon size={size} className={merged} />;
    case 'showers':
      return <ShowersIcon size={size} className={merged} />;
    case 'thunderstorm':
      return <ThunderstormIcon size={size} className={merged} />;
    case 'unknown':
      return <WeatherUnknownIcon size={size} className={merged} />;
    default: {
      const _exhaustive: never = icon;
      throw new Error(`Unhandled weather icon: ${String(_exhaustive)}`);
    }
  }
}

export function ClockIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </Svg>
  );
}

export function CalendarIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M8 2v4" />
      <path d="M16 2v4" />
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M3 10h18" />
    </Svg>
  );
}

export function TargetIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.5" />
    </Svg>
  );
}

export function CheckIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M20 6 9 17l-5-5" />
    </Svg>
  );
}

export function PlusIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </Svg>
  );
}

export function TrashIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M3 6h18" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </Svg>
  );
}

export function ArrowUpIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="m18 15-6-6-6 6" />
    </Svg>
  );
}

export function ArrowDownIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="m6 9 6 6 6-6" />
    </Svg>
  );
}

export function SlidersIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <line x1="21" x2="14" y1="4" y2="4" />
      <line x1="10" x2="3" y1="4" y2="4" />
      <line x1="21" x2="12" y1="12" y2="12" />
      <line x1="8" x2="3" y1="12" y2="12" />
      <line x1="21" x2="16" y1="20" y2="20" />
      <line x1="12" x2="3" y1="20" y2="20" />
      <line x1="14" x2="14" y1="2" y2="6" />
      <line x1="8" x2="8" y1="10" y2="14" />
      <line x1="16" x2="16" y1="18" y2="22" />
    </Svg>
  );
}

export function ExternalLinkIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </Svg>
  );
}

export function RefreshIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
      <path d="M8 16H3v5" />
    </Svg>
  );
}

export function SparklesIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
      <path d="M20 3v4" />
      <path d="M22 5h-4" />
    </Svg>
  );
}

export function MapPinIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
      <circle cx="12" cy="10" r="3" />
    </Svg>
  );
}

export function AlertTriangleIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </Svg>
  );
}

export function XIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </Svg>
  );
}

export function ChevronLeftIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="m15 18-6-6 6-6" />
    </Svg>
  );
}

export function ChevronRightIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="m9 18 6-6-6-6" />
    </Svg>
  );
}

export function ChevronDownIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="m6 9 6 6 6-6" />
    </Svg>
  );
}

export function SearchIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </Svg>
  );
}

export function NewspaperIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2" />
      <path d="M18 14h-8" />
      <path d="M15 18h-5" />
      <path d="M10 6h8v4h-8V6Z" />
    </Svg>
  );
}

export function ListBlocksIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <rect x="3" y="10" width="14" height="4" rx="1" />
      <rect x="3" y="16" width="16" height="4" rx="1" />
    </Svg>
  );
}

export function BellIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </Svg>
  );
}

export function BellOffIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5" />
      <path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      <path d="m2 2 20 20" />
    </Svg>
  );
}

export function MicIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" x2="12" y1="19" y2="22" />
    </Svg>
  );
}

export function StopSquareIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function WidgetIcon({
  id,
  size = 16,
  className,
}: IconProps & { readonly id: WidgetId }): ReactElement {
  switch (id) {
    case 'clock_now':
      return <ClockIcon size={size} className={className} />;
    case 'weather':
      return <PartlyCloudyIcon size={size} className={className} />;
    case 'goals':
      return <TargetIcon size={size} className={className} />;
    case 'schedule':
      return <ListBlocksIcon size={size} className={className} />;
    case 'calendar':
      return <CalendarIcon size={size} className={className} />;
    case 'reminders':
      return <BellIcon size={size} className={className} />;
    case 'news':
      return <NewspaperIcon size={size} className={className} />;
    default: {
      const _exhaustive: never = id;
      throw new Error(`Unhandled widget icon: ${String(_exhaustive)}`);
    }
  }
}
