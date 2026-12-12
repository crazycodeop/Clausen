from dataclasses import dataclass


@dataclass
class TextChunk:
    chunk_index: int
    page_number: int | None
    section_heading: str | None
    content: str
    token_count: int


def chunk_document_text(
    text: str,
    *,
    max_chars: int = 4800,
    overlap_chars: int = 600,
) -> list[TextChunk]:
    """Segment extracted document text into page-aware token-budgeted chunks."""
    cleaned = (text or "").strip()
    if not cleaned:
        return []

    paragraphs = [p.strip() for p in cleaned.split("\n\n") if p.strip()]
    chunks: list[TextChunk] = []
    current = ""
    current_heading: str | None = None
    page_num = 1
    idx = 0

    for para in paragraphs:
        first_line = para.splitlines()[0].strip()
        if len(first_line) < 90 and (
            first_line.lower().startswith(("section ", "article ", "clause "))
            or first_line.startswith("#")
        ):
            current_heading = first_line.lstrip("# ").strip()

        if len(current) + len(para) + 2 > max_chars and current:
            chunks.append(
                TextChunk(
                    chunk_index=idx,
                    page_number=page_num,
                    section_heading=current_heading,
                    content=current.strip(),
                    token_count=max(1, len(current) // 4),
                )
            )
            idx += 1
            tail = current[-overlap_chars:] if len(current) > overlap_chars else current
            current = f"{tail}\n\n{para}"
            if idx % 2 == 0:
                page_num += 1
        else:
            current = f"{current}\n\n{para}" if current else para

    if current.strip():
        chunks.append(
            TextChunk(
                chunk_index=idx,
                page_number=page_num,
                section_heading=current_heading,
                content=current.strip(),
                token_count=max(1, len(current) // 4),
            )
        )

    return chunks
