"""Hardened document comparison engine: word/line text diff + effective OOXML formatting & structure diff."""

from __future__ import annotations

import difflib
import hashlib
import io
import re
import zipfile
from typing import Any

from lxml import etree

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
NS = {"w": W_NS}

_WORD_RE = re.compile(r"\S+|\s+")
_TOKEN_WORD_RE = re.compile(r"\w+(?:['’-]\w+)*", re.UNICODE)

MAX_DOCX_BYTES = 50 * 1024 * 1024  # 50 MB safety cap
MAX_TEXT_LINES = 8000
MAX_FORMAT_FINDINGS = 400

_FORMAT_LABELS = {
    "color": "Font color",
    "font_size": "Font size",
    "font_family": "Font family",
    "bold": "Bold",
    "italic": "Italic",
    "underline": "Underline",
    "strike": "Strikethrough",
    "highlight": "Highlight",
    "shading": "Background shading",
    "vert_align": "Vertical script",
    "caps": "All caps",
    "char_style": "Character style",
    "alignment": "Alignment",
    "indent_left": "Left indent",
    "indent_right": "Right indent",
    "indent_first_line": "First-line indent",
    "space_before": "Space before",
    "space_after": "Space after",
    "line_spacing": "Line spacing",
    "keep_with_next": "Keep with next",
    "page_break_before": "Page break before",
    "p_borders": "Paragraph borders",
    "list_format": "List numbering",
    "cell_shading": "Cell shading",
    "cell_borders": "Cell borders",
    "cell_width": "Cell width",
    "cell_valign": "Cell vertical align",
    "cell_merge": "Merged cell span",
    "row_height": "Row height",
}


class DocxParseError(ValueError):
    """Raised when a DOCX archive cannot be safely parsed for comparison."""


def _w(tag: str) -> str:
    return f"{{{W_NS}}}{tag}"


def _bool_prop(parent: etree._Element | None, tag: str) -> bool | None:
    if parent is None:
        return None
    el = parent.find(_w(tag))
    if el is None:
        return None
    val = (el.get(_w("val")) or "true").strip().lower()
    if val in ("0", "false", "off", "none"):
        return False
    return True


def _twips_to_pt(raw: str | None) -> str | None:
    if not raw:
        return None
    try:
        pts = float(raw) / 20.0
        return f"{int(pts)}pt" if pts.is_integer() else f"{pts:.1f}pt"
    except ValueError:
        return None


