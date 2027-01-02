"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { renderAsync } from "docx-preview";
import * as pdfjsLib from "pdfjs-dist";
import { Alert, Button, Popconfirm, Segmented, Select, Space, Spin, Tooltip } from "antd";
import {
  ChevronLeft,
  ChevronRight,
  FileSignature,
  GripVertical,
  LayoutGrid,
  Save,
  Trash2,
} from "lucide-react";
import { apiRequest } from "@/services/apiClient";

// Local bundled worker (zero external CDN dependency)
pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";

const FIELD_PRESETS = [
  { party_role: "internal", field_type: "signature", label: "Internal Sign", w: 22, h: 4.8 },
  { party_role: "counterparty", field_type: "signature", label: "External Party Sign", w: 22, h: 4.8 },
];

const DND_MIME = "application/x-clausen-sig-field";

let _fieldSeq = 1;
function nextFieldId() {
  _fieldSeq += 1;
  return `sf_${Date.now().toString(36)}_${_fieldSeq}`;
}

/**
 * Compute normalized (0..100%) footer box coordinates from real PDF page dimensions
 * (already accounting for page /Rotate). Works consistently on portrait, landscape,
 * A4, Letter, Legal, and mixed-size multi-page documents.
 */
export function buildFooterPlacementsForPages(pageMetas, presets = FIELD_PRESETS) {
  const out = [];
  for (let i = 0; i < pageMetas.length; i += 1) {
    const p = pageMetas[i];
    const pw = Math.max(1, p.width || 612);
    const ph = Math.max(1, p.height || 792);
    const pageNumber = i + 1;

    // Consistent physical margins in PDF points (clamped for tiny pages)
    const sideMarginPt = Math.min(48, pw * 0.08);
    const bottomMarginPt = Math.min(28, ph * 0.045);
    const boxHpt = Math.max(26, Math.min(40, ph * 0.048));
    const maxBoxWpt = Math.max(72, (pw - sideMarginPt * 2 - 24) / Math.max(1, presets.length));
    const boxWpt = Math.min(168, maxBoxWpt);

    const wPct = Math.max(6, Math.min(46, Number(((boxWpt / pw) * 100).toFixed(2))));
    const hPct = Math.max(3, Math.min(12, Number(((boxHpt / ph) * 100).toFixed(2))));
    const yPct = Math.max(
      0,
      Math.min(100 - hPct, Number((((ph - bottomMarginPt - boxHpt) / ph) * 100).toFixed(2)))
    );

    presets.forEach((preset, idx) => {
      const isRight = preset.party_role === "counterparty" || (presets.length > 1 && idx === presets.length - 1);
      const xPt = isRight ? Math.max(sideMarginPt, pw - sideMarginPt - boxWpt) : sideMarginPt;
      const xPct = Math.max(0, Math.min(100 - wPct, Number(((xPt / pw) * 100).toFixed(2))));
      out.push({
        id: nextFieldId(),
        party_role: preset.party_role,
        field_type: preset.field_type,
        label: preset.label,
        page_number: pageNumber,
        x_pct: xPct,
        y_pct: yPct,
        width_pct: wPct,
        height_pct: hPct,
        required: true,
        auto_placed: true,
      });
    });
  }
  return out;
}

