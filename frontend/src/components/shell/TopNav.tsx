"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  Bell,
  BookmarkCheck,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  FileText,
  Filter,
  GitCompare,
  Lock,
  LogIn,
  LogOut,
  Menu,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Search,
  Server,
  Settings,
  Sun,
  User,
  Workflow,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  fetchMarketStatus,
  fetchSessionStatus,
  listNotifications,
  logoutUser,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/api";
import { useTheme } from "../ThemeProvider";
import { ShellLayoutConfig } from "./layoutConfig";

export const PRIMARY_NAV_LINKS = [
  { href: "/company/AAPL", matchPrefix: "/company", label: "Company", icon: Building2 },
  { href: "/markets", matchPrefix: "/markets", label: "Markets", icon: BarChart3 },
  { href: "/screener", matchPrefix: "/screener", label: "Screener", icon: Filter },
  { href: "/compare", matchPrefix: "/compare", label: "Compare", icon: GitCompare },
  { href: "/calendar/earnings", matchPrefix: "/calendar", label: "Calendars", icon: CalendarDays },
  { href: "/watchlists", matchPrefix: "/watchlists", label: "Watchlists", icon: BookmarkCheck },
  { href: "/reports", matchPrefix: "/reports", label: "Reports", icon: FileText },
  { href: "/analyst", matchPrefix: "/analyst", label: "Analyst", icon: Workflow },
];

