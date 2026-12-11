"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowUpDown } from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchPeersComparison, PeerComparisonRow } from "@/lib/api";
import { formatCompactCurrency, formatIsoShort, formatSignedDelta } from "@/lib/format";

type SortKey =
  | "revenue_growth_yoy"
  | "gross_margin"
  | "operating_margin"
  | "net_margin"
  | "debt_to_equity"
  | "free_cash_flow"
  | "pe_ratio"
  | "ev_to_ebitda";

export function PeersTab({ ticker }: { ticker: string }) {
  const [sortKey, setSortKey] = useState<SortKey>("operating_margin");
  const [sortAsc, setSortAsc] = useState(false);

  const query = useQuery({
    queryKey: ["peers-comparison", ticker],
    queryFn: () => fetchPeersComparison(ticker),
  });

  const sortedPeers = useMemo(() => {
    const rows = [...(query.data?.peers ?? [])];
    rows.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return sortAsc ? av - bv : bv - av;
    });
    return rows;
  }, [query.data, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  if (query.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-56 rounded bg-surface border border-border animate-pulse" />
        <div className="h-64 rounded bg-surface border border-border animate-pulse" />
      </div>
    );
  }

  if (query.isError) {
    return (
      <DataStateError
        title="Peer Comparison"
        error={query.error}
        onRetry={() => query.refetch()}
      />
    );
  }

  const data = query.data!;
  const chartData = data.peers
    .filter((p) => !p.error)
    .map((p) => ({
      ticker: p.ticker,
      gross_margin: p.gross_margin !== null ? Number(p.gross_margin.toFixed(2)) : null,
      operating_margin: p.operating_margin !== null ? Number(p.operating_margin.toFixed(2)) : null,
      net_margin: p.net_margin !== null ? Number(p.net_margin.toFixed(2)) : null,
    }));

  const columns: Array<{ key: SortKey; label: string }> = [
    { key: "revenue_growth_yoy", label: "Rev Growth" },
    { key: "gross_margin", label: "Gross %" },
    { key: "operating_margin", label: "Op %" },
    { key: "net_margin", label: "Net %" },
    { key: "debt_to_equity", label: "D/E" },
    { key: "free_cash_flow", label: "FCF" },
    { key: "pe_ratio", label: "P/E" },
    { key: "ev_to_ebitda", label: "EV/EBITDA" },
  ];

  const formatCell = (row: PeerComparisonRow, key: SortKey): string => {
    const val = row[key];
    if (val === null) return "n/a";
    if (key === "revenue_growth_yoy") return formatSignedDelta(val, "%");
    if (key.includes("margin")) return `${val.toFixed(2)}%`;
    if (key === "free_cash_flow") return formatCompactCurrency(val);
    if (key === "pe_ratio" || key === "ev_to_ebitda") return `${val.toFixed(2)}x`;
    return val.toFixed(2);
  };

  return (
    <div className="space-y-5">
      <div className="bg-surface border border-border rounded p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div>
          <span className="font-semibold">Peer Universe ({data.discovery_source})</span>
          {data.sic && (
            <span className="ml-2 font-mono text-text-muted">
              SIC {data.sic} {data.sic_description ? `(${data.sic_description})` : ""}
            </span>
          )}
        </div>
        <span className="font-mono text-[11px] text-text-muted tabular-nums">
          as of {formatIsoShort(data.as_of)}
        </span>
      </div>

      {data.notice && (
        <div className="p-3 rounded border border-warn/40 bg-warn/10 text-xs text-warn flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{data.notice.message}</span>
        </div>
      )}

      {chartData.length > 0 && (
        <div className="bg-surface border border-border rounded p-4 space-y-2">
          <div className="text-xs font-semibold">Peer Profitability Margin Comparison (%)</div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" />
                <XAxis dataKey="ticker" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 10 }} unit="%" />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Bar dataKey="gross_margin" name="Gross %" fill="#3b82f6" radius={[2, 2, 0, 0]} />
                <Bar dataKey="operating_margin" name="Operating %" fill="#10b981" radius={[2, 2, 0, 0]} />
                <Bar dataKey="net_margin" name="Net %" fill="#f59e0b" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <section className="bg-surface border border-border rounded overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 bg-surface-elevated border-b border-border text-text-muted">
              <tr>
                <th className="py-2.5 px-3 text-left font-medium">Company</th>
                <th className="py-2.5 px-3 text-left font-medium">Period</th>
                {columns.map((col) => (
                  <th key={col.key} className="py-2.5 px-3 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => toggleSort(col.key)}
                      className="inline-flex items-center gap-1 hover:text-text"
                    >
                      <span>{col.label}</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sortedPeers.map((row) => (
                <tr
                  key={row.ticker}
                  className={`border-b border-border last:border-b-0 ${
                    row.is_target ? "bg-accent/5" : "hover:bg-surface-elevated/40"
                  }`}
                >
                  <td className="py-2.5 px-3">
                    <Link
                      href={`/company/${encodeURIComponent(row.ticker)}`}
                      className="font-mono font-semibold text-accent hover:underline"
                    >
                      {row.ticker}
                    </Link>
                    <div className="text-[11px] text-text-muted truncate max-w-[180px]">
                      {row.name}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-text-muted whitespace-nowrap">
                    {row.fiscal_period || "n/a"}
                  </td>
                  {columns.map((col) => (
                    <td
                      key={`${row.ticker}-${col.key}`}
                      className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap"
                    >
                      {row.error ? "err" : formatCell(row, col.key)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
