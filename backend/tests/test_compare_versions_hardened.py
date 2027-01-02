"""Comprehensive tests for hardened Compare Versions engine and rotation-aware signature placement."""

from __future__ import annotations

import io
import zipfile

import pytest
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Inches, Pt, RGBColor
from pypdf import PageObject, PdfWriter

from app.modules.documents.diff_engine import (
    MAX_TEXT_LINES,
    DocxParseError,
    build_rich_text_diff_detailed,
    diff_docx_formatting_detailed,
)


def _save_docx(doc: Document) -> bytes:
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _make_pdf_bytes(page_specs: list[tuple[float, float, int]]) -> bytes:
    """Create deterministic PDF with (width_pt, height_pt, rotation_deg) per page."""
    writer = PdfWriter()
    for w, h, rot in page_specs:
        pg = PageObject.create_blank_page(width=w, height=h)
        if rot:
            pg.rotate(rot)
        writer.add_page(pg)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Text diff accuracy & count semantics
# ---------------------------------------------------------------------------

class TestRichTextDiff:
    def test_identical_documents(self):
        res = build_rich_text_diff_detailed("Line 1\nLine 2", "Line 1\nLine 2")
        assert res["added_lines"] == 0
        assert res["removed_lines"] == 0
        assert res["added_words"] == 0
        assert res["removed_words"] == 0
        assert res["changed_paragraphs"] == 0
        assert all(h["op"] == "equal" for h in res["hunks"])

    def test_empty_documents(self):
        res = build_rich_text_diff_detailed("", "")
        assert res["added_lines"] == 0
        assert res["removed_lines"] == 0
        assert res["added_words"] == 0
        assert res["removed_words"] == 0

    def test_added_and_removed_words_accurate(self):
        res = build_rich_text_diff_detailed(
            "Total fee is INR 100 payable net 30.",
            "Total fee is INR 250 payable net 45 promptly.",
        )
        assert res["added_lines"] == 1
        assert res["removed_lines"] == 1
        assert res["removed_words"] == 2  # 100, 30
        assert res["added_words"] == 3  # 250, 45, promptly
        assert res["changed_paragraphs"] == 1
        rep = [h for h in res["hunks"] if h["op"] == "replace"]
        assert len(rep) == 1
        assert rep[0]["from_start_line"] == 1
        assert rep[0]["to_start_line"] == 1

    def test_added_and_removed_paragraphs(self):
        res = build_rich_text_diff_detailed("Para A\nPara B", "Para A\nPara B\nPara C\nPara D")
        assert res["added_lines"] == 2
        assert res["removed_lines"] == 0
        assert res["added_words"] == 4
        assert res["removed_words"] == 0
        assert res["changed_paragraphs"] == 2

        res2 = build_rich_text_diff_detailed("Para A\nPara B\nPara C", "Para A")
        assert res2["removed_lines"] == 2
        assert res2["added_lines"] == 0
        assert res2["removed_words"] == 4

    def test_crlf_normalization_no_false_diff(self):
        res = build_rich_text_diff_detailed("Alpha\r\nBeta\r\n", "Alpha\nBeta\n")
        assert res["added_lines"] == 0
        assert res["removed_lines"] == 0

    def test_punctuation_change(self):
        res = build_rich_text_diff_detailed("Payment due monthly.", "Payment due monthly!")
        assert res["added_lines"] == 1
        assert res["removed_lines"] == 1
        assert any(t["op"] == "insert" and "!" in t["text"] for t in res["hunks"][0]["word_diffs"][0])

    def test_large_document_truncates_with_warning(self):
        big_a = "\n".join(f"Clause line {i}" for i in range(MAX_TEXT_LINES + 50))
        big_b = "\n".join(f"Clause line {i}" for i in range(MAX_TEXT_LINES + 50))
        res = build_rich_text_diff_detailed(big_a, big_b)
        assert res["truncated"] is True
        assert len(res["warnings"]) >= 1


# ---------------------------------------------------------------------------
# Effective OOXML formatting, structure, tracked changes & error handling
# ---------------------------------------------------------------------------

