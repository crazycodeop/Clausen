"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { renderAsync } from "docx-preview";
import * as pdfjsLib from "pdfjs-dist";
import { Button, Segmented, Space, Spin } from "antd";
import { FileSignature, GripVertical, Save, Trash2 } from "lucide-react";
import { apiRequest } from "@/services/apiClient";

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

const FIELD_PRESETS = [
  { party_role: "internal", field_type: "signature", label: "Internal Sign", w: 17, h: 4.2 },
  { party_role: "counterparty", field_type: "signature", label: "External Party Sign", w: 17, h: 4.2 },
];

const DND_MIME = "application/x-clausen-sig-field";

let _fieldSeq = 1;
function nextFieldId() {
  _fieldSeq += 1;
  return `sf_${_fieldSeq}`;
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
      pageMinH -
        padTop -
        padBottom -
        Math.max(0, headerH - padTop / 2) -
        Math.max(0, footerH - padBottom / 2)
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

function DraggableBox({ field, containerRef, onCommit, onRemove }) {
  const [dragPos, setDragPos] = useState(null);
  const dragStateRef = useRef(null);

  const leftPct = dragPos ? dragPos.x : field.x_pct;
  const topPct = dragPos ? dragPos.y : field.y_pct;
  const isInternal = field.party_role === "internal";

  function handlePointerDown(e) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    e.stopPropagation();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: field.x_pct,
      origY: field.y_pct,
      rectW: rect.width,
      rectH: rect.height,
    };
    setDragPos({ x: field.x_pct, y: field.y_pct });
  }

  function handlePointerMove(e) {
    const st = dragStateRef.current;
    if (!st || e.pointerId !== st.pointerId) return;
    e.preventDefault();
    const dxPct = ((e.clientX - st.startX) / st.rectW) * 100;
    const dyPct = ((e.clientY - st.startY) / st.rectH) * 100;
    const nx = Math.max(0, Math.min(100 - field.width_pct, Number((st.origX + dxPct).toFixed(2))));
    const ny = Math.max(0, Math.min(100 - field.height_pct, Number((st.origY + dyPct).toFixed(2))));
    setDragPos({ x: nx, y: ny });
  }

  function handlePointerUp(e) {
    const st = dragStateRef.current;
    if (!st || e.pointerId !== st.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const finalPos = dragPos || { x: field.x_pct, y: field.y_pct };
    dragStateRef.current = null;
    setDragPos(null);
    onCommit(field.id, finalPos.x, finalPos.y);
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={{
        position: "absolute",
        zIndex: 20,
        left: `${leftPct}%`,
        top: `${topPct}%`,
        width: `${field.width_pct}%`,
        height: `${field.height_pct}%`,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 4,
        borderRadius: 4,
        border: isInternal ? "1px dashed #1e4b7a" : "1px dashed #b45309",
        background: isInternal ? "rgba(235, 242, 248, 0.96)" : "rgba(255, 251, 235, 0.96)",
        color: isInternal ? "#153759" : "#78350f",
        padding: "0 6px",
        fontSize: 10,
        lineHeight: 1,
        fontWeight: 500,
        cursor: dragPos ? "grabbing" : "grab",
        touchAction: "none",
        userSelect: "none",
      }}
    >
      <span style={{ display: "flex", alignItems: "center", gap: 2, minWidth: 0, overflow: "hidden" }}>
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
          opacity: 0.7,
        }}
        aria-label="Remove signature box"
      >
        <Trash2 size={10} />
      </button>
    </div>
  );
}

