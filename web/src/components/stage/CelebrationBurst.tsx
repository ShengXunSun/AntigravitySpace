import { useEffect, useState, type CSSProperties, type ReactElement } from 'react';

interface BurstParticle {
  readonly id: number;
  readonly startX: number;
  readonly startY: number;
  readonly dx: number;
  readonly dy: number;
  readonly rot: number;
  readonly size: number;
  readonly delayMs: number;
  readonly color: string;
  readonly shape: 'dot' | 'ribbon' | 'star';
}

const COLORS = [
  '#10b981',
  '#34d399',
  '#fbbf24',
  '#f59e0b',
  '#38bdf8',
  '#f472b6',
  '#a78bfa',
] as const;

const PARTICLES: readonly BurstParticle[] = Array.from({ length: 24 }, (_, idx) => {
  const fromCorner = idx < 14;
  const angle = fromCorner
    ? -Math.PI * 0.92 + ((idx / 13) * Math.PI * 0.48)
    : -Math.PI + ((idx - 14) / 9) * Math.PI;
  const speed = fromCorner ? 115 + (idx % 5) * 34 : 95 + (idx % 4) * 32;
  return {
    id: idx,
    startX: fromCorner ? 84 + (idx % 3) * 3 : 42 + (idx % 5) * 4,
    startY: fromCorner ? 84 + (idx % 2) * 3 : 24 + (idx % 3) * 3,
    dx: Math.round(Math.cos(angle) * speed),
    dy: Math.round(Math.sin(angle) * speed),
    rot: (idx % 2 === 0 ? 1 : -1) * (140 + (idx % 5) * 55),
    size: 6 + (idx % 4) * 2,
    delayMs: (idx % 6) * 45,
    color: COLORS[idx % COLORS.length]!,
    shape: idx % 3 === 0 ? 'star' : idx % 3 === 1 ? 'ribbon' : 'dot',
  };
});

export interface CelebrationBurstProps {
  readonly burstKey: number;
}

export function CelebrationBurst({ burstKey }: CelebrationBurstProps): ReactElement | null {
  const [visibleKey, setVisibleKey] = useState(0);

  useEffect(() => {
    if (burstKey <= 0) return;
    setVisibleKey(burstKey);
    const timer = window.setTimeout(() => {
      setVisibleKey((current) => (current === burstKey ? 0 : current));
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [burstKey]);

  if (visibleKey <= 0) return null;

  return (
    <div
      key={visibleKey}
      className="stage-celebration-burst"
      data-testid="celebration-burst"
      aria-hidden="true"
    >
      {PARTICLES.map((p) => {
        const style = {
          left: `${p.startX}%`,
          top: `${p.startY}%`,
          width: `${p.shape === 'ribbon' ? p.size * 1.45 : p.size}px`,
          height: `${p.shape === 'ribbon' ? p.size * 0.58 : p.size}px`,
          backgroundColor: p.color,
          animationDelay: `${p.delayMs}ms`,
          '--burst-dx': `${p.dx}px`,
          '--burst-dy': `${p.dy}px`,
          '--burst-rot': `${p.rot}deg`,
        } as CSSProperties;
        return (
          <span
            key={p.id}
            className={`stage-celebration-particle stage-celebration-particle--${p.shape}`}
            style={style}
          />
        );
      })}
    </div>
  );
}
