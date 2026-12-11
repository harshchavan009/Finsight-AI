import pytest
from httpx import ASGITransport, AsyncClient

from app.main import create_app
from app.providers.sec_edgar import SecEdgarProvider

SAMPLE_FORM4_XML = """<?xml version="1.0"?>
<ownershipDocument>
  <reportingOwner>
    <reportingOwnerId>
      <rptOwnerName>Cook Timothy D</rptOwnerName>
    </reportingOwnerId>
    <reportingOwnerRelationship>
      <isDirector>1</isDirector>
      <isOfficer>1</isOfficer>
      <officerTitle>Chief Executive Officer</officerTitle>
    </reportingOwnerRelationship>
  </reportingOwner>
  <nonDerivativeTable>
    <nonDerivativeTransaction>
      <transactionDate><value>2026-10-01</value></transactionDate>
      <transactionCoding><transactionCode>S</transactionCode></transactionCoding>
      <transactionAmounts>
        <transactionShares><value>10000</value></transactionShares>
        <transactionPricePerShare><value>225.50</value></transactionPricePerShare>
        <transactionAcquiredDisposedCode><value>D</value></transactionAcquiredDisposedCode>
      </transactionAmounts>
      <postTransactionAmounts>
        <sharesOwnedFollowingTransaction><value>3280000</value></sharesOwnedFollowingTransaction>
      </postTransactionAmounts>
    </nonDerivativeTransaction>
  </nonDerivativeTable>
</ownershipDocument>
"""


@pytest.mark.asyncio
async def test_form4_xml_parsing(monkeypatch):
    provider = SecEdgarProvider()

    async def fake_resolve(ticker: str, db=None):
        return "AAPL", "0000320193", "Apple Inc."

    async def fake_subs(cik: str):
        return {
            "filings": {
                "recent": {
                    "form": ["4"],
                    "accessionNumber": ["0000320193-26-000100"],
                    "filingDate": ["2026-10-02"],
                    "primaryDocument": ["xslF345X05/form4.xml"],
                }
            }
        }

    async def fake_text(url: str):
        return SAMPLE_FORM4_XML

    from app.providers import sec_edgar as sec_mod

    async def direct_fetch(key, ttl, fetcher):
        return await fetcher()

    monkeypatch.setattr(sec_mod.single_flight, "get_or_fetch", direct_fetch)
    monkeypatch.setattr(provider, "resolve_cik", fake_resolve)
    monkeypatch.setattr(provider, "get_submissions_raw", fake_subs)
    monkeypatch.setattr(provider, "_get_text", fake_text)

    txs = await provider.get_insider_transactions("AAPL")
    assert len(txs) == 1
    assert txs[0].owner_name == "Cook Timothy D"
    assert txs[0].owner_role == "Chief Executive Officer"
    assert txs[0].transaction_code == "S"
    assert txs[0].shares == pytest.approx(10000.0)
    assert txs[0].price_per_share == pytest.approx(225.5)
    assert txs[0].total_value == pytest.approx(2255000.0)


@pytest.mark.asyncio
async def test_insiders_and_holders_endpoints(monkeypatch):
    from app.api.routes import companies as companies_routes
    from app.db.session import get_db
    from app.providers.schemas import InsiderTransaction, InstitutionalHolderRecord

    async def fake_db():
        yield None

    async def fake_insiders(ticker: str, limit: int = 8, db=None):
        return [
            InsiderTransaction(
                ticker="AAPL",
                owner_name="Cook Timothy D",
                owner_role="CEO",
                transaction_date="2026-10-01",
                filing_date="2026-10-02",
                transaction_code="S",
                transaction_label="Sale",
                acquired_disposed="D",
                shares=10000.0,
                price_per_share=225.5,
                total_value=2255000.0,
                shares_owned_after=3280000.0,
                accession_number="0000320193-26-000100",
                sec_url="https://www.sec.gov/example.xml",
            )
        ]

    async def fake_holders(ticker: str, db=None):
        return [
            InstitutionalHolderRecord(
                holder_name="Berkshire Hathaway Inc.",
                holder_cik="0001067983",
                form="13F-HR",
                filing_date="2026-11-16",
                shares=300000000.0,
                market_value_usd=67500000000.0,
                cusip="037833100",
                sec_url="https://www.sec.gov/13f.xml",
                source="sec_edgar_13f_hr",
            )
        ]

    monkeypatch.setattr(companies_routes.market_data_service.sec, "get_insider_transactions", fake_insiders)
    monkeypatch.setattr(companies_routes.market_data_service.sec, "get_institutional_holders", fake_holders)

    app = create_app()
    app.dependency_overrides[get_db] = fake_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r1 = await client.get("/api/v1/companies/AAPL/insiders")
        assert r1.status_code == 200
        assert r1.json()["transactions"][0]["owner_name"] == "Cook Timothy D"

        r2 = await client.get("/api/v1/companies/AAPL/holders")
        assert r2.status_code == 200
        assert r2.json()["holders"][0]["form"] == "13F-HR"
