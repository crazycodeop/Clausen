import difflib
import hashlib
import io

from docx import Document as DocxDocument
from pypdf import PdfReader

from app.core.config import settings


def compute_sha256(data: bytes) -> str:
    """Compute hex SHA-256 checksum of raw file bytes."""
    return hashlib.sha256(data).hexdigest()


def extract_text_and_pages(
    data: bytes, mime_type: str, filename: str
) -> tuple[str, int | None, bool]:
    """Extract text and page count from PDF, DOCX, or plain text with optional OCR fallback."""
    lowered_name = filename.lower()

    if mime_type == "application/pdf" or lowered_name.endswith(".pdf"):
        reader = PdfReader(io.BytesIO(data))
        pages = len(reader.pages)
        extracted_parts = [(page.extract_text() or "").strip() for page in reader.pages]
        text = "\n\n".join(part for part in extracted_parts if part).strip()
        ocr_applied = False

        if len(text) < 20 and settings.capability_heavy_doc_processing:
            try:
                import pytesseract
                from pdf2image import convert_from_bytes

                images = convert_from_bytes(data, first_page=1, last_page=min(pages, 10))
                ocr_chunks = [pytesseract.image_to_string(img).strip() for img in images]
                ocr_text = "\n\n".join(c for c in ocr_chunks if c).strip()
                if ocr_text:
                    text = ocr_text
                    ocr_applied = True
            except Exception:
                # OCR binaries may be absent in lightweight api container; leave extracted text
                pass
        return text, pages, ocr_applied

    if (
        mime_type == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        or lowered_name.endswith(".docx")
    ):
        doc = DocxDocument(io.BytesIO(data))
        paragraphs = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
        for table in doc.tables:
            for row in table.rows:
                row_text = " | ".join(cell.text.strip() for cell in row.cells if cell.text.strip())
                if row_text:
                    paragraphs.append(row_text)
        return "\n".join(paragraphs), None, False

    if mime_type.startswith("text/") or lowered_name.endswith((".txt", ".md", ".csv", ".json")):
        return data.decode("utf-8", errors="replace").strip(), 1, False

    if mime_type.startswith("image/") and settings.capability_heavy_doc_processing:
        try:
            import pytesseract
            from PIL import Image

            img = Image.open(io.BytesIO(data))
            return pytesseract.image_to_string(img).strip(), 1, True
        except Exception:
            return "", 1, False

    return "", None, False


def build_redline_diff(from_text: str, to_text: str) -> tuple[int, int, list[dict]]:
    """Compute structured line-level redline hunks between two document versions."""
    from_lines = (from_text or "").splitlines()
    to_lines = (to_text or "").splitlines()
    matcher = difflib.SequenceMatcher(None, from_lines, to_lines)

    hunks: list[dict] = []
    additions = 0
    deletions = 0

    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        f_slice = from_lines[i1:i2]
        t_slice = to_lines[j1:j2]
        if tag == "equal":
            hunks.append({"op": "equal", "from_lines": f_slice, "to_lines": t_slice})
        elif tag == "insert":
            additions += len(t_slice)
            hunks.append({"op": "insert", "from_lines": [], "to_lines": t_slice})
        elif tag == "delete":
            deletions += len(f_slice)
            hunks.append({"op": "delete", "from_lines": f_slice, "to_lines": []})
        elif tag == "replace":
            deletions += len(f_slice)
            additions += len(t_slice)
            hunks.append({"op": "delete", "from_lines": f_slice, "to_lines": []})
            hunks.append({"op": "insert", "from_lines": [], "to_lines": t_slice})

    return additions, deletions, hunks
