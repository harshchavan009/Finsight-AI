export type ShellLayoutMode =
  | "editorial"
  | "workspace"
  | "terminal"
  | "split"
  | "theatre"
  | "utility";

export interface ShellSubNavLink {
  href: string;
  label: string;
}

export interface ShellLayoutConfig {
  mode: ShellLayoutMode;
  label: string;
  containerClass: string;
  allowWatchlistRail: boolean;
  defaultWatchlistOpen: boolean;
  showFooter: boolean;
  sectionSubNav: ShellSubNavLink[];
}

export function resolveShellLayout(pathname: string): ShellLayoutConfig {
  if (pathname === "/" || pathname === "/privacy" || pathname === "/terms" || pathname === "/credits") {
    return {
      mode: "editorial",
      label: "Editorial Publication",
      containerClass: pathname === "/" ? "max-w-6xl mx-auto px-4 sm:px-8 py-8 sm:py-12" : "max-w-4xl mx-auto px-4 sm:px-8 py-8 sm:py-12",
      allowWatchlistRail: false,
      defaultWatchlistOpen: false,
      showFooter: true,
      sectionSubNav: [],
    };
  }

  if (pathname.startsWith("/company/")) {
    return {
      mode: "workspace",
      label: "Company Research Workspace",
      containerClass: "max-w-[1440px] mx-auto px-4 sm:px-6 py-5",
      allowWatchlistRail: true,
      defaultWatchlistOpen: true,
      showFooter: true,
      sectionSubNav: [],
    };
  }

  if (pathname.startsWith("/filings/")) {
    return {
      mode: "split",
      label: "Split Filing Reader",
      containerClass: "w-full h-[calc(100vh-3.25rem)] overflow-hidden",
      allowWatchlistRail: false,
      defaultWatchlistOpen: false,
      showFooter: false,
      sectionSubNav: [],
    };
  }

  if (pathname.startsWith("/analyst") || pathname.startsWith("/reports")) {
    return {
      mode: "theatre",
      label: pathname.startsWith("/analyst") ? "Autonomous Analyst Theatre" : "Research Reports Library",
      containerClass: "max-w-[1480px] mx-auto px-4 sm:px-6 py-6",
      allowWatchlistRail: false,
      defaultWatchlistOpen: false,
      showFooter: true,
      sectionSubNav: [
        { href: "/analyst", label: "Agent Theatre" },
        { href: "/reports", label: "Reports Library" },
      ],
    };
  }

  if (
    pathname.startsWith("/markets") ||
    pathname.startsWith("/screener") ||
    pathname.startsWith("/compare") ||
    pathname.startsWith("/calendar") ||
    pathname.startsWith("/watchlists")
  ) {
    const isWatchlistPage = pathname.startsWith("/watchlists");
    return {
      mode: "terminal",
      label: "Market Data Terminal",
      containerClass: "max-w-[1600px] mx-auto px-4 sm:px-6 py-5",
      allowWatchlistRail: !isWatchlistPage,
      defaultWatchlistOpen: false,
      showFooter: true,
      sectionSubNav: [
        { href: "/markets", label: "Market Overview" },
        { href: "/screener", label: "Screener" },
        { href: "/compare", label: "Compare" },
        { href: "/calendar/earnings", label: "Earnings Calendar" },
        { href: "/calendar/economic", label: "Economic Calendar" },
        { href: "/watchlists", label: "Watchlists" },
      ],
    };
  }

  return {
    mode: "utility",
    label: "Operations & Account",
    containerClass: pathname.startsWith("/login")
      ? "max-w-lg mx-auto px-4 sm:px-6 py-10"
      : "max-w-5xl mx-auto px-4 sm:px-6 py-6",
    allowWatchlistRail: false,
    defaultWatchlistOpen: false,
    showFooter: true,
    sectionSubNav: [
      { href: "/providers", label: "Provider Status" },
      { href: "/settings", label: "Settings" },
      { href: "/admin", label: "Admin" },
    ],
  };
}
