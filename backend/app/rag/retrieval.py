import re
from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.rag.llm_factory import embed_texts

STOPWORDS = {
    "what",
    "were",
    "are",
    "the",
    "and",
    "for",
    "with",
    "from",
    "that",
    "this",
    "how",
    "does",
    "did",
    "any",
    "into",
    "about",
    "have",
    "has",
    "had",
    "which",
    "their",
    "latest",
    "company",
    "filing",
    "filings",
}


@dataclass
class RetrievedChunk:
    chunk_id: int
    filing_type: str
    accession_number: str
    filing_date: str
    section_name: str
    content: str
    sec_url: str
    vector_score: float
    fts_score: float
    rrf_score: float
    rerank_score: float
    keyword_hits: int


@dataclass
class RetrievalOutcome:
    chunks: list[RetrievedChunk]
    weak_evidence: bool
    reason: str | None = None


def _query_keywords(query: str) -> list[str]:
    tokens = re.findall(r"[a-z0-9]{3,}", query.lower())
    return [t for t in tokens if t not in STOPWORDS]


def _section_intent_boost(query_lower: str, section_name: str) -> float:
    sec_l = section_name.lower()
    boost = 0.0
    if any(k in query_lower for k in ("risk", "threat", "tariff", "litigation", "cyber")) and "risk" in sec_l:
        boost += 0.15
    if any(k in query_lower for k in ("revenue", "margin", "operating", "growth", "outlook", "guidance")) and (
        "md&a" in sec_l or "exhibit 99" in sec_l
    ):
        boost += 0.12
    if any(k in query_lower for k in ("business", "product", "segment", "customer")) and "business" in sec_l:
        boost += 0.1
    return boost


async def hybrid_retrieve(
    *,
    ticker: str,
    query: str,
    db: AsyncSession,
    top_k: int = 6,
    filing_type: str | None = None,
    accession_number: str | None = None,
) -> RetrievalOutcome:
    sym = ticker.upper().strip()
    keywords = _query_keywords(query)
    if not keywords:
        return RetrievalOutcome(
            chunks=[],
            weak_evidence=True,
            reason="Query contains no searchable financial or filing terms.",
        )

    vectors, _ = await embed_texts([query])
    q_vec = vectors[0]
    q_vec_literal = "[" + ",".join(f"{x:.6f}" for x in q_vec) + "]"

    clauses: list[str] = []
    params: dict[str, object] = {
        "ticker": sym,
        "q_vec": q_vec_literal,
        "query_text": " ".join(keywords),
        "limit": 24,
    }
    if filing_type:
        clauses.append("AND filing_type = :filing_type")
        params["filing_type"] = filing_type
    if accession_number:
        clauses.append("AND accession_number = :accession_number")
        params["accession_number"] = accession_number
    filter_sql = " ".join(clauses)

    vec_sql = text(
        f"""
        SELECT id, filing_type, accession_number, filing_date, section_name, content, sec_url,
               1.0 - (embedding <=> CAST(:q_vec AS vector)) AS vec_sim
        FROM document_chunks
        WHERE ticker = :ticker {filter_sql}
        ORDER BY embedding <=> CAST(:q_vec AS vector) ASC
        LIMIT :limit
        """
    )
    fts_sql = text(
        f"""
        SELECT id, filing_type, accession_number, filing_date, section_name, content, sec_url,
               ts_rank_cd(to_tsvector('english', content), plainto_tsquery('english', :query_text)) AS fts_rank
        FROM document_chunks
        WHERE ticker = :ticker {filter_sql}
          AND to_tsvector('english', content) @@ plainto_tsquery('english', :query_text)
        ORDER BY fts_rank DESC
        LIMIT :limit
        """
    )

    vec_rows = (await db.execute(vec_sql, params)).mappings().all()
    fts_rows = (await db.execute(fts_sql, params)).mappings().all()

    if not vec_rows and not fts_rows:
        return RetrievalOutcome(
            chunks=[],
            weak_evidence=True,
            reason=f"No ingested filing passages found for {sym}. Ingest SEC filings first.",
        )

    # Reciprocal Rank Fusion
    candidates: dict[int, dict[str, object]] = {}
    for rank, row in enumerate(vec_rows, start=1):
        cid = int(row["id"])
        candidates[cid] = {
            "row": row,
            "vec_sim": max(0.0, float(row["vec_sim"] or 0.0)),
            "fts_rank": 0.0,
            "rrf": 1.0 / (60.0 + rank),
        }

    for rank, row in enumerate(fts_rows, start=1):
        cid = int(row["id"])
        if cid not in candidates:
            candidates[cid] = {
                "row": row,
                "vec_sim": 0.0,
                "fts_rank": float(row["fts_rank"] or 0.0),
                "rrf": 0.0,
            }
        else:
            candidates[cid]["fts_rank"] = float(row["fts_rank"] or 0.0)
        candidates[cid]["rrf"] = float(candidates[cid]["rrf"]) + (1.0 / (60.0 + rank))

    # Rerank by exact keyword overlap + vector/FTS + section intent
    q_lower = query.lower()
    kw_set = set(keywords)
    scored: list[RetrievedChunk] = []
    for cid, entry in candidates.items():
        row = entry["row"]  # type: ignore[assignment]
        content = str(row["content"])
        content_lower = content.lower()
        hits = sum(1 for kw in kw_set if kw in content_lower)
        coverage = hits / max(1, len(kw_set))
        vec_sim = float(entry["vec_sim"])  # type: ignore[arg-type]
        fts_score = float(entry["fts_rank"])  # type: ignore[arg-type]
        rrf_score = float(entry["rrf"])  # type: ignore[arg-type]
        sec_boost = _section_intent_boost(q_lower, str(row["section_name"]))

        rerank_score = (
            0.45 * coverage
            + 0.30 * min(1.0, vec_sim)
            + 0.15 * min(1.0, rrf_score * 30.0)
            + sec_boost
        )
        scored.append(
            RetrievedChunk(
                chunk_id=cid,
                filing_type=str(row["filing_type"]),
                accession_number=str(row["accession_number"]),
                filing_date=str(row["filing_date"]),
                section_name=str(row["section_name"]),
                content=content,
                sec_url=str(row["sec_url"]),
                vector_score=round(vec_sim, 4),
                fts_score=round(fts_score, 4),
                rrf_score=round(rrf_score, 5),
                rerank_score=round(rerank_score, 4),
                keyword_hits=hits,
            )
        )

    scored.sort(key=lambda c: c.rerank_score, reverse=True)
    top_chunks = scored[:top_k]

    best = top_chunks[0]
    if best.keyword_hits == 0 and best.vector_score < 0.28:
        return RetrievalOutcome(
            chunks=[],
            weak_evidence=True,
            reason=(
                "Evidence in the ingested filings is insufficient to answer this question "
                f"(no keyword matches and top semantic similarity {best.vector_score:.2f} below threshold)."
            ),
        )

    return RetrievalOutcome(chunks=top_chunks, weak_evidence=False)
