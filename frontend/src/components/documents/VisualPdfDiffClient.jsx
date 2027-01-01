"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { Alert, Button, Segmented, Space, Spin, Switch, Tooltip } from "antd";
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Layers,
  MoveHorizontal,
  SkipForward,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

const PIXEL_DELTA_THRESHOLD = 28;
const BLOCK_SIZE = 16;

function colorDiff(r1, g1, b1, r2, g2, b2) {
  return Math.max(Math.abs(r1 - r2), Math.abs(g1 - g2), Math.abs(b1 - b2));
}

function luma(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

async function renderPageToCanvas(doc, pageNum, scale, targetCanvas) {
  const page = await doc.getPage(pageNum);
  const viewport = page.getViewport({ scale });
  targetCanvas.width = Math.ceil(viewport.width);
  targetCanvas.height = Math.ceil(viewport.height);
  const ctx = targetCanvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, targetCanvas.width, targetCanvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return { width: targetCanvas.width, height: targetCanvas.height };
}

function buildDiffMask(canvasA, canvasB) {
  const w = Math.max(canvasA.width, canvasB.width);
  const h = Math.max(canvasA.height, canvasB.height);
  const padA = document.createElement("canvas");
  const padB = document.createElement("canvas");
  padA.width = w;
  padA.height = h;
  padB.width = w;
  padB.height = h;
  const ctxA = padA.getContext("2d", { willReadFrequently: true });
  const ctxB = padB.getContext("2d", { willReadFrequently: true });
  ctxA.fillStyle = "#ffffff";
  ctxA.fillRect(0, 0, w, h);
  ctxB.fillStyle = "#ffffff";
  ctxB.fillRect(0, 0, w, h);
  ctxA.drawImage(canvasA, 0, 0);
  ctxB.drawImage(canvasB, 0, 0);

  const imgA = ctxA.getImageData(0, 0, w, h);
  const imgB = ctxB.getImageData(0, 0, w, h);
  const dA = imgA.data;
  const dB = imgB.data;

  const cols = Math.ceil(w / BLOCK_SIZE);
  const rows = Math.ceil(h / BLOCK_SIZE);
  const changedBlocks = new Uint8Array(cols * rows);
  let changedPixels = 0;

  const overlayCanvas = document.createElement("canvas");
  overlayCanvas.width = w;
  overlayCanvas.height = h;
  const ctxO = overlayCanvas.getContext("2d");
  const imgO = ctxO.createImageData(w, h);
  const dO = imgO.data;

  for (let y = 0; y < h; y++) {
    const rowIdx = Math.floor(y / BLOCK_SIZE) * cols;
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const r1 = dA[idx], g1 = dA[idx + 1], b1 = dA[idx + 2];
      const r2 = dB[idx], g2 = dB[idx + 1], b2 = dB[idx + 2];
      const diff = colorDiff(r1, g1, b1, r2, g2, b2);

      if (diff > PIXEL_DELTA_THRESHOLD) {
        changedPixels++;
        changedBlocks[rowIdx + Math.floor(x / BLOCK_SIZE)] = 1;
        const l1 = luma(r1, g1, b1);
        const l2 = luma(r2, g2, b2);
        if (l1 < 235 && l2 >= 235) {
          // Present only in original (removed ink) -> red
          dO[idx] = 220; dO[idx + 1] = 38; dO[idx + 2] = 38; dO[idx + 3] = 235;
        } else if (l2 < 235 && l1 >= 235) {
          // Present only in new (added ink) -> emerald
          dO[idx] = 5; dO[idx + 1] = 150; dO[idx + 2] = 105; dO[idx + 3] = 235;
        } else {
          // Both have ink but color/style changed -> vivid amber-orange
          dO[idx] = 234; dO[idx + 1] = 88; dO[idx + 2] = 12; dO[idx + 3] = 240;
        }
      } else {
        // Soften unchanged content so differences pop cleanly
        const avg = Math.round(luma(r2, g2, b2) * 0.55 + 255 * 0.45);
        dO[idx] = avg; dO[idx + 1] = avg; dO[idx + 2] = avg; dO[idx + 3] = 255;
      }
    }
  }
  ctxO.putImageData(imgO, 0, 0);

  // Merge adjacent changed blocks into crisp highlight boxes for side-by-side mode
  const rects = [];
  for (let r = 0; r < rows; r++) {
    let startC = -1;
    for (let c = 0; c <= cols; c++) {
      const active = c < cols && changedBlocks[r * cols + c] === 1;
      if (active && startC === -1) {
        startC = c;
      } else if (!active && startC !== -1) {
        rects.push({
          x: startC * BLOCK_SIZE,
          y: r * BLOCK_SIZE,
          w: (c - startC) * BLOCK_SIZE,
          h: BLOCK_SIZE,
        });
        startC = -1;
      }
    }
  }

  return {
    w,
    h,
    changedPixels,
    changedRatio: w * h > 0 ? changedPixels / (w * h) : 0,
    overlayCanvas,
    rects,
  };
}

