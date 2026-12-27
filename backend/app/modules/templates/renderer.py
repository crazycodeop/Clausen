import base64
import html
import io
import re
from typing import Any

from docx import Document as DocxDocument
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls
from docx.shared import Inches, Pt, RGBColor
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import (
    HRFlowable,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from reportlab.platypus import Image as RLImage

_PLACEHOLDER_RE = re.compile(r"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}")
_TAG_RE = re.compile(r"<[^>]+>")
_HEX_COLOR_RE = re.compile(r"^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$")
_DATA_IMAGE_RE = re.compile(
    r"^data:image/(png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/=\s]+)$",
    re.IGNORECASE,
)
_MAX_EMBEDDED_IMAGE_BYTES = 4 * 1024 * 1024  # 4 MB safety cap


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


def _normalize_hex(val: str | None) -> str | None:
    if not val:
        return None
    m = _HEX_COLOR_RE.match(val.strip())
    if not m:
        return None
    raw = m.group(1)
    if len(raw) == 3:
        raw = "".join(c * 2 for c in raw)
    return raw.upper()


def _decode_data_image(src: str | None) -> bytes | None:
    if not src or not isinstance(src, str):
        return None
    m = _DATA_IMAGE_RE.match(src.strip())
    if not m:
        return None
    try:
        raw = base64.b64decode(m.group(2), validate=False)
    except Exception:
        return None
    if not raw or len(raw) > _MAX_EMBEDDED_IMAGE_BYTES:
        return None
    return raw


def _parse_font_size_pt(val: str | None) -> float | None:
    if not val:
        return None
    m = re.match(r"^\s*([0-9]+(?:\.[0-9]+)?)\s*(px|pt)?\s*$", str(val))
    if not m:
        return None
    num = float(m.group(1))
    unit = (m.group(2) or "px").lower()
    pt = num if unit == "pt" else num * 0.75
    return max(6.0, min(72.0, pt))


def _substitute_tiptap_json(
    node: dict[str, Any] | list | None, variables: dict[str, Any]
) -> dict[str, Any] | list | None:
    """Recursively substitute {{placeholder}} tokens inside TipTap text nodes."""
    if node is None:
        return None
    if isinstance(node, list):
        return [_substitute_tiptap_json(item, variables) for item in node]
    if not isinstance(node, dict):
        return node
    cloned = dict(node)
    if cloned.get("type") == "text" and isinstance(cloned.get("text"), str):
        cloned["text"], _ = substitute_variables(cloned["text"], variables)
    if isinstance(cloned.get("content"), list):
        cloned["content"] = [
            _substitute_tiptap_json(child, variables) for child in cloned["content"]
        ]
    return cloned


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
    if node_type == "pageBreak":
        return "\n--- PAGE BREAK ---\n"

    children_text = "".join(tiptap_json_to_text(c) for c in node.get("content", []))
    if node_type in ("paragraph", "heading", "blockquote", "listItem", "taskItem", "codeBlock"):
        return f"{children_text}\n"
    if node_type == "tableRow":
        cells = [tiptap_json_to_text(c).strip() for c in node.get("content", [])]
        return " | ".join(cells) + "\n"
    return children_text


def tiptap_json_to_html(node: dict[str, Any] | list | str | None) -> str:
    """Convert TipTap JSON into clean escaped HTML supporting rich formatting."""
    if node is None:
        return ""
    if isinstance(node, str):
        return html.escape(node)
    if isinstance(node, list):
        return "".join(tiptap_json_to_html(c) for c in node)

    node_type = node.get("type", "")
    attrs = node.get("attrs") or {}
    if node_type == "text":
        text = html.escape(node.get("text", ""))
        for mark in node.get("marks", []):
            mtype = mark.get("type")
            mattrs = mark.get("attrs") or {}
            if mtype == "bold":
                text = f"<strong>{text}</strong>"
            elif mtype == "italic":
                text = f"<em>{text}</em>"
            elif mtype == "underline":
                text = f"<u>{text}</u>"
            elif mtype == "strike":
                text = f"<s>{text}</s>"
            elif mtype == "superscript":
                text = f"<sup>{text}</sup>"
            elif mtype == "subscript":
                text = f"<sub>{text}</sub>"
            elif mtype == "code":
                text = f"<code>{text}</code>"
            elif mtype == "link":
                href = str(mattrs.get("href") or "")
                if href.startswith(("http://", "https://", "mailto:")):
                    text = f'<a href="{html.escape(href)}">{text}</a>'
            elif mtype == "highlight":
                bg = _normalize_hex(mattrs.get("color")) or "FEF08A"
                text = f'<mark style="background-color:#{bg}">{text}</mark>'
            elif mtype == "textStyle":
                styles: list[str] = []
                color = _normalize_hex(mattrs.get("color"))
                if color:
                    styles.append(f"color:#{color}")
                if mattrs.get("fontFamily"):
                    styles.append(f"font-family:{html.escape(str(mattrs['fontFamily']))}")
                if mattrs.get("fontSize"):
                    styles.append(f"font-size:{html.escape(str(mattrs['fontSize']))}")
                if styles:
                    text = f'<span style="{";".join(styles)}">{text}</span>'
        return text
    if node_type == "hardBreak":
        return "<br/>"
    if node_type == "horizontalRule":
        return "<hr/>"
    if node_type == "pageBreak":
        return '<div class="tiptap-page-break"><span>Page Break</span></div>'
    if node_type == "image":
        src = str(attrs.get("src") or "")
        alt = html.escape(str(attrs.get("alt") or ""))
        width = html.escape(str(attrs.get("width") or "100%"))
        if src.startswith("data:image/") or src.startswith(("http://", "https://")):
            return f'<img src="{html.escape(src)}" alt="{alt}" style="max-width:{width}" />'
        return ""

    inner = "".join(tiptap_json_to_html(c) for c in node.get("content", []))
    align = attrs.get("textAlign")
    align_style = (
        f' style="text-align:{html.escape(str(align))}"'
        if align in ("left", "center", "right", "justify")
        else ""
    )
    if node_type == "heading":
        level = min(4, max(1, int(attrs.get("level", 2))))
        return f"<h{level}{align_style}>{inner}</h{level}>"
    if node_type == "paragraph":
        return f"<p{align_style}>{inner}</p>"
    if node_type == "blockquote":
        return f"<blockquote>{inner}</blockquote>"
    if node_type == "codeBlock":
        return f"<pre><code>{inner}</code></pre>"
    if node_type == "bulletList":
        return f"<ul>{inner}</ul>"
    if node_type == "orderedList":
        return f"<ol>{inner}</ol>"
    if node_type == "taskList":
        return f'<ul data-type="taskList">{inner}</ul>'
    if node_type == "taskItem":
        checked = "☑ " if attrs.get("checked") else "☐ "
        return f"<li>{checked}{inner}</li>"
    if node_type == "listItem":
        return f"<li>{inner}</li>"
    if node_type == "table":
        return f"<table><tbody>{inner}</tbody></table>"
    if node_type == "tableRow":
        return f"<tr>{inner}</tr>"
    if node_type == "tableHeader":
        return f"<th>{inner}</th>"
    if node_type == "tableCell":
        return f"<td>{inner}</td>"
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


def _docx_align(align: str | None):
    return {
        "center": WD_ALIGN_PARAGRAPH.CENTER,
        "right": WD_ALIGN_PARAGRAPH.RIGHT,
        "justify": WD_ALIGN_PARAGRAPH.JUSTIFY,
    }.get(str(align or ""), WD_ALIGN_PARAGRAPH.LEFT)


def _apply_docx_runs(paragraph, children: list[dict[str, Any]], *, default_bold: bool = False):
    for child in children or []:
        ctype = child.get("type")
        if ctype == "hardBreak":
            paragraph.add_run("\n")
            continue
        if ctype == "image":
            raw = _decode_data_image((child.get("attrs") or {}).get("src"))
            if raw:
                width_str = str((child.get("attrs") or {}).get("width") or "")
                inches = 5.5
                if width_str.endswith("%"):
                    try:
                        inches = max(1.0, min(6.5, 6.5 * (float(width_str[:-1]) / 100.0)))
                    except ValueError:
                        inches = 5.5
                paragraph.add_run().add_picture(io.BytesIO(raw), width=Inches(inches))
            continue
        if ctype != "text":
            continue

        run = paragraph.add_run(child.get("text", ""))
        if default_bold:
            run.bold = True
        for mark in child.get("marks") or []:
            mtype = mark.get("type")
            mattrs = mark.get("attrs") or {}
            if mtype == "bold":
                run.bold = True
            elif mtype == "italic":
                run.italic = True
            elif mtype == "underline":
                run.underline = True
            elif mtype == "strike":
                run.font.strike = True
            elif mtype == "superscript":
                run.font.superscript = True
            elif mtype == "subscript":
                run.font.subscript = True
            elif mtype == "code":
                run.font.name = "Courier New"
            elif mtype == "textStyle":
                hex_c = _normalize_hex(mattrs.get("color"))
                if hex_c:
                    run.font.color.rgb = RGBColor.from_string(hex_c)
                if mattrs.get("fontFamily"):
                    run.font.name = str(mattrs["fontFamily"]).split(",")[0].strip(" \"'")
                pt = _parse_font_size_pt(mattrs.get("fontSize"))
                if pt:
                    run.font.size = Pt(pt)


def _set_docx_table_borders(table) -> None:
    tblPr = table._tbl.tblPr
    borders = parse_xml(
        f"<w:tblBorders {nsdecls('w')}>"
        '<w:top w:val="single" w:sz="4" w:space="0" w:color="CFCBC4"/>'
        '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="CFCBC4"/>'
        '<w:left w:val="single" w:sz="4" w:space="0" w:color="CFCBC4"/>'
        '<w:right w:val="single" w:sz="4" w:space="0" w:color="CFCBC4"/>'
        '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="CFCBC4"/>'
        '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="CFCBC4"/>'
        "</w:tblBorders>"
    )
    tblPr.append(borders)


def _render_tiptap_node_docx(doc: DocxDocument, node: dict[str, Any]) -> None:
    ntype = node.get("type")
    attrs = node.get("attrs") or {}
    children = node.get("content") or []

    if ntype == "heading":
        level = min(4, max(1, int(attrs.get("level", 2))))
        p = doc.add_heading("", level=level)
        p.alignment = _docx_align(attrs.get("textAlign"))
        _apply_docx_runs(p, children)
    elif ntype == "paragraph":
        p = doc.add_paragraph()
        p.alignment = _docx_align(attrs.get("textAlign"))
        _apply_docx_runs(p, children)
    elif ntype == "pageBreak":
        doc.add_page_break()
    elif ntype == "horizontalRule":
        p = doc.add_paragraph()
        pPr = p._p.get_or_add_pPr()
        pPr.append(
            parse_xml(
                f"<w:pBdr {nsdecls('w')}>"
                '<w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBAB0"/>'
                "</w:pBdr>"
            )
        )
    elif ntype == "image":
        raw = _decode_data_image(attrs.get("src"))
        if raw:
            p = doc.add_paragraph()
            p.alignment = _docx_align(attrs.get("textAlign"))
            width_str = str(attrs.get("width") or "")
            inches = 5.5
            if width_str.endswith("%"):
                try:
                    inches = max(1.0, min(6.5, 6.5 * (float(width_str[:-1]) / 100.0)))
                except ValueError:
                    inches = 5.5
            p.add_run().add_picture(io.BytesIO(raw), width=Inches(inches))
    elif ntype == "blockquote":
        for child in children:
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Inches(0.4)
            _apply_docx_runs(p, child.get("content") or [])
    elif ntype == "codeBlock":
        p = doc.add_paragraph()
        r = p.add_run(tiptap_json_to_text(node).rstrip("\n"))
        r.font.name = "Courier New"
        r.font.size = Pt(9)
    elif ntype in ("bulletList", "orderedList", "taskList"):
        style = (
            "List Bullet"
            if ntype == "bulletList"
            else ("List Number" if ntype == "orderedList" else None)
        )
        for item in children:
            item_attrs = item.get("attrs") or {}
            prefix = ("☑ " if item_attrs.get("checked") else "☐ ") if ntype == "taskList" else ""
            for idx, sub in enumerate(item.get("content") or []):
                if sub.get("type") == "paragraph":
                    p = doc.add_paragraph(style=style) if style else doc.add_paragraph()
                    if prefix and idx == 0:
                        p.add_run(prefix)
                    _apply_docx_runs(p, sub.get("content") or [])
                else:
                    _render_tiptap_node_docx(doc, sub)
    elif ntype == "table":
        rows = [r for r in children if r.get("type") == "tableRow"]
        if not rows:
            return
        max_cols = max(len(r.get("content") or []) for r in rows)
        if max_cols == 0:
            return
        table = doc.add_table(rows=len(rows), cols=max_cols)
        table.alignment = WD_TABLE_ALIGNMENT.CENTER
        _set_docx_table_borders(table)
        for r_idx, row in enumerate(rows):
            for c_idx, cell_node in enumerate(row.get("content") or []):
                cell = table.cell(r_idx, c_idx)
                is_header = cell_node.get("type") == "tableHeader"
                if is_header:
                    cell._tc.get_or_add_tcPr().append(
                        parse_xml(f'<w:shd {nsdecls("w")} w:fill="F4F2EE"/>')
                    )
                cell_blocks = cell_node.get("content") or []
                for b_idx, block in enumerate(cell_blocks):
                    p = cell.paragraphs[0] if b_idx == 0 else cell.add_paragraph()
                    p.alignment = _docx_align((block.get("attrs") or {}).get("textAlign"))
                    _apply_docx_runs(p, block.get("content") or [], default_bold=is_header)
        doc.add_paragraph()


def render_tiptap_docx_bytes(
    title: str, content_json: dict[str, Any], variables: dict[str, Any] | None = None
) -> bytes:
    """Render TipTap rich JSON directly into a formatted Microsoft Word DOCX."""
    doc = DocxDocument()
    for section in doc.sections:
        section.top_margin = Inches(0.8)
        section.bottom_margin = Inches(0.8)
        section.left_margin = Inches(0.85)
        section.right_margin = Inches(0.85)

    resolved = (
        _substitute_tiptap_json(content_json, variables) if variables is not None else content_json
    ) or {}
    nodes = resolved.get("content") if isinstance(resolved, dict) else []
    if not nodes:
        doc.add_heading(title, level=1)
    else:
        for node in nodes:
            _render_tiptap_node_docx(doc, node)

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _rl_inline_markup(children: list[dict[str, Any]]) -> str:
    parts: list[str] = []
    for child in children or []:
        ctype = child.get("type")
        if ctype == "hardBreak":
            parts.append("<br/>")
            continue
        if ctype != "text":
            continue
        text = html.escape(child.get("text", ""))
        for mark in child.get("marks") or []:
            mtype = mark.get("type")
            mattrs = mark.get("attrs") or {}
            if mtype == "bold":
                text = f"<b>{text}</b>"
            elif mtype == "italic":
                text = f"<i>{text}</i>"
            elif mtype == "underline":
                text = f"<u>{text}</u>"
            elif mtype == "strike":
                text = f"<strike>{text}</strike>"
            elif mtype == "superscript":
                text = f"<super>{text}</super>"
            elif mtype == "subscript":
                text = f"<sub>{text}</sub>"
            elif mtype == "code":
                text = f'<font name="Courier">{text}</font>'
            elif mtype == "textStyle":
                hex_c = _normalize_hex(mattrs.get("color"))
                if hex_c:
                    text = f'<font color="#{hex_c}">{text}</font>'
        parts.append(text)
    return "".join(parts)


def _rl_align(align: str | None) -> int:
    return {
        "center": TA_CENTER,
        "right": TA_RIGHT,
        "justify": TA_JUSTIFY,
    }.get(str(align or ""), TA_LEFT)


def _render_tiptap_node_pdf(story: list[Any], node: dict[str, Any], styles) -> None:
    ntype = node.get("type")
    attrs = node.get("attrs") or {}
    children = node.get("content") or []

    if ntype == "heading":
        level = min(4, max(1, int(attrs.get("level", 2))))
        base = styles[f"Heading{min(level, 3)}"]
        st = ParagraphStyle(
            f"h{level}_{id(node)}",
            parent=base,
            alignment=_rl_align(attrs.get("textAlign")),
        )
        story.append(Paragraph(_rl_inline_markup(children), st))
        story.append(Spacer(1, 6))
    elif ntype == "paragraph":
        st = ParagraphStyle(
            f"p_{id(node)}",
            parent=styles["Normal"],
            alignment=_rl_align(attrs.get("textAlign")),
        )
        markup = _rl_inline_markup(children) or "&nbsp;"
        story.append(Paragraph(markup, st))
        story.append(Spacer(1, 5))
    elif ntype == "pageBreak":
        story.append(PageBreak())
    elif ntype == "horizontalRule":
        story.append(Spacer(1, 6))
        story.append(HRFlowable(width="100%", thickness=0.75, color=colors.HexColor("#BFBAB0")))
        story.append(Spacer(1, 6))
    elif ntype == "image":
        raw = _decode_data_image(attrs.get("src"))
        if raw:
            try:
                img = RLImage(io.BytesIO(raw))
                max_w = 6.5 * 72
                if img.drawWidth > max_w:
                    scale = max_w / img.drawWidth
                    img.drawWidth *= scale
                    img.drawHeight *= scale
                story.append(img)
                story.append(Spacer(1, 8))
            except Exception:
                pass
    elif ntype == "blockquote":
        st = ParagraphStyle(
            f"bq_{id(node)}",
            parent=styles["Italic"],
            leftIndent=18,
            textColor=colors.HexColor("#555555"),
        )
        for child in children:
            story.append(Paragraph(_rl_inline_markup(child.get("content") or []), st))
            story.append(Spacer(1, 4))
    elif ntype in ("bulletList", "orderedList", "taskList"):
        for idx, item in enumerate(children, start=1):
            item_attrs = item.get("attrs") or {}
            marker = (
                "•"
                if ntype == "bulletList"
                else (
                    f"{idx}."
                    if ntype == "orderedList"
                    else ("[x]" if item_attrs.get("checked") else "[ ]")
                )
            )
            st = ParagraphStyle(f"li_{id(item)}", parent=styles["Normal"], leftIndent=18)
            for sub in item.get("content") or []:
                if sub.get("type") == "paragraph":
                    story.append(
                        Paragraph(f"{marker} {_rl_inline_markup(sub.get('content') or [])}", st)
                    )
                    story.append(Spacer(1, 3))
    elif ntype == "table":
        rows = [r for r in children if r.get("type") == "tableRow"]
        if not rows:
            return
        data: list[list[Any]] = []
        has_header = False
        for r_idx, row in enumerate(rows):
            row_cells: list[Any] = []
            for cell in row.get("content") or []:
                if r_idx == 0 and cell.get("type") == "tableHeader":
                    has_header = True
                cell_text = "<br/>".join(
                    _rl_inline_markup(b.get("content") or [])
                    for b in (cell.get("content") or [])
                    if b.get("type") == "paragraph"
                )
                row_cells.append(Paragraph(cell_text or "&nbsp;", styles["Normal"]))
            data.append(row_cells)
        tbl = Table(data, repeatRows=1 if has_header else 0)
        ts = [
            ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CFCBC4")),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 6),
            ("RIGHTPADDING", (0, 0), (-1, -1), 6),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ]
        if has_header:
            ts.append(("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F4F2EE")))
        tbl.setStyle(TableStyle(ts))
        story.append(tbl)
        story.append(Spacer(1, 8))