function splitDocxIntoPageHtmls(stage) {
  const sections = [...stage.querySelectorAll("section.clausen-docx")];
  const result = [];

  for (const section of sections) {
    const article = section.querySelector("article");
    if (!article) {
      result.push({
        html: section.outerHTML,
        width: section.offsetWidth || 816,
        height: section.offsetHeight || 1056,
      });
      continue;
    }
    const cs = window.getComputedStyle(section);
    const pageW = parseFloat(cs.width) || 816;
    const pageMinH = parseFloat(cs.minHeight) || 1056;
    const padTop = parseFloat(cs.paddingTop) || 72;
    const padBottom = parseFloat(cs.paddingBottom) || 72;
    const header = section.querySelector(":scope > header");
    const footer = section.querySelector(":scope > footer");
    const headerH = header ? header.offsetHeight : 0;
    const footerH = footer ? footer.offsetHeight : 0;
    const maxBodyH = Math.max(
      260,
      pageMinH - padTop - padBottom - Math.max(0, headerH - padTop / 2) - Math.max(0, footerH - padBottom / 2)
    );

    if (article.scrollHeight <= maxBodyH + 16) {
      result.push({ html: section.outerHTML, width: pageW, height: pageMinH });
      continue;
    }

    const blocks = [...article.children];
    const pages = [[]];
    let used = 0;
    for (const el of blocks) {
      const bcs = window.getComputedStyle(el);
      const h =
        el.getBoundingClientRect().height +
        (parseFloat(bcs.marginTop) || 0) +
        (parseFloat(bcs.marginBottom) || 0);
      if (pages[pages.length - 1].length > 0 && used + h > maxBodyH) {
        pages.push([el]);
        used = h;
      } else {
        pages[pages.length - 1].push(el);
        used += h;
      }
    }

    for (const chunk of pages) {
      const cloneSec = section.cloneNode(false);
      cloneSec.style.height = "";
      cloneSec.style.minHeight = `${pageMinH}px`;
      if (header) cloneSec.appendChild(header.cloneNode(true));
      const cloneArt = article.cloneNode(false);
      chunk.forEach((n) => cloneArt.appendChild(n.cloneNode(true)));
      cloneSec.appendChild(cloneArt);
      if (footer) cloneSec.appendChild(footer.cloneNode(true));
      result.push({ html: cloneSec.outerHTML, width: pageW, height: pageMinH });
    }
  }
  return result.length > 0 ? result : [{ html: "", width: 816, height: 1056 }];
}

