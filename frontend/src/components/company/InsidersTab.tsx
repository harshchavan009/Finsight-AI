"use client";

import { useQuery } from "@tanstack/react-query";
import { Building, ExternalLink, Users } from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import { fetchCompanyHolders, fetchCompanyInsiders } from "@/lib/api";
import { formatCompactCurrency, formatIsoShort } from "@/lib/format";

export function InsidersTab({ ticker }: { ticker: string }) {
  const insidersQuery = useQuery({
    queryKey: ["company-insiders", ticker],
    queryFn: () => fetchCompanyInsiders(ticker),
  });

  const holdersQuery = useQuery({
    queryKey: ["company-holders", ticker],
    queryFn: () => fetchCompanyHolders(ticker),
  });

  const txs = insidersQuery.data?.transactions ?? [];
  const holders = holdersQuery.data?.holders ?? [];
  const buyShares = txs
    .filter((t) => t.transaction_code === "P" && t.shares !== null)
    .reduce((acc, t) => acc + (t.shares ?? 0), 0);
  const sellShares = txs
    .filter((t) => t.transaction_code === "S" && t.shares !== null)
    .reduce((acc, t) => acc + (t.shares ?? 0), 0);
  const reported13fValue = holders
    .filter((h) => h.form === "13F-HR" && h.market_value_usd !== null)
    .reduce((acc, h) => acc + (h.market_value_usd ?? 0), 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3.5 rounded border border-border bg-surface space-y-1">
          <div className="font-mono text-[10px] uppercase text-text-muted">
            Parsed Form 4 Trades
          </div>
          <div className="text-lg font-mono font-semibold tabular-nums">{txs.length}</div>
          <div className="text-[11px] font-mono text-text-muted">
            +{buyShares.toLocaleString()} bought | -{sellShares.toLocaleString()} sold
          </div>
        </div>
        <div className="p-3.5 rounded border border-border bg-surface space-y-1">
          <div className="font-mono text-[10px] uppercase text-text-muted">
            Institutional Records (13F / 13G)
          </div>
          <div className="text-lg font-mono font-semibold tabular-nums">{holders.length}</div>
          <div className="text-[11px] font-mono text-text-muted">SEC EDGAR filings matched</div>
        </div>
        <div className="p-3.5 rounded border border-border bg-surface space-y-1">
          <div className="font-mono text-[10px] uppercase text-text-muted">
            Top Managers 13F Value
          </div>
          <div className="text-lg font-mono font-semibold tabular-nums">
            {reported13fValue > 0 ? formatCompactCurrency(reported13fValue, "USD") : "n/a"}
          </div>
          <div className="text-[11px] font-mono text-text-muted">Source: sec_edgar_13f_hr</div>
        </div>
      </div>

      {/* Form 4 Insider Transactions */}
      <section className="bg-surface border border-border rounded overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-accent" />
            <h2 className="text-xs font-semibold">
              SEC Form 4 Insider Transactions ({ticker})
            </h2>
          </div>
          {insidersQuery.data && (
            <span className="font-mono text-[11px] text-text-muted tabular-nums">
              Source: {insidersQuery.data.source} | as of {formatIsoShort(insidersQuery.data.as_of)}
            </span>
          )}
        </div>

        {insidersQuery.isLoading ? (
          <div className="p-4 h-36 bg-surface-elevated animate-pulse" />
        ) : insidersQuery.isError ? (
          <div className="p-4">
            <DataStateError
              title="SEC Form 4 Insiders"
              error={insidersQuery.error}
              onRetry={() => insidersQuery.refetch()}
            />
          </div>
        ) : (insidersQuery.data?.transactions ?? []).length === 0 ? (
          <div className="p-4 text-xs text-text-muted">
            No recent Form 4 XML insider transactions found for {ticker}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-surface-elevated text-text-muted text-left border-b border-border font-mono text-[11px] uppercase">
                  <th className="py-2 px-3">Reporting Owner</th>
                  <th className="py-2 px-3">Role</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">Trade Date</th>
                  <th className="py-2 px-3 text-right">Shares</th>
                  <th className="py-2 px-3 text-right">Price</th>
                  <th className="py-2 px-3 text-right">Total Value</th>
                  <th className="py-2 px-3 text-right">Shares After</th>
                  <th className="py-2 px-3 text-right">Filing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(insidersQuery.data?.transactions ?? []).map((tx, idx) => {
                  const isBuy = tx.transaction_code === "P";
                  const isSale = tx.transaction_code === "S";
                  return (
                    <tr
                      key={`${tx.accession_number}-${idx}`}
                      className="hover:bg-surface-elevated/40"
                    >
                      <td className="py-2 px-3 font-medium text-text">{tx.owner_name}</td>
                      <td className="py-2 px-3 text-text-muted max-w-[180px] truncate">
                        {tx.owner_role}
                      </td>
                      <td className="py-2 px-3 font-mono">
                        <span
                          className={`px-1.5 py-0.5 text-[11px] rounded border ${
                            isBuy
                              ? "border-gain/40 bg-gain/10 text-gain"
                              : isSale
                              ? "border-loss/40 bg-loss/10 text-loss"
                              : "border-border bg-bg text-text-muted"
                          }`}
                        >
                          {tx.transaction_label} ({tx.transaction_code})
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-text-muted">
                        {tx.transaction_date || tx.filing_date}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {tx.shares !== null ? tx.shares.toLocaleString() : "n/a"}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {tx.price_per_share !== null ? `$${tx.price_per_share.toFixed(2)}` : "n/a"}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {tx.total_value !== null
                          ? formatCompactCurrency(tx.total_value, "USD")
                          : "n/a"}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-text-muted">
                        {tx.shares_owned_after !== null
                          ? tx.shares_owned_after.toLocaleString()
                          : "n/a"}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <a
                          href={tx.sec_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-accent hover:underline font-mono text-[11px]"
                        >
                          <span>XML</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Institutional 13F-HR & Beneficial SC 13G / 13D Holders */}
      <section className="bg-surface border border-border rounded overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building className="h-4 w-4 text-accent" />
            <h2 className="text-xs font-semibold">
              Institutional Holdings (13F-HR) & Beneficial Filings (SC 13G / 13D)
            </h2>
          </div>
          {holdersQuery.data && (
            <span className="font-mono text-[11px] text-text-muted tabular-nums">
              Source: {holdersQuery.data.source} | as of {formatIsoShort(holdersQuery.data.as_of)}
            </span>
          )}
        </div>

        {holdersQuery.isLoading ? (
          <div className="p-4 h-36 bg-surface-elevated animate-pulse" />
        ) : holdersQuery.isError ? (
          <div className="p-4">
            <DataStateError
              title="Institutional Holders"
              error={holdersQuery.error}
              onRetry={() => holdersQuery.refetch()}
            />
          </div>
        ) : (holdersQuery.data?.holders ?? []).length === 0 ? (
          <div className="p-4 text-xs text-text-muted">
            No matching institutional 13F-HR or SC 13G/13D filings found in current index for {ticker}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-surface-elevated text-text-muted text-left border-b border-border font-mono text-[11px] uppercase">
                  <th className="py-2 px-3">Institution / Beneficial Filer</th>
                  <th className="py-2 px-3">Form</th>
                  <th className="py-2 px-3">Filing Date</th>
                  <th className="py-2 px-3 text-right">Shares Held</th>
                  <th className="py-2 px-3 text-right">Reported Value</th>
                  <th className="py-2 px-3">CUSIP</th>
                  <th className="py-2 px-3 text-right">Filing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(holdersQuery.data?.holders ?? []).map((h, idx) => (
                  <tr
                    key={`${h.holder_cik}-${h.form}-${h.filing_date}-${idx}`}
                    className="hover:bg-surface-elevated/40"
                  >
                    <td className="py-2 px-3 font-medium text-text">
                      <div>{h.holder_name}</div>
                      <div className="font-mono text-[10px] text-text-muted">CIK {h.holder_cik}</div>
                    </td>
                    <td className="py-2 px-3 font-mono">
                      <span className="px-1.5 py-0.5 text-[11px] rounded border border-border bg-bg">
                        {h.form}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-text-muted">
                      {h.filing_date || "n/a"}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {h.shares !== null ? h.shares.toLocaleString() : "see filing"}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {h.market_value_usd !== null
                        ? formatCompactCurrency(h.market_value_usd, "USD")
                        : "see filing"}
                    </td>
                    <td className="py-2 px-3 font-mono text-text-muted">
                      {h.cusip || "n/a"}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <a
                        href={h.sec_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-accent hover:underline font-mono text-[11px]"
                      >
                        <span>sec.gov</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