def _normalize_color(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = raw.strip().lstrip("#").upper()
    if cleaned in ("AUTO", ""):
        return "auto"
    if re.fullmatch(r"[0-9A-F]{6}", cleaned):
        return f"#{cleaned}"
    return cleaned


def _summarize_borders(borders_el: etree._Element | None) -> str | None:
    if borders_el is None:
        return None
    parts: list[str] = []
    for side in ("top", "bottom", "left", "right", "between"):
        el = borders_el.find(_w(side))
        if el is None:
            continue
        val = (el.get(_w("val")) or "none").strip().lower()
        if val in ("none", "nil"):
            continue
        sz = el.get(_w("sz")) or ""
        col = _normalize_color(el.get(_w("color"))) or ""
        desc = f"{side}:{val}"
        if sz:
            desc += f"({sz})"
        if col and col != "auto":
            desc += f" {col}"
        parts.append(desc)
    return ", ".join(parts) if parts else "none"


def _extract_rpr(rpr: etree._Element | None) -> dict[str, Any]:
    props: dict[str, Any] = {}
    if rpr is None:
        return props

    rstyle_el = rpr.find(_w("rStyle"))
    if rstyle_el is not None and rstyle_el.get(_w("val")):
        props["char_style"] = rstyle_el.get(_w("val")).strip()

    color_el = rpr.find(_w("color"))
    if color_el is not None:
        col = _normalize_color(color_el.get(_w("val")))
        if col is not None:
            props["color"] = col

    sz_el = rpr.find(_w("sz"))
    if sz_el is not None and sz_el.get(_w("val")):
        try:
            pts = float(sz_el.get(_w("val"))) / 2.0
            props["font_size"] = f"{int(pts)}pt" if pts.is_integer() else f"{pts:.1f}pt"
        except ValueError:
            pass

    rfonts = rpr.find(_w("rFonts"))
    if rfonts is not None:
        fam = (
            rfonts.get(_w("ascii"))
            or rfonts.get(_w("hAnsi"))
            or rfonts.get(_w("cs"))
        )
        if fam:
            props["font_family"] = fam.strip()

    for key, xml_tag in (("bold", "b"), ("italic", "i"), ("strike", "strike"), ("caps", "caps")):
        bval = _bool_prop(rpr, xml_tag)
        if bval is not None:
            props[key] = bval

    u_el = rpr.find(_w("u"))
    if u_el is not None:
        uval = (u_el.get(_w("val")) or "single").strip().lower()
        props["underline"] = uval not in ("none", "0", "false")

    hl_el = rpr.find(_w("highlight"))
    if hl_el is not None and hl_el.get(_w("val")):
        hval = hl_el.get(_w("val")).strip().lower()
        props["highlight"] = "none" if hval == "none" else hval

    shd_el = rpr.find(_w("shd"))
    if shd_el is not None:
        fill = _normalize_color(shd_el.get(_w("fill")))
        if fill and fill != "auto":
            props["shading"] = fill

    va_el = rpr.find(_w("vertAlign"))
    if va_el is not None and va_el.get(_w("val")):
        props["vert_align"] = va_el.get(_w("val")).strip().lower()

    return props


def _load_numbering_map(zf: zipfile.ZipFile) -> dict[tuple[str, str], str]:
    """Resolve (numId, ilvl) -> human label (e.g. 'decimal (L0)', 'bullet (L1)')."""
    if "word/numbering.xml" not in zf.namelist():
        return {}
    try:
        root = etree.fromstring(zf.read("word/numbering.xml"))
    except Exception:
        return {}

    abstract_levels: dict[str, dict[str, str]] = {}
    for ab in root.findall("w:abstractNum", namespaces=NS):
        ab_id = ab.get(_w("abstractNumId"))
        if not ab_id:
            continue
        lvl_map: dict[str, str] = {}
        for lvl in ab.findall("w:lvl", namespaces=NS):
            ilvl = lvl.get(_w("ilvl")) or "0"
            nf = lvl.find("w:numFmt", namespaces=NS)
            fmt = (nf.get(_w("val")) if nf is not None else "unknown") or "unknown"
            lvl_map[ilvl] = fmt
        abstract_levels[ab_id] = lvl_map

    result: dict[tuple[str, str], str] = {}
    for num in root.findall("w:num", namespaces=NS):
        num_id = num.get(_w("numId"))
        ab_ref = num.find("w:abstractNumId", namespaces=NS)
        if not num_id or ab_ref is None:
            continue
        ab_id = ab_ref.get(_w("val"))
        if ab_id not in abstract_levels:
            continue
        for ilvl, fmt in abstract_levels[ab_id].items():
            result[(num_id, ilvl)] = f"{fmt} (L{ilvl})"
    return result


def _extract_ppr(
    ppr: etree._Element | None, numbering_map: dict[tuple[str, str], str] | None = None
) -> dict[str, Any]:
    props: dict[str, Any] = {}
    if ppr is None:
        return props

    jc_el = ppr.find(_w("jc"))
    if jc_el is not None and jc_el.get(_w("val")):
        val = jc_el.get(_w("val")).strip().lower()
        props["alignment"] = {"both": "justify", "start": "left", "end": "right"}.get(val, val)

    ind_el = ppr.find(_w("ind"))
    if ind_el is not None:
        for attr, key in (
            ("left", "indent_left"),
            ("start", "indent_left"),
            ("right", "indent_right"),
            ("end", "indent_right"),
            ("firstLine", "indent_first_line"),
        ):
            pt = _twips_to_pt(ind_el.get(_w(attr)))
            if pt is not None:
                props[key] = pt
        hanging = _twips_to_pt(ind_el.get(_w("hanging")))
        if hanging is not None and "indent_first_line" not in props:
            props["indent_first_line"] = f"-{hanging}"

    spacing = ppr.find(_w("spacing"))
    if spacing is not None:
        for attr, key in (("before", "space_before"), ("after", "space_after")):
            pt = _twips_to_pt(spacing.get(_w(attr)))
            if pt is not None:
                props[key] = pt
        line_raw = spacing.get(_w("line"))
        line_rule = (spacing.get(_w("lineRule")) or "auto").strip().lower()
        if line_raw:
            try:
                num = float(line_raw)
                if line_rule == "auto":
                    mult = num / 240.0
                    props["line_spacing"] = f"{mult:.2f}".rstrip("0").rstrip(".") + "x"
                else:
                    pt = _twips_to_pt(line_raw)
                    if pt:
                        props["line_spacing"] = pt
            except ValueError:
                pass

    kwn = _bool_prop(ppr, "keepNext")
    if kwn is not None:
        props["keep_with_next"] = kwn

    pbb = _bool_prop(ppr, "pageBreakBefore")
    if pbb is not None:
        props["page_break_before"] = pbb

    pbdr = _summarize_borders(ppr.find(_w("pBdr")))
    if pbdr is not None:
        props["p_borders"] = pbdr

    num_pr = ppr.find(_w("numPr"))
    if num_pr is not None:
        num_id_el = num_pr.find(_w("numId"))
        ilvl_el = num_pr.find(_w("ilvl"))
        num_id = num_id_el.get(_w("val")) if num_id_el is not None else None
        ilvl = ilvl_el.get(_w("val")) if ilvl_el is not None else "0"
        if num_id and num_id != "0":
            label = (numbering_map or {}).get((num_id, ilvl))
            props["list_format"] = label or f"list #{num_id} (L{ilvl})"
        elif num_id == "0":
            props["list_format"] = "none"

    return props


def _load_styles_map(
    zf: zipfile.ZipFile,
    numbering_map: dict[tuple[str, str], str],
) -> tuple[dict[str, Any], dict[str, Any], dict[str, dict[str, Any]]]:
    """Return (default_rpr, default_ppr, resolved_styles_by_id)."""
    default_rpr: dict[str, Any] = {}
    default_ppr: dict[str, Any] = {}
    raw_styles: dict[str, dict[str, Any]] = {}

    if "word/styles.xml" not in zf.namelist():
        return default_rpr, default_ppr, {}

    try:
        root = etree.fromstring(zf.read("word/styles.xml"))
    except Exception:
        return default_rpr, default_ppr, {}

    dd_rpr = root.find(".//w:docDefaults/w:rPrDefault/w:rPr", namespaces=NS)
    if dd_rpr is not None:
        default_rpr = _extract_rpr(dd_rpr)

    dd_ppr = root.find(".//w:docDefaults/w:pPrDefault/w:pPr", namespaces=NS)
    if dd_ppr is not None:
        default_ppr = _extract_ppr(dd_ppr, numbering_map)

    for st in root.findall("w:style", namespaces=NS):
        sid = st.get(_w("styleId"))
        if not sid:
            continue
        based_el = st.find("w:basedOn", namespaces=NS)
        raw_styles[sid] = {
            "based_on": based_el.get(_w("val")) if based_el is not None else None,
            "rpr": _extract_rpr(st.find("w:rPr", namespaces=NS)),
            "ppr": _extract_ppr(st.find("w:pPr", namespaces=NS), numbering_map),
        }

    resolved: dict[str, dict[str, Any]] = {}

    def _resolve(sid: str, seen: set[str]) -> tuple[dict[str, Any], dict[str, Any]]:
        if sid in resolved:
            return resolved[sid]["rpr"], resolved[sid]["ppr"]
        if sid in seen or sid not in raw_styles:
            return {}, {}
        seen.add(sid)
        info = raw_styles[sid]
        base_rpr, base_ppr = (
            _resolve(info["based_on"], seen) if info["based_on"] else ({}, {})
        )
        merged_rpr = {**base_rpr, **info["rpr"]}
        merged_ppr = {**base_ppr, **info["ppr"]}
        resolved[sid] = {"rpr": merged_rpr, "ppr": merged_ppr}
        return merged_rpr, merged_ppr

    for sid in raw_styles:
        _resolve(sid, set())

    return default_rpr, default_ppr, resolved


def _run_text(run: etree._Element) -> str:
    parts: list[str] = []
    for child in run:
        tag = child.tag
        if tag in (_w("t"), _w("delText")) and child.text:
            parts.append(child.text)
        elif tag == _w("tab"):
            parts.append("\t")
        elif tag in (_w("br"), _w("cr")):
            parts.append(" ")
    return "".join(parts)


def _extract_sections(root: etree._Element) -> list[dict[str, str]]:
    """Extract page layout & section properties (size, orientation, margins)."""
    sections: list[dict[str, str]] = []
    for idx, sect in enumerate(root.findall(".//w:sectPr", namespaces=NS), start=1):
        pg_sz = sect.find(_w("pgSz"))
        pg_mar = sect.find(_w("pgMar"))
        info: dict[str, str] = {"section": f"Section {idx}"}
        if pg_sz is not None:
            w = _twips_to_pt(pg_sz.get(_w("w")))
            h = _twips_to_pt(pg_sz.get(_w("h")))
            orient = (pg_sz.get(_w("orient")) or "portrait").strip().lower()
            if w and h:
                info["page_size"] = f"{w} × {h} ({orient})"
        if pg_mar is not None:
            margins = []
            for side in ("top", "right", "bottom", "left"):
                val = _twips_to_pt(pg_mar.get(_w(side)))
                if val:
                    margins.append(f"{side} {val}")
            if margins:
                info["margins"] = ", ".join(margins)
        sections.append(info)
    return sections


def _extract_tracked_changes(root: etree._Element, scope_prefix: str) -> list[str]:
    items: list[str] = []
    for tag, label in (("ins", "Tracked insertion"), ("del", "Tracked deletion")):
        for el in root.findall(f".//w:{tag}", namespaces=NS):
            author = el.get(_w("author")) or "Unknown author"
            txt = "".join(t.text or "" for t in el.findall(".//w:t", namespaces=NS))
            txt += "".join(t.text or "" for t in el.findall(".//w:delText", namespaces=NS))
            txt = re.sub(r"\s+", " ", txt).strip()
            if txt:
                snippet = txt[:90] + ("…" if len(txt) > 90 else "")
                items.append(f"{scope_prefix} — {label} by {author}: \"{snippet}\"")
    return items


def _extract_cell_props(tc: etree._Element) -> dict[str, Any]:
    tc_pr = tc.find("w:tcPr", namespaces=NS)
    props: dict[str, Any] = {}
    if tc_pr is None:
        return props
    shd = tc_pr.find("w:shd", namespaces=NS)
    if shd is not None:
        fill = _normalize_color(shd.get(_w("fill")))
        if fill and fill != "auto":
            props["cell_shading"] = fill
    bdr = _summarize_borders(tc_pr.find("w:tcBorders", namespaces=NS))
    if bdr is not None:
        props["cell_borders"] = bdr
    tc_w = tc_pr.find("w:tcW", namespaces=NS)
    if tc_w is not None and tc_w.get(_w("w")):
        w_type = (tc_w.get(_w("type")) or "dxa").lower()
        val = tc_w.get(_w("w"))
        if w_type == "dxa":
            pt = _twips_to_pt(val)
            if pt:
                props["cell_width"] = pt
        elif w_type == "pct":
            props["cell_width"] = f"{val}%"
    va = tc_pr.find("w:vAlign", namespaces=NS)
    if va is not None and va.get(_w("val")):
        props["cell_valign"] = va.get(_w("val")).strip().lower()
    gs = tc_pr.find("w:gridSpan", namespaces=NS)
    vm = tc_pr.find("w:vMerge", namespaces=NS)
    merge_parts = []
    if gs is not None and gs.get(_w("val")) and gs.get(_w("val")) != "1":
        merge_parts.append(f"colspan={gs.get(_w('val'))}")
    if vm is not None:
        merge_parts.append(f"vMerge={vm.get(_w('val')) or 'continue'}")
    if merge_parts:
        props["cell_merge"] = ", ".join(merge_parts)
    return props


def _extract_xml_content(
    xml_bytes: bytes,
    scope_prefix: str,
    default_rpr: dict[str, Any],
    default_ppr: dict[str, Any],
    styles: dict[str, dict[str, Any]],
    numbering_map: dict[tuple[str, str], str],
) -> dict[str, Any]:
    root = etree.fromstring(xml_bytes)

    paragraphs: list[dict[str, Any]] = []
    tables_meta: list[dict[str, Any]] = []
    para_idx = 0
    table_seq = 0

    def _process_p(p: etree._Element, scope_label: str) -> None:
        nonlocal para_idx
        ppr_el = p.find("w:pPr", namespaces=NS)
        pstyle_el = ppr_el.find("w:pStyle", namespaces=NS) if ppr_el is not None else None
        pstyle_id = pstyle_el.get(_w("val")) if pstyle_el is not None else None
        st_rpr = styles.get(pstyle_id, {}).get("rpr", {}) if pstyle_id else {}
        st_ppr = styles.get(pstyle_id, {}).get("ppr", {}) if pstyle_id else {}

        ppr = {**default_ppr, **st_ppr, **_extract_ppr(ppr_el, numbering_map)}
        para_rpr_base = {**default_rpr, **st_rpr}
        ppr_rpr_el = ppr_el.find("w:rPr", namespaces=NS) if ppr_el is not None else None
        if ppr_rpr_el is not None:
            para_rpr_base = {**para_rpr_base, **_extract_rpr(ppr_rpr_el)}

        text_parts: list[str] = []
        char_styles: list[dict[str, Any]] = []

        # Collect direct runs and runs inside hyperlinks/ins/del without duplicating textbox descendants
        for r in p.xpath(
            "./w:r | ./w:hyperlink/w:r | ./w:ins/w:r | ./w:del/w:r | ./w:sdt/w:sdtContent/w:r",
            namespaces=NS,
        ):
            t = _run_text(r)
            if not t:
                continue
            rpr_el = r.find("w:rPr", namespaces=NS)
            rstyle_el = rpr_el.find("w:rStyle", namespaces=NS) if rpr_el is not None else None
            rstyle_id = rstyle_el.get(_w("val")) if rstyle_el is not None else None
            rs_rpr = styles.get(rstyle_id, {}).get("rpr", {}) if rstyle_id else {}
            eff_rpr = {**para_rpr_base, **rs_rpr, **_extract_rpr(rpr_el)}
            text_parts.append(t)
            for _ in t:
                char_styles.append(eff_rpr)

        full_text = "".join(text_parts)
        if full_text.strip():
            para_idx += 1
            paragraphs.append(
                {
                    "scope": f"{scope_label} · ¶{para_idx}",
                    "text": full_text,
                    "norm_text": re.sub(r"\s+", " ", full_text).strip(),
                    "ppr": ppr,
                    "char_styles": char_styles,
                }
            )

        # Extract text boxes nested inside this paragraph
        for tb_idx, txbx in enumerate(p.findall(".//w:txbxContent", namespaces=NS), start=1):
            for tb_p in txbx.findall("w:p", namespaces=NS):
                _process_p(tb_p, f"{scope_label} · TextBox {tb_idx}")

    def _walk_container(container: etree._Element, prefix: str) -> None:
        nonlocal table_seq
        for child in container:
            if child.tag == _w("p"):
                _process_p(child, prefix)
            elif child.tag == _w("tbl"):
                table_seq += 1
                t_label = f"{prefix} Table {table_seq}"
                rows_els = child.findall("w:tr", namespaces=NS)
                max_cols = 0
                cell_map: dict[str, dict[str, Any]] = {}
                row_heights: dict[str, str] = {}
                for r_i, tr in enumerate(rows_els, start=1):
                    tr_pr = tr.find("w:trPr", namespaces=NS)
                    if tr_pr is not None:
                        tr_h = tr_pr.find("w:trHeight", namespaces=NS)
                        if tr_h is not None and tr_h.get(_w("val")):
                            pt = _twips_to_pt(tr_h.get(_w("val")))
                            if pt:
                                row_heights[f"R{r_i}"] = pt
                    tcs = tr.findall("w:tc", namespaces=NS)
                    max_cols = max(max_cols, len(tcs))
                    for c_i, tc in enumerate(tcs, start=1):
                        ck = f"R{r_i}C{c_i}"
                        cell_props = _extract_cell_props(tc)
                        if cell_props:
                            cell_map[ck] = cell_props
                        _walk_container(tc, f"{t_label} ({ck})")
                tables_meta.append(
                    {
                        "label": t_label,
                        "rows": len(rows_els),
                        "cols": max_cols,
                        "cells": cell_map,
                        "row_heights": row_heights,
                    }
                )

    body = root.find("w:body", namespaces=NS)
    _walk_container(body if body is not None else root, scope_prefix)

    return {
        "paragraphs": paragraphs,
        "tables": tables_meta,
        "sections": _extract_sections(root) if scope_prefix == "Body" else [],
        "tracked": _extract_tracked_changes(root, scope_prefix),
    }


def _extract_docx_structure(data: bytes) -> dict[str, Any]:
    if len(data) > MAX_DOCX_BYTES:
        raise DocxParseError(
            f"DOCX exceeds the {MAX_DOCX_BYTES // (1024 * 1024)} MB formatting comparison limit."
        )
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise DocxParseError("File is not a valid or readable DOCX archive.") from exc
    except Exception as exc:
        raise DocxParseError(f"Could not open DOCX archive: {exc}") from exc

    with zf:
        names = sorted(zf.namelist())
        if "word/document.xml" not in names:
            raise DocxParseError("DOCX archive is missing word/document.xml.")
        try:
            numbering_map = _load_numbering_map(zf)
            default_rpr, default_ppr, styles = _load_styles_map(zf, numbering_map)
            doc_part = _extract_xml_content(
                zf.read("word/document.xml"), "Body", default_rpr, default_ppr, styles, numbering_map
            )
            paragraphs = list(doc_part["paragraphs"])
            tables = list(doc_part["tables"])
            sections = list(doc_part["sections"])
            tracked = list(doc_part["tracked"])

            for name in names:
                if re.fullmatch(r"word/header\d*\.xml", name):
                    part = _extract_xml_content(
                        zf.read(name), "Header", default_rpr, default_ppr, styles, numbering_map
                    )
                    paragraphs.extend(part["paragraphs"])
                    tables.extend(part["tables"])
                    tracked.extend(part["tracked"])
                elif re.fullmatch(r"word/footer\d*\.xml", name):
                    part = _extract_xml_content(
                        zf.read(name), "Footer", default_rpr, default_ppr, styles, numbering_map
                    )
                    paragraphs.extend(part["paragraphs"])
                    tables.extend(part["tables"])
                    tracked.extend(part["tracked"])
                elif name == "word/footnotes.xml":
                    part = _extract_xml_content(
                        zf.read(name), "Footnote", default_rpr, default_ppr, styles, numbering_map
                    )
                    paragraphs.extend(part["paragraphs"])
                    tracked.extend(part["tracked"])
                elif name == "word/endnotes.xml":
                    part = _extract_xml_content(
                        zf.read(name), "Endnote", default_rpr, default_ppr, styles, numbering_map
                    )
                    paragraphs.extend(part["paragraphs"])
                    tracked.extend(part["tracked"])

            media: dict[str, str] = {}
            for name in names:
                if name.startswith("word/media/") and not name.endswith("/"):
                    media[name.split("/")[-1]] = hashlib.sha256(zf.read(name)).hexdigest()[:16]

            return {
                "paragraphs": paragraphs,
                "tables": tables,
                "sections": sections,
                "tracked": tracked,
                "media": media,
            }
        except etree.XMLSyntaxError as exc:
            raise DocxParseError("DOCX contains malformed XML content.") from exc


def _format_val(prop: str, val: Any) -> str:
    if val is None:
        return "Default"
    if isinstance(val, bool):
        return "On" if val else "Off"
    if val == "auto":
        return "Auto"
    return str(val)


def _canonical_prop_val(prop: str, val: Any) -> Any:
    """Normalize implicit vs explicit defaults so inherited identical values don't trigger false diffs."""
    if prop in ("bold", "italic", "underline", "strike", "caps", "keep_with_next", "page_break_before"):
        return bool(val) if val is not None else False
    if prop in ("color",):
        return "default" if val in (None, "auto") else val
    if prop in ("highlight", "list_format"):
        return "none" if val in (None, "none") else val
    if prop in ("shading", "cell_shading"):
        return "none" if val in (None, "auto", "#FFFFFF") else val
    if prop in ("p_borders", "cell_borders"):
        return "none" if val in (None, "none") else val
    if prop == "alignment":
        return "left" if val in (None, "left") else val
    if prop == "cell_valign":
        return "top" if val in (None, "top") else val
    if prop == "vert_align":
        return "baseline" if val in (None, "baseline") else val
    if prop in ("indent_left", "indent_right", "indent_first_line", "space_before", "space_after"):
        return "0pt" if val in (None, "0pt") else val
    if prop == "cell_merge":
        return "none" if val in (None, "") else val
    if prop == "char_style":
        return "default" if val in (None, "") else val
    return val


def _compare_para_styles(old_p: dict[str, Any], new_p: dict[str, Any]) -> list[dict[str, Any]]:
    findings: list[dict[str, Any]] = []

    p_props = (
        "alignment",
        "indent_left",
        "indent_right",
        "indent_first_line",
        "space_before",
        "space_after",
        "line_spacing",
        "keep_with_next",
        "page_break_before",
        "p_borders",
        "list_format",
    )
    p_diffs: list[dict[str, str]] = []
    for prop in p_props:
        ov = _canonical_prop_val(prop, old_p["ppr"].get(prop))
        nv = _canonical_prop_val(prop, new_p["ppr"].get(prop))
        if ov != nv:
            p_diffs.append(
                {
                    "property": prop,
                    "label": _FORMAT_LABELS[prop],
                    "from_value": _format_val(prop, old_p["ppr"].get(prop)),
                    "to_value": _format_val(prop, new_p["ppr"].get(prop)),
                }
            )
    if p_diffs:
        snippet = new_p["norm_text"][:140] + ("…" if len(new_p["norm_text"]) > 140 else "")
        findings.append(
            {
                "scope": new_p["scope"],
                "kind": "paragraph",
                "snippet": snippet,
                "changes": p_diffs,
            }
        )

    old_txt = old_p["text"]
    new_txt = new_p["text"]
    old_styles = old_p["char_styles"]
    new_styles = new_p["char_styles"]
    r_props = (
        "color",
        "font_size",
        "font_family",
        "bold",
        "italic",
        "underline",
        "strike",
        "highlight",
        "shading",
        "vert_align",
        "caps",
        "char_style",
    )

    if old_txt == new_txt:
        blocks = [(0, 0, len(new_txt))]
    else:
        sm = difflib.SequenceMatcher(None, old_txt, new_txt, autojunk=False)
        blocks = [(i1, j1, j2 - j1) for tag, i1, i2, j1, j2 in sm.get_opcodes() if tag == "equal"]

    span_groups: dict[tuple, list[str]] = {}
    current_sig: tuple | None = None
    current_chars: list[str] = []

    def _flush() -> None:
        nonlocal current_sig, current_chars
        if current_sig is not None and current_chars:
            txt = "".join(current_chars).strip()
            if txt:
                span_groups.setdefault(current_sig, []).append(txt)
        current_sig = None
        current_chars = []

    for i1, j1, length in blocks:
        for k in range(length):
            ch = new_txt[j1 + k]
            os_ = old_styles[i1 + k]
            ns_ = new_styles[j1 + k]
            diffs: list[tuple[str, Any, Any]] = []
            for prop in r_props:
                oc = _canonical_prop_val(prop, os_.get(prop))
                nc = _canonical_prop_val(prop, ns_.get(prop))
                if oc != nc:
                    diffs.append((prop, os_.get(prop), ns_.get(prop)))
            sig = tuple(diffs) if diffs else None
            if sig != current_sig:
                _flush()
                current_sig = sig
            if sig is not None:
                current_chars.append(ch)
        _flush()

    for sig, snippets in span_groups.items():
        combined = " · ".join(snippets)
        if len(combined) > 160:
            combined = combined[:157] + "…"
        changes = [
            {
                "property": prop,
                "label": _FORMAT_LABELS[prop],
                "from_value": _format_val(prop, ov),
                "to_value": _format_val(prop, nv),
            }
            for prop, ov, nv in sig
        ]
        findings.append(
            {
                "scope": new_p["scope"],
                "kind": "text_style",
                "snippet": combined,
                "changes": changes,
            }
        )

    return findings


def _compare_tables(
    old_tables: list[dict[str, Any]], new_tables: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], list[str]]:
    findings: list[dict[str, Any]] = []
    structure: list[str] = []

    if len(old_tables) != len(new_tables):
        delta = len(new_tables) - len(old_tables)
        verb = "added" if delta > 0 else "removed"
        structure.append(
            f"Table count changed: {len(old_tables)} → {len(new_tables)} ({abs(delta)} {verb})"
        )

    pair_count = min(len(old_tables), len(new_tables))
    for i in range(pair_count):
        ot, nt = old_tables[i], new_tables[i]
        if ot["rows"] != nt["rows"] or ot["cols"] != nt["cols"]:
            structure.append(
                f"{nt['label']} dimensions changed: {ot['rows']}×{ot['cols']} → {nt['rows']}×{nt['cols']}"
            )
        # Row heights
        for rk in sorted(set(ot["row_heights"]) | set(nt["row_heights"])):
            oh = ot["row_heights"].get(rk)
            nh = nt["row_heights"].get(rk)
            if oh != nh:
                findings.append(
                    {
                        "scope": f"{nt['label']} ({rk})",
                        "kind": "table",
                        "snippet": f"Row {rk} height",
                        "changes": [
                            {
                                "property": "row_height",
                                "label": _FORMAT_LABELS["row_height"],
                                "from_value": oh or "Auto",
                                "to_value": nh or "Auto",
                            }
                        ],
                    }
                )
        # Cell shading, borders, width, alignment, merge
        for ck in sorted(set(ot["cells"]) | set(nt["cells"])):
            oc = ot["cells"].get(ck, {})
            nc = nt["cells"].get(ck, {})
            cell_diffs = []
            for prop in ("cell_shading", "cell_borders", "cell_width", "cell_valign", "cell_merge"):
                if _canonical_prop_val(prop, oc.get(prop)) != _canonical_prop_val(prop, nc.get(prop)):
                    cell_diffs.append(
                        {
                            "property": prop,
                            "label": _FORMAT_LABELS[prop],
                            "from_value": _format_val(prop, oc.get(prop)),
                            "to_value": _format_val(prop, nc.get(prop)),
                        }
                    )
            if cell_diffs:
                findings.append(
                    {
                        "scope": f"{nt['label']} ({ck})",
                        "kind": "table",
                        "snippet": f"Cell {ck} properties",
                        "changes": cell_diffs,
                    }
                )

    return findings, structure