def render_tiptap_pdf_bytes(
    title: str, content_json: dict[str, Any], variables: dict[str, Any] | None = None
) -> bytes:
    """Render TipTap rich JSON directly into a formatted multi-page PDF."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=LETTER, title=title)
    styles = getSampleStyleSheet()
    story: list[Any] = []

    resolved = (
        _substitute_tiptap_json(content_json, variables) if variables is not None else content_json
    ) or {}
    nodes = resolved.get("content") if isinstance(resolved, dict) else []
    if not nodes:
        story.append(Paragraph(html.escape(title), styles["Title"]))
    else:
        for node in nodes:
            _render_tiptap_node_pdf(story, node, styles)

    if not story:
        story.append(Spacer(1, 12))
    doc.build(story)
    return buf.getvalue()


def render_pdf_bytes(title: str, plain_text: str) -> bytes:
    """Render clean multi-page PDF bytes using ReportLab."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=LETTER, title=title)
    styles = getSampleStyleSheet()
    story = [Paragraph(html.escape(title), styles["Title"]), Spacer(1, 12)]

    for line in (plain_text or "").splitlines():
        cleaned = line.strip()
        if cleaned == "--- PAGE BREAK ---":
            story.append(PageBreak())
        elif not cleaned:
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
        if line.strip() == "--- PAGE BREAK ---":
            doc.add_page_break()
        else:
            doc.add_paragraph(line)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
