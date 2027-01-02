"""Deterministic regression tests for all 10 visual/structural comparison scenarios."""

from __future__ import annotations

import io

from docx import Document
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls
from docx.shared import Inches, Pt, RGBColor

from app.modules.documents.diff_engine import (
    build_rich_text_diff_detailed,
    diff_docx_formatting_detailed,
)


def _docx_bytes(doc: Document) -> bytes:
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def test_scenario_1_table_font_size_leaves_following_paragraphs_unchanged():
    d1 = Document()
    t1 = d1.add_table(rows=1, cols=2)
    r1 = t1.cell(0, 0).paragraphs[0].add_run("Client")
    r1.font.size = Pt(9.5)
    t1.cell(0, 1).paragraphs[0].add_run("CLN").font.size = Pt(9.5)
    d1.add_paragraph("Unchanged clause following the table.")

    d2 = Document()
    t2 = d2.add_table(rows=1, cols=2)
    r2 = t2.cell(0, 0).paragraphs[0].add_run("Client")
    r2.font.size = Pt(14)
    t2.cell(0, 1).paragraphs[0].add_run("CLN").font.size = Pt(14)
    d2.add_paragraph("Unchanged clause following the table.")

    fmt = diff_docx_formatting_detailed(_docx_bytes(d1), _docx_bytes(d2))
    assert len(fmt["format_changes"]) == 2
    assert all("Table" in f["scope"] for f in fmt["format_changes"])
    assert not any("Unchanged clause" in f["snippet"] for f in fmt["format_changes"])


def test_scenario_2_table_row_height_change_isolated_to_table():
    d1 = Document()
    t1 = d1.add_table(rows=1, cols=1)
    t1.rows[0].height = Pt(18)
    t1.cell(0, 0).text = "Header"
    d1.add_paragraph("Following paragraph.")

    d2 = Document()
    t2 = d2.add_table(rows=1, cols=1)
    t2.rows[0].height = Pt(48)
    t2.cell(0, 0).text = "Header"
    d2.add_paragraph("Following paragraph.")

    fmt = diff_docx_formatting_detailed(_docx_bytes(d1), _docx_bytes(d2))
    assert any(c["property"] == "row_height" for f in fmt["format_changes"] for c in f["changes"])
    assert not any("Following paragraph" in f["snippet"] for f in fmt["format_changes"])


def test_scenario_3_font_color_only():
    d1 = Document()
    r1 = d1.add_paragraph().add_run("Liability cap applies.")
    r1.font.color.rgb = RGBColor(0x1F, 0x1E, 0x1C)

    d2 = Document()
    r2 = d2.add_paragraph().add_run("Liability cap applies.")
    r2.font.color.rgb = RGBColor(0xFF, 0x80, 0x00)

    fmt = diff_docx_formatting_detailed(_docx_bytes(d1), _docx_bytes(d2))
    assert len(fmt["format_changes"]) == 1
    assert fmt["format_changes"][0]["changes"][0]["property"] == "color"
    assert fmt["format_changes"][0]["changes"][0]["to_value"] == "#FF8000"


def test_scenario_4_paragraph_spacing_change():
    d1 = Document()
    p1 = d1.add_paragraph("Clause One")
    p1.paragraph_format.space_after = Pt(6)
    d1.add_paragraph("Clause Two")

    d2 = Document()
    p2 = d2.add_paragraph("Clause One")
    p2.paragraph_format.space_after = Pt(24)
    d2.add_paragraph("Clause Two")

    fmt = diff_docx_formatting_detailed(_docx_bytes(d1), _docx_bytes(d2))
    assert len(fmt["format_changes"]) == 1
    assert fmt["format_changes"][0]["snippet"] == "Clause One"
    assert fmt["format_changes"][0]["changes"][0]["property"] == "space_after"


def test_scenario_5_and_6_add_and_remove_paragraph():
    txt_a = "First clause.\nLast clause."
    txt_b = "First clause.\nInserted middle clause.\nLast clause."
    add_res = build_rich_text_diff_detailed(txt_a, txt_b)
    assert add_res["added_lines"] == 1 and add_res["removed_lines"] == 0
    assert add_res["added_words"] == 3 and add_res["removed_words"] == 0

    rem_res = build_rich_text_diff_detailed(txt_b, txt_a)
    assert rem_res["removed_lines"] == 1 and rem_res["added_lines"] == 0
    assert rem_res["removed_words"] == 3 and rem_res["added_words"] == 0


def test_scenario_7_table_cell_text_change():
    res = build_rich_text_diff_detailed("Total Fee | INR 500", "Total Fee | INR 750")
    assert res["added_lines"] == 1 and res["removed_lines"] == 1
    assert res["removed_words"] == 1 and res["added_words"] == 1


def test_scenario_8_table_column_width_change():
    d1 = Document()
    t1 = d1.add_table(rows=1, cols=2)
    t1.cell(0, 0).width = Inches(1.5)
    t1.cell(0, 0).text = "Key"

    d2 = Document()
    t2 = d2.add_table(rows=1, cols=2)
    t2.cell(0, 0).width = Inches(3.5)
    t2.cell(0, 0).text = "Key"

    fmt = diff_docx_formatting_detailed(_docx_bytes(d1), _docx_bytes(d2))
    assert any(c["property"] == "cell_width" for f in fmt["format_changes"] for c in f["changes"])


def test_scenario_9_page_layout_change_detected():
    d1 = Document()
    d1.add_paragraph("Body text.")
    d1.sections[0].page_width = Inches(8.5)
    d1.sections[0].page_height = Inches(11.0)

    d2 = Document()
    d2.add_paragraph("Body text.")
    d2.sections[0].page_width = Inches(11.0)
    d2.sections[0].page_height = Inches(8.5)

    fmt = diff_docx_formatting_detailed(_docx_bytes(d1), _docx_bytes(d2))
    assert any("Page size" in s for s in fmt["structure_changes"])
    assert fmt["format_changes"] == []


def test_scenario_10_identical_documents_zero_false_positives():
    d1 = Document()
    d1.add_paragraph("Identical agreement text.")
    raw = _docx_bytes(d1)
    fmt = diff_docx_formatting_detailed(raw, raw)
    assert fmt["format_changes"] == []
    assert fmt["structure_changes"] == []
    assert fmt["tracked_changes"] == []
    assert fmt["asset_changes"] == []
