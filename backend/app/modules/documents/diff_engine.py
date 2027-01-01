"""Structured document comparison engine: word-level text diff + OOXML formatting diff."""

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
    "alignment": "Alignment",
    "space_before": "Space before",
    "space_after": "Space after",
    "line_spacing": "Line spacing",
}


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


def _normalize_color(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = raw.strip().lstrip("#").upper()
    if cleaned in ("AUTO", ""):
        return "auto"
    if re.fullmatch(r"[0-9A-F]{6}", cleaned):
        return f"#{cleaned}"
    return cleaned


def _extract_rpr(rpr: etree._Element | None) -> dict[str, Any]:
    props: dict[str, Any] = {}
    if rpr is None:
        return props

    color_el = rpr.find(_w("color"))
    if color_el is not None:
        col = _normalize_color(color_el.get(_w("val")))
        if col is not None:
            props["color"] = col

    sz_el = rpr.find(_w("sz"))
    if sz_el is not None and sz_el.get(_w("val")):
        try:
            half_pts = float(sz_el.get(_w("val")))
            pts = half_pts / 2.0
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

    for tag in ("bold", "italic", "strike", "caps"):
        xml_tag = {"bold": "b", "italic": "i", "strike": "strike", "caps": "caps"}[tag]
        bval = _bool_prop(rpr, xml_tag)
        if bval is not None:
            props[tag] = bval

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


def _extract_ppr(ppr: etree._Element | None) -> dict[str, Any]:
    props: dict[str, Any] = {}
    if ppr is None:
        return props

    jc_el = ppr.find(_w("jc"))
    if jc_el is not None and jc_el.get(_w("val")):
        val = jc_el.get(_w("val")).strip().lower()
        props["alignment"] = {"both": "justify", "start": "left", "end": "right"}.get(val, val)

    spacing = ppr.find(_w("spacing"))
    if spacing is not None:
        for attr, key in (("before", "space_before"), ("after", "space_after")):
            raw = spacing.get(_w(attr))
            if raw:
                try:
                    pts = float(raw) / 20.0
                    props[key] = f"{int(pts)}pt" if pts.is_integer() else f"{pts:.1f}pt"
                except ValueError:
                    pass
        line_raw = spacing.get(_w("line"))
        line_rule = (spacing.get(_w("lineRule")) or "auto").strip().lower()
        if line_raw:
            try:
                num = float(line_raw)
                if line_rule == "auto":
                    mult = num / 240.0
                    props["line_spacing"] = f"{mult:.2f}".rstrip("0").rstrip(".") + "x"
                else:
                    pts = num / 20.0
                    props["line_spacing"] = f"{int(pts)}pt" if pts.is_integer() else f"{pts:.1f}pt"
            except ValueError:
                pass

    return props


def _load_styles_map(zf: zipfile.ZipFile) -> tuple[dict[str, Any], dict[str, Any], dict[str, dict[str, Any]]]:
    """Return (default_rpr, default_ppr, styles_by_id)."""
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
        default_ppr = _extract_ppr(dd_ppr)

    for st in root.findall("w:style", namespaces=NS):
        sid = st.get(_w("styleId"))
        if not sid:
            continue
        based_el = st.find("w:basedOn", namespaces=NS)
        raw_styles[sid] = {
            "based_on": based_el.get(_w("val")) if based_el is not None else None,
            "rpr": _extract_rpr(st.find("w:rPr", namespaces=NS)),
            "ppr": _extract_ppr(st.find("w:pPr", namespaces=NS)),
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
        if tag == _w("t") and child.text:
            parts.append(child.text)
        elif tag == _w("tab"):
            parts.append("\t")
        elif tag in (_w("br"), _w("cr")):
            parts.append(" ")
    return "".join(parts)


def _extract_paragraphs_from_xml(
    xml_bytes: bytes,
    scope_prefix: str,
    default_rpr: dict[str, Any],
    default_ppr: dict[str, Any],
    styles: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    try:
        root = etree.fromstring(xml_bytes)
    except Exception:
        return []

    items: list[dict[str, Any]] = []
    para_idx = 0
    table_idx = 0

    def _process_p(p: etree._Element, scope_label: str) -> None:
        nonlocal para_idx
        ppr_el = p.find("w:pPr", namespaces=NS)
        pstyle_el = ppr_el.find("w:pStyle", namespaces=NS) if ppr_el is not None else None
        pstyle_id = pstyle_el.get(_w("val")) if pstyle_el is not None else None
        st_rpr = styles.get(pstyle_id, {}).get("rpr", {}) if pstyle_id else {}
        st_ppr = styles.get(pstyle_id, {}).get("ppr", {}) if pstyle_id else {}

        ppr = {**default_ppr, **st_ppr, **_extract_ppr(ppr_el)}
        para_rpr_base = {**default_rpr, **st_rpr}
        ppr_rpr_el = ppr_el.find("w:rPr", namespaces=NS) if ppr_el is not None else None
        if ppr_rpr_el is not None:
            para_rpr_base = {**para_rpr_base, **_extract_rpr(ppr_rpr_el)}

        text_parts: list[str] = []
        char_styles: list[dict[str, Any]] = []

        for r in p.findall(".//w:r", namespaces=NS):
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
        if not full_text.strip():
            return

        para_idx += 1
        items.append(
            {
                "scope": f"{scope_label} · ¶{para_idx}",
                "text": full_text,
                "norm_text": re.sub(r"\s+", " ", full_text).strip(),
                "ppr": ppr,
                "char_styles": char_styles,
            }
        )

    body = root.find("w:body", namespaces=NS)
    container = body if body is not None else root

    for child in container:
        if child.tag == _w("p"):
            _process_p(child, scope_prefix)
        elif child.tag == _w("tbl"):
            table_idx += 1
            for r_i, tr in enumerate(child.findall("w:tr", namespaces=NS), start=1):
                for c_i, tc in enumerate(tr.findall("w:tc", namespaces=NS), start=1):
                    for p in tc.findall("w:p", namespaces=NS):
                        _process_p(p, f"{scope_prefix} Table {table_idx} (R{r_i}C{c_i})")

    return items


def _extract_docx_structure(data: bytes) -> dict[str, Any] | None:
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except Exception:
        return None

    with zf:
        if "word/document.xml" not in zf.namelist():
            return None
        default_rpr, default_ppr, styles = _load_styles_map(zf)
        paragraphs = _extract_paragraphs_from_xml(
            zf.read("word/document.xml"), "Body", default_rpr, default_ppr, styles
        )
        names = sorted(zf.namelist())
        for name in names:
            if re.fullmatch(r"word/header\d*\.xml", name):
                paragraphs.extend(
                    _extract_paragraphs_from_xml(
                        zf.read(name), "Header", default_rpr, default_ppr, styles
                    )
                )
            elif re.fullmatch(r"word/footer\d*\.xml", name):
                paragraphs.extend(
                    _extract_paragraphs_from_xml(
                        zf.read(name), "Footer", default_rpr, default_ppr, styles
                    )
                )

        media: dict[str, str] = {}
        for name in names:
            if name.startswith("word/media/") and not name.endswith("/"):
                media[name.split("/")[-1]] = hashlib.sha256(zf.read(name)).hexdigest()[:16]

        return {"paragraphs": paragraphs, "media": media}


def _format_val(prop: str, val: Any) -> str:
    if val is None:
        return "Default"
    if isinstance(val, bool):
        return "On" if val else "Off"
    if val == "auto":
        return "Auto"
    if prop == "color" and val == "#000000":
        return "#000000"
    return str(val)


def _canonical_prop_val(prop: str, val: Any) -> Any:
    """Normalize implicit vs explicit defaults so unchanged properties don't spam diffs."""
    if prop in ("bold", "italic", "underline", "strike", "caps"):
        return bool(val) if val is not None else False
    if prop == "color":
        if val in (None, "auto"):
            return "default"
        return val
    if prop == "highlight":
        return "none" if val in (None, "none") else val
    if prop == "shading":
        return "none" if val in (None, "auto", "#FFFFFF") else val
    if prop == "alignment":
        return "left" if val in (None, "left") else val
    if prop == "vert_align":
        return "baseline" if val in (None, "baseline") else val
    return val


def _compare_para_styles(old_p: dict[str, Any], new_p: dict[str, Any]) -> list[dict[str, Any]]:
    findings: list[dict[str, Any]] = []

    # 1. Paragraph-level properties (alignment, spacing)
    p_diffs: list[dict[str, str]] = []
    for prop in ("alignment", "space_before", "space_after", "line_spacing"):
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

    # 2. Run/character-level properties (aligned by character position via SequenceMatcher)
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
    )

    if old_txt == new_txt:
        blocks = [(0, 0, len(new_txt))]
    else:
        sm = difflib.SequenceMatcher(None, old_txt, new_txt, autojunk=False)
        blocks = [(i1, j1, j2 - j1) for tag, i1, i2, j1, j2 in sm.get_opcodes() if tag == "equal"]

    # Track spans in new_txt whose canonical style tuple changed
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


def diff_docx_formatting(from_bytes: bytes | None, to_bytes: bytes | None) -> tuple[list[dict[str, Any]], list[str]]:
    """Compare OOXML formatting and embedded media between two DOCX byte payloads.

    Returns (format_changes, asset_changes).
    """
    if not from_bytes or not to_bytes:
        return [], []

    old_doc = _extract_docx_structure(from_bytes)
    new_doc = _extract_docx_structure(to_bytes)
    if not old_doc or not new_doc:
        return [], []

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
            # Compare paired replaced paragraphs so edits + simultaneous recolor/resize both surface
            pair_count = min(i2 - i1, j2 - j1)
            for offset in range(pair_count):
                findings.extend(
                    _compare_para_styles(old_paras[i1 + offset], new_paras[j1 + offset])
                )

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

    return findings[:250], asset_changes


def build_word_ops(from_line: str, to_line: str) -> list[dict[str, str]]:
    """Build inline word-level diff tokens for a single replaced line pair."""
    a_tokens = _WORD_RE.findall(from_line)
    b_tokens = _WORD_RE.findall(to_line)
    sm = difflib.SequenceMatcher(None, a_tokens, b_tokens, autojunk=False)
    ops: list[dict[str, str]] = []
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            ops.append({"op": "equal", "text": "".join(a_tokens[i1:i2])})
        elif tag == "delete":
            ops.append({"op": "delete", "text": "".join(a_tokens[i1:i2])})
        elif tag == "insert":
            ops.append({"op": "insert", "text": "".join(b_tokens[j1:j2])})
        elif tag == "replace":
            ops.append({"op": "delete", "text": "".join(a_tokens[i1:i2])})
            ops.append({"op": "insert", "text": "".join(b_tokens[j1:j2])})
    return ops


def build_rich_text_diff(from_text: str, to_text: str) -> tuple[int, int, list[dict[str, Any]]]:
    """Compute line-level hunks enhanced with inline word-level tokens for replaced pairs."""
    from_lines = (from_text or "").splitlines()
    to_lines = (to_text or "").splitlines()
    matcher = difflib.SequenceMatcher(None, from_lines, to_lines, autojunk=False)

    hunks: list[dict[str, Any]] = []
    additions = 0
    deletions = 0

    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        f_slice = from_lines[i1:i2]
        t_slice = to_lines[j1:j2]
        if tag == "equal":
            hunks.append({"op": "equal", "from_lines": f_slice, "to_lines": t_slice, "word_diffs": []})
        elif tag == "insert":
            additions += len(t_slice)
            hunks.append({"op": "insert", "from_lines": [], "to_lines": t_slice, "word_diffs": []})
        elif tag == "delete":
            deletions += len(f_slice)
            hunks.append({"op": "delete", "from_lines": f_slice, "to_lines": [], "word_diffs": []})
        elif tag == "replace":
            deletions += len(f_slice)
            additions += len(t_slice)
            word_diffs: list[list[dict[str, str]]] = []
            pair_n = min(len(f_slice), len(t_slice))
            for k in range(pair_n):
                word_diffs.append(build_word_ops(f_slice[k], t_slice[k]))
            hunks.append(
                {
                    "op": "replace",
                    "from_lines": f_slice,
                    "to_lines": t_slice,
                    "word_diffs": word_diffs,
                }
            )

    return additions, deletions, hunks