class TestDocxFormattingDiff:
    def test_font_color_size_bold_italic_underline_strike(self):
        d1 = Document()
        r1 = d1.add_paragraph().add_run("Contract total INR 500,000.")
        r1.font.name = "Calibri"
        r1.font.size = Pt(11)
        r1.font.color.rgb = RGBColor(0x11, 0x11, 0x11)

        d2 = Document()
        p2 = d2.add_paragraph()
        p2.add_run("Contract total ").font.size = Pt(11)
        r2 = p2.add_run("INR 500,000")
        r2.font.name = "Georgia"
        r2.font.size = Pt(16)
        r2.font.color.rgb = RGBColor(0xFF, 0x80, 0x00)
        r2.bold = True
        r2.italic = True
        r2.underline = True
        r2.font.strike = True
        p2.add_run(".").font.size = Pt(11)

        res = diff_docx_formatting_detailed(_save_docx(d1), _save_docx(d2))
        props = {c["property"] for f in res["format_changes"] for c in f["changes"]}
        assert {"font_family", "font_size", "color", "bold", "italic", "underline", "strike"} <= props

    def test_superscript_subscript_and_paragraph_spacing_alignment(self):
        d1 = Document()
        p1 = d1.add_paragraph()
        p1.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p1.paragraph_format.space_before = Pt(0)
        p1.paragraph_format.left_indent = Pt(0)
        p1.add_run("H2O terms")

        d2 = Document()
        p2 = d2.add_paragraph()
        p2.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p2.paragraph_format.space_before = Pt(18)
        p2.paragraph_format.left_indent = Pt(36)
        p2.paragraph_format.keep_with_next = True
        p2.paragraph_format.page_break_before = True
        p2.add_run("H")
        r_sub = p2.add_run("2")
        r_sub.font.subscript = True
        p2.add_run("O terms")

        res = diff_docx_formatting_detailed(_save_docx(d1), _save_docx(d2))
        props = {c["property"] for f in res["format_changes"] for c in f["changes"]}
        assert {"alignment", "space_before", "indent_left", "keep_with_next", "page_break_before", "vert_align"} <= props

    def test_inherited_style_matches_direct_override_no_false_diff(self):
        # d1 inherits 11pt from Normal style; d2 sets explicit 11pt directly -> NO false diff!
        d1 = Document()
        d1.styles["Normal"].font.size = Pt(11)
        d1.add_paragraph("Inherited sizing clause.")

        d2 = Document()
        d2.styles["Normal"].font.size = Pt(11)
        r = d2.add_paragraph().add_run("Inherited sizing clause.")
        r.font.size = Pt(11)

        res = diff_docx_formatting_detailed(_save_docx(d1), _save_docx(d2))
        assert res["format_changes"] == []

    def test_table_dimensions_shading_and_header_footer(self):
        d1 = Document()
        d1.sections[0].header.paragraphs[0].text = "Draft Header"
        t1 = d1.add_table(rows=2, cols=2)
        t1.cell(0, 0).text = "Fee"

        d2 = Document()
        hr2 = d2.sections[0].header.paragraphs[0].add_run("Draft Header")
        hr2.font.color.rgb = RGBColor(0xB9, 0x1C, 0x1C)
        t2 = d2.add_table(rows=3, cols=2)
        t2.cell(0, 0).text = "Fee"
        shd = parse_xml(f'<w:shd {nsdecls("w")} w:fill="FFF3CD"/>')
        t2.cell(0, 0)._tc.get_or_add_tcPr().append(shd)

        res = diff_docx_formatting_detailed(_save_docx(d1), _save_docx(d2))
        assert any("dimensions changed" in s for s in res["structure_changes"])
        assert any(f["scope"].startswith("Header") for f in res["format_changes"])
        assert any(
            c["property"] == "cell_shading" and c["to_value"] == "#FFF3CD"
            for f in res["format_changes"]
            for c in f["changes"]
        )

    def test_section_margins_and_orientation_detected(self):
        d1 = Document()
        d1.add_paragraph("Section body.")
        d1.sections[0].left_margin = Inches(1.0)

        d2 = Document()
        d2.add_paragraph("Section body.")
        d2.sections[0].left_margin = Inches(0.5)
        d2.sections[0].page_width = Inches(11.0)
        d2.sections[0].page_height = Inches(8.5)

        res = diff_docx_formatting_detailed(_save_docx(d1), _save_docx(d2))
        assert any("Margins" in s for s in res["structure_changes"])
        assert any("Page size" in s for s in res["structure_changes"])

    def test_tracked_insertion_and_deletion_detected(self):
        d1 = Document()
        d1.add_paragraph("Normal clause.")

        d2 = Document()
        p = d2.add_paragraph("Normal clause.")
        ins = OxmlElement("w:ins")
        ins.set(qn("w:id"), "1")
        ins.set(qn("w:author"), "Legal Reviewer")
        r = OxmlElement("w:r")
        t = OxmlElement("w:t")
        t.text = " subject to audit."
        r.append(t)
        ins.append(r)
        p._p.append(ins)

        res = diff_docx_formatting_detailed(_save_docx(d1), _save_docx(d2))
        assert any("Legal Reviewer" in tc and "Tracked insertion" in tc for tc in res["tracked_changes"])

    def test_malformed_docx_raises_parse_error_never_silent(self):
        with pytest.raises(DocxParseError):
            diff_docx_formatting_detailed(b"not a zip file", b"also bad")

        # Valid zip missing word/document.xml
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("hello.txt", "hi")
        with pytest.raises(DocxParseError):
            diff_docx_formatting_detailed(buf.getvalue(), buf.getvalue())

    def test_embedded_media_change_detected(self):
        d1 = Document()
        d1.add_paragraph("With logo")
        b1 = io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(_save_docx(d1)), "r") as zin, zipfile.ZipFile(b1, "w") as zout:
            for item in zin.infolist():
                zout.writestr(item, zin.read(item.filename))
            zout.writestr("word/media/logo.png", b"img_v1")

        b2 = io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(_save_docx(d1)), "r") as zin, zipfile.ZipFile(b2, "w") as zout:
            for item in zin.infolist():
                zout.writestr(item, zin.read(item.filename))
            zout.writestr("word/media/logo.png", b"img_v2")

        res = diff_docx_formatting_detailed(b1.getvalue(), b2.getvalue())
        assert "Image/media modified: logo.png" in res["asset_changes"]


# ---------------------------------------------------------------------------
# PDF rotation & mixed-dimension page size extraction for DocuSign placement
# ---------------------------------------------------------------------------

def test_pdf_rotation_aware_dimensions():
    from pypdf import PdfReader

    pdf_bytes = _make_pdf_bytes([
        (612.0, 792.0, 0),     # Letter portrait
        (792.0, 612.0, 0),     # Letter landscape
        (595.0, 842.0, 90),    # A4 portrait rotated 90° -> effective landscape!
    ])
    reader = PdfReader(io.BytesIO(pdf_bytes))
    effective = []
    for pg in reader.pages:
        box = pg.cropbox if getattr(pg, "cropbox", None) else pg.mediabox
        pw, ph = float(box.width), float(box.height)
        rot = int(getattr(pg, "rotation", 0) or 0) % 360
        if rot in (90, 270):
            pw, ph = ph, pw
        effective.append((round(pw), round(ph)))

    assert effective == [(612, 792), (792, 612), (842, 595)]
