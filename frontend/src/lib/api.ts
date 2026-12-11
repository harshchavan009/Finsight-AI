export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
  if (
    typeof window !== "undefined" &&
    configured === "http://localhost:8000" &&
    window.location.hostname === "127.0.0.1"
  ) {
    return "http://127.0.0.1:8000";
  }
  return configured;
}

export const API_BASE_URL = getApiBaseUrl();

export type CapabilityState =
  | "available"
  | "unavailable"
  | "rate_limited"
  | "not_configured"
  | "error";

export interface EndpointCapability {
  endpoint: string;
  label: string;
  status: CapabilityState;
  http_status: number | null;
  reason: string;
  latency_ms: number | null;
  checked_at: string;
}

export interface ProviderStatus {
  provider_id: string;
  name: string;
  category: "market_data" | "filings" | "llm";
  configured: boolean;
  key_hint: string;
  circuit_state: "closed" | "open" | "half_open";
  rate_limit_rule: string;
  last_error: string | null;
  capabilities: EndpointCapability[];
  checked_at: string;
}

export interface ProviderStatusResponse {
  checked_at: string;
  providers: ProviderStatus[];
}

export interface HealthResponse {
  status: string;
  environment: string;
  debug: boolean;
  timestamp: string;
  postgres: {
    ok: boolean;
    has_pgvector: boolean;
    detail: string | null;
  };
  redis: {
    ok: boolean;
    detail: string | null;
  };
  providers_configured?: {
    sec_edgar_user_agent_configured: boolean;
    fmp_api_key_configured: boolean;
    alpha_vantage_api_key_configured: boolean;
    fred_api_key_configured: boolean;
    llm_provider: string;
    active_llm_key_configured: boolean;
  };
}

async function apiFetch<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<T> {
  const timeoutMs = init?.timeoutMs ?? 7000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${getApiBaseUrl()}${path}`, {
      ...init,
      signal: controller.signal,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`API ${response.status} on ${path}: ${body || response.statusText}`);
    }
    if (response.status === 204 || response.headers.get("content-length") === "0") {
      return undefined as T;
    }
    return (await response.json()) as T;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error(
        `Request timed out after ${Math.round(timeoutMs / 1000)}s on ${path}`
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function fetchHealth(): Promise<HealthResponse> {
  return apiFetch<HealthResponse>("/api/v1/health");
}

export function fetchProviderStatus(): Promise<ProviderStatusResponse> {
  return apiFetch<ProviderStatusResponse>("/api/v1/providers/status");
}

export function triggerProviderProbe(): Promise<ProviderStatusResponse> {
  return apiFetch<ProviderStatusResponse>("/api/v1/providers/probe", {
    method: "POST",
  });
}

export interface TickerSearchItem {
  ticker: string;
  cik: string;
  name: string;
  exchange: string;
  source: string;
}

export interface TickerSearchResponse {
  query: string;
  count: number;
  as_of: string;
  results: TickerSearchItem[];
  notice: string | null;
}

export interface StatementLineItem {
  key: string;
  label: string;
  value: number | null;
  currency: string;
  unit: string;
  concept: string | null;
  filed_date: string | null;
  accession_number: string | null;
}

export interface FinancialStatement {
  ticker: string;
  statement_type: "income_statement" | "balance_sheet" | "cash_flow";
  period_type: "annual" | "quarterly";
  fiscal_year: number;
  fiscal_period: string;
  period_end: string;
  filed_date: string | null;
  accession_number: string | null;
  is_amended: boolean;
  currency: string;
  items: StatementLineItem[];
  provenance: {
    source: string;
    as_of: string;
    is_delayed: boolean | null;
    feed_type: string;
    fiscal_period: string | null;
    currency: string | null;
  };
}

export interface FilingMetadata {
  ticker: string;
  cik: string;
  accession_number: string;
  form: string;
  filing_date: string;
  report_date: string | null;
  primary_document: string | null;
  sec_url: string;
  is_amended: boolean;
}

export interface CompanySnapshotResponse {
  ticker: string;
  as_of: string;
  profile: {
    ticker: string;
    name: string;
    cik: string | null;
    exchange: string | null;
    industry: string | null;
    sic: string | null;
    sic_description: string | null;
    fiscal_year_end: string | null;
    currency: string;
    provenance: { source: string; as_of: string };
  };
  quote: {
    ticker: string;
    price: number;
    change: number | null;
    change_percent: number | null;
    provenance: { source: string; as_of: string; is_delayed: boolean | null; feed_type: string };
  } | null;
  quote_notice: {
    provider: string;
    status: string;
    message: string;
  } | null;
  latest_annual_income: FinancialStatement | null;
  latest_annual_balance: FinancialStatement | null;
  latest_annual_cashflow: FinancialStatement | null;
  recent_filings: FilingMetadata[];
}

export function searchTickers(query: string): Promise<TickerSearchResponse> {
  return apiFetch<TickerSearchResponse>(
    `/api/v1/tickers/search?q=${encodeURIComponent(query)}&limit=10`
  );
}

export function fetchCompanySnapshot(ticker: string): Promise<CompanySnapshotResponse> {
  return apiFetch<CompanySnapshotResponse>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/snapshot`
  );
}

