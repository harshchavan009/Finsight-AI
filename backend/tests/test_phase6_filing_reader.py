from datetime import UTC, datetime

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import create_app


@pytest.mark.asyncio
async def test_filing_reader_and_accession_scoped_rag_endpoint(monkeypatch):
    from app.api.routes import rag as rag_routes
    from app.db.session import get_db
    from app.rag.qa_service import (
        AskResponse,
        CitationItem,
        FilingChunkView,
        FilingNoteHighlight,
        FilingReaderResponse,
        FilingSectionOutline,
    )

    async def fake_db():
        yield None

    now = datetime.now(UTC)

    async def fake_reader(ticker: str, accession: str, db):
        return FilingReaderResponse(
            ticker=ticker,
            cik="0000320193",
            filing_type="10-K",
            accession_number=accession,
            filing_date="2026-11-01",
            report_date="2026-09-26",
            sec_url="https://www.sec.gov/example.htm",
            embedding_model="local-hash-768",
            ingested_at=now,
            sections=[
                FilingSectionOutline(
                    section_name="Item 1A. Risk Factors",
                    first_chunk_id=101,
                    chunk_count=1,
                )
            ],
            notes=[
                FilingNoteHighlight(
                    title="Section Note: Item 1A. Risk Factors",
                    section_name="Item 1A. Risk Factors",
                    chunk_id=101,
                    excerpt="Global supply chain and component pricing risks.",
                )
            ],
            chunks=[
                FilingChunkView(
                    chunk_id=101,
                    chunk_index=0,
                    section_name="Item 1A. Risk Factors",
                    content="Global supply chain and component pricing risks may impact gross margins.",
                )
            ],
        )

    async def fake_ask(ticker: str, question: str, db, *, filing_type=None, accession_number=None):
        assert accession_number == "0000320193-26-000026"
        return AskResponse(
            ticker=ticker,
            question=question,
            answer="Grounded answer [1].",
            insufficient_evidence=False,
            llm_mode="extractive_fallback",
            llm_provider="gemini",
            injection_sanitized=False,
            citations=[
                CitationItem(
                    citation_index=1,
                    chunk_id=101,
                    filing_type="10-K",
                    accession_number=accession_number,
                    filing_date="2026-11-01",
                    section_name="Item 1A. Risk Factors",
                    sec_url="https://www.sec.gov/example.htm",
                    excerpt="Global supply chain and component pricing risks.",
                    rerank_score=0.88,
                )
            ],
            as_of=now,
        )

    monkeypatch.setattr(rag_routes, "get_filing_reader", fake_reader)
    monkeypatch.setattr(rag_routes, "answer_company_question", fake_ask)

    app = create_app()
    app.dependency_overrides[get_db] = fake_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r_read = await client.get("/api/v1/companies/AAPL/filings/0000320193-26-000026/reader")
        assert r_read.status_code == 200
        body = r_read.json()
        assert body["sections"][0]["first_chunk_id"] == 101
        assert body["chunks"][0]["chunk_id"] == 101

        r_ask = await client.post(
            "/api/v1/companies/AAPL/rag/ask",
            json={
                "question": "What supply chain risks were disclosed?",
                "accession_number": "0000320193-26-000026",
            },
        )
        assert r_ask.status_code == 200
        assert r_ask.json()["citations"][0]["chunk_id"] == 101
