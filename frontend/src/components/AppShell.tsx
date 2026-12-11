"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { CommandPalette } from "./CommandPalette";
import { WatchlistPanel } from "./WatchlistPanel";
import { resolveShellLayout } from "./shell/layoutConfig";
import { TopNav } from "./shell/TopNav";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/";
  const layout = resolveShellLayout(pathname);

  const [cmdOpen, setCmdOpen] = useState(false);
  const [watchlistOverrides, setWatchlistOverrides] = useState<Record<string, boolean>>({});
  const [watchlistWidth, setWatchlistWidth] = useState(280);
  const [isDragging, setIsDragging] = useState(false);

  const watchlistOpen = layout.allowWatchlistRail
    ? (watchlistOverrides[layout.mode] ?? layout.defaultWatchlistOpen)
    : false;

  const toggleWatchlist = () => {
    setWatchlistOverrides((prev) => ({
      ...prev,
      [layout.mode]: !watchlistOpen,
    }));
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!isDragging) return;
    const onMouseMove = (e: MouseEvent) => {
      const next = Math.min(420, Math.max(220, window.innerWidth - e.clientX));
      setWatchlistWidth(next);
    };
    const onMouseUp = () => setIsDragging(false);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [isDragging]);

  return (
    <div
      data-shell-mode={layout.mode}
      className="min-h-screen flex flex-col bg-bg text-text"
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 px-3 py-2 text-xs font-medium rounded bg-accent-solid text-white"
      >
        Skip to main content
      </a>
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />

      <TopNav
        layout={layout}
        watchlistOpen={watchlistOpen}
        onToggleWatchlist={toggleWatchlist}
        onOpenCommandPalette={() => setCmdOpen(true)}
      />

      <div className="flex-1 min-h-0 flex">
        <main
          id="main-content"
          className="flex-1 min-w-0 flex flex-col justify-between"
        >
          <div className={`w-full ${layout.containerClass}`}>{children}</div>

          {layout.showFooter && (
            <footer className="w-full border-t border-border bg-surface/50 mt-auto">
              <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-[11px] text-text-muted">
                <span>
                  FinSight AI provides informational financial research only and does not constitute investment advice.
                </span>
                <div className="flex flex-wrap items-center gap-4">
                  <Link href="/markets" className="hover:text-text hover:underline">
                    Markets
                  </Link>
                  <Link href="/providers" className="hover:text-text hover:underline">
                    Data Sources & Limits
                  </Link>
                  <Link href="/credits" className="hover:text-text hover:underline">
                    Media & Credits
                  </Link>
                  <Link href="/privacy" className="hover:text-text hover:underline">
                    Privacy Policy
                  </Link>
                  <Link href="/terms" className="hover:text-text hover:underline">
                    Terms & Conditions
                  </Link>
                </div>
              </div>
            </footer>
          )}
        </main>

        {watchlistOpen && (
          <>
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="Resize watchlist panel"
              aria-valuenow={watchlistWidth}
              aria-valuemin={220}
              aria-valuemax={420}
              onMouseDown={() => setIsDragging(true)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  setWatchlistWidth((w) => Math.min(420, w + 16));
                } else if (e.key === "ArrowRight") {
                  e.preventDefault();
                  setWatchlistWidth((w) => Math.max(220, w - 16));
                }
              }}
              className="hidden lg:block w-1 cursor-col-resize bg-transparent hover:bg-accent/50 transition-colors"
            />
            <aside
              style={{ width: `${watchlistWidth}px` }}
              aria-label="Live Watchlist Rail"
              className="hidden lg:block shrink-0"
            >
              <WatchlistPanel />
            </aside>
          </>
        )}
      </div>
    </div>
  );
}
