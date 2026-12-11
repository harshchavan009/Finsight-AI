import Link from "next/link";
import { ArrowLeft, Database, Film, Layers } from "lucide-react";

const MEDIA_CREDITS = [
  {
    asset: "/media/hero-terrain-poster.svg",
    slot: "hero-terrain",
    author: "FinSight AI Engineering",
    license: "Authored Original Vector Asset (First-Party)",
    notes: "Static poster fallback for the data-driven Three.js market terrain hero.",
  },
  {
    asset: "/media/workspace-preview.svg",
    slot: "workspace-preview",
    author: "FinSight AI Engineering",
    license: "Authored Original Vector Asset (First-Party)",
    notes: "Architectural schematic for the 9-tab Company Research Workspace walkthrough.",
  },
  {
    asset: "/media/agent-theatre-preview.svg",
    slot: "agent-theatre-preview",
    author: "FinSight AI Engineering",
    license: "Authored Original Vector Asset (First-Party)",
    notes: "Node diagram schematic illustrating LangGraph parallel branches and Verification Gate.",
  },
  {
    asset: "/media/filing-reader-preview.svg",
    slot: "filing-reader-preview",
    author: "FinSight AI Engineering",
    license: "Authored Original Vector Asset (First-Party)",
    notes: "Split-pane SEC EDGAR filing reader and citation highlight schematic.",
  },
  {
    asset: "/media/metrics-ledger-preview.svg",
    slot: "metrics-ledger-preview",
    author: "FinSight AI Engineering",
    license: "Authored Original Vector Asset (First-Party)",
    notes: "Deterministic Python ratio ledger schematic.",
  },
];

const DATA_SOURCES = [
  {
    name: "US SEC EDGAR (sec.gov)",
    scope: "Company submissions, XBRL companyfacts, 10-K/10-Q/8-K/Form 4/13F public filings",
    attribution: "Public US federal regulatory filings accessed under SEC Fair Access guidelines.",
  },
  {
    name: "Financial Modeling Prep (FMP)",
    scope: "Equities quotes, sector performance, market movers, news, estimates (when configured)",
    attribution: "Market quotes labeled real-time or delayed according to active FMP plan headers.",
  },
  {
    name: "Federal Reserve Economic Data (FRED)",
    scope: "Macroeconomic indicator series and release schedules (when configured)",
    attribution: "Federal Reserve Bank of St. Louis public macro series API.",
  },
];

export default function CreditsPage() {
  return (
    <article className="space-y-8 text-xs leading-relaxed">
      <header className="space-y-2 border-b border-border pb-5">
        <div className="font-mono text-[11px] uppercase tracking-wider text-text-muted">
          Media Slots, Licensing & Data Attribution
        </div>
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-text">
          Media & Data Credits
        </h1>
        <p className="text-text-muted max-w-2xl">
          Every visual plate, procedural 3D surface, and upstream data feed used inside FinSight AI is inventoried below. No AI-generated imagery or unlicensed stock photography is used anywhere in this application.
        </p>
      </header>

      <section className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Film className="h-4 w-4 text-accent" />
          <h2 className="font-serif text-xl font-semibold">Visual & Poster Assets (/public/media)</h2>
        </div>

        <div className="rounded border border-border bg-surface overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-surface-elevated border-b border-border font-mono text-[11px] uppercase text-text-muted">
              <tr>
                <th className="text-left px-4 py-2.5">Asset Path</th>
                <th className="text-left px-4 py-2.5">Slot ID</th>
                <th className="text-left px-4 py-2.5">Origin / Author</th>
                <th className="text-left px-4 py-2.5">License</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {MEDIA_CREDITS.map((row) => (
                <tr key={row.asset} className="hover:bg-surface-elevated/40">
                  <td className="px-4 py-2.5 font-mono text-accent">{row.asset}</td>
                  <td className="px-4 py-2.5 font-mono text-text-muted">{row.slot}</td>
                  <td className="px-4 py-2.5 text-text">{row.author}</td>
                  <td className="px-4 py-2.5 text-text-muted">
                    <div>{row.license}</div>
                    <div className="text-[11px] opacity-80">{row.notes}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Layers className="h-4 w-4 text-accent" />
          <h2 className="font-serif text-xl font-semibold">3D Procedural Geometry & Open Libraries</h2>
        </div>
        <div className="p-4 rounded border border-border bg-surface text-text-muted space-y-1.5">
          <p>
            The interactive landing hero renders procedural 3D terrain vertices dynamically generated from live SEC EDGAR XBRL ratios or FMP sector performance via Three.js and React Three Fiber (MIT License), alongside TradingView Lightweight Charts (Apache-2.0) and Lucide Icons (ISC License).
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Database className="h-4 w-4 text-accent" />
          <h2 className="font-serif text-xl font-semibold">Upstream Financial & Regulatory Data Providers</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {DATA_SOURCES.map((src) => (
            <div key={src.name} className="p-4 rounded border border-border bg-surface space-y-1.5">
              <div className="font-semibold text-text">{src.name}</div>
              <div className="text-[11px] font-mono text-accent">{src.scope}</div>
              <p className="text-text-muted">{src.attribution}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className="inline-flex items-center gap-1.5 text-accent hover:underline font-medium">
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Return to Landing</span>
        </Link>
        <div className="flex items-center gap-4 text-text-muted">
          <Link href="/providers" className="hover:text-text hover:underline">
            Provider Status
          </Link>
          <Link href="/privacy" className="hover:text-text hover:underline">
            Privacy Policy
          </Link>
          <Link href="/terms" className="hover:text-text hover:underline">
            Terms & Conditions
          </Link>
        </div>
      </footer>
    </article>
  );
}