function InteractivePageSheet({
  page,
  pageNumber,
  totalPages,
  fields,
  onCommitBox,
  onRemoveBox,
  onFocusPage,
  onDropPreset,
  registerSheetEl,
}) {
  const sheetRef = useRef(null);
  const [scale, setScale] = useState(1);
  const [isDragOver, setIsDragOver] = useState(false);
  const pageFields = fields.filter((f) => (f.page_number || 1) === pageNumber);
  const natW = page.width || 816;
  const natH = page.height || 1056;

  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    registerSheetEl(pageNumber, el);
    const update = () => {
      if (el.clientWidth > 0) setScale(Math.min(1, el.clientWidth / natW));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
      registerSheetEl(pageNumber, null);
    };
  }, [natW, pageNumber, registerSheetEl]);

  function handleDragOver(e) {
    if (e.dataTransfer.types.includes(DND_MIME)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      if (!isDragOver) setIsDragOver(true);
    }
  }

  function handleDragLeave(e) {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setIsDragOver(false);
    }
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

  return (
    <div
      id={`sig-page-sheet-${pageNumber}`}
      onMouseDown={() => onFocusPage(pageNumber)}
      style={{ margin: "0 auto 24px", width: "100%", maxWidth: 816 }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: 11,
          color: "var(--cl-text-muted)",
          marginBottom: 6,
          padding: "0 4px",
        }}
      >
        <span style={{ fontWeight: 500 }}>
          Page {pageNumber} of {totalPages}
        </span>
        <span>
          {pageFields.length} {pageFields.length === 1 ? "field" : "fields"}
        </span>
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
        {page.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={page.imageUrl}
            alt={`Page ${pageNumber}`}
            draggable={false}
            style={{
              pointerEvents: "none",
              display: "block",
              width: "100%",
              height: "100%",
              objectFit: "contain",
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
            Blank Page {pageNumber}
          </div>
        )}

        {pageFields.map((field) => (
          <DraggableBox
            key={field.id}
            field={field}
            containerRef={sheetRef}
            onCommit={onCommitBox}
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
  const [pages, setPages] = useState([{ html: "", width: 816, height: 1056 }]);
  const [activePage, setActivePage] = useState(1);
  const [docLoading, setDocLoading] = useState(false);
  const stageRef = useRef(null);
  const scrollerRef = useRef(null);
  const sheetElsRef = useRef(new Map());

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

    async function loadPages() {
      setDocLoading(true);
      try {
        // Always load the canonical rendered PDF first so page breaks & dragged
        // coordinates match the exact PDF sent to DocuSign 1:1.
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
          const pdf = await pdfjsLib.getDocument({ data: ab }).promise;
          const rendered = [];
          for (let pNum = 1; pNum <= pdf.numPages; pNum += 1) {
            const p = await pdf.getPage(pNum);
            const vp = p.getViewport({ scale: 1.35 });
            const canvas = document.createElement("canvas");
            canvas.width = vp.width;
            canvas.height = vp.height;
            await p.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
            rendered.push({
              imageUrl: canvas.toDataURL("image/png"),
              width: vp.width,
              height: vp.height,
            });
          }
          if (!cancelled && rendered.length > 0) setPages(rendered);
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
          const styleEls = [...stage.querySelectorAll("style")]
            .map((s) => s.outerHTML)
            .join("\n");
          const split = splitDocxIntoPageHtmls(stage).map((pg) => ({
            ...pg,
            html: styleEls + pg.html,
          }));
          stage.innerHTML = "";
          setPages(split);
        }
      } catch {
        if (!cancelled) setPages([{ html: "", width: 816, height: 1056 }]);
      } finally {
        if (!cancelled) setDocLoading(false);
      }
    }

    loadPages();
    return () => {
      cancelled = true;
    };
  }, [mode, documentId, versionId, documentMime, documentFilename]);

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
      },
    ]);
  }

  function addFieldOnVisiblePage(preset) {
    const existingOnPage = fields.filter((f) => (f.page_number || 1) === activePage).length;
    const baseY = Math.min(88, 76 + (existingOnPage % 4) * 5);
    const baseX = preset.party_role === "internal" ? 10 : 65;
    addFieldAt(preset, activePage, baseX, baseY);
  }

  function handleCommitBox(id, nx, ny) {
    onFieldsChange(fields.map((f) => (f.id === id ? { ...f, x_pct: nx, y_pct: ny } : f)));
  }

  function handleRemoveBox(id) {
    onFieldsChange(fields.filter((f) => f.id !== id));
  }

  function jumpToPage(pNum) {
    setActivePage(pNum);
    const el = document.getElementById(`sig-page-sheet-${pNum}`);
    const scroller = scrollerRef.current;
    if (el && scroller) {
      scroller.scrollTo({ top: Math.max(0, el.offsetTop - 16), behavior: "smooth" });
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div
        ref={stageRef}
        aria-hidden="true"
        className="clausen-docx-host"
        style={{
          pointerEvents: "none",
          position: "fixed",
          left: -9999,
          top: 0,
          width: 816,
          opacity: 0,
        }}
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
            onChange={onModeChange}
            options={[
              { label: "Footer (Standard)", value: "footer" },
              { label: "Custom Positions (Drag & Drop)", value: "custom" },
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
            of the executed agreement. Switch to{" "}
            <strong style={{ color: "var(--cl-text)" }}>Custom Positions</strong> to drag fields
            directly onto any page.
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
            </Space>
            <Space size={4}>
              <span style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>Page:</span>
              {pages.map((_, idx) => (
                <Button
                  key={idx}
                  size="small"
                  type={activePage === idx + 1 ? "primary" : "default"}
                  onClick={() => jumpToPage(idx + 1)}
                >
                  {idx + 1}
                </Button>
              ))}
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
              </div>
            ) : (
              pages.map((page, idx) => (
                <InteractivePageSheet
                  key={idx}
                  page={page}
                  pageNumber={idx + 1}
                  totalPages={pages.length}
                  fields={fields}
                  onCommitBox={handleCommitBox}
                  onRemoveBox={handleRemoveBox}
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
            Drag any button directly onto any page (or click to drop on Page {activePage}). Blue =
            Internal Party · Amber = External Party.
          </div>
        </div>
      )}
    </div>
  );
}