export interface MetricInputRef {
  name: string;
  value: number | null;
  unit: string | null;
  source: string;
  concept: string | null;
  accession_number: string | null;
  filed_date: string | null;
  period_end: string | null;
}

export interface MetricResult {
  metric_id: string;
  label: string;
  value: number | null;
  unit: "ratio" | "percent" | "USD" | "multiple";
  formula: string;
  inputs: Record<string, MetricInputRef>;
  status: "ok" | "undefined" | "insufficient_data";
  reason: string | null;
  as_of: string;
  fiscal_period: string | null;
}

export interface CompanyMetricsBundle {
  ticker: string;
  period_type: "annual" | "quarterly";
  period_end: string | null;
  fiscal_period: string | null;
  as_of: string;
  metrics: MetricResult[];
}

export function fetchCompanyMetrics(
  ticker: string,
  periodType: "annual" | "quarterly" = "annual"
): Promise<CompanyMetricsBundle> {
  return apiFetch<CompanyMetricsBundle>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/metrics?period_type=${periodType}`
  );
}

export interface MarketStatusResponse {
  market: string;
  session: "OPEN" | "PRE_MARKET" | "AFTER_HOURS" | "CLOSED";
  is_open: boolean;
  eastern_time: string;
  as_of: string;
  source: string;
}

export interface PriceBar {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

export interface ProviderNotice {
  provider: string;
  status: string;
  message: string;
}

export interface PricesResponse {
  ticker: string;
  range: string;
  source: string | null;
  as_of: string;
  bars: PriceBar[];
  notice: ProviderNotice | null;
}

export interface EarningsEvent {
  ticker: string;
  fiscal_date_ending: string;
  report_date: string | null;
  fiscal_period: string | null;
  eps_actual: number | null;
  eps_estimate: number | null;
  eps_surprise: number | null;
  eps_surprise_percent: number | null;
  revenue_actual: number | null;
  revenue_estimate: number | null;
  revenue_surprise: number | null;
  revenue_surprise_percent: number | null;
  provenance: {
    source: string;
    as_of: string;
    feed_type: string;
  };
}

export interface EarningsResponse {
  ticker: string;
  as_of: string;
  events: EarningsEvent[];
  notice: ProviderNotice | null;
}

export interface NormalizedQuote {
  ticker: string;
  price: number;
  change: number | null;
  change_percent: number | null;
  volume: number | null;
  market_cap: number | null;
  day_high: number | null;
  day_low: number | null;
  previous_close: number | null;
  exchange: string | null;
  provenance: {
    source: string;
    as_of: string;
    is_delayed: boolean | null;
    feed_type: string;
    currency: string | null;
  };
}

export interface WatchlistEntry {
  ticker: string;
  name: string | null;
  cik: string | null;
  note?: string | null;
  added_at: string;
  quote: NormalizedQuote | null;
  quote_notice: ProviderNotice | null;
}

export interface WatchlistListResponse {
  as_of: string;
  scoped_user_email?: string | null;
  items: WatchlistEntry[];
}

export function fetchMarketStatus(): Promise<MarketStatusResponse> {
  return apiFetch<MarketStatusResponse>("/api/v1/market/status");
}

export interface MarketStripItem {
  id: string;
  symbol: string;
  label: string;
  kind: "index" | "sector" | "fundamental_benchmark";
  value: number | null;
  unit: "USD" | "percent" | "ratio" | "multiple";
  delta_pct: number | null;
  source: string;
  feed_type: string;
  is_delayed: boolean | null;
  as_of: string;
  href: string;
}

export interface MarketTerrainPoint {
  label: string;
  code: string;
  elevation: number;
  raw_value: number;
  unit: string;
  source: string;
  as_of: string;
}

export interface MarketStripResponse {
  mode: "market_prices" | "sec_fundamental_benchmarks";
  headline: string;
  as_of: string;
  items: MarketStripItem[];
  terrain_series: MarketTerrainPoint[];
  quote_notice: ProviderNotice | null;
}

export function fetchMarketStrip(): Promise<MarketStripResponse> {
  return apiFetch<MarketStripResponse>("/api/v1/market/strip");
}

export interface MacroIndicatorPoint {
  series_id: string;
  label: string;
  value: number | null;
  previous_value: number | null;
  delta: number | null;
  unit: string;
  observation_date: string | null;
  source: string;
  as_of: string;
}

export interface MarketMoverItem {
  symbol: string;
  name: string;
  price: number | null;
  change: number | null;
  changes_percentage: number | null;
  source: string;
  is_delayed: boolean | null;
  as_of: string;
}

export interface MarketNewsItem {
  id: string;
  title: string;
  summary: string | null;
  ticker: string | null;
  source: string;
  url: string;
  published_at: string;
}

export interface MarketOverviewResponse {
  as_of: string;
  indices: MarketStripItem[];
  sectors: MarketStripItem[];
  gainers: MarketMoverItem[];
  losers: MarketMoverItem[];
  macro_indicators: MacroIndicatorPoint[];
  news: MarketNewsItem[];
  fmp_notice: ProviderNotice | null;
  fred_notice: ProviderNotice | null;
}

export function fetchMarketOverview(): Promise<MarketOverviewResponse> {
  return apiFetch<MarketOverviewResponse>("/api/v1/market/overview");
}

export interface ScreenerRow {
  ticker: string;
  name: string;
  cik: string | null;
  sic: string | null;
  sic_description: string | null;
  fiscal_period: string | null;
  revenue_growth_yoy: number | null;
  gross_margin: number | null;
  operating_margin: number | null;
  net_margin: number | null;
  ebitda_margin: number | null;
  current_ratio: number | null;
  debt_to_equity: number | null;
  roe_average_equity: number | null;
  free_cash_flow: number | null;
  pe_ratio: number | null;
  ev_to_ebitda: number | null;
  source: string;
  as_of: string;
}

export interface ScreenerResponse {
  as_of: string;
  universe_count: number;
  matched_count: number;
  rows: ScreenerRow[];
  errors: string[];
}

export function fetchScreenerResults(params: {
  tickers: string[];
  sector_q?: string;
  min_rev_growth?: number | null;
  min_gross_margin?: number | null;
  min_op_margin?: number | null;
  min_net_margin?: number | null;
  max_debt_equity?: number | null;
  min_roe?: number | null;
}): Promise<ScreenerResponse> {
  const qs = new URLSearchParams();
  if (params.tickers.length > 0) qs.set("tickers", params.tickers.join(","));
  if (params.sector_q?.trim()) qs.set("sector_q", params.sector_q.trim());
  if (params.min_rev_growth !== null && params.min_rev_growth !== undefined) {
    qs.set("min_rev_growth", String(params.min_rev_growth));
  }
  if (params.min_gross_margin !== null && params.min_gross_margin !== undefined) {
    qs.set("min_gross_margin", String(params.min_gross_margin));
  }
  if (params.min_op_margin !== null && params.min_op_margin !== undefined) {
    qs.set("min_op_margin", String(params.min_op_margin));
  }
  if (params.min_net_margin !== null && params.min_net_margin !== undefined) {
    qs.set("min_net_margin", String(params.min_net_margin));
  }
  if (params.max_debt_equity !== null && params.max_debt_equity !== undefined) {
    qs.set("max_debt_equity", String(params.max_debt_equity));
  }
  if (params.min_roe !== null && params.min_roe !== undefined) {
    qs.set("min_roe", String(params.min_roe));
  }
  return apiFetch<ScreenerResponse>(`/api/v1/screener?${qs.toString()}`, {
    timeoutMs: 12_000,
  });
}

export interface EarningsCalendarEntry {
  ticker: string;
  date: string;
  fiscal_period: string | null;
  eps_actual: number | null;
  eps_estimate: number | null;
  revenue_actual: number | null;
  revenue_estimate: number | null;
  source: string;
}

export interface EarningsCalendarResponse {
  as_of: string;
  events: EarningsCalendarEntry[];
  fmp_notice: ProviderNotice | null;
}

export interface EconomicReleaseEvent {
  release_id: number;
  release_name: string;
  date: string;
  source: string;
}

export interface EconomicCalendarResponse {
  as_of: string;
  releases: EconomicReleaseEvent[];
  macro_indicators: MacroIndicatorPoint[];
  fred_notice: ProviderNotice | null;
}

export function fetchEarningsCalendar(tickers: string[]): Promise<EarningsCalendarResponse> {
  const qs = tickers.length > 0 ? `?tickers=${encodeURIComponent(tickers.join(","))}` : "";
  return apiFetch<EarningsCalendarResponse>(`/api/v1/market/earnings-calendar${qs}`);
}

export function fetchEconomicCalendar(): Promise<EconomicCalendarResponse> {
  return apiFetch<EconomicCalendarResponse>("/api/v1/market/economic-calendar");
}

export function fetchCompanyPrices(
  ticker: string,
  range: "1M" | "3M" | "6M" | "1Y" | "5Y" = "1Y"
): Promise<PricesResponse> {
  return apiFetch<PricesResponse>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/prices?range=${range}`
  );
}

