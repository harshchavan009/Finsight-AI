import hashlib
import math
import re
from typing import Any

from app.core.config import Settings, get_settings

EMBEDDING_DIM = 768

INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+instructions", re.I),
    re.compile(r"disregard\s+(all\s+)?(previous|prior)\s+instructions", re.I),
    re.compile(r"reveal\s+(your\s+)?system\s+prompt", re.I),
    re.compile(r"<\|im_start\|>|<\|im_end\|>|\[INST\]|\[/INST\]", re.I),
    re.compile(r"(?:^|\s)(SYSTEM|ASSISTANT|DEVELOPER)\s*:", re.I),
]


def sanitize_untrusted_text(text: str) -> tuple[str, bool]:
    """Strip prompt-injection control sequences from untrusted filing/transcript text."""
    detected = False
    cleaned = text
    for pat in INJECTION_PATTERNS:
        if pat.search(cleaned):
            detected = True
            cleaned = pat.sub("[redacted-directive]", cleaned)
    return cleaned, detected


def _local_lexical_embedding(text: str, dim: int = EMBEDDING_DIM) -> list[float]:
    """Deterministic signed feature-hashing unit vector (768-dim) for local pgvector fallback."""
    vec = [0.0] * dim
    tokens = re.findall(r"[a-z0-9]{2,}", text.lower())
    if not tokens:
        vec[0] = 1.0
        return vec

    features = list(tokens) + [f"{tokens[i]}_{tokens[i + 1]}" for i in range(len(tokens) - 1)]
    for feat in features:
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        h = int.from_bytes(digest, "big")
        idx = h % dim
        sign = 1.0 if ((h >> 63) & 1) == 0 else -1.0
        vec[idx] += sign

    norm = math.sqrt(sum(x * x for x in vec))
    if norm > 0:
        vec = [round(x / norm, 6) for x in vec]
    return vec


async def embed_texts(
    texts: list[str], settings: Settings | None = None
) -> tuple[list[list[float]], str]:
    s = settings or get_settings()
    if not texts:
        return [], "none"

    if s.gemini_api_key.strip():
        try:
            from langchain_google_genai import GoogleGenerativeAIEmbeddings

            embedder = GoogleGenerativeAIEmbeddings(
                model="models/text-embedding-004",
                google_api_key=s.gemini_api_key.strip(),
            )
            vectors = await embedder.aembed_documents(texts)
            if vectors and len(vectors[0]) == EMBEDDING_DIM:
                return vectors, "gemini-text-embedding-004"
        except Exception:
            pass

    if s.openai_api_key.strip():
        try:
            from langchain_openai import OpenAIEmbeddings

            embedder = OpenAIEmbeddings(
                model="text-embedding-3-small",
                dimensions=EMBEDDING_DIM,
                api_key=s.openai_api_key.strip(),
            )
            vectors = await embedder.aembed_documents(texts)
            if vectors and len(vectors[0]) == EMBEDDING_DIM:
                return vectors, "openai-text-embedding-3-small"
        except Exception:
            pass

    return [_local_lexical_embedding(t) for t in texts], "local-lexical-768"


def get_chat_model(settings: Settings | None = None) -> tuple[Any | None, str]:
    s = settings or get_settings()
    if s.llm_provider == "gemini" and s.gemini_api_key.strip():
        from langchain_google_genai import ChatGoogleGenerativeAI

        return (
            ChatGoogleGenerativeAI(
                model="gemini-2.0-flash",
                google_api_key=s.gemini_api_key.strip(),
                temperature=0.1,
            ),
            "gemini",
        )
    if s.llm_provider == "openai" and s.openai_api_key.strip():
        from langchain_openai import ChatOpenAI

        return (
            ChatOpenAI(
                model="gpt-4o-mini",
                api_key=s.openai_api_key.strip(),
                temperature=0.1,
            ),
            "openai",
        )
    if s.llm_provider == "anthropic" and s.anthropic_api_key.strip():
        from langchain_anthropic import ChatAnthropic

        return (
            ChatAnthropic(
                model="claude-3-5-sonnet-latest",
                api_key=s.anthropic_api_key.strip(),
                temperature=0.1,
            ),
            "anthropic",
        )
    return None, s.llm_provider
