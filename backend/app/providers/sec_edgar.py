import asyncio
import contextlib
import html
import re
from datetime import UTC, date, datetime
from typing import Any

import httpx
from lxml import etree
from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache_utils import (
    TTL_FILINGS_SECONDS,
    TTL_TICKERS_INDEX_SECONDS,
    single_flight,
)
from app.core.circuit_breaker import ProviderCircuitBreaker
from app.core.config import Settings, get_settings
from app.core.rate_limiter import AsyncTokenBucketRateLimiter
from app.db.models import CompanyTicker
from app.providers.base import (
    MarketDataProvider,
    ProviderRateLimitError,
    ProviderUnavailableError,
    TickerNotFoundError,
)
from app.providers.schemas import (
    CompanyProfile,
    DataProvenance,
    EndpointCapability,
    FilingMetadata,
    FinancialStatement,
    InsiderTransaction,
    InstitutionalHolderRecord,
    StatementLineItem,
    TranscriptDocument,
)

SAFE_XML_PARSER = etree.XMLParser(resolve_entities=False, no_network=True, recover=True)

FORM4_CODE_LABELS: dict[str, str] = {
    "P": "Open-Market Purchase",
    "S": "Sale",
    "A": "Grant / Award",
    "M": "Option Exercise",
    "F": "Tax Withholding",
    "G": "Gift",
    "C": "Conversion",
    "D": "Disposition to Issuer",
}

BENCHMARK_13F_MANAGERS: list[tuple[str, str]] = [
    ("0001067983", "Berkshire Hathaway Inc."),
    ("0000102909", "Vanguard Group Inc."),
    ("0001364742", "BlackRock Inc."),
    ("0000093751", "State Street Corp"),
]

INCOME_TAG_MAP: list[tuple[str, str, list[str]]] = [
    (
        "revenue",
        "Revenue",
        [
            "RevenueFromContractWithCustomerExcludingAssessedTax",
            "Revenues",
            "SalesRevenueNet",
            "RevenueFromContractWithCustomerIncludingAssessedTax",
            "SalesRevenueGoodsNet",
            "SalesRevenueServicesNet",
        ],
    ),
    (
        "cost_of_revenue",
        "Cost of Revenue",
        [
            "CostOfGoodsAndServicesSold",
            "CostOfRevenue",
            "CostOfGoodsSold",
            "CostOfServices",
        ],
    ),
    ("gross_profit", "Gross Profit", ["GrossProfit"]),
    (
        "research_and_development",
        "Research & Development",
        ["ResearchAndDevelopmentExpense"],
    ),
    (
        "sga_expense",
        "Selling, General & Administrative",
        [
            "SellingGeneralAndAdministrativeExpense",
            "GeneralAndAdministrativeExpense",
        ],
    ),
    ("operating_income", "Operating Income", ["OperatingIncomeLoss"]),
    (
        "interest_expense",
        "Interest Expense",
        ["InterestExpense", "InterestExpenseDebt", "InterestAndDebtExpense"],
    ),
    (
        "pretax_income",
        "Income Before Taxes",
        [
            "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
            "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
        ],
    ),
    ("income_tax_expense", "Income Tax Expense", ["IncomeTaxExpenseBenefit"]),
    (
        "net_income",
        "Net Income",
        ["NetIncomeLoss", "ProfitLoss"],
    ),
    ("eps_basic", "Basic EPS", ["EarningsPerShareBasic"]),
    ("eps_diluted", "Diluted EPS", ["EarningsPerShareDiluted"]),
    (
        "diluted_shares",
        "Diluted Shares",
        ["WeightedAverageNumberOfDilutedSharesOutstanding"],
    ),
    (
        "basic_shares",
        "Basic Shares",
        ["WeightedAverageNumberOfSharesOutstandingBasic"],
    ),
    (
        "depreciation_amortization",
        "Depreciation & Amortization",
        ["DepreciationDepletionAndAmortization", "DepreciationAndAmortization"],
    ),
]

BALANCE_TAG_MAP: list[tuple[str, str, list[str]]] = [
    (
        "cash_and_equivalents",
        "Cash & Cash Equivalents",
        [
            "CashAndCashEquivalentsAtCarryingValue",
            "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
        ],
    ),
    (
        "short_term_investments",
        "Short-Term Investments",
        [
            "MarketableSecuritiesCurrent",
            "ShortTermInvestments",
            "AvailableForSaleSecuritiesDebtSecuritiesCurrent",
        ],
    ),
    ("accounts_receivable", "Accounts Receivable", ["AccountsReceivableNetCurrent"]),
    ("inventory", "Inventory", ["InventoryNet"]),
    ("current_assets", "Total Current Assets", ["AssetsCurrent"]),
    (
        "property_plant_equipment",
        "Property, Plant & Equipment (Net)",
        ["PropertyPlantAndEquipmentNet"],
    ),
    ("goodwill", "Goodwill", ["Goodwill"]),
    ("total_assets", "Total Assets", ["Assets"]),
    ("accounts_payable", "Accounts Payable", ["AccountsPayableCurrent"]),
    (
        "short_term_debt",
        "Short-Term Debt",
        ["ShortTermBorrowings", "DebtCurrent", "LongTermDebtCurrent"],
    ),
    ("current_liabilities", "Total Current Liabilities", ["LiabilitiesCurrent"]),
    (
        "long_term_debt",
        "Long-Term Debt",
        [
            "LongTermDebtNoncurrent",
            "LongTermDebtAndCapitalLeaseObligations",
            "LongTermDebt",
        ],
    ),
    ("total_liabilities", "Total Liabilities", ["Liabilities"]),
    (
        "stockholders_equity",
        "Total Stockholders' Equity",
        [
            "StockholdersEquity",
            "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
        ],
    ),
    ("retained_earnings", "Retained Earnings", ["RetainedEarningsAccumulatedDeficit"]),
    (
        "shares_outstanding",
        "Common Shares Outstanding",
        ["CommonStockSharesOutstanding", "EntityCommonStockSharesOutstanding"],
    ),
]

