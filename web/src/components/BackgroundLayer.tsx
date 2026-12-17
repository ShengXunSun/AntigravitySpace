import type { WallpaperSettings } from '../hooks/useCompanion.js';

export interface BackgroundLayerProps {
  readonly wallpaper: WallpaperSettings;
  readonly dayImageUrl: string;
  readonly nightImageUrl: string;
  readonly lighting: 'day' | 'night';
  readonly extraDim?: boolean;
}

export function BackgroundLayer({
  wallpaper,
  dayImageUrl,
  nightImageUrl,
  lighting,
  extraDim = false,
}: BackgroundLayerProps) {
  const baseDim = lighting === 'day' ? wallpaper.dimOpacity * 0.42 : wallpaper.dimOpacity;
  const effectiveDim = Math.min(0.86, baseDim + (extraDim ? 0.36 : 0));
  const filter = wallpaper.blurPx > 0 ? `blur(${wallpaper.blurPx}px)` : undefined;

  const overlay =
    lighting === 'day'
      ? `radial-gradient(circle at 50% 42%, rgba(255, 249, 238, ${(effectiveDim * 0.22).toFixed(2)}) 0%, rgba(36, 28, 20, ${(effectiveDim * 0.72).toFixed(2)}) 100%)`
      : `radial-gradient(circle at 50% 44%, rgba(14, 14, 30, ${(effectiveDim * 0.45).toFixed(2)}) 0%, rgba(7, 8, 20, ${Math.min(0.88, effectiveDim + 0.18).toFixed(2)}) 100%)`;

  return (
    <div className={`bg-root bg-lighting-${lighting}`} aria-hidden="true">
      {wallpaper.imageUrl ? (
        <div
          className="bg-image bg-image-drift"
          style={{
            backgroundImage: `url("${wallpaper.imageUrl}")`,
            backgroundSize: wallpaper.fit,
            filter,
          }}
        />
      ) : (
        <>
          <div
            className="bg-image bg-image-drift bg-image-layer"
            style={{
              backgroundImage: `url("${dayImageUrl}")`,
              backgroundSize: wallpaper.fit,
              filter,
              opacity: lighting === 'day' ? 1 : 0,
            }}
          />
          <div
            className="bg-image bg-image-drift bg-image-layer"
            style={{
              backgroundImage: `url("${nightImageUrl}")`,
              backgroundSize: wallpaper.fit,
              filter,
              opacity: lighting === 'night' ? 1 : 0,
            }}
          />
        </>
      )}
      <div className="bg-dim" style={{ background: overlay }} />
    </div>
  );
}