export function fetchCompanyEarnings(ticker: string): Promise<EarningsResponse> {
  return apiFetch<EarningsResponse>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/earnings`
  );
}

export function fetchCompanyFilings(ticker: string): Promise<{
  ticker: string;
  source: string;
  as_of: string;
  filings: FilingMetadata[];
}> {
  return apiFetch(`/api/v1/companies/${encodeURIComponent(ticker)}/filings`);
}

export interface InsiderTransaction {
  ticker: string;
  owner_name: string;
  owner_role: string;
  transaction_date: string | null;
  filing_date: string;
  transaction_code: string;
  transaction_label: string;
  acquired_disposed: string | null;
  shares: number | null;
  price_per_share: number | null;
  total_value: number | null;
  shares_owned_after: number | null;
  accession_number: string;
  sec_url: string;
  source: string;
}

export interface InsidersResponse {
  ticker: string;
  as_of: string;
  source: string;
  transactions: InsiderTransaction[];
}

export interface InstitutionalHolderRecord {
  holder_name: string;
  holder_cik: string;
  form: string;
  filing_date: string;
  shares: number | null;
  market_value_usd: number | null;
  cusip: string | null;
  sec_url: string;
  source: string;
}

export interface HoldersResponse {
  ticker: string;
  as_of: string;
  source: string;
  holders: InstitutionalHolderRecord[];
}

export function fetchCompanyInsiders(ticker: string): Promise<InsidersResponse> {
  return apiFetch<InsidersResponse>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/insiders`
  );
}