def _compare_sections(
    old_sections: list[dict[str, str]], new_sections: list[dict[str, str]]
) -> list[str]:
    changes: list[str] = []
    if len(old_sections) != len(new_sections):
        changes.append(
            f"Section count changed: {len(old_sections)} → {len(new_sections)}"
        )
    for idx in range(min(len(old_sections), len(new_sections))):
        os_, ns_ = old_sections[idx], new_sections[idx]
        for key, label in (("page_size", "Page size/orientation"), ("margins", "Margins")):
            if os_.get(key) != ns_.get(key):
                changes.append(
                    f"Section {idx + 1} {label}: {os_.get(key) or 'Default'} → {ns_.get(key) or 'Default'}"
                )
    return changes


def diff_docx_formatting_detailed(from_bytes: bytes, to_bytes: bytes) -> dict[str, Any]:
    """Compare effective OOXML formatting, tables, structure, tracked changes & media.

    Raises DocxParseError on corrupt/unreadable DOCX payloads so callers NEVER
    mistake a parser failure for identical documents.
    """
    old_doc = _extract_docx_structure(from_bytes)
    new_doc = _extract_docx_structure(to_bytes)

    old_paras = old_doc["paragraphs"]
    new_paras = new_doc["paragraphs"]
    matcher = difflib.SequenceMatcher(
        None,
        [p["norm_text"] for p in old_paras],
        [p["norm_text"] for p in new_paras],
        autojunk=False,
    )

    findings: list[dict[str, Any]] = []
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            for offset in range(i2 - i1):
                findings.extend(
                    _compare_para_styles(old_paras[i1 + offset], new_paras[j1 + offset])
                )
        elif tag == "replace":
            pair_count = min(i2 - i1, j2 - j1)
            for offset in range(pair_count):
                findings.extend(
                    _compare_para_styles(old_paras[i1 + offset], new_paras[j1 + offset])
                )

    table_findings, table_structure = _compare_tables(old_doc["tables"], new_doc["tables"])
    findings.extend(table_findings)

    structure_changes = list(table_structure)
    structure_changes.extend(_compare_sections(old_doc["sections"], new_doc["sections"]))

    tracked_changes: list[str] = []
    old_tracked = set(old_doc["tracked"])
    for t in new_doc["tracked"]:
        if t not in old_tracked:
            tracked_changes.append(t)
    new_tracked = set(new_doc["tracked"])
    for t in old_doc["tracked"]:
        if t not in new_tracked:
            tracked_changes.append(f"Resolved/removed from v_from — {t}")

    asset_changes: list[str] = []
    old_media = old_doc["media"]
    new_media = new_doc["media"]
    for name in sorted(set(old_media) | set(new_media)):
        if name not in old_media:
            asset_changes.append(f"Image/media added: {name}")
        elif name not in new_media:
            asset_changes.append(f"Image/media removed: {name}")
        elif old_media[name] != new_media[name]:
            asset_changes.append(f"Image/media modified: {name}")

    truncated = len(findings) > MAX_FORMAT_FINDINGS
    warnings: list[str] = []
    if truncated:
        warnings.append(
            f"Showing the first {MAX_FORMAT_FINDINGS} of {len(findings)} formatting findings."
        )

    return {
        "format_changes": findings[:MAX_FORMAT_FINDINGS],
        "asset_changes": asset_changes,
        "structure_changes": structure_changes,
        "tracked_changes": tracked_changes[:100],
        "truncated": truncated,
        "warnings": warnings,
    }