export function TopNav({
  layout,
  watchlistOpen,
  onToggleWatchlist,
  onOpenCommandPalette,
}: {
  layout: ShellLayoutConfig;
  watchlistOpen: boolean;
  onToggleWatchlist: () => void;
  onOpenCommandPalette: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const notifMenuRef = useRef<HTMLDivElement>(null);

  const marketQuery = useQuery({
    queryKey: ["market-status"],
    queryFn: fetchMarketStatus,
    refetchInterval: 60_000,
  });

  const sessionQuery = useQuery({
    queryKey: ["auth-session"],
    queryFn: fetchSessionStatus,
    staleTime: 30_000,
  });

  const user = sessionQuery.data?.user ?? null;

  const notificationsQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: listNotifications,
    enabled: Boolean(user),
    refetchInterval: 30_000,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: number) => markNotificationRead(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const logoutMutation = useMutation({
    mutationFn: logoutUser,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["auth-session"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      setAccountOpen(false);
      router.refresh();
    },
  });

  useEffect(() => {
    if (!accountOpen && !notifOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
      if (notifMenuRef.current && !notifMenuRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAccountOpen(false);
        setNotifOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [accountOpen, notifOpen]);

  return (
    <>
      <header className="sticky top-0 z-30 h-13 border-b border-border bg-surface/95 backdrop-blur-sm">
        <div className="max-w-[1600px] h-full mx-auto px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-3">
          {/* Left: Brand & Desktop Links */}
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open mobile navigation"
              className="xl:hidden inline-flex p-1.5 rounded border border-border bg-bg text-text-muted hover:text-text"
            >
              <Menu className="h-4 w-4" />
            </button>

            <Link
              href="/"
              className="flex items-center gap-2 shrink-0 group focus-visible:outline-none"
            >
              <span className="h-7 w-7 rounded border border-border bg-surface-elevated flex items-center justify-center group-hover:border-accent transition-colors">
                <Activity className="h-3.5 w-3.5 text-accent" />
              </span>
              <span className="flex items-baseline gap-1.5">
                <span className="font-serif text-base font-semibold tracking-tight text-text">
                  FinSight
                </span>
                <span className="font-mono text-[11px] font-semibold text-accent">AI</span>
              </span>
            </Link>

            <nav className="hidden xl:flex items-center gap-0.5" aria-label="Primary Navigation">
              {PRIMARY_NAV_LINKS.map((item) => {
                const active = pathname.startsWith(item.matchPrefix);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded border transition-colors ${
                      active
                        ? "bg-surface-elevated border-border text-text"
                        : "border-transparent text-text-muted hover:text-text hover:bg-surface-elevated/60"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Right: Cmd+K Search, Market Clock, Conditional Watchlist Toggle, Theme, Account */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label="Open ticker command palette"
              className="inline-flex items-center gap-2 px-2.5 py-1.5 text-xs text-text-muted bg-bg border border-border rounded hover:border-accent hover:text-text transition-colors min-w-[140px] sm:min-w-[210px] justify-between"
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Search US ticker...</span>
              </span>
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono rounded border border-border bg-surface text-text-muted">
                Cmd+K
              </kbd>
            </button>

            {marketQuery.data && (
              <div
                className="hidden md:flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono rounded border border-border bg-bg"
                title={`${marketQuery.data.market} (${marketQuery.data.source})`}
                data-testid="market-session-badge"
              >
                <span
                  className={`h-2 w-2 rounded-sm ${
                    marketQuery.data.is_open ? "bg-gain" : "bg-warn"
                  }`}
                />
                <span>US {marketQuery.data.session}</span>
                <span className="hidden 2xl:inline text-text-muted tabular-nums">
                  {marketQuery.data.eastern_time}
                </span>
              </div>
            )}

            {layout.allowWatchlistRail && (
              <button
                type="button"
                onClick={onToggleWatchlist}
                aria-label="Toggle watchlist panel"
                className={`hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors ${
                  watchlistOpen
                    ? "border-accent/60 bg-accent/10 text-text"
                    : "border-border bg-surface-elevated text-text-muted hover:text-text"
                }`}
              >
                {watchlistOpen ? (
                  <PanelRightClose className="h-3.5 w-3.5" />
                ) : (
                  <PanelRightOpen className="h-3.5 w-3.5" />
                )}
                <span>Watchlist</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-border bg-surface-elevated text-text hover:bg-bg transition-colors"
            >
              {theme === "dark" ? (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Paper</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Ink</span>
                </>
              )}
            </button>

            {/* In-App Notifications Bell (authenticated users) */}
            {user && (
              <div className="relative" ref={notifMenuRef}>
                <button
                  type="button"
                  onClick={() => setNotifOpen((prev) => !prev)}
                  aria-expanded={notifOpen}
                  aria-label="Open notifications"
                  data-testid="notifications-bell-btn"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-border bg-surface-elevated text-text hover:bg-bg transition-colors"
                >
                  <Bell className="h-3.5 w-3.5 text-text-muted" />
                  {(notificationsQuery.data?.unread_count ?? 0) > 0 && (
                    <span
                      data-testid="notifications-unread-badge"
                      className="px-1 py-0 text-[10px] font-mono rounded bg-accent-solid text-white tabular-nums"
                    >
                      {notificationsQuery.data?.unread_count}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div
                    role="dialog"
                    aria-label="In-app alert notifications"
                    className="absolute right-0 mt-1.5 w-80 max-h-96 overflow-y-auto rounded border border-border bg-surface shadow-xl z-50 text-xs"
                  >
                    <div className="px-3 py-2 border-b border-border bg-surface-elevated/60 flex items-center justify-between">
                      <span className="font-semibold text-text">
                        Notifications ({notificationsQuery.data?.unread_count ?? 0} unread)
                      </span>
                      {(notificationsQuery.data?.unread_count ?? 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => markAllReadMutation.mutate()}
                          className="text-[11px] font-mono text-accent hover:underline"
                        >
                          Mark All Read
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-border">
                      {notificationsQuery.isLoading ? (
                        <div className="p-3 text-text-muted">Loading alerts...</div>
                      ) : (notificationsQuery.data?.items ?? []).length === 0 ? (
                        <div className="p-3 text-text-muted">
                          No triggered alerts yet. Configure price, filing, or earnings alerts in Watchlists.
                        </div>
                      ) : (
                        (notificationsQuery.data?.items ?? []).slice(0, 12).map((n) => (
                          <div
                            key={n.id}
                            className={`p-3 space-y-1 ${n.is_read ? "opacity-70" : "bg-bg/70"}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-semibold text-text">{n.title}</span>
                              {!n.is_read && (
                                <button
                                  type="button"
                                  onClick={() => markReadMutation.mutate(n.id)}
                                  aria-label={`Mark notification ${n.id} read`}
                                  className="text-[10px] font-mono text-accent hover:underline shrink-0 inline-flex items-center gap-0.5"
                                >
                                  <Check className="h-3 w-3" />
                                  <span>Read</span>
                                </button>
                              )}
                            </div>
                            <p className="text-[11px] text-text-muted leading-snug">{n.message}</p>
                            <div className="text-[10px] font-mono text-text-muted">
                              {n.source} | Email: {n.email_status}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="px-3 py-2 border-t border-border bg-bg">
                      <Link
                        href="/watchlists#alerts"
                        onClick={() => setNotifOpen(false)}
                        className="text-[11px] font-medium text-accent hover:underline"
                      >
                        Manage Alert Rules
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Account Menu */}
            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                onClick={() => setAccountOpen((prev) => !prev)}
                aria-expanded={accountOpen}
                aria-haspopup="menu"
                aria-label="Open account menu"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-border bg-surface-elevated text-text hover:bg-bg transition-colors"
              >
                <User className="h-3.5 w-3.5 text-text-muted" />
                <span className="hidden sm:inline max-w-[110px] truncate">
                  {user ? user.email.split("@")[0] : "Desk"}
                </span>
                <ChevronDown className="h-3 w-3 text-text-muted" />
              </button>

              {accountOpen && (
                <div
                  role="menu"
                  aria-label="Account and platform links"
                  className="absolute right-0 mt-1.5 w-60 rounded border border-border bg-surface shadow-xl py-1 z-50 text-xs"
                >
                  <div className="px-3 py-2 border-b border-border bg-surface-elevated/60">
                    {user ? (
                      <div className="space-y-0.5">
                        <div className="font-medium text-text truncate">{user.email}</div>
                        <div className="font-mono text-[10px] uppercase text-text-muted">
                          Role: {user.role}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        <div className="font-medium text-text">Research Session</div>
                        <div className="text-[11px] text-text-muted">
                          Public SEC EDGAR mode active
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="py-1 space-y-0.5">
                    <Link
                      href="/providers"
                      role="menuitem"
                      onClick={() => setAccountOpen(false)}
                      className="flex items-center gap-2 px-3 py-1.5 text-text hover:bg-surface-elevated"
                    >
                      <Server className="h-3.5 w-3.5 text-text-muted" />
                      <span>Provider Status</span>
                    </Link>
                    <Link
                      href="/settings"
                      role="menuitem"
                      onClick={() => setAccountOpen(false)}
                      className="flex items-center gap-2 px-3 py-1.5 text-text hover:bg-surface-elevated"
                    >
                      <Settings className="h-3.5 w-3.5 text-text-muted" />
                      <span>Settings</span>
                    </Link>
                    <Link
                      href="/admin"
                      role="menuitem"
                      onClick={() => setAccountOpen(false)}
                      className="flex items-center gap-2 px-3 py-1.5 text-text hover:bg-surface-elevated"
                    >
                      <Lock className="h-3.5 w-3.5 text-text-muted" />
                      <span>Admin Console</span>
                    </Link>
                  </div>

                  <div className="pt-1 border-t border-border">
                    {user ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => logoutMutation.mutate()}
                        className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-loss hover:bg-surface-elevated"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Sign Out</span>
                      </button>
                    ) : (
                      <Link
                        href="/login"
                        role="menuitem"
                        onClick={() => setAccountOpen(false)}
                        className="flex items-center gap-2 px-3 py-1.5 text-accent hover:bg-surface-elevated font-medium"
                      >
                        <LogIn className="h-3.5 w-3.5" />
                        <span>Sign In / Register</span>
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sub-navigation bar when route mode defines section tabs */}
        {layout.sectionSubNav.length > 0 && (
          <div className="border-t border-border bg-bg/95">
            <div className="max-w-[1600px] mx-auto px-3 sm:px-5 h-9 flex items-center gap-1 overflow-x-auto">
              <span className="font-mono text-[10px] uppercase tracking-wider text-text-muted pr-2 mr-1 border-r border-border shrink-0">
                {layout.label}
              </span>
              {layout.sectionSubNav.map((sub) => {
                const subActive = pathname === sub.href;
                return (
                  <Link
                    key={sub.href}
                    href={sub.href}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded border shrink-0 transition-colors ${
                      subActive
                        ? "bg-surface border-border text-text"
                        : "border-transparent text-text-muted hover:text-text"
                    }`}
                  >
                    {sub.label}
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 xl:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-72 h-full bg-surface border-r border-border p-4 flex flex-col justify-between overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <Link
                  href="/"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2"
                >
                  <Activity className="h-4 w-4 text-accent" />
                  <span className="font-serif text-base font-semibold">FinSight AI</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close mobile menu"
                  className="p-1.5 rounded border border-border text-text-muted hover:text-text"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <nav className="space-y-1" aria-label="Mobile Navigation">
                <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-text-muted">
                  Modules
                </div>
                {PRIMARY_NAV_LINKS.map((item) => {
                  const Icon = item.icon;
                  const active = pathname.startsWith(item.matchPrefix);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded border ${
                        active
                          ? "bg-surface-elevated border-border text-text"
                          : "border-transparent text-text-muted hover:text-text"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>

              <div className="pt-2 border-t border-border space-y-1">
                <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-text-muted">
                  Desk & Operations
                </div>
                <Link
                  href="/providers"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2.5 px-2.5 py-2 text-xs text-text-muted hover:text-text rounded"
                >
                  <Server className="h-3.5 w-3.5" />
                  <span>Provider Status</span>
                </Link>
                <Link
                  href="/settings"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2.5 px-2.5 py-2 text-xs text-text-muted hover:text-text rounded"
                >
                  <Settings className="h-3.5 w-3.5" />
                  <span>Settings</span>
                </Link>
                <Link
                  href="/admin"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2.5 px-2.5 py-2 text-xs text-text-muted hover:text-text rounded"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>Admin Console</span>
                </Link>
                <Link
                  href="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2.5 px-2.5 py-2 text-xs text-accent hover:bg-surface-elevated rounded font-medium"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>{user ? `Signed in (${user.email})` : "Sign In / Register"}</span>
                </Link>
              </div>
            </div>

            <div className="pt-3 border-t border-border text-[11px] text-text-muted">
              Informational financial research only. Not investment advice.
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