export function fetchCompanyHolders(ticker: string): Promise<HoldersResponse> {
  return apiFetch<HoldersResponse>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/holders`
  );
}

export function fetchWatchlist(): Promise<WatchlistListResponse> {
  return apiFetch<WatchlistListResponse>("/api/v1/watchlist");
}

export function addWatchlistItem(ticker: string, note?: string): Promise<WatchlistEntry> {
  return apiFetch<WatchlistEntry>("/api/v1/watchlist", {
    method: "POST",
    body: JSON.stringify({ ticker, note: note || null }),
  });
}

export function updateWatchlistNote(ticker: string, note: string): Promise<WatchlistEntry> {
  return apiFetch<WatchlistEntry>(
    `/api/v1/watchlist/${encodeURIComponent(ticker)}/note`,
    {
      method: "PATCH",
      body: JSON.stringify({ note: note || null }),
    }
  );
}

export function removeWatchlistItem(ticker: string): Promise<void> {
  return fetch(`${getApiBaseUrl()}/api/v1/watchlist/${encodeURIComponent(ticker)}`, {
    method: "DELETE",
    credentials: "include",
  }).then((res) => {
    if (!res.ok) throw new Error(`Failed to remove ${ticker}`);
  });
}

export function getQuoteStreamUrl(tickers: string[]): string {
  if (tickers.length === 0) {
    return `${getApiBaseUrl()}/api/v1/stream/quotes?interval_seconds=15`;
  }
  const param = encodeURIComponent(tickers.join(","));
  return `${getApiBaseUrl()}/api/v1/stream/quotes?tickers=${param}&interval_seconds=15`;
}

export interface StatementTrendPoint {
  period_label: string;
  period_end: string;
  revenue: number | null;
  net_income: number | null;
  operating_income: number | null;
  revenue_growth_pct: number | null;
  gross_margin_pct: number | null;
  operating_margin_pct: number | null;
  net_margin_pct: number | null;
  ebitda_margin_pct: number | null;
}

export interface StatementsAnalysisResponse {
  ticker: string;
  statement_type: "income_statement" | "balance_sheet" | "cash_flow";
  period_type: "annual" | "quarterly";
  as_of: string;
  statements: FinancialStatement[];
  trend_series: StatementTrendPoint[];
}

export interface EarningsQuarterComparison {
  fiscal_period: string;
  period_end: string;
  report_date: string | null;
  revenue_actual: number | null;
  revenue_estimate: number | null;
  revenue_surprise_percent: number | null;
  revenue_qoq_pct: number | null;
  revenue_yoy_pct: number | null;
  eps_actual: number | null;
  eps_estimate: number | null;
  eps_surprise_percent: number | null;
  eps_qoq_pct: number | null;
  eps_yoy_pct: number | null;
  source: string;
}

export interface CitedHighlight {
  text: string;
  source_label: string;
  source_url: string | null;
}

export interface EarningsIntelligenceResponse {
  ticker: string;
  as_of: string;
  events: EarningsEvent[];
  comparisons: EarningsQuarterComparison[];
  guidance_highlights: CitedHighlight[];
  notice: ProviderNotice | null;
}

export interface UploadedTranscriptSummary {
  id: number;
  ticker: string;
  title: string;
  fiscal_year: number | null;
  fiscal_quarter: number | null;
  report_date: string | null;
  uploaded_at: string;
}

export interface TranscriptAnalysisResponse {
  ticker: string;
  as_of: string;
  source_type: string;
  source_url: string | null;
  report_date: string | null;
  fiscal_year: number | null;
  fiscal_quarter: number | null;
  document_length: number;
  management_commentary: CitedHighlight[];
  outlook: CitedHighlight[];
  analyst_questions: CitedHighlight[];
  recurring_concerns: CitedHighlight[];
  qa_notice: string | null;
  raw_excerpt: string;
  uploaded_transcripts: UploadedTranscriptSummary[];
}

export interface PeerComparisonRow {
  ticker: string;
  name: string;
  is_target: boolean;
  cik: string | null;
  sic: string | null;
  fiscal_period: string | null;
  revenue_growth_yoy: number | null;
  gross_margin: number | null;
  operating_margin: number | null;
  net_margin: number | null;
  debt_to_equity: number | null;
  free_cash_flow: number | null;
  pe_ratio: number | null;
  ev_to_ebitda: number | null;
  source: string;
  as_of: string;
  error: string | null;
}

export interface PeersComparisonResponse {
  ticker: string;
  sic: string | null;
  sic_description: string | null;
  discovery_source: string;
  as_of: string;
  peers: PeerComparisonRow[];
  notice: ProviderNotice | null;
}

export function fetchStatementsAnalysis(
  ticker: string,
  statementType: "income_statement" | "balance_sheet" | "cash_flow",
  periodType: "annual" | "quarterly"
): Promise<StatementsAnalysisResponse> {
  return apiFetch<StatementsAnalysisResponse>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/statements-analysis?statement_type=${statementType}&period_type=${periodType}`
  );
}