def diff_docx_formatting(
    from_bytes: bytes | None, to_bytes: bytes | None
) -> tuple[list[dict[str, Any]], list[str]]:
    """Backward-compatible wrapper returning (format_changes, asset_changes)."""
    if not from_bytes or not to_bytes:
        return [], []
    res = diff_docx_formatting_detailed(from_bytes, to_bytes)
    return res["format_changes"], res["asset_changes"]


def _count_words(text: str) -> int:
    return len(_TOKEN_WORD_RE.findall(text))


def build_word_ops(from_line: str, to_line: str) -> tuple[list[dict[str, str]], int, int]:
    """Build inline word-level diff tokens plus (added_words, removed_words)."""
    a_tokens = _WORD_RE.findall(from_line)
    b_tokens = _WORD_RE.findall(to_line)
    sm = difflib.SequenceMatcher(None, a_tokens, b_tokens, autojunk=False)
    ops: list[dict[str, str]] = []
    added_w = 0
    removed_w = 0
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            ops.append({"op": "equal", "text": "".join(a_tokens[i1:i2])})
        elif tag == "delete":
            seg = "".join(a_tokens[i1:i2])
            removed_w += _count_words(seg)
            ops.append({"op": "delete", "text": seg})
        elif tag == "insert":
            seg = "".join(b_tokens[j1:j2])
            added_w += _count_words(seg)
            ops.append({"op": "insert", "text": seg})
        elif tag == "replace":
            a_seg = "".join(a_tokens[i1:i2])
            b_seg = "".join(b_tokens[j1:j2])
            removed_w += _count_words(a_seg)
            added_w += _count_words(b_seg)
            ops.append({"op": "delete", "text": a_seg})
            ops.append({"op": "insert", "text": b_seg})
    return ops, added_w, removed_w


