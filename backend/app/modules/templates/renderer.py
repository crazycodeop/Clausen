import html
import io
import re
from typing import Any

from docx import Document as DocxDocument
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

_PLACEHOLDER_RE = re.compile(r"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}")
_TAG_RE = re.compile(r"<[^>]+>")


def extract_placeholders(text: str) -> list[str]:
    """Extract ordered unique {{placeholder}} variable keys."""
    return list(dict.fromkeys(_PLACEHOLDER_RE.findall(text or "")))


def extract_placeholders_from_docx(data: bytes) -> tuple[list[str], str]:
    """Extract placeholders and readable text across DOCX paragraphs, tables, and headers."""
    doc = DocxDocument(io.BytesIO(data))
    chunks: list[str] = []
    for p in doc.paragraphs:
        if p.text:
            chunks.append(p.text)
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                if cell.text:
                    chunks.append(cell.text)
    for section in doc.sections:
        for p in section.header.paragraphs:
            if p.text:
                chunks.append(p.text)
        for p in section.footer.paragraphs:
            if p.text:
                chunks.append(p.text)
    full_text = "\n".join(chunks)
    return extract_placeholders(full_text), full_text


def tiptap_json_to_text(node: dict[str, Any] | list | str | None) -> str:
    """Convert TipTap ProseMirror JSON tree into clean paragraph-separated plain text."""
    if node is None:
        return ""
    if isinstance(node, str):
        return node
    if isinstance(node, list):
        return "".join(tiptap_json_to_text(child) for child in node)

    node_type = node.get("type", "")
    if node_type == "text":
        return node.get("text", "")
    if node_type == "hardBreak":
        return "\n"

    children_text = "".join(tiptap_json_to_text(c) for c in node.get("content", []))
    if node_type in ("paragraph", "heading", "blockquote", "listItem"):
        return f"{children_text}\n"
    return children_text


def tiptap_json_to_html(node: dict[str, Any] | list | str | None) -> str:
    """Convert TipTap JSON into clean escaped HTML."""
    if node is None:
        return ""
    if isinstance(node, str):
        return html.escape(node)
    if isinstance(node, list):
        return "".join(tiptap_json_to_html(c) for c in node)

    node_type = node.get("type", "")
    if node_type == "text":
        text = html.escape(node.get("text", ""))
        for mark in node.get("marks", []):
            mtype = mark.get("type")
            if mtype == "bold":
                text = f"<strong>{text}</strong>"
            elif mtype == "italic":
                text = f"<em>{text}</em>"
        return text
    if node_type == "hardBreak":
        return "<br/>"

    inner = "".join(tiptap_json_to_html(c) for c in node.get("content", []))
    if node_type == "heading":
        level = min(4, max(1, int(node.get("attrs", {}).get("level", 2))))
        return f"<h{level}>{inner}</h{level}>"
    if node_type == "paragraph":
        return f"<p>{inner}</p>"
    if node_type == "bulletList":
        return f"<ul>{inner}</ul>"
    if node_type == "orderedList":
        return f"<ol>{inner}</ol>"
    if node_type == "listItem":
        return f"<li>{inner}</li>"
    return inner


def substitute_variables(template_str: str, variables: dict[str, Any]) -> tuple[str, list[str]]:
    """Substitute {{key}} placeholders safely and return (rendered, missing_keys)."""
    missing: list[str] = []

    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        if key in variables and variables[key] is not None and str(variables[key]) != "":
            return str(variables[key])
        if key not in missing:
            missing.append(key)
        return f"[{key}]"

    return _PLACEHOLDER_RE.sub(_replace, template_str), missing


def html_to_plain_text(raw_html: str) -> str:
    text = re.sub(r"</(p|h[1-6]|li|div|tr)>", "\n", raw_html or "", flags=re.IGNORECASE)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.IGNORECASE)
    text = _TAG_RE.sub("", text)
    return html.unescape(text).strip()


def render_pdf_bytes(title: str, plain_text: str) -> bytes:
    """Render clean multi-page PDF bytes using ReportLab."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=LETTER, title=title)
    styles = getSampleStyleSheet()
    story = [Paragraph(html.escape(title), styles["Title"]), Spacer(1, 12)]

    for line in (plain_text or "").splitlines():
        cleaned = line.strip()
        if not cleaned:
            story.append(Spacer(1, 8))
        else:
            story.append(Paragraph(html.escape(cleaned), styles["Normal"]))
            story.append(Spacer(1, 4))

    doc.build(story)
    return buf.getvalue()


def render_docx_bytes(title: str, plain_text: str) -> bytes:
    """Render clean DOCX bytes using python-docx."""
    doc = DocxDocument()
    doc.add_heading(title, level=1)
    for line in (plain_text or "").splitlines():
        doc.add_paragraph(line)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
