"use client";

import { MarketTerrainPoint } from "@/lib/api";

export function computeTerrainSignature(points: MarketTerrainPoint[]): string {
  if (!points || points.length === 0) return "empty";
  return points.map((p) => `${p.code}:${p.elevation.toFixed(3)}`).join("|");
}

export function MarketTerrainPoster({ points }: { points: MarketTerrainPoint[] }) {
  const width = 1200;
  const height = 460;
  const baselineY = 310;

  const series = points.length > 0 ? points : [];
  const stepX = series.length > 1 ? (width - 160) / (series.length - 1) : 0;

  const coords = series.map((pt, idx) => {
    const x = 80 + idx * stepX;
    const clamped = Math.max(-1.5, Math.min(1.5, pt.elevation));
    const y = baselineY - clamped * 115;
    return { x, y, pt };
  });

  const linePath =
    coords.length > 1
      ? coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ")
      : "";

  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height} L ${coords[0].x.toFixed(1)} ${height} Z`
      : "";

  return (
    <div
      data-testid="market-terrain-poster"
      data-geometry-signature={computeTerrainSignature(points)}
      className="absolute inset-0 w-full h-full overflow-hidden pointer-events-none select-none"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        aria-hidden="true"
        className="w-full h-full"
      >
        <defs>
          <pattern id="deskGrid" width="80" height="80" patternUnits="userSpaceOnUse">
            <path
              d="M 80 0 L 0 0 0 80"
              fill="none"
              stroke="var(--border-hairline)"
              strokeWidth="0.7"
              strokeOpacity="0.45"
            />
          </pattern>
          <linearGradient id="terrainPosterFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.26" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <rect width={width} height={height} fill="url(#deskGrid)" />
        {coords.length > 1 && (
          <>
            <path d={areaPath} fill="url(#terrainPosterFill)" />
            <path
              d={linePath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.5"
              strokeOpacity="0.85"
            />
            {coords.map((c) => (
              <g key={c.pt.code}>
                <line
                  x1={c.x}
                  y1={c.y}
                  x2={c.x}
                  y2={height}
                  stroke="var(--border-hairline)"
                  strokeDasharray="3 4"
                  strokeOpacity="0.6"
                />
                <circle cx={c.x} cy={c.y} r="4.5" fill="var(--gain)" />
              </g>
            ))}
          </>
        )}
      </svg>
    </div>
  );
}