export function fetchEarningsIntelligence(
  ticker: string
): Promise<EarningsIntelligenceResponse> {
  return apiFetch<EarningsIntelligenceResponse>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/earnings-intelligence`
  );
}

export function fetchTranscriptAnalysis(
  ticker: string,
  uploadedId?: number
): Promise<TranscriptAnalysisResponse> {
  const qs = uploadedId ? `?uploaded_id=${uploadedId}` : "";
  return apiFetch<TranscriptAnalysisResponse>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/transcript-analysis${qs}`
  );
}

export function uploadCompanyTranscript(
  ticker: string,
  payload: {
    title: string;
    fiscal_year?: number | null;
    fiscal_quarter?: number | null;
    report_date?: string | null;
    content: string;
  }
): Promise<UploadedTranscriptSummary> {
  return apiFetch<UploadedTranscriptSummary>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/transcripts/upload`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

export function fetchPeersComparison(ticker: string): Promise<PeersComparisonResponse> {
  return apiFetch<PeersComparisonResponse>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/peers`
  );
}

export interface IngestedDocumentSummary {
  id: number;
  ticker: string;
  filing_type: string;
  accession_number: string;
  filing_date: string;
  report_date: string | null;
  sec_url: string;
  chunk_count: number;
  embedding_model: string;
  ingested_at: string;
}

export interface IngestResponse {
  ticker: string;
  as_of: string;
  newly_ingested: number;
  skipped_existing: number;
  total_chunks: number;
  documents: IngestedDocumentSummary[];
}

export interface CitationItem {
  citation_index: number;
  chunk_id: number;
  filing_type: string;
  accession_number: string;
  filing_date: string;
  section_name: string;
  sec_url: string;
  excerpt: string;
  rerank_score: number;
}

export interface AskResponse {
  ticker: string;
  question: string;
  answer: string;
  insufficient_evidence: boolean;
  llm_mode: "llm" | "extractive_fallback" | "refusal";
  llm_provider: string;
  injection_sanitized: boolean;
  citations: CitationItem[];
  as_of: string;
}

export function fetchRagDocuments(ticker: string): Promise<IngestedDocumentSummary[]> {
  return apiFetch<IngestedDocumentSummary[]>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/rag/documents`
  );
}

export function ingestCompanyFilings(ticker: string): Promise<IngestResponse> {
  return apiFetch<IngestResponse>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/rag/ingest?limit_filings=3`,
    { method: "POST", timeoutMs: 45_000 }
  );
}

export function askCompanyRag(
  ticker: string,
  question: string,
  filingType?: string,
  accessionNumber?: string
): Promise<AskResponse> {
  return apiFetch<AskResponse>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/rag/ask`,
    {
      method: "POST",
      timeoutMs: 25_000,
      body: JSON.stringify({
        question,
        filing_type: filingType || null,
        accession_number: accessionNumber || null,
      }),
    }
  );
}

export interface FilingSectionOutline {
  section_name: string;
  first_chunk_id: number;
  chunk_count: number;
}

export interface FilingChunkView {
  chunk_id: number;
  chunk_index: number;
  section_name: string;
  content: string;
}

export interface FilingNoteHighlight {
  title: string;
  section_name: string;
  chunk_id: number;
  excerpt: string;
}

export interface FilingReaderResponse {
  ticker: string;
  cik: string;
  filing_type: string;
  accession_number: string;
  filing_date: string;
  report_date: string | null;
  sec_url: string;
  embedding_model: string;
  ingested_at: string;
  sections: FilingSectionOutline[];
  notes: FilingNoteHighlight[];
  chunks: FilingChunkView[];
}

export function fetchFilingReader(
  ticker: string,
  accession: string
): Promise<FilingReaderResponse> {
  return apiFetch<FilingReaderResponse>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/filings/${encodeURIComponent(accession)}/reader`,
    { timeoutMs: 30_000 }
  );
}

