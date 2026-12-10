export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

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
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`API ${response.status}: ${body || response.statusText}`);
  }
  return (await response.json()) as T;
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
  added_at: string;
  quote: NormalizedQuote | null;
  quote_notice: ProviderNotice | null;
}

export interface WatchlistListResponse {
  as_of: string;
  items: WatchlistEntry[];
}

export function fetchMarketStatus(): Promise<MarketStatusResponse> {
  return apiFetch<MarketStatusResponse>("/api/v1/market/status");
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

export function fetchWatchlist(): Promise<WatchlistListResponse> {
  return apiFetch<WatchlistListResponse>("/api/v1/watchlist");
}

export function addWatchlistItem(ticker: string): Promise<WatchlistEntry> {
  return apiFetch<WatchlistEntry>("/api/v1/watchlist", {
    method: "POST",
    body: JSON.stringify({ ticker }),
  });
}

export function removeWatchlistItem(ticker: string): Promise<void> {
  return fetch(`${API_BASE_URL}/api/v1/watchlist/${encodeURIComponent(ticker)}`, {
    method: "DELETE",
  }).then((res) => {
    if (!res.ok) throw new Error(`Failed to remove ${ticker}`);
  });
}

export function getQuoteStreamUrl(tickers: string[]): string {
  const param = encodeURIComponent(tickers.join(","));
  return `${API_BASE_URL}/api/v1/stream/quotes?tickers=${param}&interval_seconds=15`;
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
    { method: "POST" }
  );
}

export function askCompanyRag(
  ticker: string,
  question: string,
  filingType?: string
): Promise<AskResponse> {
  return apiFetch<AskResponse>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/rag/ask`,
    {
      method: "POST",
      body: JSON.stringify({
        question,
        filing_type: filingType || null,
      }),
    }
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
  return `${API_BASE_URL}/api/v1/agents/runs/${encodeURIComponent(runId)}/stream`;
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
      body: JSON.stringify({ agent_run_id: agentRunId || null }),
    }
  );
}

export function listCompanyReports(ticker: string): Promise<StructuredResearchReport[]> {
  return apiFetch<StructuredResearchReport[]>(
    `/api/v1/companies/${encodeURIComponent(ticker)}/reports`
  );
}

export function getReportPdfUrl(reportId: string): string {
  return `${API_BASE_URL}/api/v1/reports/${encodeURIComponent(reportId)}/pdf`;
}

export interface AuthUser {
  id: number;
  email: string;
  role: string;
  is_active: boolean;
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

export function fetchCurrentUser(): Promise<AuthUser> {
  return apiFetch<AuthUser>("/api/v1/auth/me");
}

export function fetchAdminOverview(): Promise<AdminOverview> {
  return apiFetch<AdminOverview>("/api/v1/admin/overview");
}