CASHFLOW_TAG_MAP: list[tuple[str, str, list[str]]] = [
    (
        "operating_cash_flow",
        "Operating Cash Flow",
        ["NetCashProvidedByUsedInOperatingActivities"],
    ),
    (
        "capital_expenditures",
        "Capital Expenditures",
        [
            "PaymentsToAcquirePropertyPlantAndEquipment",
            "PaymentsToAcquireProductiveAssets",
        ],
    ),
    (
        "depreciation_amortization",
        "Depreciation & Amortization",
        ["DepreciationDepletionAndAmortization", "DepreciationAndAmortization"],
    ),
    (
        "investing_cash_flow",
        "Investing Cash Flow",
        ["NetCashProvidedByUsedInInvestingActivities"],
    ),
    (
        "financing_cash_flow",
        "Financing Cash Flow",
        ["NetCashProvidedByUsedInFinancingActivities"],
    ),
    (
        "dividends_paid",
        "Dividends Paid",
        ["PaymentsOfDividendsCommonStock", "PaymentsOfDividends"],
    ),
    (
        "share_repurchases",
        "Share Repurchases",
        ["PaymentsForRepurchaseOfCommonStock"],
    ),
]

VALID_SEC_FORMS = {"10-K", "10-K/A", "10-Q", "10-Q/A"}


def _parse_date(val: str | None) -> date | None:
    if not val:
        return None
    try:
        return date.fromisoformat(val[:10])
    except ValueError:
        return None