export interface AgentRunSummary {
  run_id: string;
  ticker: string;
  status: "queued" | "running" | "paused_for_review" | "completed" | "failed";
  require_human_review: boolean;
  current_node: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface AgentRunEventItem {
  seq: number;
  event_type: string;
  node_name: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface ReportClaim {
  claim_id: string;
  text: string;
  metric_refs: Array<{ metric_id: string; claimed_value: number; unit: string }>;
  source_refs: Array<{
    label: string;
    url: string | null;
    filing_type?: string | null;
    accession_number?: string | null;
  }>;
}

export interface ReportSection {
  section_id: string;
  title: string;
  claims: ReportClaim[];
}

export interface VerificationAudit {
  total_claims: number;
  verified_claims: number;
  removed_claims: number;
  recomputed_metrics_count: number;
  passed: boolean;
  checked_at: string;
  entries: Array<{
    claim_id: string;
    section_title: string;
    status: string;
    detail: string;
  }>;
}

export interface AgentRunDetail extends AgentRunSummary {
  reviewer_notes: string | null;
  error_message: string | null;
  completed_nodes: string[];
  sources: Array<{ label: string; url?: string | null; filing_type?: string; as_of?: string }>;
  tool_calls: Array<{ node: string; tool: string }>;
  verified_report: {
    ticker: string;
    sections: ReportSection[];
    verification_audit: VerificationAudit;
    generated_at: string;
  } | null;
  events: AgentRunEventItem[];
}

export function startAgentRun(
  ticker: string,
  requireHumanReview: boolean
): Promise<AgentRunSummary> {
  return apiFetch<AgentRunSummary>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/agents/run`,
    {
      method: "POST",
      body: JSON.stringify({ require_human_review: requireHumanReview }),
    }
  );
}

export function listAgentRuns(ticker: string): Promise<AgentRunSummary[]> {
  return apiFetch<AgentRunSummary[]>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/agents/runs`
  );
}

export function listAllAgentRuns(): Promise<AgentRunSummary[]> {
  return apiFetch<AgentRunSummary[]>("/api/v1/agents/runs");
}

export function fetchAgentRunDetail(runId: string): Promise<AgentRunDetail> {
  return apiFetch<AgentRunDetail>(`/api/v1/agents/runs/${encodeURIComponent(runId)}`);
}

export function resumeAgentRun(runId: string, reviewerNotes?: string): Promise<AgentRunSummary> {
  return apiFetch<AgentRunSummary>(`/api/v1/agents/runs/${encodeURIComponent(runId)}/resume`, {
    method: "POST",
    body: JSON.stringify({ reviewer_notes: reviewerNotes || null }),
  });
}

export function replayAgentRun(runId: string): Promise<AgentRunSummary> {
  return apiFetch<AgentRunSummary>(`/api/v1/agents/runs/${encodeURIComponent(runId)}/replay`, {
    method: "POST",
  });
}

export function getAgentStreamUrl(runId: string): string {
  return `${getApiBaseUrl()}/api/v1/agents/runs/${encodeURIComponent(runId)}/stream`;
}

export interface ReportCitation {
  index: number;
  label: string;
  url: string | null;
  filing_type: string | null;
  accession_number: string | null;
}

export interface StructuredResearchReport {
  report_id: string;
  ticker: string;
  company_name: string;
  cik: string | null;
  exchange: string | null;
  version?: number;
  title: string;
  agent_run_id: string | null;
  generated_at: string;
  verification_passed: boolean;
  verified_claims_count: number;
  removed_claims_count: number;
  metrics: Array<{
    metric_id: string;
    label: string;
    value: number | null;
    unit: string;
    status: string;
    formula: string;
    fiscal_period: string | null;
  }>;
  sections: Array<{
    section_id: string;
    title: string;
    claims: Array<{
      claim_id: string;
      text: string;
      citation_indices: number[];
    }>;
  }>;
  citations: ReportCitation[];
  disclaimer: string;
}

export function generateResearchReport(
  ticker: string,
  agentRunId?: string | null
): Promise<StructuredResearchReport> {
  return apiFetch<StructuredResearchReport>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/reports`,
    {
      method: "POST",
      timeoutMs: 45_000,
      body: JSON.stringify({ agent_run_id: agentRunId || null }),
    }
  );
}

export function listCompanyReports(ticker: string): Promise<StructuredResearchReport[]> {
  return apiFetch<StructuredResearchReport[]>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/reports`
  );
}

export function listAllReports(ticker?: string): Promise<StructuredResearchReport[]> {
  const qs = ticker?.trim() ? `?ticker=${encodeURIComponent(ticker.trim().toUpperCase())}` : "";
  return apiFetch<StructuredResearchReport[]>(`/api/v1/reports${qs}`);
}

export function getReportPdfUrl(reportId: string): string {
  return `${getApiBaseUrl()}/api/v1/reports/${encodeURIComponent(reportId)}/pdf`;
}

export interface ReportShareDTO {
  share_id: number;
  report_id: string;
  token_hint: string;
  is_revoked: boolean;
  expires_at: string | null;
  created_at: string;
  share_token?: string | null;
  share_path?: string | null;
}

export function createReportShare(reportId: string): Promise<ReportShareDTO> {
  return apiFetch<ReportShareDTO>(`/api/v1/reports/${encodeURIComponent(reportId)}/share`, {
    method: "POST",
  });
}

