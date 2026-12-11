"use client";

import dynamic from "next/dynamic";
import { Component, ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pause, Play } from "lucide-react";
import { MarketTerrainPoint } from "@/lib/api";
import { computeTerrainSignature, MarketTerrainPoster } from "./MarketTerrainPoster";

const LazyTerrainCanvas = dynamic(
  () => import("./MarketTerrainCanvas").then((mod) => mod.MarketTerrainCanvas),
  { ssr: false }
);

function subscribeReducedMotion(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getReducedMotionServer(): boolean {
  return false;
}

function subscribeLowPower(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(max-width: 767px)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getLowPowerSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  const isSmall = window.matchMedia("(max-width: 767px)").matches;
  const lowCores =
    typeof navigator !== "undefined" &&
    typeof navigator.hardwareConcurrency === "number" &&
    navigator.hardwareConcurrency <= 2;
  const conn =
    typeof navigator !== "undefined"
      ? (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      : undefined;
  const saveData = Boolean(conn?.saveData);
  return isSmall || lowCores || saveData;
}

function getLowPowerServer(): boolean {
  return false;
}

function subscribeVisibility(callback: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  document.addEventListener("visibilitychange", callback);
  return () => document.removeEventListener("visibilitychange", callback);
}

function getVisibilitySnapshot(): boolean {
  if (typeof document === "undefined") return true;
  return document.visibilityState === "visible";
}

function getVisibilityServer(): boolean {
  return true;
}

class CanvasErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: ReactNode; children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export function MarketTerrainHero({
  points,
}: {
  points: MarketTerrainPoint[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(true);
  const [userStaticOverride, setUserStaticOverride] = useState<boolean | null>(null);
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServer
  );
  const lowPowerOrMobile = useSyncExternalStore(
    subscribeLowPower,
    getLowPowerSnapshot,
    getLowPowerServer
  );
  const tabVisible = useSyncExternalStore(
    subscribeVisibility,
    getVisibilitySnapshot,
    getVisibilityServer
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { threshold: 0.05 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const defaultInteractive = !reducedMotion && !lowPowerOrMobile;
  const showInteractive3D =
    userStaticOverride !== null ? !userStaticOverride : defaultInteractive;
  const isActive = showInteractive3D && inView && tabVisible;
  const signature = computeTerrainSignature(points);

  return (
    <div
      ref={containerRef}
      data-testid="market-terrain-hero"
      data-geometry-signature={signature}
      data-render-mode={showInteractive3D ? "webgl-3d" : "static-poster"}
      className="absolute inset-0 overflow-hidden"
    >
      {showInteractive3D ? (
        <CanvasErrorBoundary fallback={<MarketTerrainPoster points={points} />}>
          <MarketTerrainPoster points={points} />
          <LazyTerrainCanvas points={points} isActive={isActive} />
        </CanvasErrorBoundary>
      ) : (
        <MarketTerrainPoster points={points} />
      )}

      {/* Scrim preserving WCAG AA contrast over terrain in both Paper and Deep Ink themes */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-b from-bg/85 via-bg/75 to-surface/95 pointer-events-none"
      />

      {/* Interactive Motion / Reduced-Motion Poster Switch */}
      <div className="absolute top-3 right-3 z-20">
        <button
          type="button"
          data-testid="hero-motion-toggle"
          onClick={() =>
            setUserStaticOverride((prev) =>
              prev === null ? defaultInteractive : !prev
            )
          }
          aria-pressed={!showInteractive3D}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono rounded border border-border bg-surface/90 text-text-muted hover:text-text hover:border-accent transition-colors"
        >
          {showInteractive3D ? (
            <>
              <Pause className="h-3 w-3" />
              <span>Static Poster</span>
            </>
          ) : (
            <>
              <Play className="h-3 w-3" />
              <span>3D Terrain</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