function drawBoxes(canvas, rects, strokeColor, fillColor) {
  const ctx = canvas.getContext("2d");
  ctx.save();
  ctx.fillStyle = fillColor;
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 1.5;
  for (const r of rects) {
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, Math.max(1, r.w - 1), Math.max(1, r.h - 1));
  }
  ctx.restore();
}

export default function VisualPdfDiffClient({
  fromPdfUrl,
  toPdfUrl,
  fromLabel = "Before",
  toLabel = "After",
  onSummaryChange = null,
}) {
  const [fromDoc, setFromDoc] = useState(null);
  const [toDoc, setToDoc] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pageNum, setPageNum] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [viewMode, setViewMode] = useState("side_by_side"); // side_by_side | overlay | slider
  const [highlightBoxes, setHighlightBoxes] = useState(true);
  const [zoom, setZoom] = useState(1.0);
  const [sliderPct, setSliderPct] = useState(50);
  const [pageStats, setPageStats] = useState({}); // { [pageNum]: { changedPixels, pct } }
  const [rendering, setRendering] = useState(false);
  const [currentChangePct, setCurrentChangePct] = useState(0);

  const leftCanvasRef = useRef(null);
  const rightCanvasRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const sliderBaseRef = useRef(null);
  const sliderTopRef = useRef(null);
  const sliderWrapRef = useRef(null);
  const draggingRef = useRef(false);
  const leftScrollRef = useRef(null);
  const rightScrollRef = useRef(null);
  const syncingScrollRef = useRef(false);

  // 1. Load both PDFs
  useEffect(() => {
    let cancelled = false;
    let taskA = null;
    let taskB = null;

    async function load() {
      if (!fromPdfUrl || !toPdfUrl) {
        setLoading(false);
        setError("Rendered PDF preview is unavailable for one or both versions.");
        return;
      }
      setLoading(true);
      setError("");
      setPageStats({});
      try {
        taskA = pdfjsLib.getDocument(fromPdfUrl);
        taskB = pdfjsLib.getDocument(toPdfUrl);
        const [docA, docB] = await Promise.all([taskA.promise, taskB.promise]);
        if (cancelled) return;
        setFromDoc(docA);
        setToDoc(docB);
        const maxP = Math.max(docA.numPages, docB.numPages);
        setTotalPages(maxP);
        setPageNum(1);
      } catch {
        if (!cancelled) {
          setError("Could not load rendered PDFs for visual comparison.");
          setFromDoc(null);
          setToDoc(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
      taskA?.destroy?.().catch(() => {});
      taskB?.destroy?.().catch(() => {});
    };
  }, [fromPdfUrl, toPdfUrl]);

  // 2. Quick background scan across all pages at low scale to mark changed pages
  useEffect(() => {
    if (!fromDoc || !toDoc) return;
    let cancelled = false;

    async function scanPages() {
      const maxP = Math.max(fromDoc.numPages, toDoc.numPages);
      const stats = {};
      const tmpA = document.createElement("canvas");
      const tmpB = document.createElement("canvas");
      let changedPagesCount = 0;

      for (let p = 1; p <= maxP; p++) {
        if (cancelled) return;
        const hasA = p <= fromDoc.numPages;
        const hasB = p <= toDoc.numPages;
        if (hasA && hasB) {
          await Promise.all([
            renderPageToCanvas(fromDoc, p, 0.45, tmpA),
            renderPageToCanvas(toDoc, p, 0.45, tmpB),
          ]);
          const w = Math.max(tmpA.width, tmpB.width);
          const h = Math.max(tmpA.height, tmpB.height);
          const padA = document.createElement("canvas");
          const padB = document.createElement("canvas");
          padA.width = w; padA.height = h;
          padB.width = w; padB.height = h;
          const cA = padA.getContext("2d", { willReadFrequently: true });
          const cB = padB.getContext("2d", { willReadFrequently: true });
          cA.fillStyle = "#fff"; cA.fillRect(0, 0, w, h); cA.drawImage(tmpA, 0, 0);
          cB.fillStyle = "#fff"; cB.fillRect(0, 0, w, h); cB.drawImage(tmpB, 0, 0);
          const dA = cA.getImageData(0, 0, w, h).data;
          const dB = cB.getImageData(0, 0, w, h).data;
          let diffCount = 0;
          for (let i = 0; i < dA.length; i += 4) {
            if (colorDiff(dA[i], dA[i + 1], dA[i + 2], dB[i], dB[i + 1], dB[i + 2]) > PIXEL_DELTA_THRESHOLD) {
              diffCount++;
            }
          }
          const pct = (diffCount / Math.max(1, w * h)) * 100;
          stats[p] = { changed: diffCount > 0, changedPixels: diffCount, pct };
          if (diffCount > 0) changedPagesCount++;
        } else {
          stats[p] = { changed: true, changedPixels: 1, pct: 100 };
          changedPagesCount++;
        }
      }
      if (!cancelled) {
        setPageStats(stats);
        onSummaryChange?.({ totalPages: maxP, changedPages: changedPagesCount, stats });
      }
    }

    scanPages();
    return () => {
      cancelled = true;
    };
  }, [fromDoc, toDoc, onSummaryChange]);

  // 3. Render active page + diff overlay according to mode & zoom
  useEffect(() => {
    if (!fromDoc || !toDoc) return;
    let cancelled = false;

    async function renderActive() {
      setRendering(true);
      try {
        const tmpA = document.createElement("canvas");
        const tmpB = document.createElement("canvas");
        const hasA = pageNum <= fromDoc.numPages;
        const hasB = pageNum <= toDoc.numPages;

        if (hasA) await renderPageToCanvas(fromDoc, pageNum, zoom, tmpA);
        else { tmpA.width = 600; tmpA.height = 800; const c = tmpA.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, 600, 800); }

        if (hasB) await renderPageToCanvas(toDoc, pageNum, zoom, tmpB);
        else { tmpB.width = 600; tmpB.height = 800; const c = tmpB.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, 600, 800); }

        if (cancelled) return;

        const diff = buildDiffMask(tmpA, tmpB);
        setCurrentChangePct(diff.changedRatio * 100);

        if (viewMode === "side_by_side") {
          const lCanvas = leftCanvasRef.current;
          const rCanvas = rightCanvasRef.current;
          if (lCanvas) {
            lCanvas.width = diff.w;
            lCanvas.height = diff.h;
            const ctx = lCanvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, diff.w, diff.h);
            if (hasA) ctx.drawImage(tmpA, 0, 0);
            if (highlightBoxes && diff.rects.length > 0) {
              drawBoxes(lCanvas, diff.rects, "rgba(220, 38, 38, 0.55)", "rgba(220, 38, 38, 0.14)");
            }
          }
          if (rCanvas) {
            rCanvas.width = diff.w;
            rCanvas.height = diff.h;
            const ctx = rCanvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, diff.w, diff.h);
            if (hasB) ctx.drawImage(tmpB, 0, 0);
            if (highlightBoxes && diff.rects.length > 0) {
              drawBoxes(rCanvas, diff.rects, "rgba(234, 88, 12, 0.65)", "rgba(245, 158, 11, 0.16)");
            }
          }
        } else if (viewMode === "overlay") {
          const oCanvas = overlayCanvasRef.current;
          if (oCanvas) {
            oCanvas.width = diff.w;
            oCanvas.height = diff.h;
            const ctx = oCanvas.getContext("2d");
            ctx.clearRect(0, 0, diff.w, diff.h);
            ctx.drawImage(diff.overlayCanvas, 0, 0);
          }
        } else if (viewMode === "slider") {
          const bCanvas = sliderBaseRef.current;
          const tCanvas = sliderTopRef.current;
          if (bCanvas) {
            bCanvas.width = diff.w;
            bCanvas.height = diff.h;
            const ctx = bCanvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, diff.w, diff.h);
            if (hasA) ctx.drawImage(tmpA, 0, 0);
          }
          if (tCanvas) {
            tCanvas.width = diff.w;
            tCanvas.height = diff.h;
            const ctx = tCanvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, diff.w, diff.h);
            if (hasB) ctx.drawImage(tmpB, 0, 0);
          }
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    }

    renderActive();
    return () => {
      cancelled = true;
    };
  }, [fromDoc, toDoc, pageNum, zoom, viewMode, highlightBoxes]);

  const changedPagesList = useMemo(
    () =>
      Object.entries(pageStats)
        .filter(([, s]) => s.changed)
        .map(([p]) => Number(p))
        .sort((a, b) => a - b),
    [pageStats]
  );

  const nextChangedPage = useMemo(() => {
    if (changedPagesList.length === 0) return null;
    return changedPagesList.find((p) => p > pageNum) ?? changedPagesList[0];
  }, [changedPagesList, pageNum]);

  function handleSyncScroll(source) {
    if (syncingScrollRef.current) return;
    const srcEl = source === "left" ? leftScrollRef.current : rightScrollRef.current;
    const dstEl = source === "left" ? rightScrollRef.current : leftScrollRef.current;
    if (!srcEl || !dstEl) return;
    syncingScrollRef.current = true;
    dstEl.scrollTop = srcEl.scrollTop;
    dstEl.scrollLeft = srcEl.scrollLeft;
    requestAnimationFrame(() => {
      syncingScrollRef.current = false;
    });
  }

  function updateSliderFromClientX(clientX) {
    const el = sliderWrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    setSliderPct(pct);
  }

  if (loading) {
    return (
      <div style={{ padding: 56, textAlign: "center" }}>
        <Spin />
        <div style={{ marginTop: 10, fontSize: 12.5, color: "var(--cl-text-muted)" }}>
          Loading rendered document pages…
        </div>
      </div>
    );
  }

  if (error) {
    return <Alert type="warning" showIcon title={error} />;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {/* Visual Diff Controls */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          padding: "8px 12px",
          borderRadius: 8,
          border: "1px solid var(--cl-border)",
          background: "var(--cl-surface-subtle)",
        }}
      >
        <Space wrap size={8}>
          <Segmented
            size="small"
            value={viewMode}
            onChange={setViewMode}
            options={[
              {
                value: "side_by_side",
                label: (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <Columns2 size={13} /> Side-by-Side
                  </span>
                ),
              },
              {
                value: "overlay",
                label: (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <Layers size={13} /> Overlay
                  </span>
                ),
              },
              {
                value: "slider",
                label: (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <MoveHorizontal size={13} /> Wipe
                  </span>
                ),
              },
            ]}
          />
          {viewMode === "side_by_side" ? (
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 12,
                color: "var(--cl-text-secondary)",
                cursor: "pointer",
              }}
            >
              <Switch size="small" checked={highlightBoxes} onChange={setHighlightBoxes} />
              Highlight changes
            </label>
          ) : null}
        </Space>

        <Space wrap size={6}>
          <Button
            size="small"
            icon={<ChevronLeft size={14} />}
            disabled={pageNum <= 1}
            onClick={() => setPageNum((p) => Math.max(1, p - 1))}
          />
          <span className="font-mono-meta" style={{ fontSize: 12, minWidth: 84, textAlign: "center" }}>
            Page {pageNum} / {totalPages}
          </span>
          <Button
            size="small"
            icon={<ChevronRight size={14} />}
            disabled={pageNum >= totalPages}
            onClick={() => setPageNum((p) => Math.min(totalPages, p + 1))}
          />
          {nextChangedPage && changedPagesList.length > 0 ? (
            <Tooltip title={`Jump to changed page ${nextChangedPage}`}>
              <Button
                size="small"
                icon={<SkipForward size={13} />}
                onClick={() => setPageNum(nextChangedPage)}
              >
                Next change
              </Button>
            </Tooltip>
          ) : null}
          <Button
            size="small"
            icon={<ZoomOut size={13} />}
            disabled={zoom <= 0.65}
            onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
          />
          <span className="font-mono-meta" style={{ fontSize: 11.5, minWidth: 38, textAlign: "center" }}>
            {Math.round(zoom * 100)}%
          </span>
          <Button
            size="small"
            icon={<ZoomIn size={13} />}
            disabled={zoom >= 1.9}
            onClick={() => setZoom((z) => Math.min(1.9, Number((z + 0.15).toFixed(2))))}
          />
        </Space>
      </div>

      {/* Page strip + Legend */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          fontSize: 11.5,
          color: "var(--cl-text-muted)",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((p) => {
            const st = pageStats[p];
            const active = p === pageNum;
            const changed = Boolean(st?.changed);
            return (
              <button
                key={p}
                type="button"
                onClick={() => setPageNum(p)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  height: 24,
                  padding: "0 8px",
                  borderRadius: 5,
                  fontSize: 11.5,
                  fontWeight: active ? 600 : 500,
                  cursor: "pointer",
                  border: active
                    ? "1px solid var(--cl-primary)"
                    : changed
                      ? "1px solid rgba(234, 88, 12, 0.5)"
                      : "1px solid var(--cl-border)",
                  background: active
                    ? "var(--cl-primary-subtle)"
                    : changed
                      ? "rgba(245, 158, 11, 0.12)"
                      : "var(--cl-surface)",
                  color: active ? "var(--cl-primary)" : "var(--cl-text-secondary)",
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: "50%",
                    background: changed ? "#ea580c" : "var(--cl-border)",
                  }}
                />
                P{p}
              </button>
            );
          })}
          {currentChangePct > 0 ? (
            <span className="font-mono-meta" style={{ color: "#ea580c", fontWeight: 600, marginLeft: 6 }}>
              {currentChangePct < 0.1 ? "<0.1" : currentChangePct.toFixed(1)}% page pixels differ
            </span>
          ) : (
            <span style={{ color: "var(--cl-success-text)", marginLeft: 6 }}>
              Page visually identical
            </span>
          )}
        </div>

        <div style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span style={{ width: 9, height: 9, borderRadius: 2, background: "#dc2626" }} /> Removed
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span style={{ width: 9, height: 9, borderRadius: 2, background: "#059669" }} /> Added
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span style={{ width: 9, height: 9, borderRadius: 2, background: "#ea580c" }} /> Color / style / shift
          </span>
        </div>
      </div>

      {/* Render area */}
      <div style={{ position: "relative" }}>
        {rendering ? (
          <div
            style={{
              position: "absolute",
              top: 10,
              right: 12,
              zIndex: 10,
              padding: "4px 10px",
              borderRadius: 6,
              background: "var(--cl-surface)",
              border: "1px solid var(--cl-border)",
              fontSize: 11.5,
              color: "var(--cl-text-muted)",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <Spin size="small" /> Rendering…
          </div>
        ) : null}

        {viewMode === "side_by_side" ? (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
              gap: 12,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: "var(--cl-text-secondary)",
                  marginBottom: 6,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <span>{fromLabel}</span>
                <span style={{ fontSize: 11, color: "var(--cl-text-muted)" }}>Baseline</span>
              </div>
              <div
                ref={leftScrollRef}
                onScroll={() => handleSyncScroll("left")}
                style={{
                  maxHeight: "62vh",
                  overflow: "auto",
                  border: "1px solid var(--cl-border)",
                  borderRadius: 8,
                  background: "var(--cl-surface-subtle)",
                  padding: 12,
                  textAlign: "center",
                }}
              >
                <canvas
                  ref={leftCanvasRef}
                  style={{
                    maxWidth: "100%",
                    height: "auto",
                    boxShadow: "0 1px 4px rgba(0,0,0,0.12)",
                    borderRadius: 2,
                  }}
                />
              </div>
            </div>

            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: "var(--cl-text-secondary)",
                  marginBottom: 6,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <span>{toLabel}</span>
                <span style={{ fontSize: 11, color: "var(--cl-primary)" }}>Compared</span>
              </div>
              <div
                ref={rightScrollRef}
                onScroll={() => handleSyncScroll("right")}
                style={{
                  maxHeight: "62vh",
                  overflow: "auto",
                  border: "1px solid var(--cl-border)",
                  borderRadius: 8,
                  background: "var(--cl-surface-subtle)",
                  padding: 12,
                  textAlign: "center",
                }}
              >
                <canvas
                  ref={rightCanvasRef}
                  style={{
                    maxWidth: "100%",
                    height: "auto",
                    boxShadow: "0 1px 4px rgba(0,0,0,0.12)",
                    borderRadius: 2,
                  }}
                />
              </div>
            </div>
          </div>
        ) : null}

        {viewMode === "overlay" ? (
          <div
            style={{
              maxHeight: "64vh",
              overflow: "auto",
              border: "1px solid var(--cl-border)",
              borderRadius: 8,
              background: "var(--cl-surface-subtle)",
              padding: 14,
              textAlign: "center",
            }}
          >
            <canvas
              ref={overlayCanvasRef}
              style={{
                maxWidth: "100%",
                height: "auto",
                boxShadow: "0 1px 4px rgba(0,0,0,0.14)",
                borderRadius: 2,
              }}
            />
          </div>
        ) : null}

        {viewMode === "slider" ? (
          <div
            style={{
              maxHeight: "64vh",
              overflow: "auto",
              border: "1px solid var(--cl-border)",
              borderRadius: 8,
              background: "var(--cl-surface-subtle)",
              padding: 14,
              textAlign: "center",
            }}
          >
            <div
              ref={sliderWrapRef}
              onPointerDown={(e) => {
                draggingRef.current = true;
                e.currentTarget.setPointerCapture?.(e.pointerId);
                updateSliderFromClientX(e.clientX);
              }}
              onPointerMove={(e) => {
                if (draggingRef.current) updateSliderFromClientX(e.clientX);
              }}
              onPointerUp={() => {
                draggingRef.current = false;
              }}
              onPointerCancel={() => {
                draggingRef.current = false;
              }}
              style={{
                position: "relative",
                display: "inline-block",
                maxWidth: "100%",
                cursor: "ew-resize",
                userSelect: "none",
                touchAction: "none",
                boxShadow: "0 1px 4px rgba(0,0,0,0.14)",
                borderRadius: 2,
                overflow: "hidden",
              }}
            >
              <canvas
                ref={sliderBaseRef}
                style={{ display: "block", maxWidth: "100%", height: "auto" }}
              />
              <canvas
                ref={sliderTopRef}
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  clipPath: `inset(0 0 0 ${sliderPct}%)`,
                }}
              />
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: `${sliderPct}%`,
                  width: 2,
                  background: "var(--cl-primary)",
                  transform: "translateX(-1px)",
                  pointerEvents: "none",
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    top: "50%",
                    left: "50%",
                    transform: "translate(-50%, -50%)",
                    width: 28,
                    height: 28,
                    borderRadius: "50%",
                    background: "var(--cl-primary)",
                    color: "#fff",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    boxShadow: "0 2px 6px rgba(0,0,0,0.3)",
                  }}
                >
                  <MoveHorizontal size={14} />
                </div>
              </div>
              <div
                style={{
                  position: "absolute",
                  top: 8,
                  left: 8,
                  padding: "2px 8px",
                  borderRadius: 4,
                  background: "rgba(15, 23, 42, 0.72)",
                  color: "#fff",
                  fontSize: 11,
                  fontWeight: 600,
                  pointerEvents: "none",
                }}
              >
                {fromLabel}
              </div>
              <div
                style={{
                  position: "absolute",
                  top: 8,
                  right: 8,
                  padding: "2px 8px",
                  borderRadius: 4,
                  background: "rgba(27, 70, 115, 0.85)",
                  color: "#fff",
                  fontSize: 11,
                  fontWeight: 600,
                  pointerEvents: "none",
                }}
              >
                {toLabel}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
