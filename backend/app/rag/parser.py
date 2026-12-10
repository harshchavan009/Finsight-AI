import re
import warnings
from dataclasses import dataclass

from bs4 import BeautifulSoup, XMLParsedAsHTMLWarning

warnings.filterwarnings("ignore", category=XMLParsedAsHTMLWarning)

SECTION_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"^\s*item\s+1a[\.\:\s\-]+risk\s+factors", re.I), "Item 1A. Risk Factors"),
    (re.compile(r"^\s*item\s+1b[\.\:\s\-]+unresolved", re.I), "Item 1B. Unresolved Staff Comments"),
    (re.compile(r"^\s*item\s+1c[\.\:\s\-]+cybersecurity", re.I), "Item 1C. Cybersecurity"),
    (re.compile(r"^\s*item\s+1[\.\:\s\-]+business", re.I), "Item 1. Business"),
    (re.compile(r"^\s*item\s+2[\.\:\s\-]+properties", re.I), "Item 2. Properties"),
    (re.compile(r"^\s*item\s+2[\.\:\s\-]+management", re.I), "Part I Item 2. MD&A"),
    (re.compile(r"^\s*item\s+3[\.\:\s\-]+legal\s+proceedings", re.I), "Item 3. Legal Proceedings"),
    (re.compile(r"^\s*item\s+3[\.\:\s\-]+quantitative", re.I), "Item 3. Market Risk"),
    (re.compile(r"^\s*item\s+7a[\.\:\s\-]+quantitative", re.I), "Item 7A. Market Risk"),
    (re.compile(r"^\s*item\s+7[\.\:\s\-]+management", re.I), "Item 7. MD&A"),
    (
        re.compile(r"^\s*item\s+8[\.\:\s\-]+financial\s+statements", re.I),
        "Item 8. Financial Statements",
    ),
    (re.compile(r"^\s*item\s+9a[\.\:\s\-]+controls", re.I), "Item 9A. Controls and Procedures"),
]


@dataclass
class ParsedChunk:
    section_name: str
    chunk_index: int
    content: str


def html_to_clean_lines(raw: str) -> list[str]:
    if "<html" in raw.lower() or "<body" in raw.lower() or "<div" in raw.lower() or "<p" in raw.lower():
        soup = BeautifulSoup(raw, "lxml")
        for tag in soup(["script", "style", "noscript"]):
            tag.decompose()
        # Strip inline XBRL hidden header blocks so metadata XML isn't indexed as prose
        for ix_hidden in soup.find_all(["ix:header", "ix:hidden"]):
            ix_hidden.decompose()
        text = soup.get_text("\n")
    else:
        text = raw

    lines: list[str] = []
    for raw_line in text.splitlines():
        cleaned = re.sub(r"\s+", " ", raw_line).strip()
        if len(cleaned) >= 3:
            lines.append(cleaned)
    return lines


def split_into_sections(lines: list[str], default_section: str) -> list[tuple[str, str]]:
    sections: list[tuple[str, list[str]]] = []
    current_section = default_section
    buffer: list[str] = []

    for line in lines:
        matched_section: str | None = None
        if len(line) <= 140:
            for pat, label in SECTION_PATTERNS:
                if pat.search(line):
                    matched_section = label
                    break
        if matched_section:
            if buffer:
                sections.append((current_section, buffer))
                buffer = []
            current_section = matched_section
            buffer.append(line)
        else:
            buffer.append(line)

    if buffer:
        sections.append((current_section, buffer))

    # Skip tiny table-of-contents header stubs (< 180 chars) unless it's the only block
    merged: list[tuple[str, str]] = []
    for sec_name, sec_lines in sections:
        joined = "\n".join(sec_lines).strip()
        if len(joined) < 180 and len(sections) > 1:
            continue
        merged.append((sec_name, joined))

    if not merged and sections:
        return [(default_section, "\n".join(lines))]
    return merged


def chunk_sections(
    sections: list[tuple[str, str]],
    *,
    chunk_size: int = 1100,
    overlap: int = 160,
    max_chunks: int = 220,
) -> list[ParsedChunk]:
    chunks: list[ParsedChunk] = []
    idx = 0
    for sec_name, text in sections:
        pos = 0
        n = len(text)
        while pos < n and len(chunks) < max_chunks:
            end = min(n, pos + chunk_size)
            if end < n:
                # Snap to nearest sentence or whitespace boundary
                snap = text.rfind(". ", pos + int(chunk_size * 0.6), end)
                if snap != -1:
                    end = snap + 1
                else:
                    ws = text.rfind(" ", pos + int(chunk_size * 0.7), end)
                    if ws != -1:
                        end = ws
            piece = text[pos:end].strip()
            if len(piece) >= 60:
                chunks.append(ParsedChunk(section_name=sec_name, chunk_index=idx, content=piece))
                idx += 1
            if end >= n:
                break
            pos = max(pos + 200, end - overlap)
    return chunks


def parse_and_chunk_document(raw: str, form: str) -> list[ParsedChunk]:
    default_sec = (
        "Exhibit 99.1 Earnings Release"
        if "99" in form or "8-K" in form
        else (f"{form} Disclosure")
    )
    lines = html_to_clean_lines(raw)
    sections = split_into_sections(lines, default_section=default_sec)
    return chunk_sections(sections)
