"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Building2,
  FileText,
  LayoutDashboard,
  Lock,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Search,
  Server,
  Shield,
  Sun,
  X,
} from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
import { fetchMarketStatus } from "@/lib/api";
import { CommandPalette } from "./CommandPalette";
import { useTheme } from "./ThemeProvider";
import { WatchlistPanel } from "./WatchlistPanel";

const NAV_ITEMS = [
  { href: "/", label: "Terminal", icon: LayoutDashboard },
  { href: "/company/AAPL", label: "Company Research", icon: Building2 },
  { href: "/providers", label: "Provider Status", icon: Server },
  { href: "/admin", label: "Admin", icon: Lock },
  { href: "/privacy", label: "Privacy Policy", icon: Shield },
  { href: "/terms", label: "Terms & Conditions", icon: FileText },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [cmdOpen, setCmdOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [watchlistOpen, setWatchlistOpen] = useState(true);
  const [watchlistWidth, setWatchlistWidth] = useState(280);
  const [isDragging, setIsDragging] = useState(false);

  const marketQuery = useQuery({
    queryKey: ["market-status"],
    queryFn: fetchMarketStatus,
    refetchInterval: 60_000,
  });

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
    <div className="min-h-screen flex bg-bg text-text">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 px-3 py-2 text-xs font-medium rounded bg-accent text-white"
      >
        Skip to main content
      </a>
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            className="w-64 h-full bg-surface border-r border-border p-3 flex flex-col justify-between"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-border">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-accent" />
                  <span className="text-sm font-semibold">FinSight AI</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Close mobile menu"
                  className="p-1 rounded border border-border"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="space-y-1" aria-label="Mobile Navigation">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active =
                    item.href === "/"
                      ? pathname === "/"
                      : pathname.startsWith(item.href.split("/").slice(0, 2).join("/"));
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileNavOpen(false)}
                      className={`flex items-center gap-2 px-3 py-2 text-xs font-medium rounded border ${
                        active
                          ? "bg-surface-elevated border-border text-text"
                          : "border-transparent text-text-muted hover:text-text"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>
            <div className="pt-3 border-t border-border text-[11px] text-text-muted">
              Informational research only. Not investment advice.
            </div>
          </aside>
        </div>
      )}

      {/* Collapsible Left Navigation */}
      <aside
        className={`hidden md:flex shrink-0 border-r border-border bg-surface flex-col justify-between transition-all ${
          sidebarCollapsed ? "w-14" : "w-56"
        }`}
      >
        <div>
          <div className="h-14 px-3 flex items-center gap-2 border-b border-border overflow-hidden">
            <Activity className="h-4 w-4 text-accent shrink-0" />
            {!sidebarCollapsed && (
              <div className="leading-tight truncate">
                <div className="text-sm font-semibold tracking-tight">FinSight AI</div>
                <div className="text-[11px] text-text-muted">Research Terminal</div>
              </div>
            )}
          </div>

          <nav className="p-2 space-y-1" aria-label="Primary Navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href.split("/").slice(0, 2).join("/"));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={item.label}
                  className={`flex items-center gap-2 px-2.5 py-2 text-xs font-medium rounded border transition-colors ${
                    active
                      ? "bg-surface-elevated border-border text-text"
                      : "border-transparent text-text-muted hover:text-text hover:bg-surface-elevated/60"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
          </nav>

          {!sidebarCollapsed && (
            <div className="px-3 pt-4 space-y-1.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-text-muted">
                Coverage Benchmarks
              </div>
              <div className="space-y-1">
                {["AAPL", "MSFT", "NVDA"].map((sym) => (
                  <Link
                    key={sym}
                    href={`/company/${sym}`}
                    className={`block px-2 py-1 text-xs font-mono rounded border transition-colors ${
                      pathname === `/company/${sym}`
                        ? "border-accent text-accent bg-accent/10"
                        : "border-transparent text-text-muted hover:text-text hover:bg-surface-elevated/60"
                    }`}
                  >
                    {sym}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>

        {!sidebarCollapsed && (
          <div className="p-4 border-t border-border text-[11px] text-text-muted space-y-1.5">
            <div className="font-medium text-text">Research Disclaimer</div>
            <p>
              Live provider data only. Output is informational research and not investment advice.
            </p>
          </div>
        )}
      </aside>

      {/* Main Column + Resizable Watchlist */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 px-4 border-b border-border bg-surface flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open mobile navigation"
              className="md:hidden inline-flex p-1.5 rounded border border-border bg-bg text-text-muted hover:text-text"
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label="Toggle navigation sidebar"
              className="hidden md:inline-flex p-1.5 rounded border border-border bg-bg text-text-muted hover:text-text"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-3.5 w-3.5" />
              ) : (
                <PanelLeftClose className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs text-text-muted bg-bg border border-border rounded hover:border-accent hover:text-text transition-colors min-w-[180px] sm:min-w-[260px] justify-between"
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Search US ticker...</span>
              </span>
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono rounded border border-border bg-surface">
                Cmd+K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {marketQuery.data && (
              <div
                className="hidden sm:flex items-center gap-2 px-2.5 py-1 text-[11px] font-mono rounded border border-border bg-bg"
                title={marketQuery.data.market}
              >
                <span
                  className={`h-2 w-2 rounded-sm ${
                    marketQuery.data.is_open ? "bg-gain" : "bg-warn"
                  }`}
                />
                <span>US {marketQuery.data.session}</span>
                <span className="hidden lg:inline text-text-muted tabular-nums">
                  {marketQuery.data.eastern_time}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg transition-colors"
            >
              {theme === "dark" ? (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setWatchlistOpen((o) => !o)}
              aria-label="Toggle watchlist panel"
              className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg transition-colors"
            >
              {watchlistOpen ? (
                <PanelRightClose className="h-3.5 w-3.5" />
              ) : (
                <PanelRightOpen className="h-3.5 w-3.5" />
              )}
              <span>Watchlist</span>
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0 flex">
          <main id="main-content" className="flex-1 min-w-0 p-4 sm:p-6 overflow-y-auto flex flex-col justify-between">
            <div className="max-w-7xl w-full mx-auto">{children}</div>
            <footer className="max-w-7xl w-full mx-auto mt-10 pt-4 border-t border-border flex flex-wrap items-center justify-between gap-3 text-[11px] text-text-muted">
              <span>
                FinSight AI provides informational financial research only and does not constitute investment advice.
              </span>
              <div className="flex items-center gap-4">
                <Link href="/providers" className="hover:text-text hover:underline">
                  Data Sources & Limits
                </Link>
                <Link href="/privacy" className="hover:text-text hover:underline">
                  Privacy Policy
                </Link>
                <Link href="/terms" className="hover:text-text hover:underline">
                  Terms & Conditions
                </Link>
              </div>
            </footer>
          </main>

          {watchlistOpen && (
            <>
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize watchlist panel"
                onMouseDown={() => setIsDragging(true)}
                className="hidden lg:block w-1 cursor-col-resize bg-transparent hover:bg-accent/50 transition-colors"
              />
              <aside
                style={{ width: `${watchlistWidth}px` }}
                className="hidden lg:block shrink-0"
              >
                <WatchlistPanel />
              </aside>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