def _strip_html(raw_html: str) -> str:
    text = re.sub(r"(?is)<(script|style).*?>.*?</\1>", " ", raw_html)
    text = re.sub(r"(?i)<br\s*/?>", "\n", text)
    text = re.sub(r"(?i)</(p|div|tr|li|h[1-6])>", "\n", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    lines = [re.sub(r"\s+", " ", line).strip() for line in text.splitlines()]
    return "\n".join(line for line in lines if line)


class SecEdgarProvider(MarketDataProvider):
    provider_id = "sec_edgar"
    display_name = "SEC EDGAR"

    def __init__(
        self,
        settings: Settings | None = None,
        limiter: AsyncTokenBucketRateLimiter | None = None,
        breaker: ProviderCircuitBreaker | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.limiter = limiter or AsyncTokenBucketRateLimiter(
            rate_per_second=self.settings.sec_edgar_rate_limit_rps,
            capacity=self.settings.sec_edgar_rate_limit_rps,
        )
        self.breaker = breaker or ProviderCircuitBreaker(
            "sec_edgar", failure_threshold=3, recovery_timeout_seconds=60.0
        )
        self._ticker_sync_lock = asyncio.Lock()

    @property
    def _headers(self) -> dict[str, str]:
        return {
            "User-Agent": self.settings.sec_edgar_user_agent,
            "Accept-Encoding": "gzip, deflate",
        }

    async def _get_json(self, url: str) -> Any:
        if not self.breaker.allow_request():
            raise ProviderUnavailableError(
                self.provider_id,
                f"Circuit breaker open: {self.breaker.last_error or 'recent failures'}",
            )

        last_exc: Exception | None = None
        for attempt in range(3):
            await self.limiter.acquire()
            try:
                async with httpx.AsyncClient(
                    timeout=20.0, headers=self._headers, follow_redirects=True
                ) as client:
                    resp = await client.get(url)

                if resp.status_code == 200:
                    self.breaker.record_success()
                    return resp.json()
                if resp.status_code == 404:
                    raise TickerNotFoundError(self.provider_id, f"SEC resource not found: {url}", 404)
                if resp.status_code == 429:
                    self.breaker.record_failure("SEC EDGAR HTTP 429 rate limited")
                    if attempt < 2:
                        await asyncio.sleep(1.0 * (2**attempt))
                        continue
                    raise ProviderRateLimitError(
                        self.provider_id, "SEC EDGAR rate limit reached (HTTP 429)", 429
                    )
                if resp.status_code >= 500:
                    self.breaker.record_failure(f"SEC EDGAR HTTP {resp.status_code}")
                    if attempt < 2:
                        await asyncio.sleep(0.6 * (2**attempt))
                        continue
                    raise ProviderUnavailableError(
                        self.provider_id,
                        f"SEC EDGAR upstream error HTTP {resp.status_code}",
                        resp.status_code,
                    )
                raise ProviderUnavailableError(
                    self.provider_id,
                    f"SEC EDGAR returned HTTP {resp.status_code}",
                    resp.status_code,
                )
            except (TickerNotFoundError, ProviderRateLimitError, ProviderUnavailableError):
                raise
            except httpx.RequestError as exc:
                last_exc = exc
                self.breaker.record_failure(str(exc))
                if attempt < 2:
                    await asyncio.sleep(0.5 * (2**attempt))
                    continue

        raise ProviderUnavailableError(
            self.provider_id, f"Failed reaching SEC EDGAR: {last_exc}"
        )

    async def _get_text(self, url: str) -> str:
        if not self.breaker.allow_request():
            raise ProviderUnavailableError(
                self.provider_id,
                f"Circuit breaker open: {self.breaker.last_error or 'recent failures'}",
            )
        await self.limiter.acquire()
        async with httpx.AsyncClient(
            timeout=25.0, headers=self._headers, follow_redirects=True
        ) as client:
            resp = await client.get(url)
        if resp.status_code == 200:
            self.breaker.record_success()
            return resp.text
        if resp.status_code == 429:
            self.breaker.record_failure("SEC EDGAR HTTP 429")
            raise ProviderRateLimitError(self.provider_id, "SEC EDGAR rate limited (429)", 429)
        raise ProviderUnavailableError(
            self.provider_id, f"SEC EDGAR returned HTTP {resp.status_code} for {url}", resp.status_code
        )

    async def probe_capabilities(self) -> list[EndpointCapability]:
        from app.providers.registry import provider_registry

        status = await provider_registry.probe_sec_edgar()
        return status.capabilities

    async def fetch_company_tickers_map(self) -> dict[str, dict[str, str]]:
        async def _fetch() -> dict[str, dict[str, str]]:
            raw = await self._get_json("https://www.sec.gov/files/company_tickers.json")
            mapping: dict[str, dict[str, str]] = {}
            for entry in raw.values():
                t = str(entry.get("ticker", "")).upper().strip()
                if not t:
                    continue
                cik_str = str(entry.get("cik_str", "")).strip()
                if not cik_str.isdigit():
                    continue
                mapping[t] = {
                    "ticker": t,
                    "cik": cik_str.zfill(10),
                    "name": str(entry.get("title", "")).strip(),
                }
            return mapping

        return await single_flight.get_or_fetch(
            "sec:company_tickers:v1",
            TTL_TICKERS_INDEX_SECONDS,
            _fetch,
        )

    async def ensure_tickers_synced(self, db: AsyncSession) -> None:
        existing = await db.execute(select(CompanyTicker.ticker).limit(1))
        if existing.scalar_one_or_none() is not None:
            return
        async with self._ticker_sync_lock:
            existing_again = await db.execute(select(CompanyTicker.ticker).limit(1))
            if existing_again.scalar_one_or_none() is not None:
                return
            mapping = await self.fetch_company_tickers_map()
            rows = list(mapping.values())
            chunk_size = 1000
            for i in range(0, len(rows), chunk_size):
                batch = rows[i : i + chunk_size]
                stmt = pg_insert(CompanyTicker).values(batch)
                stmt = stmt.on_conflict_do_update(
                    index_elements=["ticker"],
                    set_={
                        "cik": stmt.excluded.cik,
                        "name": stmt.excluded.name,
                    },
                )
                await db.execute(stmt)
            await db.commit()

    async def search_tickers(
        self, query: str, db: AsyncSession, limit: int = 12
    ) -> list[dict[str, str]]:
        q = query.strip().upper()
        if not q:
            return []
        await self.ensure_tickers_synced(db)

        stmt = (
            select(CompanyTicker)
            .where(
                or_(
                    CompanyTicker.ticker.ilike(f"{q}%"),
                    CompanyTicker.name.ilike(f"%{q}%"),
                )
            )
            .limit(100)
        )
        rows = (await db.execute(stmt)).scalars().all()

        def _rank(row: CompanyTicker) -> tuple[int, int, str]:
            t = row.ticker.upper()
            if t == q:
                return (0, len(t), t)
            if t.startswith(q):
                return (1, len(t), t)
            return (2, len(row.name), t)

        sorted_rows = sorted(rows, key=_rank)[:limit]
        return [
            {
                "ticker": r.ticker,
                "cik": r.cik,
                "name": r.name,
                "exchange": r.exchange or "",
                "source": "sec_edgar",
            }
            for r in sorted_rows
        ]

    async def resolve_cik(self, ticker: str, db: AsyncSession | None = None) -> tuple[str, str, str]:
        normalized = ticker.upper().strip()
        alt = normalized.replace(".", "-")

        if db is not None:
            await self.ensure_tickers_synced(db)
            row = (
                await db.execute(
                    select(CompanyTicker).where(CompanyTicker.ticker.in_([normalized, alt]))
                )
            ).scalar_one_or_none()
            if row:
                return row.ticker, row.cik, row.name

        mapping = await self.fetch_company_tickers_map()
        item = mapping.get(normalized) or mapping.get(alt)
        if not item:
            raise TickerNotFoundError(
                self.provider_id,
                f"Ticker '{normalized}' was not found in SEC EDGAR US company_tickers.json. "
                "FinSight AI supports US SEC-registered equities only.",
                404,
            )
        return item["ticker"], item["cik"], item["name"]

    async def get_submissions_raw(self, cik10: str) -> dict[str, Any]:
        return await single_flight.get_or_fetch(
            f"sec:submissions:{cik10}:v1",
            TTL_FILINGS_SECONDS,
            lambda: self._get_json(f"https://data.sec.gov/submissions/CIK{cik10}.json"),
        )

    async def get_company_facts_raw(self, cik10: str) -> dict[str, Any]:
        return await single_flight.get_or_fetch(
            f"sec:companyfacts:{cik10}:v1",
            TTL_FILINGS_SECONDS,
            lambda: self._get_json(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik10}.json"),
        )

    async def get_company_profile(
        self, ticker: str, db: AsyncSession | None = None
    ) -> CompanyProfile:
        resolved_ticker, cik10, fallback_name = await self.resolve_cik(ticker, db)
        subs = await self.get_submissions_raw(cik10)

        exchanges = subs.get("exchanges") or []
        exchange = exchanges[0] if exchanges else None
        fy_end = subs.get("fiscalYearEnd")
        sic = str(subs.get("sic")) if subs.get("sic") else None
        sic_desc = subs.get("sicDescription")
        name = str(subs.get("name") or fallback_name)

        if db is not None:
            row = (
                await db.execute(select(CompanyTicker).where(CompanyTicker.ticker == resolved_ticker))
            ).scalar_one_or_none()
            if row is not None:
                row.exchange = exchange
                row.sic = sic
                row.sic_description = sic_desc
                await db.commit()

        return CompanyProfile(
            ticker=resolved_ticker,
            name=name,
            cik=cik10,
            exchange=exchange,
            sector=None,
            industry=sic_desc,
            sic=sic,
            sic_description=sic_desc,
            website=subs.get("website") or None,
            description=None,
            fiscal_year_end=fy_end,
            currency="USD",
            provenance=DataProvenance(
                source="sec_edgar_submissions",
                as_of=datetime.now(UTC),
                is_delayed=False,
                feed_type="filing",
                currency="USD",
            ),
        )

    async def get_filings(
        self,
        ticker: str,
        forms: set[str] | None = None,
        limit: int = 40,
        db: AsyncSession | None = None,
    ) -> list[FilingMetadata]:
        resolved_ticker, cik10, _ = await self.resolve_cik(ticker, db)
        subs = await self.get_submissions_raw(cik10)
        recent = subs.get("filings", {}).get("recent", {})
        if not recent:
            return []

        target_forms = forms or {"10-K", "10-K/A", "10-Q", "10-Q/A", "8-K", "8-K/A"}
        cik_int = str(int(cik10))
        acc_list = recent.get("accessionNumber", [])
        form_list = recent.get("form", [])
        filing_date_list = recent.get("filingDate", [])
        report_date_list = recent.get("reportDate", [])
        primary_doc_list = recent.get("primaryDocument", [])

        results: list[FilingMetadata] = []
        now = datetime.now(UTC)
        for idx, form in enumerate(form_list):
            if form not in target_forms:
                continue
            acc = acc_list[idx]
            acc_nodash = acc.replace("-", "")
            primary_doc = primary_doc_list[idx] if idx < len(primary_doc_list) else ""
            sec_url = f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{acc_nodash}/{primary_doc}"
            results.append(
                FilingMetadata(
                    ticker=resolved_ticker,
                    cik=cik10,
                    accession_number=acc,
                    form=form,
                    filing_date=filing_date_list[idx],
                    report_date=report_date_list[idx] if idx < len(report_date_list) else None,
                    primary_document=primary_doc or None,
                    sec_url=sec_url,
                    is_amended=form.endswith("/A"),
                    provenance=DataProvenance(
                        source="sec_edgar_submissions",
                        as_of=now,
                        is_delayed=False,
                        feed_type="filing",
                    ),
                )
            )
            if len(results) >= limit:
                break
        return results

    async def get_financial_statements(
        self,
        ticker: str,
        statement_type: str,
        period_type: str = "annual",
        db: AsyncSession | None = None,
    ) -> list[FinancialStatement]:
        resolved_ticker, cik10, _ = await self.resolve_cik(ticker, db)
        facts_raw = await self.get_company_facts_raw(cik10)
        return self.normalize_company_facts(
            ticker=resolved_ticker,
            facts_raw=facts_raw,
            statement_type=statement_type,
            period_type=period_type,
        )

    @staticmethod
    def normalize_company_facts(
        ticker: str,
        facts_raw: dict[str, Any],
        statement_type: str,
        period_type: str = "annual",
        limit: int = 8,
    ) -> list[FinancialStatement]:
        """Deterministically normalize SEC XBRL companyfacts into FinancialStatement objects.

        Handles amended filings (10-K/A, 10-Q/A), restatements (latest filed value per period),
        YTD-to-standalone quarterly derivation, mixed currencies, and missing fields (kept as None).
        """
        tag_map_lookup = {
            "income_statement": INCOME_TAG_MAP,
            "balance_sheet": BALANCE_TAG_MAP,
            "cash_flow": CASHFLOW_TAG_MAP,
        }
        if statement_type not in tag_map_lookup:
            raise ValueError(f"Unsupported statement_type: {statement_type}")

        tag_map = tag_map_lookup[statement_type]
        us_gaap = facts_raw.get("facts", {}).get("us-gaap", {})
        is_instant = statement_type == "balance_sheet"
        now = datetime.now(UTC)

        # Store best fact per (period_end, item_key) and YTD/FY helpers keyed by (start_date, end_date)
        period_meta: dict[str, dict[str, Any]] = {}
        period_items: dict[str, dict[str, dict[str, Any]]] = {}
        ytd_6m_list: dict[str, list[dict[str, Any]]] = {}
        ytd_9m_list: dict[str, list[dict[str, Any]]] = {}
        fy_list: dict[str, list[dict[str, Any]]] = {}
        q1_list: dict[str, list[dict[str, Any]]] = {}

        def _is_better_fact(candidate: dict[str, Any], current: dict[str, Any] | None) -> bool:
            if current is None:
                return True
            if candidate["tag_priority"] != current["tag_priority"]:
                return candidate["tag_priority"] < current["tag_priority"]
            cand_key = (
                1 if str(candidate.get("form", "")).endswith("/A") else 0,
                str(candidate.get("filed", "")),
                str(candidate.get("accn", "")),
            )
            curr_key = (
                1 if str(current.get("form", "")).endswith("/A") else 0,
                str(current.get("filed", "")),
                str(current.get("accn", "")),
            )
            return cand_key > curr_key

        def _upsert_period_fact(
            store: dict[str, list[dict[str, Any]]], item_key: str, rec: dict[str, Any]
        ) -> None:
            bucket_list = store.setdefault(item_key, [])
            for idx, existing in enumerate(bucket_list):
                if existing["end"] == rec["end"] and existing.get("start") == rec.get("start"):
                    if _is_better_fact(rec, existing):
                        bucket_list[idx] = rec
                    return
            bucket_list.append(rec)

        for item_key, label, candidate_tags in tag_map:
            for priority, concept in enumerate(candidate_tags):
                concept_data = us_gaap.get(concept)
                if not concept_data:
                    continue
                units_dict = concept_data.get("units", {})
                for unit_name, entries in units_dict.items():
                    if not entries:
                        continue
                    currency = (
                        unit_name.split("/")[0]
                        if "/" in unit_name
                        else ("USD" if unit_name == "USD" else unit_name)
                    )
                    for entry in entries:
                        form = str(entry.get("form", ""))
                        if form not in VALID_SEC_FORMS:
                            continue
                        end_str = entry.get("end")
                        end_dt = _parse_date(end_str)
                        if not end_dt or entry.get("val") is None:
                            continue

                        fy = entry.get("fy")
                        fp = str(entry.get("fp") or "")
                        filed = str(entry.get("filed") or "")
                        accn = str(entry.get("accn") or "")
                        start_str = entry.get("start")

                        if is_instant:
                            if period_type == "annual" and fp != "FY" and form not in ("10-K", "10-K/A"):
                                continue
                            if period_type == "annual" and form not in ("10-K", "10-K/A"):
                                continue
                            bucket = "instant"
                        else:
                            start_dt = _parse_date(start_str)
                            if not start_dt:
                                continue
                            days = (end_dt - start_dt).days
                            if 330 <= days <= 400:
                                bucket = "annual"
                            elif 70 <= days <= 115:
                                bucket = "quarter"
                            elif 150 <= days <= 215:
                                bucket = "ytd_6m"
                            elif 240 <= days <= 305:
                                bucket = "ytd_9m"
                            else:
                                continue

                            if period_type == "annual" and bucket != "annual":
                                continue

                        # Use filing's fy ONLY when filing date is within ~6 months of period end;
                        # comparative prior-year facts carry the newer filing's fy stamp.
                        filed_dt = _parse_date(filed)
                        is_comparative = bool(filed_dt and (filed_dt - end_dt).days > 180)
                        true_fy = (
                            int(fy)
                            if (fy and not is_comparative)
                            else (end_dt.year if end_dt.month > 2 else end_dt.year - 1)
                        )

                        val = float(entry["val"])
                        fact_record = {
                            "key": item_key,
                            "label": label,
                            "value": val,
                            "currency": currency if currency != "shares" else "USD",
                            "unit": unit_name,
                            "concept": concept,
                            "filed_date": filed,
                            "accession_number": accn,
                            "form": form,
                            "is_amended": form.endswith("/A"),
                            "fy": true_fy,
                            "fp": fp or ("FY" if bucket == "annual" else "Q"),
                            "start": start_str,
                            "end": end_str,
                            "tag_priority": priority,
                        }

                        if bucket in ("ytd_6m", "ytd_9m") and period_type == "quarterly":
                            fp_norm = "Q2" if bucket == "ytd_6m" else "Q3"
                            target_store = ytd_6m_list if bucket == "ytd_6m" else ytd_9m_list
                            _upsert_period_fact(target_store, item_key, fact_record)
                            existing_meta = period_meta.get(end_str)
                            if existing_meta is None or (
                                not is_comparative and filed > existing_meta.get("filed_date", "")
                            ):
                                period_meta[end_str] = {
                                    "fiscal_year": true_fy,
                                    "fiscal_period": fp_norm,
                                    "period_end": end_str,
                                    "filed_date": filed,
                                    "accession_number": accn,
                                    "is_amended": fact_record["is_amended"],
                                    "currency": fact_record["currency"],
                                }
                            continue

                        if bucket == "annual" and period_type == "quarterly":
                            _upsert_period_fact(fy_list, item_key, fact_record)
                            existing_meta = period_meta.get(end_str)
                            if existing_meta is None or (
                                not is_comparative and filed > existing_meta.get("filed_date", "")
                            ):
                                period_meta[end_str] = {
                                    "fiscal_year": true_fy,
                                    "fiscal_period": "Q4",
                                    "period_end": end_str,
                                    "filed_date": filed,
                                    "accession_number": accn,
                                    "is_amended": fact_record["is_amended"],
                                    "currency": fact_record["currency"],
                                }
                            continue

                        if bucket == "quarter" and period_type == "quarterly":
                            _upsert_period_fact(q1_list, item_key, fact_record)

                        existing_meta = period_meta.get(end_str)
                        inferred_fp = (
                            "FY"
                            if period_type == "annual"
                            else (fp if fp in {"Q1", "Q2", "Q3", "Q4"} else "Q")
                        )
                        if existing_meta is None:
                            period_meta[end_str] = {
                                "fiscal_year": true_fy,
                                "fiscal_period": inferred_fp,
                                "period_end": end_str,
                                "filed_date": filed,
                                "accession_number": accn,
                                "is_amended": fact_record["is_amended"],
                                "currency": fact_record["currency"],
                            }
                        elif not is_comparative and filed >= existing_meta.get("filed_date", ""):
                            period_meta[end_str] = {
                                "fiscal_year": true_fy,
                                "fiscal_period": inferred_fp,
                                "period_end": end_str,
                                "filed_date": filed,
                                "accession_number": accn,
                                "is_amended": existing_meta["is_amended"] or fact_record["is_amended"],
                                "currency": fact_record["currency"],
                            }

                        p_dict = period_items.setdefault(end_str, {})
                        if _is_better_fact(fact_record, p_dict.get(item_key)):
                            p_dict[item_key] = fact_record

        # Derive standalone quarterly flows matching exact fiscal-year start dates
        if not is_instant and period_type == "quarterly":

            def _find_matching_prior(
                candidates: list[dict[str, Any]], target_start: str | None, target_end: str
            ) -> dict[str, Any] | None:
                t_start_dt = _parse_date(target_start)
                t_end_dt = _parse_date(target_end)
                if not t_start_dt or not t_end_dt:
                    return None
                for c in candidates:
                    c_start_dt = _parse_date(c.get("start"))
                    c_end_dt = _parse_date(c.get("end"))
                    if not c_start_dt or not c_end_dt:
                        continue
                    if (
                        abs((t_start_dt - c_start_dt).days) <= 5
                        and 70 <= (t_end_dt - c_end_dt).days <= 115
                    ):
                        return c
                return None

            for p_end, meta in list(period_meta.items()):
                p_fp = meta["fiscal_period"]
                p_dict = period_items.setdefault(p_end, {})

                for item_key, _label, _ in tag_map:
                    if item_key in p_dict:
                        continue
                    if item_key in {"eps_basic", "eps_diluted", "diluted_shares", "basic_shares"}:
                        continue
                    if p_fp == "Q2":
                        ytd2 = next(
                            (c for c in ytd_6m_list.get(item_key, []) if c["end"] == p_end), None
                        )
                        q1 = (
                            _find_matching_prior(
                                q1_list.get(item_key, []), ytd2.get("start"), p_end
                            )
                            if ytd2
                            else None
                        )
                        if ytd2 and q1 and ytd2["unit"] == q1["unit"]:
                            p_dict[item_key] = {
                                **ytd2,
                                "value": round(ytd2["value"] - q1["value"], 4),
                                "concept": f"{ytd2['concept']} (6M YTD - Q1)",
                            }
                    elif p_fp == "Q3":
                        ytd3 = next(
                            (c for c in ytd_9m_list.get(item_key, []) if c["end"] == p_end), None
                        )
                        ytd2 = (
                            _find_matching_prior(
                                ytd_6m_list.get(item_key, []), ytd3.get("start"), p_end
                            )
                            if ytd3
                            else None
                        )
                        if ytd3 and ytd2 and ytd3["unit"] == ytd2["unit"]:
                            p_dict[item_key] = {
                                **ytd3,
                                "value": round(ytd3["value"] - ytd2["value"], 4),
                                "concept": f"{ytd3['concept']} (9M YTD - 6M YTD)",
                            }
                    elif p_fp == "Q4":
                        fy_fact = next(
                            (c for c in fy_list.get(item_key, []) if c["end"] == p_end), None
                        )
                        ytd3 = (
                            _find_matching_prior(
                                ytd_9m_list.get(item_key, []), fy_fact.get("start"), p_end
                            )
                            if fy_fact
                            else None
                        )
                        if fy_fact and ytd3 and fy_fact["unit"] == ytd3["unit"]:
                            p_dict[item_key] = {
                                **fy_fact,
                                "value": round(fy_fact["value"] - ytd3["value"], 4),
                                "concept": f"{fy_fact['concept']} (FY - 9M YTD)",
                            }

        # Sort periods descending by period_end and build normalized statements
        sorted_ends = sorted(period_meta.keys(), reverse=True)
        statements: list[FinancialStatement] = []
        for end_str in sorted_ends:
            p_dict = period_items.get(end_str, {})
            if not p_dict:
                continue
            meta = period_meta[end_str]
            items: list[StatementLineItem] = []
            currencies_seen: set[str] = set()
            for item_key, label, _ in tag_map:
                rec = p_dict.get(item_key)
                if rec is not None:
                    if rec["unit"] != "shares":
                        currencies_seen.add(rec["currency"])
                    items.append(
                        StatementLineItem(
                            key=item_key,
                            label=label,
                            value=rec["value"],
                            currency=rec["currency"],
                            unit=rec["unit"],
                            concept=rec["concept"],
                            filed_date=rec["filed_date"],
                            accession_number=rec["accession_number"],
                        )
                    )
                else:
                    items.append(
                        StatementLineItem(
                            key=item_key,
                            label=label,
                            value=None,
                            currency=meta["currency"],
                            unit="USD",
                        )
                    )

            primary_currency = (
                next(iter(currencies_seen)) if len(currencies_seen) == 1 else "MIXED"
                if len(currencies_seen) > 1
                else meta["currency"]
            )
            statements.append(
                FinancialStatement(
                    ticker=ticker,
                    statement_type=statement_type,  # type: ignore[arg-type]
                    period_type=period_type,  # type: ignore[arg-type]
                    fiscal_year=meta["fiscal_year"],
                    fiscal_period=meta["fiscal_period"],
                    period_end=end_str,
                    filed_date=meta["filed_date"],
                    accession_number=meta["accession_number"],
                    is_amended=meta["is_amended"],
                    currency=primary_currency,
                    items=items,
                    provenance=DataProvenance(
                        source="sec_edgar_xbrl",
                        as_of=now,
                        is_delayed=False,
                        feed_type="filing",
                        fiscal_period=f"{meta['fiscal_year']} {meta['fiscal_period']}",
                        currency=primary_currency,
                    ),
                )
            )
            if len(statements) >= limit:
                break

        return statements

    async def get_transcript(
        self,
        ticker: str,
        fiscal_year: int | None = None,
        fiscal_quarter: int | None = None,
        db: AsyncSession | None = None,
    ) -> TranscriptDocument:
        """Fallback to SEC EDGAR 8-K Exhibit 99.1 earnings release when transcript API is unavailable."""
        resolved_ticker, cik10, _ = await self.resolve_cik(ticker, db)
        subs = await self.get_submissions_raw(cik10)
        recent = subs.get("filings", {}).get("recent", {})
        forms = recent.get("form", [])
        accs = recent.get("accessionNumber", [])
        dates = recent.get("filingDate", [])
        items_list = recent.get("items", [])

        cik_int = str(int(cik10))
        candidate_8k: list[tuple[str, str]] = []
        for idx, form in enumerate(forms):
            if form not in ("8-K", "8-K/A"):
                continue
            items_val = items_list[idx] if idx < len(items_list) else ""
            if "2.02" in str(items_val):
                candidate_8k.append((accs[idx], dates[idx]))
        if not candidate_8k:
            for idx, form in enumerate(forms):
                if form in ("8-K", "8-K/A"):
                    candidate_8k.append((accs[idx], dates[idx]))
                    if len(candidate_8k) >= 5:
                        break

        for acc, fdate in candidate_8k[:5]:
            acc_nodash = acc.replace("-", "")
            index_url = f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{acc_nodash}/index.json"
            try:
                idx_json = await self._get_json(index_url)
            except Exception:
                continue
            directory_items = idx_json.get("directory", {}).get("item", [])
            candidate_urls: list[tuple[str, bool]] = []
            for file_obj in directory_items:
                fname = str(file_obj.get("name", ""))
                lower = fname.lower()
                if (
                    (
                        "99" in lower
                        or "ex99" in lower
                        or "earnings" in lower
                        or "release" in lower
                        or "commentary" in lower
                        or lower.endswith("pr.htm")
                    )
                    and lower.endswith((".htm", ".html", ".txt"))
                    and "index" not in lower
                ):
                    candidate_urls.append(
                        (
                            f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{acc_nodash}/{fname}",
                            lower.endswith((".htm", ".html")),
                        )
                    )

            # Universal SEC fallback: parse {acc}-index.html table for EX-99.1 / EX-99
            if not candidate_urls:
                try:
                    idx_html = await self._get_text(
                        f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{acc_nodash}/{acc}-index.html"
                    )
                    ex_matches = re.findall(
                        r'href="([^"]+\.(?:htm|html|txt))"[^>]*>[^<]*</a>\s*</td>\s*<td[^>]*>\s*EX-99',
                        idx_html,
                        re.IGNORECASE | re.DOTALL,
                    )
                    if not ex_matches:
                        ex_matches = re.findall(
                            r'EX-99(?:\.\d+)?[^<]*</td>.*?href="([^"]+\.(?:htm|html|txt))"',
                            idx_html,
                            re.IGNORECASE | re.DOTALL,
                        )
                    for href in ex_matches:
                        full_url = (
                            f"https://www.sec.gov{href}"
                            if href.startswith("/")
                            else f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{acc_nodash}/{href}"
                        )
                        candidate_urls.append((full_url, href.lower().endswith((".htm", ".html"))))
                except Exception:
                    pass

            for doc_url, is_html in candidate_urls:
                raw_text = await self._get_text(doc_url)
                cleaned = _strip_html(raw_text) if is_html else raw_text
                if len(cleaned) > 200:
                    return TranscriptDocument(
                        ticker=resolved_ticker,
                        fiscal_year=fiscal_year,
                        fiscal_quarter=fiscal_quarter,
                        report_date=fdate,
                        source_type="edgar_exhibit_99_1",
                        source_url=doc_url,
                        content=cleaned[:120_000],
                        provenance=DataProvenance(
                            source="sec_edgar_8k_exhibit_99_1",
                            as_of=datetime.now(UTC),
                            is_delayed=False,
                            feed_type="filing",
                        ),
                    )

        raise ProviderUnavailableError(
            self.provider_id,
            f"No 8-K Exhibit 99.1 earnings release found in recent filings for {resolved_ticker}.",
        )

    async def get_sic_peers(
        self,
        sic: str | None,
        db: AsyncSession,
        *,
        exclude_ticker: str,
        limit: int = 5,
    ) -> list[dict[str, str]]:
        """Discover real US SEC-listed peers sharing the same SIC code via SEC EDGAR."""
        if not sic or not sic.strip().isdigit():
            return []
        sic_clean = sic.strip()
        await self.ensure_tickers_synced(db)

        async def _fetch_sic_ciks() -> list[str]:
            ciks: list[str] = []
            try:
                xml_text = await self._get_text(
                    f"https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&SIC={sic_clean}&owner=include&count=40&output=atom"
                )
                for raw_cik in re.findall(r"<cik>(\d+)</cik>", xml_text):
                    padded = raw_cik.zfill(10)
                    if padded not in ciks:
                        ciks.append(padded)
            except Exception:
                pass

            if len(ciks) < 6:
                try:
                    efts = await self._get_json(
                        f"https://efts.sec.gov/LATEST/search-index?forms=10-K&sics={sic_clean}"
                    )
                    for hit in efts.get("hits", {}).get("hits", []):
                        for raw_cik in hit.get("_source", {}).get("ciks", []):
                            padded = str(raw_cik).zfill(10)
                            if padded not in ciks:
                                ciks.append(padded)
                except Exception:
                    pass
            return ciks[:40]

        candidate_ciks = await single_flight.get_or_fetch(
            f"sec:sic_peers:{sic_clean}:v1",
            TTL_FILINGS_SECONDS,
            _fetch_sic_ciks,
        )
        if not candidate_ciks:
            return []

        rows = (
            await db.execute(
                select(CompanyTicker).where(CompanyTicker.cik.in_(candidate_ciks))
            )
        ).scalars().all()

        seen_ciks: set[str] = set()
        peers: list[dict[str, str]] = []
        exclude_upper = exclude_ticker.upper().strip()
        # Preserve SEC EDGAR ordering & deduplicate multi-share-class tickers per CIK
        cik_rank = {c: idx for idx, c in enumerate(candidate_ciks)}
        rows_sorted = sorted(rows, key=lambda r: (cik_rank.get(r.cik, 999), len(r.ticker)))
        for row in rows_sorted:
            if row.ticker.upper() == exclude_upper:
                continue
            if row.cik in seen_ciks:
                continue
            seen_ciks.add(row.cik)
            peers.append(
                {
                    "ticker": row.ticker,
                    "cik": row.cik,
                    "name": row.name,
                    "sic": sic_clean,
                    "source": "sec_edgar_sic",
                }
            )
            if len(peers) >= limit:
                break
        return peers

    @staticmethod
    def _parse_float(raw: str | None) -> float | None:
        if not raw:
            return None
        try:
            return float(raw.strip())
        except ValueError:
            return None

    async def get_insider_transactions(
        self,
        ticker: str,
        limit: int = 8,
        db: AsyncSession | None = None,
    ) -> list[InsiderTransaction]:
        """Fetch and parse real SEC Form 4 / 4/A XML insider transactions."""
        resolved_ticker, cik10, _ = await self.resolve_cik(ticker, db)
        cik_int = str(int(cik10))
        subs = await self.get_submissions_raw(cik10)
        recent = subs.get("filings", {}).get("recent", {})
        forms = recent.get("form", [])
        accs = recent.get("accessionNumber", [])
        fdates = recent.get("filingDate", [])
        docs = recent.get("primaryDocument", [])

        candidates: list[tuple[str, str, str]] = []
        for idx, form in enumerate(forms):
            if form not in ("4", "4/A"):
                continue
            acc = accs[idx] if idx < len(accs) else ""
            fdate = fdates[idx] if idx < len(fdates) else ""
            raw_doc = docs[idx] if idx < len(docs) else ""
            # Strip XSLT viewer folder (e.g. xslF345X06/form4.xml -> form4.xml)
            xml_doc = re.sub(r"^xsl[^/]+/", "", raw_doc)
            if acc and xml_doc.lower().endswith(".xml"):
                candidates.append((acc, fdate, xml_doc))
            if len(candidates) >= limit:
                break

        async def _fetch_all() -> list[dict[str, Any]]:
            rows: list[dict[str, Any]] = []
            for acc, fdate, xml_doc in candidates:
                acc_nodash = acc.replace("-", "")
                xml_url = f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{acc_nodash}/{xml_doc}"
                try:
                    raw_xml = await asyncio.wait_for(self._get_text(xml_url), timeout=4.0)
                    root = etree.fromstring(raw_xml.encode("utf-8", errors="ignore"), SAFE_XML_PARSER)
                except Exception:
                    continue

                owner = (root.findtext(".//rptOwnerName") or "").strip() or "Reporting Owner"
                title = (root.findtext(".//officerTitle") or "").strip()
                is_dir = (root.findtext(".//isDirector") or "").strip().lower() in ("1", "true")
                is_off = (root.findtext(".//isOfficer") or "").strip().lower() in ("1", "true")
                is_ten = (root.findtext(".//isTenPercentOwner") or "").strip().lower() in ("1", "true")
                role = title or (
                    "Officer"
                    if is_off
                    else ("Director" if is_dir else ("10% Owner" if is_ten else "Insider"))
                )

                tx_nodes = root.findall(".//nonDerivativeTransaction")
                for tx in tx_nodes:
                    code = (tx.findtext(".//transactionCoding/transactionCode") or "").strip().upper()
                    tx_date = (tx.findtext(".//transactionDate/value") or "").strip() or None
                    ad_code = (
                        tx.findtext(".//transactionAmounts/transactionAcquiredDisposedCode/value")
                        or ""
                    ).strip().upper() or None
                    shares = self._parse_float(
                        tx.findtext(".//transactionAmounts/transactionShares/value")
                    )
                    price = self._parse_float(
                        tx.findtext(".//transactionAmounts/transactionPricePerShare/value")
                    )
                    after = self._parse_float(
                        tx.findtext(".//postTransactionAmounts/sharesOwnedFollowingTransaction/value")
                    )
                    total_val = (
                        round(shares * price, 2)
                        if shares is not None and price is not None
                        else None
                    )
                    rows.append(
                        InsiderTransaction(
                            ticker=resolved_ticker,
                            owner_name=owner,
                            owner_role=role,
                            transaction_date=tx_date,
                            filing_date=fdate,
                            transaction_code=code or "O",
                            transaction_label=FORM4_CODE_LABELS.get(code, "Transaction"),
                            acquired_disposed=ad_code,
                            shares=shares,
                            price_per_share=price,
                            total_value=total_val,
                            shares_owned_after=after,
                            accession_number=acc,
                            sec_url=xml_url,
                        ).model_dump(mode="json")
                    )
            return rows

        parsed = await single_flight.get_or_fetch(
            f"sec:form4:{cik10}:{limit}:v1",
            TTL_FILINGS_SECONDS,
            _fetch_all,
        )
        return [InsiderTransaction.model_validate(r) for r in parsed]

    async def _fetch_13f_manager_holdings(self, mgr_cik10: str, mgr_name: str) -> list[dict[str, Any]]:
        async def _build() -> list[dict[str, Any]]:
            try:
                subs = await asyncio.wait_for(self.get_submissions_raw(mgr_cik10), timeout=4.0)
            except Exception:
                return []
            recent = subs.get("filings", {}).get("recent", {})
            forms = recent.get("form", [])
            accs = recent.get("accessionNumber", [])
            fdates = recent.get("filingDate", [])
            target_acc = None
            target_fdate = ""
            for idx, f in enumerate(forms):
                if f == "13F-HR":
                    target_acc = accs[idx]
                    target_fdate = fdates[idx]
                    break
            if not target_acc:
                return []

            mgr_int = str(int(mgr_cik10))
            acc_nodash = target_acc.replace("-", "")
            try:
                idx_json = await asyncio.wait_for(
                    self._get_json(
                        f"https://www.sec.gov/Archives/edgar/data/{mgr_int}/{acc_nodash}/index.json"
                    ),
                    timeout=3.0,
                )
            except Exception:
                return []

            xml_files = [
                str(item.get("name", ""))
                for item in idx_json.get("directory", {}).get("item", [])
                if str(item.get("name", "")).lower().endswith(".xml")
                and "primary_doc" not in str(item.get("name", "")).lower()
            ]
            if not xml_files:
                return []
            info_url = f"https://www.sec.gov/Archives/edgar/data/{mgr_int}/{acc_nodash}/{xml_files[0]}"
            try:
                raw_xml = await asyncio.wait_for(self._get_text(info_url), timeout=4.5)
                root = etree.fromstring(raw_xml.encode("utf-8", errors="ignore"), SAFE_XML_PARSER)
            except Exception:
                return []

            # Aggregate by uppercased issuer name
            agg: dict[str, dict[str, Any]] = {}
            for node in root.iter():
                if not isinstance(node.tag, str) or not node.tag.endswith("infoTable"):
                    continue
                issuer = ""
                cusip = ""
                val = 0.0
                shares = 0.0
                for child in node.iter():
                    if not isinstance(child.tag, str):
                        continue
                    local = child.tag.split("}")[-1]
                    text_val = (child.text or "").strip()
                    if local == "nameOfIssuer":
                        issuer = text_val.upper()
                    elif local == "cusip":
                        cusip = text_val.upper()
                    elif local == "value" and text_val:
                        with contextlib.suppress(ValueError):
                            val += float(text_val)
                    elif local == "sshPrnamt" and text_val:
                        with contextlib.suppress(ValueError):
                            shares += float(text_val)
                if issuer:
                    cur = agg.setdefault(
                        issuer,
                        {
                            "issuer": issuer,
                            "cusip": cusip or None,
                            "shares": 0.0,
                            "value": 0.0,
                            "holder_name": mgr_name,
                            "holder_cik": mgr_cik10,
                            "filing_date": target_fdate,
                            "sec_url": info_url,
                        },
                    )
                    cur["shares"] += shares
                    cur["value"] += val
            return list(agg.values())

        return await single_flight.get_or_fetch(
            f"sec:13f_mgr:{mgr_cik10}:v1",
            TTL_FILINGS_SECONDS,
            _build,
        )

    async def get_institutional_holders(
        self,
        ticker: str,
        db: AsyncSession | None = None,
    ) -> list[InstitutionalHolderRecord]:
        """Retrieve real SEC EDGAR 13F-HR institutional holdings and SC 13G/13D beneficial ownership filings."""
        _, cik10, company_name = await self.resolve_cik(ticker, db)
        clean_stem = re.sub(
            r"\b(INC\.?|CORP\.?|CORPORATION|CO\.?|LTD\.?|PLC|N\.?V\.?|SA|HOLDINGS?|GROUP)\b",
            "",
            company_name.upper(),
        )
        clean_stem = re.sub(r"[^A-Z0-9 ]", " ", clean_stem).strip()
        primary_word = clean_stem.split()[0] if clean_stem.split() else company_name.upper().split()[0]

        async def _build_holders() -> list[dict[str, Any]]:
            thirteen_f_rows: list[dict[str, Any]] = []
            beneficial_rows: list[dict[str, Any]] = []

            # 1. Match top institutional 13F-HR infotables (Berkshire, Vanguard, BlackRock, State Street)
            mgr_tables = await asyncio.gather(
                *(
                    self._fetch_13f_manager_holdings(mgr_cik, mgr_name)
                    for mgr_cik, mgr_name in BENCHMARK_13F_MANAGERS
                ),
                return_exceptions=True,
            )
            for tbl in mgr_tables:
                if not isinstance(tbl, list):
                    continue
                for row in tbl:
                    issuer = str(row.get("issuer") or "")
                    if primary_word and primary_word in issuer and (
                        clean_stem in issuer or issuer.startswith(primary_word)
                    ):
                        thirteen_f_rows.append(
                            InstitutionalHolderRecord(
                                holder_name=str(row["holder_name"]),
                                holder_cik=str(row["holder_cik"]),
                                form="13F-HR",
                                filing_date=str(row["filing_date"]),
                                shares=float(row["shares"]) if row.get("shares") else None,
                                market_value_usd=float(row["value"]) if row.get("value") else None,
                                cusip=row.get("cusip"),
                                sec_url=str(row["sec_url"]),
                                source="sec_edgar_13f_hr",
                            ).model_dump(mode="json")
                        )
                        break

            # 2. Search SC 13G / 13D >5% beneficial institutional filings via SEC EFTS
            try:
                efts = await asyncio.wait_for(
                    self._get_json(
                        f'https://efts.sec.gov/LATEST/search-index?q="{company_name}"&forms=SC%2013G,SC%2013G/A,SC%2013D,SC%2013D/A'
                    ),
                    timeout=4.0,
                )
                seen_adsh: set[str] = set()
                for hit in efts.get("hits", {}).get("hits", [])[:20]:
                    src = hit.get("_source", {})
                    ciks = [str(c).zfill(10) for c in src.get("ciks", [])]
                    if cik10 not in ciks:
                        continue
                    adsh = str(src.get("adsh") or "")
                    if not adsh or adsh in seen_adsh:
                        continue
                    seen_adsh.add(adsh)
                    names = src.get("display_names") or []
                    other_idx = next((i for i, c in enumerate(ciks) if c != cik10), 0)
                    filer_cik = ciks[other_idx] if other_idx < len(ciks) else cik10
                    filer_name = (
                        str(names[other_idx]).split("(CIK")[0].strip()
                        if other_idx < len(names)
                        else f"CIK {filer_cik}"
                    )
                    adsh_nodash = adsh.replace("-", "")
                    sec_url = f"https://www.sec.gov/Archives/edgar/data/{int(filer_cik)}/{adsh_nodash}/{adsh}-index.html"
                    beneficial_rows.append(
                        InstitutionalHolderRecord(
                            holder_name=filer_name,
                            holder_cik=filer_cik,
                            form=str(src.get("form") or "SC 13G"),
                            filing_date=str(src.get("file_date") or ""),
                            shares=None,
                            market_value_usd=None,
                            cusip=None,
                            sec_url=sec_url,
                            source="sec_edgar_13g_13d",
                        ).model_dump(mode="json")
                    )
            except Exception:
                pass

            thirteen_f_rows.sort(
                key=lambda r: float(r.get("market_value_usd") or 0.0), reverse=True
            )
            beneficial_rows.sort(key=lambda r: str(r.get("filing_date") or ""), reverse=True)
            return (thirteen_f_rows + beneficial_rows)[:20]

        parsed = await single_flight.get_or_fetch(
            f"sec:holders:{cik10}:v2",
            TTL_FILINGS_SECONDS,
            _build_holders,
        )
        return [InstitutionalHolderRecord.model_validate(r) for r in parsed]