def build_rich_text_diff_detailed(from_text: str, to_text: str) -> dict[str, Any]:
    """Compute accurate line, word, and paragraph counts plus inline word-level diff hunks."""
    norm_from = (from_text or "").replace("\r\n", "\n").replace("\r", "\n")
    norm_to = (to_text or "").replace("\r\n", "\n").replace("\r", "\n")

    from_lines = norm_from.splitlines()
    to_lines = norm_to.splitlines()

    truncated = False
    warnings: list[str] = []
    if len(from_lines) > MAX_TEXT_LINES or len(to_lines) > MAX_TEXT_LINES:
        truncated = True
        warnings.append(
            f"Text diff truncated to the first {MAX_TEXT_LINES} lines per version for responsiveness."
        )
        from_lines = from_lines[:MAX_TEXT_LINES]
        to_lines = to_lines[:MAX_TEXT_LINES]

    matcher = difflib.SequenceMatcher(None, from_lines, to_lines, autojunk=False)

    hunks: list[dict[str, Any]] = []
    added_lines = 0
    removed_lines = 0
    added_words = 0
    removed_words = 0
    changed_paragraphs = 0

    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        f_slice = from_lines[i1:i2]
        t_slice = to_lines[j1:j2]
        if tag == "equal":
            hunks.append(
                {
                    "op": "equal",
                    "from_lines": f_slice,
                    "to_lines": t_slice,
                    "word_diffs": [],
                    "from_start_line": i1 + 1,
                    "to_start_line": j1 + 1,
                }
            )
        elif tag == "insert":
            added_lines += len(t_slice)
            added_words += sum(_count_words(ln) for ln in t_slice)
            changed_paragraphs += len([ln for ln in t_slice if ln.strip()]) or 1
            hunks.append(
                {
                    "op": "insert",
                    "from_lines": [],
                    "to_lines": t_slice,
                    "word_diffs": [],
                    "from_start_line": i1 + 1,
                    "to_start_line": j1 + 1,
                }
            )
        elif tag == "delete":
            removed_lines += len(f_slice)
            removed_words += sum(_count_words(ln) for ln in f_slice)
            changed_paragraphs += len([ln for ln in f_slice if ln.strip()]) or 1
            hunks.append(
                {
                    "op": "delete",
                    "from_lines": f_slice,
                    "to_lines": [],
                    "word_diffs": [],
                    "from_start_line": i1 + 1,
                    "to_start_line": j1 + 1,
                }
            )
        elif tag == "replace":
            removed_lines += len(f_slice)
            added_lines += len(t_slice)
            word_diffs: list[list[dict[str, str]]] = []
            pair_n = min(len(f_slice), len(t_slice))
            for k in range(pair_n):
                ops, aw, rw = build_word_ops(f_slice[k], t_slice[k])
                word_diffs.append(ops)
                added_words += aw
                removed_words += rw
            for extra_f in f_slice[pair_n:]:
                removed_words += _count_words(extra_f)
            for extra_t in t_slice[pair_n:]:
                added_words += _count_words(extra_t)
            changed_paragraphs += max(len(f_slice), len(t_slice))
            hunks.append(
                {
                    "op": "replace",
                    "from_lines": f_slice,
                    "to_lines": t_slice,
                    "word_diffs": word_diffs,
                    "from_start_line": i1 + 1,
                    "to_start_line": j1 + 1,
                }
            )

    return {
        "added_lines": added_lines,
        "removed_lines": removed_lines,
        "added_words": added_words,
        "removed_words": removed_words,
        "changed_paragraphs": changed_paragraphs,
        "hunks": hunks,
        "truncated": truncated,
        "warnings": warnings,
    }


def build_rich_text_diff(from_text: str, to_text: str) -> tuple[int, int, list[dict[str, Any]]]:
    """Backward-compatible wrapper returning (added_lines, removed_lines, hunks)."""
    res = build_rich_text_diff_detailed(from_text, to_text)
    return res["added_lines"], res["removed_lines"], res["hunks"]