function DraggableBox({ field, containerRef, onCommit, onToggleRole, onRemove }) {
  const [live, setLive] = useState(null); // { x, y, w, h, mode }
  const dragStateRef = useRef(null);

  const leftPct = live ? live.x : field.x_pct;
  const topPct = live ? live.y : field.y_pct;
  const widthPct = live ? live.w : field.width_pct;
  const heightPct = live ? live.h : field.height_pct;
  const isInternal = field.party_role === "internal";

  function beginInteraction(e, mode) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    e.stopPropagation();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origX: field.x_pct,
      origY: field.y_pct,
      origW: field.width_pct,
      origH: field.height_pct,
      rectW: rect.width,
      rectH: rect.height,
    };
    setLive({ x: field.x_pct, y: field.y_pct, w: field.width_pct, h: field.height_pct, mode });
  }

  function handleMove(e) {
    const st = dragStateRef.current;
    if (!st || e.pointerId !== st.pointerId) return;
    e.preventDefault();
    const dxPct = ((e.clientX - st.startX) / st.rectW) * 100;
    const dyPct = ((e.clientY - st.startY) / st.rectH) * 100;
    if (st.mode === "move") {
      const nx = Math.max(0, Math.min(100 - st.origW, Number((st.origX + dxPct).toFixed(2))));
      const ny = Math.max(0, Math.min(100 - st.origH, Number((st.origY + dyPct).toFixed(2))));
      setLive({ x: nx, y: ny, w: st.origW, h: st.origH, mode: "move" });
    } else {
      const nw = Math.max(8, Math.min(100 - st.origX, Number((st.origW + dxPct).toFixed(2))));
      const nh = Math.max(2.5, Math.min(100 - st.origY, Number((st.origH + dyPct).toFixed(2))));
      setLive({ x: st.origX, y: st.origY, w: nw, h: nh, mode: "resize" });
    }
  }

  function handleUp(e) {
    const st = dragStateRef.current;
    if (!st || e.pointerId !== st.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const finalState = live || { x: field.x_pct, y: field.y_pct, w: field.width_pct, h: field.height_pct };
    dragStateRef.current = null;
    setLive(null);
    onCommit(field.id, {
      x_pct: finalState.x,
      y_pct: finalState.y,
      width_pct: finalState.w,
      height_pct: finalState.h,
    });
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onPointerDown={(e) => beginInteraction(e, "move")}
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      onPointerCancel={handleUp}
      title={`${field.label} — drag to move, drag bottom-right corner to resize`}
      style={{
        position: "absolute",
        zIndex: 20,
        left: `${leftPct}%`,
        top: `${topPct}%`,
        width: `${widthPct}%`,
        height: `${heightPct}%`,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 3,
        borderRadius: 4,
        border: isInternal ? "1.5px dashed #1e4b7a" : "1.5px dashed #b45309",
        background: isInternal ? "rgba(235, 242, 248, 0.94)" : "rgba(255, 251, 235, 0.94)",
        color: isInternal ? "#153759" : "#78350f",
        padding: "0 5px",
        fontSize: 10,
        lineHeight: 1,
        fontWeight: 500,
        cursor: live?.mode === "move" ? "grabbing" : "grab",
        touchAction: "none",
        userSelect: "none",
        boxSizing: "border-box",
      }}
    >
      <span
        onDoubleClick={(e) => {
          e.stopPropagation();
          onToggleRole?.(field.id);
        }}
        style={{ display: "flex", alignItems: "center", gap: 2, minWidth: 0, overflow: "hidden" }}
        title="Double-click to switch Internal / External role"
      >
        <GripVertical size={10} style={{ opacity: 0.6, flexShrink: 0 }} />
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {field.label}
        </span>
      </span>
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onRemove(field.id);
        }}
        style={{
          border: "none",
          background: "transparent",
          padding: 2,
          cursor: "pointer",
          color: "inherit",
          opacity: 0.75,
          flexShrink: 0,
        }}
        aria-label="Remove signature box"
      >
        <Trash2 size={10} />
      </button>
      {/* Resize handle */}
      <div
        onPointerDown={(e) => beginInteraction(e, "resize")}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        aria-label="Resize signature box"
        style={{
          position: "absolute",
          right: -1,
          bottom: -1,
          width: 10,
          height: 10,
          cursor: "nwse-resize",
          borderRight: `2px solid ${isInternal ? "#1e4b7a" : "#b45309"}`,
          borderBottom: `2px solid ${isInternal ? "#1e4b7a" : "#b45309"}`,
          borderBottomRightRadius: 3,
          touchAction: "none",
        }}
      />
    </div>
  );
}