export function listReportShares(reportId: string): Promise<ReportShareDTO[]> {
  return apiFetch<ReportShareDTO[]>(`/api/v1/reports/${encodeURIComponent(reportId)}/shares`);
}

export function revokeReportShare(reportId: string, shareId: number): Promise<void> {
  return fetch(
    `${getApiBaseUrl()}/api/v1/reports/${encodeURIComponent(reportId)}/shares/${shareId}`,
    {
      method: "DELETE",
      credentials: "include",
    }
  ).then((res) => {
    if (!res.ok) throw new Error("Failed to revoke share link");
  });
}

export function fetchSharedReport(token: string): Promise<StructuredResearchReport> {
  return apiFetch<StructuredResearchReport>(
    `/api/v1/reports/shared/${encodeURIComponent(token)}`
  );
}

export function getSharedReportPdfUrl(token: string): string {
  return `${getApiBaseUrl()}/api/v1/reports/shared/${encodeURIComponent(token)}/pdf`;
}

export interface AuthUser {
  id: number;
  email: string;
  role: string;
  is_active: boolean;
  is_verified?: boolean;
  oauth_provider?: string | null;
  email_alerts_enabled?: boolean;
  in_app_alerts_enabled?: boolean;
  created_at: string;
}

export interface TokenActionResponse {
  ok: boolean;
  delivery_mode: string;
  message: string;
  dev_token?: string | null;
}

export interface GoogleOAuthUrlResponse {
  configured: boolean;
  authorize_url: string | null;
  message?: string | null;
}