function InteractivePageSheet({
  pdfDoc,
  page,
  pageNumber,
  totalPages,
  fields,
  onCommitBox,
  onToggleRole,
  onRemoveBox,
  onClearPage,
  onFocusPage,
  onDropPreset,
  registerSheetEl,
}) {
  const outerRef = useRef(null);
  const sheetRef = useRef(null);
  const canvasRef = useRef(null);
  const [scale, setScale] = useState(1);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isVisible, setIsVisible] = useState(pageNumber <= 3);
  const pageFields = fields.filter((f) => (f.page_number || 1) === pageNumber);
  const natW = page.width || 612;
  const natH = page.height || 792;

  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;
    registerSheetEl(pageNumber, el);
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((en) => en.isIntersecting)) setIsVisible(true);
      },
      { rootMargin: "450px 0px" }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      registerSheetEl(pageNumber, null);
    };
  }, [pageNumber, registerSheetEl]);

  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0) setScale(Math.min(1, el.clientWidth / natW));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [natW]);

  // Lazy PDF rendering — keeps 50-page documents fast and low-memory
  useEffect(() => {
    if (!pdfDoc || !isVisible || !canvasRef.current) return;
    let cancelled = false;
    let renderTask = null;

    async function draw() {
      try {
        const pg = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const vp = pg.getViewport({ scale: 1.25 });
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        renderTask = pg.render({ canvasContext: ctx, viewport: vp });
        await renderTask.promise;
      } catch {
        // Ignored when cancelled during rapid scrolling/unmount
      }
    }

    draw();
    return () => {
      cancelled = true;
      renderTask?.cancel?.();
    };
  }, [pdfDoc, pageNumber, isVisible]);

  function handleDragOver(e) {
    if (e.dataTransfer.types.includes(DND_MIME)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      if (!isDragOver) setIsDragOver(true);
    }
  }

  function handleDragLeave(e) {
    if (!e.currentTarget.contains(e.relatedTarget)) setIsDragOver(false);
  }

  function handleDrop(e) {
    e.preventDefault();
    setIsDragOver(false);
    const raw = e.dataTransfer.getData(DND_MIME);
    if (!raw) return;
    let preset;
    try {
      preset = JSON.parse(raw);
    } catch {
      return;
    }
    const rect = sheetRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const xPct = ((e.clientX - rect.left) / rect.width) * 100 - preset.w / 2;
    const yPct = ((e.clientY - rect.top) / rect.height) * 100 - preset.h / 2;
    onDropPreset(
      preset,
      pageNumber,
      Math.max(0, Math.min(100 - preset.w, Number(xPct.toFixed(2)))),
      Math.max(0, Math.min(100 - preset.h, Number(yPct.toFixed(2))))
    );
  }

  const orientation = natW > natH ? "Landscape" : "Portrait";

  return (
    <div
      ref={outerRef}
      id={`sig-page-sheet-${pageNumber}`}
      onMouseDown={() => onFocusPage(pageNumber)}
      style={{ margin: "0 auto 24px", width: "100%", maxWidth: natW > natH ? 960 : 816 }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: 11,
          color: "var(--cl-text-muted)",
          marginBottom: 6,
          padding: "0 4px",
        }}
      >
        <span style={{ fontWeight: 500 }}>
          Page {pageNumber} of {totalPages} · {orientation}
        </span>
        <Space size={8}>
          <span>
            {pageFields.length} {pageFields.length === 1 ? "box" : "boxes"}
          </span>
          {pageFields.length > 0 ? (
            <button
              type="button"
              onClick={() => onClearPage(pageNumber)}
              style={{
                border: "none",
                background: "transparent",
                padding: 0,
                fontSize: 11,
                color: "var(--cl-danger-text)",
                cursor: "pointer",
              }}
            >
              Remove all on page
            </button>
          ) : null}
        </Space>
      </div>
      <div
        ref={sheetRef}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        style={{
          position: "relative",
          overflow: "hidden",
          borderRadius: 4,
          border: isDragOver ? "2px solid var(--cl-primary)" : "1px solid var(--cl-border)",
          background: "#ffffff",
          aspectRatio: `${natW} / ${natH}`,
        }}
      >
        {pdfDoc ? (
          <canvas
            ref={canvasRef}
            style={{
              pointerEvents: "none",
              display: "block",
              width: "100%",
              height: "100%",
              userSelect: "none",
            }}
          />
        ) : page.html ? (
          <div
            className="clausen-docx-host"
            style={{
              pointerEvents: "none",
              transformOrigin: "top left",
              userSelect: "none",
              width: `${natW}px`,
              transform: scale < 1 ? `scale(${scale})` : undefined,
            }}
            dangerouslySetInnerHTML={{ __html: page.html }}
          />
        ) : (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: "100%",
              height: "100%",
              fontSize: 12,
              color: "#6b7280",
            }}
          >
            Page {pageNumber}
          </div>
        )}

        {pageFields.map((field) => (
          <DraggableBox
            key={field.id}
            field={field}
            containerRef={sheetRef}
            onCommit={onCommitBox}
            onToggleRole={onToggleRole}
            onRemove={onRemoveBox}
          />
        ))}
      </div>
    </div>
  );
}

export function SignaturePlacementEditor({
  mode = "footer",
  fields = [],
  onModeChange,
  onFieldsChange,
  onSave,
  saving = false,
  documentId = null,
  versionId = null,
  documentMime = "",
  documentFilename = "",
}) {
  const [pages, setPages] = useState([{ html: "", width: 612, height: 792 }]);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [activePage, setActivePage] = useState(1);
  const [docLoading, setDocLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const stageRef = useRef(null);
  const scrollerRef = useRef(null);
  const sheetElsRef = useRef(new Map());
  const autoFilledForRef = useRef(null);
  const fieldsRef = useRef(fields);
  useEffect(() => {
    fieldsRef.current = fields;
  }, [fields]);

  const registerSheetEl = useCallback((pNum, el) => {
    if (el) sheetElsRef.current.set(pNum, el);
    else sheetElsRef.current.delete(pNum);
  }, []);

  useEffect(() => {
    if (mode !== "custom" || !scrollerRef.current) return;
    const scroller = scrollerRef.current;
    function onScroll() {
      const sRect = scroller.getBoundingClientRect();
      const sMid = sRect.top + sRect.height * 0.4;
      let bestPage = 1;
      let bestDist = Infinity;
      sheetElsRef.current.forEach((el, pNum) => {
        const r = el.getBoundingClientRect();
        const mid = r.top + r.height / 2;
        const dist = Math.abs(mid - sMid);
        if (dist < bestDist) {
          bestDist = dist;
          bestPage = pNum;
        }
      });
      setActivePage(bestPage);
    }
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [mode, pages.length]);

  useEffect(() => {
    if (mode !== "custom" || !documentId || !versionId) return;
    let cancelled = false;
    let loadedPdf = null;

    async function loadPages() {
      setDocLoading(true);
      setLoadError("");
      try {
        let fetchUrl = null;
        let treatAsPdf = false;
        try {
          const pdfRes = await apiRequest(
            `/documents/${documentId}/versions/${versionId}/preview-pdf-url`
          );
          if (pdfRes?.download_url) {
            fetchUrl = pdfRes.download_url;
            treatAsPdf = true;
          }
        } catch {
          // Fall back to raw file URL if canonical PDF endpoint is unavailable
        }
        if (!fetchUrl) {
          const urlRes = await apiRequest(
            `/documents/${documentId}/versions/${versionId}/download-url`
          );
          fetchUrl = urlRes.download_url;
        }
        const res = await fetch(fetchUrl);
        if (!res.ok) throw new Error("Document fetch failed");
        const blob = await res.blob();
        const ab = await blob.arrayBuffer();
        if (cancelled) return;

        const lower = (documentFilename || "").toLowerCase();
        const isPdf = treatAsPdf || documentMime === "application/pdf" || lower.endsWith(".pdf");
        const isDocx =
          !isPdf && (documentMime.includes("wordprocessingml") || lower.endsWith(".docx"));

        if (isPdf) {
          const doc = await pdfjsLib.getDocument({ data: ab, isEvalSupported: false }).promise;
          loadedPdf = doc;
          if (cancelled) {
            doc.destroy?.().catch(() => {});
            return;
          }
          // Read exact oriented page dimensions for every page without eagerly rendering all 50 canvases!
          const pageMetas = [];
          for (let pNum = 1; pNum <= doc.numPages; pNum += 1) {
            const p = await doc.getPage(pNum);
            const vp = p.getViewport({ scale: 1 });
            pageMetas.push({ width: vp.width, height: vp.height });
          }
          if (!cancelled && pageMetas.length > 0) {
            setPdfDoc(doc);
            setPages(pageMetas);
            // Auto-populate default footer boxes on EVERY page when entering Custom mode with no saved boxes
            const key = `${documentId}:${versionId}`;
            if ((fieldsRef.current || []).length === 0 && autoFilledForRef.current !== key) {
              autoFilledForRef.current = key;
              onFieldsChange(buildFooterPlacementsForPages(pageMetas));
            }
          }
        } else if (isDocx && stageRef.current) {
          const stage = stageRef.current;
          stage.innerHTML = "";
          await renderAsync(ab, stage, undefined, {
            className: "clausen-docx",
            inWrapper: true,
            breakPages: true,
            renderHeaders: true,
            renderFooters: true,
          });
          await new Promise((r) => window.requestAnimationFrame(r));
          if (cancelled) return;
          const styleEls = [...stage.querySelectorAll("style")].map((s) => s.outerHTML).join("\n");
          const split = splitDocxIntoPageHtmls(stage).map((pg) => ({
            ...pg,
            html: styleEls + pg.html,
          }));
          stage.innerHTML = "";
          setPdfDoc(null);
          setPages(split);
          const key = `${documentId}:${versionId}`;
          if ((fieldsRef.current || []).length === 0 && autoFilledForRef.current !== key) {
            autoFilledForRef.current = key;
            onFieldsChange(buildFooterPlacementsForPages(split));
          }
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err?.message || "Could not load document pages.");
          setPdfDoc(null);
          setPages([{ html: "", width: 612, height: 792 }]);
        }
      } finally {
        if (!cancelled) setDocLoading(false);
      }
    }

    loadPages();
    return () => {
      cancelled = true;
      loadedPdf?.destroy?.().catch(() => {});
    };
  }, [mode, documentId, versionId, documentMime, documentFilename, onFieldsChange]);

  const pageFieldCounts = useMemo(() => {
    const counts = {};
    for (const f of fields) {
      const p = f.page_number || 1;
      counts[p] = (counts[p] || 0) + 1;
    }
    return counts;
  }, [fields]);

  const pagesWithFields = Object.keys(pageFieldCounts).length;
  const hasInternal = fields.some((f) => f.party_role === "internal");
  const hasCounterparty = fields.some((f) => f.party_role === "counterparty");

  function addFieldAt(preset, pageNumber, xPct, yPct) {
    setActivePage(pageNumber);
    onFieldsChange([
      ...fields,
      {
        id: nextFieldId(),
        party_role: preset.party_role,
        field_type: preset.field_type,
        label: preset.label,
        page_number: pageNumber,
        x_pct: xPct,
        y_pct: yPct,
        width_pct: preset.w,
        height_pct: preset.h,
        required: true,
        auto_placed: false,
      },
    ]);
  }

  function addFieldOnVisiblePage(preset) {
    const existingOnPage = fields.filter((f) => (f.page_number || 1) === activePage).length;
    const baseY = Math.max(10, Math.min(88, 72 - (existingOnPage % 5) * 6));
    const baseX = preset.party_role === "internal" ? 8 : 70;
    addFieldAt(preset, activePage, baseX, baseY);
  }

  function handleCommitBox(id, updates) {
    onFieldsChange(
      fields.map((f) => (f.id === id ? { ...f, ...updates, auto_placed: false } : f))
    );
  }

  function handleToggleRole(id) {
    onFieldsChange(
      fields.map((f) => {
        if (f.id !== id) return f;
        const nextRole = f.party_role === "internal" ? "counterparty" : "internal";
        return {
          ...f,
          party_role: nextRole,
          label: nextRole === "internal" ? "Internal Sign" : "External Party Sign",
        };
      })
    );
  }

  function handleRemoveBox(id) {
    onFieldsChange(fields.filter((f) => f.id !== id));
  }

  function handleClearPage(pageNumber) {
    onFieldsChange(fields.filter((f) => (f.page_number || 1) !== pageNumber));
  }

  function handleApplyAutoFooterAllPages() {
    onFieldsChange(buildFooterPlacementsForPages(pages));
  }

  function jumpToPage(pNum) {
    const target = Math.max(1, Math.min(pages.length, Number(pNum) || 1));
    setActivePage(target);
    const el = document.getElementById(`sig-page-sheet-${target}`);
    const scroller = scrollerRef.current;
    if (el && scroller) {
      scroller.scrollTo({ top: Math.max(0, el.offsetTop - 16), behavior: "smooth" });
    }
  }

  const pageSelectOptions = useMemo(
    () =>
      pages.map((_, idx) => {
        const pn = idx + 1;
        const cnt = pageFieldCounts[pn] || 0;
        return {
          value: pn,
          label: `Page ${pn}${cnt > 0 ? ` (${cnt})` : " (none)"}`,
        };
      }),
    [pages, pageFieldCounts]
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div
        ref={stageRef}
        aria-hidden="true"
        className="clausen-docx-host"
        style={{ pointerEvents: "none", position: "fixed", left: -9999, top: 0, width: 816, opacity: 0 }}
      />

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          border: "1px solid var(--cl-border)",
          borderRadius: 8,
          padding: "12px 14px",
          background: "var(--cl-surface)",
        }}
      >
        <Space wrap>
          <span style={{ fontSize: 12, fontWeight: 500, color: "var(--cl-text)" }}>
            Signature placement:
          </span>
          <Segmented
            value={mode}
            onChange={(nextMode) => {
              if (nextMode === "custom") autoFilledForRef.current = null;
              onModeChange(nextMode);
            }}
            options={[
              { label: "Footer (Standard)", value: "footer" },
              { label: "Custom Sign Placement", value: "custom" },
            ]}
          />
        </Space>
        {onSave ? (
          <Button type="primary" loading={saving} icon={<Save size={14} />} onClick={onSave}>
            Save Placement
          </Button>
        ) : null}
      </div>

      {mode === "footer" ? (
        <div
          style={{
            border: "1px solid var(--cl-border)",
            borderRadius: 8,
            background: "var(--cl-surface-subtle)",
            padding: 20,
            fontSize: 13,
            color: "var(--cl-text-muted)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 500, color: "var(--cl-text)" }}>
            <FileSignature size={16} />
            Standard footer signature block
          </div>
          <p style={{ margin: "6px 0 0" }}>
            Both internal party and external party signatures are placed automatically in the footer
            of every page of the executed agreement. Switch to{" "}
            <strong style={{ color: "var(--cl-text)" }}>Custom Sign Placement</strong> to start from
            automatic footer boxes on every page and move, resize, remove, or add boxes individually.
          </p>
        </div>
      ) : (
        <div
          style={{
            border: "1px solid var(--cl-border)",
            borderRadius: 8,
            overflow: "hidden",
            background: "var(--cl-surface)",
          }}
        >
          {loadError ? (
            <Alert type="error" showIcon title={loadError} style={{ margin: 12 }} />
          ) : null}

          {!docLoading && (!hasInternal || !hasCounterparty) ? (
            <Alert
              type="warning"
              showIcon
              style={{ margin: "10px 12px 0" }}
              title={
                fields.length === 0
                  ? "No signature boxes configured. Click 'Auto-place Footer on All Pages' or add boxes manually before saving."
                  : `Missing placement for: ${[!hasInternal && "Internal Party", !hasCounterparty && "External Party"].filter(Boolean).join(" and ")}.`
              }
            />
          ) : null}

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              borderBottom: "1px solid var(--cl-border)",
              background: "var(--cl-surface-subtle)",
              padding: "8px 12px",
            }}
          >
            <Space wrap size={6}>
              {FIELD_PRESETS.map((preset) => {
                const isInt = preset.party_role === "internal";
                return (
                  <button
                    key={`${preset.party_role}-${preset.field_type}`}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(DND_MIME, JSON.stringify(preset));
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    onClick={() => addFieldOnVisiblePage(preset)}
                    title={`Drag onto any page or click to place on Page ${activePage}`}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      height: 28,
                      padding: "0 8px",
                      borderRadius: 6,
                      fontSize: 11,
                      fontWeight: 500,
                      cursor: "grab",
                      border: isInt ? "1px solid #93c5fd" : "1px solid #fcd34d",
                      background: isInt ? "var(--cl-info-bg)" : "#fffbeb",
                      color: isInt ? "var(--cl-info-text)" : "#92400e",
                    }}
                  >
                    <GripVertical size={12} style={{ opacity: 0.6 }} />
                    {preset.label}
                  </button>
                );
              })}

              <Popconfirm
                title="Reset footer boxes on all pages?"
                description={`This will place default footer signature boxes on all ${pages.length} ${pages.length === 1 ? "page" : "pages"}.`}
                onConfirm={handleApplyAutoFooterAllPages}
                okText="Apply to all"
                cancelText="Cancel"
                disabled={docLoading || pages.length === 0}
              >
                <Tooltip title="Automatically place footer signature boxes on every page">
                  <Button size="small" icon={<LayoutGrid size={13} />} disabled={docLoading || pages.length === 0}>
                    Auto-place footer ({pages.length}p)
                  </Button>
                </Tooltip>
              </Popconfirm>
            </Space>

            <Space wrap size={6}>
              <span style={{ fontSize: 11.5, color: "var(--cl-text-muted)" }}>
                {pagesWithFields}/{pages.length} pages · {fields.length} boxes
              </span>
              <Button
                size="small"
                icon={<ChevronLeft size={14} />}
                disabled={activePage <= 1}
                onClick={() => jumpToPage(activePage - 1)}
                aria-label="Previous page"
              />
              <Select
                size="small"
                showSearch
                style={{ width: 138 }}
                value={activePage}
                options={pageSelectOptions}
                onChange={jumpToPage}
                filterOption={(input, option) =>
                  (option?.label || "").toLowerCase().includes(input.toLowerCase())
                }
                aria-label="Jump to page"
              />
              <Button
                size="small"
                icon={<ChevronRight size={14} />}
                disabled={activePage >= pages.length}
                onClick={() => jumpToPage(activePage + 1)}
                aria-label="Next page"
              />
            </Space>
          </div>

          <div
            ref={scrollerRef}
            style={{
              position: "relative",
              maxHeight: "68vh",
              overflow: "auto",
              background: "var(--cl-bg-canvas)",
              padding: 20,
              scrollbarGutter: "stable",
            }}
          >
            {docLoading ? (
              <div style={{ textAlign: "center", padding: "48px 0" }}>
                <Spin />
                <div style={{ marginTop: 10, fontSize: 12.5, color: "var(--cl-text-muted)" }}>
                  Preparing pages and automatic footer placements…
                </div>
              </div>
            ) : (
              pages.map((page, idx) => (
                <InteractivePageSheet
                  key={idx}
                  pdfDoc={pdfDoc}
                  page={page}
                  pageNumber={idx + 1}
                  totalPages={pages.length}
                  fields={fields}
                  onCommitBox={handleCommitBox}
                  onToggleRole={handleToggleRole}
                  onRemoveBox={handleRemoveBox}
                  onClearPage={handleClearPage}
                  onFocusPage={setActivePage}
                  onDropPreset={addFieldAt}
                  registerSheetEl={registerSheetEl}
                />
              ))
            )}
          </div>

          <div
            style={{
              borderTop: "1px solid var(--cl-border)",
              background: "var(--cl-surface-subtle)",
              padding: "6px 12px",
              textAlign: "center",
              fontSize: 11,
              color: "var(--cl-text-muted)",
            }}
          >
            Default footer boxes are auto-placed across every page as a starting draft. Drag to move,
            drag the corner to resize, double-click a label to switch role, or remove boxes on pages
            that don&apos;t need signatures. Blue = Internal · Amber = External Party.
          </div>
        </div>
      )}
    </div>
  );
}