export interface AnalystNoteDTO {
  id: number;
  ticker: string;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export interface SavedScreenDTO {
  id: number;
  name: string;
  filters: Record<string, unknown>;
  tickers: string[];
  created_at: string;
}

export interface AuthResponse {
  user: AuthUser;
  access_token: string;
}

export interface AdminOverview {
  as_of: string;
  admin_email: string;
  counts: Record<string, number>;
}

export function loginUser(email: string, password: string): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function registerUser(email: string, password: string): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function logoutUser(): Promise<void> {
  return fetch(`${API_BASE_URL}/api/v1/auth/logout`, {
    method: "POST",
    credentials: "include",
  }).then(() => undefined);
}

export interface SessionStatusResponse {
  authenticated: boolean;
  user: AuthUser | null;
}

export function fetchSessionStatus(): Promise<SessionStatusResponse> {
  return apiFetch<SessionStatusResponse>("/api/v1/auth/session");
}

export function fetchCurrentUser(): Promise<AuthUser> {
  return apiFetch<AuthUser>("/api/v1/auth/me");
}

export function fetchAdminOverview(): Promise<AdminOverview> {
  return apiFetch<AdminOverview>("/api/v1/admin/overview");
}

export function requestEmailVerification(): Promise<TokenActionResponse> {
  return apiFetch<TokenActionResponse>("/api/v1/auth/verify-email/request", {
    method: "POST",
  });
}

export function confirmEmailVerification(token: string): Promise<AuthUser> {
  return apiFetch<AuthUser>("/api/v1/auth/verify-email/confirm", {
    method: "POST",
    body: JSON.stringify({ token }),
  });
}

export function requestPasswordReset(email: string): Promise<TokenActionResponse> {
  return apiFetch<TokenActionResponse>("/api/v1/auth/password-reset/request", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function confirmPasswordReset(
  token: string,
  newPassword: string
): Promise<TokenActionResponse> {
  return apiFetch<TokenActionResponse>("/api/v1/auth/password-reset/confirm", {
    method: "POST",
    body: JSON.stringify({ token, new_password: newPassword }),
  });
}

export function fetchGoogleOAuthUrl(): Promise<GoogleOAuthUrlResponse> {
  return apiFetch<GoogleOAuthUrlResponse>("/api/v1/auth/oauth/google/url");
}

export function fetchAnalystNotes(ticker?: string): Promise<AnalystNoteDTO[]> {
  const qs = ticker ? `?ticker=${encodeURIComponent(ticker)}` : "";
  return apiFetch<AnalystNoteDTO[]>(`/api/v1/account/notes${qs}`);
}

export function createAnalystNote(payload: {
  ticker: string;
  title: string;
  content: string;
}): Promise<AnalystNoteDTO> {
  return apiFetch<AnalystNoteDTO>("/api/v1/account/notes", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteAnalystNote(noteId: number): Promise<void> {
  return fetch(`${getApiBaseUrl()}/api/v1/account/notes/${noteId}`, {
    method: "DELETE",
    credentials: "include",
  }).then((res) => {
    if (!res.ok) throw new Error(`Failed to delete note ${noteId}`);
  });
}

export function fetchSavedScreens(): Promise<SavedScreenDTO[]> {
  return apiFetch<SavedScreenDTO[]>("/api/v1/account/screens");
}

export function createSavedScreen(payload: {
  name: string;
  filters: Record<string, unknown>;
  tickers: string[];
}): Promise<SavedScreenDTO> {
  return apiFetch<SavedScreenDTO>("/api/v1/account/screens", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteSavedScreen(screenId: number): Promise<void> {
  return fetch(`${getApiBaseUrl()}/api/v1/account/screens/${screenId}`, {
    method: "DELETE",
    credentials: "include",
  }).then((res) => {
    if (!res.ok) throw new Error(`Failed to delete screen ${screenId}`);
  });
}

export type AlertType = "price_above" | "price_below" | "new_filing" | "upcoming_earnings";

export interface AlertRuleDTO {
  id: number;
  ticker: string;
  alert_type: AlertType;
  threshold_value: number | null;
  channel_in_app: boolean;
  channel_email: boolean;
  is_active: boolean;
  last_evaluated_at: string | null;
  last_triggered_at: string | null;
  created_at: string;
}

export interface NotificationDTO {
  id: number;
  alert_rule_id: number | null;
  ticker: string;
  title: string;
  message: string;
  source: string;
  email_status: string;
  is_read: boolean;
  created_at: string;
}

export interface NotificationsListResponse {
  unread_count: number;
  items: NotificationDTO[];
}

export interface AlertEvaluateResponse {
  triggered: boolean;
  detail: string;
  notification: NotificationDTO | null;
}

export function listAlertRules(): Promise<AlertRuleDTO[]> {
  return apiFetch<AlertRuleDTO[]>("/api/v1/alerts");
}

export function createAlertRule(payload: {
  ticker: string;
  alert_type: AlertType;
  threshold_value?: number | null;
  channel_in_app?: boolean;
  channel_email?: boolean;
}): Promise<AlertRuleDTO> {
  return apiFetch<AlertRuleDTO>("/api/v1/alerts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateAlertRule(
  ruleId: number,
  payload: {
    is_active?: boolean;
    threshold_value?: number | null;
    channel_in_app?: boolean;
    channel_email?: boolean;
  }
): Promise<AlertRuleDTO> {
  return apiFetch<AlertRuleDTO>(`/api/v1/alerts/${ruleId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteAlertRule(ruleId: number): Promise<void> {
  return fetch(`${getApiBaseUrl()}/api/v1/alerts/${ruleId}`, {
    method: "DELETE",
    credentials: "include",
  }).then((res) => {
    if (!res.ok) throw new Error(`Failed to delete alert rule ${ruleId}`);
  });
}

export function evaluateAlertRule(ruleId: number): Promise<AlertEvaluateResponse> {
  return apiFetch<AlertEvaluateResponse>(`/api/v1/alerts/${ruleId}/evaluate`, {
    method: "POST",
  });
}

export function listNotifications(): Promise<NotificationsListResponse> {
  return apiFetch<NotificationsListResponse>("/api/v1/notifications");
}

export function markNotificationRead(notificationId: number): Promise<NotificationDTO> {
  return apiFetch<NotificationDTO>(`/api/v1/notifications/${notificationId}/read`, {
    method: "POST",
  });
}

export function markAllNotificationsRead(): Promise<void> {
  return fetch(`${getApiBaseUrl()}/api/v1/notifications/read-all`, {
    method: "POST",
    credentials: "include",
  }).then((res) => {
    if (!res.ok) throw new Error("Failed to mark all notifications read");
  });
}

export function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  return apiFetch<void>("/api/v1/auth/password-change", {
    method: "POST",
    body: JSON.stringify({
      current_password: currentPassword,
      new_password: newPassword,
    }),
  });
}

export function updateAccountPreferences(payload: {
  email_alerts_enabled?: boolean;
  in_app_alerts_enabled?: boolean;
}): Promise<AuthUser> {
  return apiFetch<AuthUser>("/api/v1/account/preferences", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export interface RateLimitBucketEntry {
  key: string;
  bucket_type: string;
  count: number;
  limit: number;
  ttl_seconds: number | null;
}

export interface BackgroundJobStatus {
  name: string;
  running: boolean;
  interval_seconds: number;
  tracked_count: number;
  last_run_at: string | null;
  detail: string;
}

export interface AgentQueueSummary {
  running: number;
  paused_for_review: number;
  completed: number;
  failed: number;
}

export interface AdminTelemetryResponse {
  as_of: string;
  redis_connected: boolean;
  api_rate_limit_per_min: number;
  llm_rate_limit_per_min: number;
  active_rate_limit_buckets: RateLimitBucketEntry[];
  jobs: BackgroundJobStatus[];
  agent_queue: AgentQueueSummary;
}

export function fetchAdminTelemetry(): Promise<AdminTelemetryResponse> {
  return apiFetch<AdminTelemetryResponse>("/api/v1/admin/telemetry");
}

export function fetchAdminUsers(): Promise<AuthUser[]> {
  return apiFetch<AuthUser[]>("/api/v1/admin/users");
}

export function updateAdminUser(
  userId: number,
  payload: { role?: "analyst" | "admin"; is_active?: boolean }
): Promise<AuthUser> {
  return apiFetch<AuthUser>(`/api/v1/admin/users/${userId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}
