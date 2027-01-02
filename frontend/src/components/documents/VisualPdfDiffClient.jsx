"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { Alert, Button, Segmented, Space, Spin, Switch, Tooltip } from "antd";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Layers,
  MoveHorizontal,
  RefreshCw,
  SkipForward,
  StopCircle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  classifyAlignedLines,
  compareAlignedLinePixels,
  extractPageLines,
  rectOverlapsAny,
} from "@/lib/visualAlignment";

// Local bundled worker (zero external CDN dependency)
pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";

const PIXEL_DELTA_THRESHOLD = 32;
const BLOCK_SIZE = 16;
const MIN_NONTEXT_BLOCK_PIXELS = 18;

function colorDiff(r1, g1, b1, r2, g2, b2) {
  return Math.max(Math.abs(r1 - r2), Math.abs(g1 - g2), Math.abs(b1 - b2));
}

function luma(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function isHexColor(val) {
  return typeof val === "string" && /^#[0-9A-Fa-f]{6}$/.test(val);
}

async function renderPageToCanvas(doc, pageNum, scale, targetCanvas, cancelToken) {
  const page = await doc.getPage(pageNum);
  if (cancelToken?.cancelled) return { width: 0, height: 0 };
  const viewport = page.getViewport({ scale });
  targetCanvas.width = Math.max(1, Math.ceil(viewport.width));
  targetCanvas.height = Math.max(1, Math.ceil(viewport.height));
  const ctx = targetCanvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, targetCanvas.width, targetCanvas.height);
  const task = page.render({ canvasContext: ctx, viewport });
  if (cancelToken) cancelToken.renderTask = task;
  try {
    await task.promise;
  } finally {
    if (cancelToken?.renderTask === task) cancelToken.renderTask = null;
  }
  return { width: targetCanvas.width, height: targetCanvas.height };
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Modern Draftable/Adobe-style highlighter wash with subtle rounded corners and
 * a crisp left accent bar (instead of harsh boxy rectangles around every cell).
 */
function drawHighlighterMarks(canvas, items, hoveredKey = null) {
  const ctx = canvas.getContext("2d");
  ctx.save();
  for (const item of items) {
    const padX = item.padX ?? 4;
    const padY = item.padY ?? 2;
    const x = Math.max(0, item.x - padX);
    const y = Math.max(0, item.y - padY);
    const w = Math.max(4, item.w + padX * 2);
    const h = Math.max(4, item.h + padY * 2);
    const isHovered = hoveredKey && item.key === hoveredKey;

    if (item.dashed) {
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = item.accent;
      ctx.lineWidth = isHovered ? 1.5 : 1;
      ctx.fillStyle = isHovered ? item.hoverFill : item.fill;
      roundRectPath(ctx, x, y, w, h, 3);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = isHovered ? item.hoverFill : item.fill;
      roundRectPath(ctx, x, y, w, h, 3);
      ctx.fill();

      // Sleek left accent bar
      ctx.fillStyle = item.accent;
      roundRectPath(ctx, x, y, isHovered ? 3.5 : 2.5, h, 2);
      ctx.fill();
    }

    if (item.tag) {
      ctx.font = "600 9.5px system-ui, -apple-system, sans-serif";
      const tw = ctx.measureText(item.tag).width + 8;
      const ty = Math.max(0, y - 14);
      ctx.fillStyle = item.accent;
      roundRectPath(ctx, x, ty, tw, 13, 3);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(item.tag, x + 4, ty + 9.8);
    }
  }
  ctx.restore();
}

/**
 * Find the matching rich OOXML finding (if any) for a highlighted line text so
 * hover tooltips display exact before -> after font size, hex color, bold, etc.
 */
function findFormatFinding(lineText, formatChanges = []) {
  const low = String(lineText || "").toLowerCase().trim();
  if (!low || formatChanges.length === 0) return null;
  // 1. Exact snippet match first
  const exact = formatChanges.find(
    (f) => String(f.snippet || "").toLowerCase().trim() === low
  );
  if (exact) return exact;
  // 2. Merged table-row line containing snippet(s) (e.g. "Client CLN")
  const matched = formatChanges.filter((f) => {
    const s = String(f.snippet || "").toLowerCase().trim();
    if (!s) return false;
    const escaped = s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|\\s|\\|)${escaped}($|\\s|\\|)`).test(low);
  });
  if (matched.length === 0) return null;
  if (matched.length === 1) return matched[0];
  // Deduplicate identical change details across cells on the same row
  const seen = new Set();
  const mergedChanges = [];
  for (const m of matched) {
    for (const c of m.changes || []) {
      const k = `${c.property}:${c.from_value}->${c.to_value}`;
      if (!seen.has(k)) {
        seen.add(k);
        mergedChanges.push(c);
      }
    }
  }
  return {
    scope: matched.map((m) => m.scope.split("·")[0].trim()).filter((v, i, a) => a.indexOf(v) === i).join(", "),
    snippet: matched.map((m) => m.snippet).join(" · "),
    changes: mergedChanges,
  };
}

function buildContentAwareOverlay(
  canvasA,
  canvasB,
  pageNum,
  classifications,
  showLayoutShifts,
  showNonTextDiffs
) {
  const w = Math.max(canvasA.width, canvasB.width);
  const h = Math.max(canvasA.height, canvasB.height);
  const padA = document.createElement("canvas");
  const padB = document.createElement("canvas");
  padA.width = w; padA.height = h;
  padB.width = w; padB.height = h;
  const ctxA = padA.getContext("2d", { willReadFrequently: true });
  const ctxB = padB.getContext("2d", { willReadFrequently: true });
  ctxA.fillStyle = "#ffffff"; ctxA.fillRect(0, 0, w, h); ctxA.drawImage(canvasA, 0, 0);
  ctxB.fillStyle = "#ffffff"; ctxB.fillRect(0, 0, w, h); ctxB.drawImage(canvasB, 0, 0);

  const dA = ctxA.getImageData(0, 0, w, h).data;
  const dB = ctxB.getImageData(0, 0, w, h).data;

  const shiftRectsA = [];
  const shiftRectsB = [];
  const directContentA = [];
  const directContentB = [];
  const directFormatA = [];
  const directFormatB = [];

  for (const c of classifications) {
    if (c.type === "layout_shift") {
      if (c.from?.page === pageNum) shiftRectsA.push(c);
      if (c.to?.page === pageNum) shiftRectsB.push(c);
    } else if (c.type === "content_removed" && c.from?.page === pageNum) {
      directContentA.push(c);
    } else if (c.type === "content_added" && c.to?.page === pageNum) {
      directContentB.push(c);
    } else if (c.type === "formatting") {
      if (c.from?.page === pageNum) directFormatA.push(c);
      if (c.to?.page === pageNum) directFormatB.push(c);
    }
  }

  const allTextRects = [
    ...shiftRectsA.map((c) => c.from),
    ...shiftRectsB.map((c) => c.to),
    ...directContentA.map((c) => c.from),
    ...directContentB.map((c) => c.to),
    ...directFormatA.map((c) => c.from),
    ...directFormatB.map((c) => c.to),
  ].filter(Boolean);

  const formatRects = [
    ...directFormatA.map((c) => c.from),
    ...directFormatB.map((c) => c.to),
  ].filter(Boolean);
  const removedRects = directContentA.map((c) => c.from).filter(Boolean);
  const addedRects = directContentB.map((c) => c.to).filter(Boolean);
  const shiftRects = [
    ...shiftRectsA.map((c) => c.from),
    ...shiftRectsB.map((c) => c.to),
  ].filter(Boolean);

  const cols = Math.ceil(w / BLOCK_SIZE);
  const rows = Math.ceil(h / BLOCK_SIZE);
  const nonTextCounts = new Uint16Array(cols * rows);

  const overlayCanvas = document.createElement("canvas");
  overlayCanvas.width = w;
  overlayCanvas.height = h;
  const ctxO = overlayCanvas.getContext("2d");
  const imgO = ctxO.createImageData(w, h);
  const dO = imgO.data;

  for (let y = 0; y < h; y += 1) {
    const rowOff = y * w;
    const rBlock = Math.floor(y / BLOCK_SIZE) * cols;
    for (let x = 0; x < w; x += 1) {
      const idx = (rowOff + x) * 4;
      const r1 = dA[idx], g1 = dA[idx + 1], b1 = dA[idx + 2];
      const r2 = dB[idx], g2 = dB[idx + 1], b2 = dB[idx + 2];
      const diff = colorDiff(r1, g1, b1, r2, g2, b2);

      // Clean muted grayscale baseline
      const base = Math.round(luma(r2, g2, b2) * 0.42 + 255 * 0.58);
      dO[idx] = base; dO[idx + 1] = base; dO[idx + 2] = base; dO[idx + 3] = 255;

      if (diff <= PIXEL_DELTA_THRESHOLD) continue;

      if (rectOverlapsAny(x, y, 1, 1, formatRects, 2)) {
        dO[idx] = 234; dO[idx + 1] = 88; dO[idx + 2] = 12; dO[idx + 3] = 235;
      } else if (rectOverlapsAny(x, y, 1, 1, addedRects, 2)) {
        dO[idx] = 5; dO[idx + 1] = 150; dO[idx + 2] = 105; dO[idx + 3] = 235;
      } else if (rectOverlapsAny(x, y, 1, 1, removedRects, 2)) {
        dO[idx] = 220; dO[idx + 1] = 38; dO[idx + 2] = 38; dO[idx + 3] = 235;
      } else if (rectOverlapsAny(x, y, 1, 1, shiftRects, 2)) {
        if (showLayoutShifts) {
          dO[idx] = 100; dO[idx + 1] = 116; dO[idx + 2] = 139; dO[idx + 3] = 165;
        }
      } else {
        // Non-text pixel delta (typically shifted 1px gray table borders, or images/logos)
        nonTextCounts[rBlock + Math.floor(x / BLOCK_SIZE)] += 1;
        if (showNonTextDiffs) {
          dO[idx] = 100; dO[idx + 1] = 116; dO[idx + 2] = 139; dO[idx + 3] = 150;
        }
      }
    }
  }
  ctxO.putImageData(imgO, 0, 0);

  const nonTextRects = [];
  if (showNonTextDiffs) {
    for (let r = 0; r < rows; r += 1) {
      let startC = -1;
      for (let c = 0; c <= cols; c += 1) {
        const active = c < cols && nonTextCounts[r * cols + c] >= MIN_NONTEXT_BLOCK_PIXELS;
        if (active && startC === -1) startC = c;
        else if (!active && startC !== -1) {
          const rx = startC * BLOCK_SIZE;
          const ry = r * BLOCK_SIZE;
          const rw = (c - startC) * BLOCK_SIZE;
          const rh = BLOCK_SIZE;
          if (!rectOverlapsAny(rx, ry, rw, rh, allTextRects, 0)) {
            nonTextRects.push({ x: rx, y: ry, w: rw, h: rh });
          }
          startC = -1;
        }
      }
    }
  }

  padA.width = 0; padA.height = 0;
  padB.width = 0; padB.height = 0;

  return {
    w,
    h,
    overlayCanvas,
    nonTextRects,
    shiftRectsA,
    shiftRectsB,
    directContentA,
    directContentB,
    directFormatA,
    directFormatB,
  };
}

export default function VisualPdfDiffClient({
  fromPdfUrl,
  toPdfUrl,
  fromLabel = "Before",
  toLabel = "After",
  formatChanges = [],
  onSummaryChange = null,
  onRetry = null,
}) {
  const [fromDoc, setFromDoc] = useState(null);
  const [toDoc, setToDoc] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pageNum, setPageNum] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [viewMode, setViewMode] = useState("side_by_side");
  const [highlightBoxes, setHighlightBoxes] = useState(true);
  const [showLayoutShifts, setShowLayoutShifts] = useState(false);
  const [showNonTextDiffs, setShowNonTextDiffs] = useState(false);
  const [zoom, setZoom] = useState(1.0);
  const [sliderPct, setSliderPct] = useState(50);
  const [alignmentData, setAlignmentData] = useState(null);
  const [pageStats, setPageStats] = useState({});
  const [scanProgress, setScanProgress] = useState(null);
  const [rendering, setRendering] = useState(false);
  const [hoverInfo, setHoverInfo] = useState(null); // { key, clientX, clientY, item }
  const [currentPageMeta, setCurrentPageMeta] = useState({
    directContent: 0,
    directFormat: 0,
    shifted: 0,
    sizeMismatch: false,
  });
  const [reloadSeq, setReloadSeq] = useState(0);

  const scanCancelRef = useRef(false);
  const leftCanvasRef = useRef(null);
  const rightCanvasRef = useRef(null);
  const leftHitItemsRef = useRef([]);
  const rightHitItemsRef = useRef([]);
  const overlayCanvasRef = useRef(null);
  const sliderBaseRef = useRef(null);
  const sliderTopRef = useRef(null);
  const sliderWrapRef = useRef(null);
  const draggingRef = useRef(false);
  const leftScrollRef = useRef(null);
  const rightScrollRef = useRef(null);
  const syncingScrollRef = useRef(false);

  const formatSnippets = useMemo(
    () => (formatChanges || []).map((f) => f.snippet).filter(Boolean),
    [formatChanges]
  );

  // 1. Load both PDFs with local bundled worker + clean teardown
  useEffect(() => {
    let cancelled = false;
    let taskA = null;
    let taskB = null;
    let loadedA = null;
    let loadedB = null;

    async function load() {
      if (!fromPdfUrl || !toPdfUrl) {
        setLoading(false);
        setError("Rendered PDF preview is unavailable for one or both versions.");
        return;
      }
      setLoading(true);
      setError("");
      setAlignmentData(null);
      setPageStats({});
      setScanProgress(null);
      try {
        taskA = pdfjsLib.getDocument({ url: fromPdfUrl, isEvalSupported: false });
        taskB = pdfjsLib.getDocument({ url: toPdfUrl, isEvalSupported: false });
        const [docA, docB] = await Promise.all([taskA.promise, taskB.promise]);
        loadedA = docA;
        loadedB = docB;
        if (cancelled) {
          docA.destroy?.().catch(() => {});
          docB.destroy?.().catch(() => {});
          return;
        }
        setFromDoc(docA);
        setToDoc(docB);
        setTotalPages(Math.max(docA.numPages, docB.numPages));
        setPageNum(1);
      } catch (err) {
        if (!cancelled) {
          setError(
            err?.message?.includes("worker")
              ? "PDF rendering worker failed to initialize locally. Reload the page and retry."
              : "Could not load rendered PDFs for visual comparison. The PDF may be unavailable or expired."
          );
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
      scanCancelRef.current = true;
      taskA?.destroy?.().catch(() => {});
      taskB?.destroy?.().catch(() => {});
      loadedA?.destroy?.().catch(() => {});
      loadedB?.destroy?.().catch(() => {});
    };
  }, [fromPdfUrl, toPdfUrl, reloadSeq]);

  // 2. Content-aware structural alignment across ALL pages (ink color & shape verified after translation!)
  useEffect(() => {
    if (!fromDoc || !toDoc) return;
    scanCancelRef.current = false;
    const cancelToken = { cancelled: false, renderTask: null };

    async function runAlignment() {
      const maxP = Math.max(fromDoc.numPages, toDoc.numPages);
      setScanProgress({ done: 0, total: maxP });

      const fromAllLines = [];
      const toAllLines = [];
      const fromPageImg = new Map();
      const toPageImg = new Map();
      const tmpA = document.createElement("canvas");
      const tmpB = document.createElement("canvas");
      const verifyScale = 1.0;

      for (let p = 1; p <= maxP; p += 1) {
        if (cancelToken.cancelled || scanCancelRef.current) return;
        if (p <= fromDoc.numPages) {
          const info = await extractPageLines(fromDoc, p, verifyScale);
          fromAllLines.push(...info.lines);
          await renderPageToCanvas(fromDoc, p, verifyScale, tmpA, cancelToken);
          const ctx = tmpA.getContext("2d", { willReadFrequently: true });
          fromPageImg.set(p, {
            data: ctx.getImageData(0, 0, tmpA.width, tmpA.height).data,
            w: tmpA.width,
            h: tmpA.height,
          });
        }
        if (cancelToken.cancelled || scanCancelRef.current) return;
        if (p <= toDoc.numPages) {
          const info = await extractPageLines(toDoc, p, verifyScale);
          toAllLines.push(...info.lines);
          await renderPageToCanvas(toDoc, p, verifyScale, tmpB, cancelToken);
          const ctx = tmpB.getContext("2d", { willReadFrequently: true });
          toPageImg.set(p, {
            data: ctx.getImageData(0, 0, tmpB.width, tmpB.height).data,
            w: tmpB.width,
            h: tmpB.height,
          });
        }
        setScanProgress({ done: p, total: maxP });
        await new Promise((r) => window.setTimeout(r, 0));
      }

      tmpA.width = 0; tmpA.height = 0;
      tmpB.width = 0; tmpB.height = 0;

      if (cancelToken.cancelled || scanCancelRef.current) return;

      const aligned = classifyAlignedLines(fromAllLines, toAllLines, {
        moveTolerancePx: 3.0,
        formatSnippets,
        pixelVerifier: (lineA, lineB) => {
          const pA = fromPageImg.get(lineA.page);
          const pB = toPageImg.get(lineB.page);
          if (!pA || !pB) return { matches: true };
          return compareAlignedLinePixels(pA.data, pA.w, pA.h, lineA, pB.data, pB.w, pB.h, lineB);
        },
      });

      fromPageImg.clear();
      toPageImg.clear();

      const stats = {};
      for (let p = 1; p <= maxP; p += 1) {
        stats[p] = { direct: 0, format: 0, shifted: 0, changed: false, shiftOnly: false };
      }
      for (const c of aligned.classifications) {
        if (c.type === "content_removed" && c.from) {
          stats[c.from.page].direct += 1;
          stats[c.from.page].changed = true;
        } else if (c.type === "content_added" && c.to) {
          stats[c.to.page].direct += 1;
          stats[c.to.page].changed = true;
        } else if (c.type === "formatting") {
          if (c.from) { stats[c.from.page].format += 1; stats[c.from.page].changed = true; }
          if (c.to && c.to.page !== c.from?.page) { stats[c.to.page].format += 1; stats[c.to.page].changed = true; }
        } else if (c.type === "layout_shift") {
          if (c.to) stats[c.to.page].shifted += 1;
        }
      }
      let directChangedPages = 0;
      let shiftOnlyPages = 0;
      for (let p = 1; p <= maxP; p += 1) {
        if (stats[p].changed) directChangedPages += 1;
        else if (stats[p].shifted > 0) {
          stats[p].shiftOnly = true;
          shiftOnlyPages += 1;
        }
      }

      if (!cancelToken.cancelled && !scanCancelRef.current) {
        setAlignmentData(aligned);
        setPageStats(stats);
        setScanProgress(null);
        onSummaryChange?.({
          totalPages: maxP,
          changedPages: directChangedPages,
          shiftOnlyPages,
          contentChanged: aligned.summary.contentAdded + aligned.summary.contentRemoved,
          formattingChanged: aligned.summary.formattingChanged,
          layoutShifted: aligned.summary.layoutShifted,
          unchanged: aligned.summary.unchanged,
        });
      }
    }

    runAlignment();
    return () => {
      cancelToken.cancelled = true;
      scanCancelRef.current = true;
      cancelToken.renderTask?.cancel?.();
    };
  }, [fromDoc, toDoc, formatSnippets, onSummaryChange]);

  // 3. Render active page with modern soft highlighter marks + hover hit-testing
  useEffect(() => {
    if (!fromDoc || !toDoc) return;
    const cancelToken = { cancelled: false, renderTask: null };
    const hoveredKey = hoverInfo?.key || null;

    async function renderActive() {
      setRendering(true);
      try {
        const tmpA = document.createElement("canvas");
        const tmpB = document.createElement("canvas");
        const hasA = pageNum <= fromDoc.numPages;
        const hasB = pageNum <= toDoc.numPages;

        if (hasA) await renderPageToCanvas(fromDoc, pageNum, zoom, tmpA, cancelToken);
        else { tmpA.width = Math.round(612 * zoom); tmpA.height = Math.round(792 * zoom); const c = tmpA.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, tmpA.width, tmpA.height); }
        if (cancelToken.cancelled) return;

        if (hasB) await renderPageToCanvas(toDoc, pageNum, zoom, tmpB, cancelToken);
        else { tmpB.width = Math.round(612 * zoom); tmpB.height = Math.round(792 * zoom); const c = tmpB.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, tmpB.width, tmpB.height); }
        if (cancelToken.cancelled) return;

        const sizeMismatch =
          Math.abs(tmpA.width - tmpB.width) > 4 || Math.abs(tmpA.height - tmpB.height) > 4;

        const scaledClassifications = (alignmentData?.classifications || []).map((c, idx) => ({
          ...c,
          _key: `${c.type}_${idx}`,
          from: c.from ? { ...c.from, x: c.from.x * zoom, y: c.from.y * zoom, w: c.from.w * zoom, h: c.from.h * zoom } : null,
          to: c.to ? { ...c.to, x: c.to.x * zoom, y: c.to.y * zoom, w: c.to.w * zoom, h: c.to.h * zoom } : null,
        }));

        const overlay = buildContentAwareOverlay(
          tmpA,
          tmpB,
          pageNum,
          scaledClassifications,
          showLayoutShifts,
          showNonTextDiffs
        );

        const shiftCountOnPage = scaledClassifications.filter(
          (c) => c.type === "layout_shift" && (c.from?.page === pageNum || c.to?.page === pageNum)
        ).length;

        setCurrentPageMeta({
          directContent: overlay.directContentA.length + overlay.directContentB.length,
          directFormat: overlay.directFormatB.length || overlay.directFormatA.length,
          shifted: shiftCountOnPage,
          sizeMismatch,
        });

        if (viewMode === "side_by_side") {
          const buildItems = (side) => {
            const items = [];
            if (!highlightBoxes) return items;
            if (side === "left") {
              for (const c of overlay.directContentA) {
                items.push({
                  ...c.from,
                  key: c._key,
                  kind: "removed",
                  title: "Removed text",
                  snippet: c.from.normText,
                  reason: "Present in baseline, removed or replaced in compared version",
                  fill: "rgba(220, 38, 38, 0.13)",
                  hoverFill: "rgba(220, 38, 38, 0.25)",
                  accent: "#dc2626",
                });
              }
              for (const c of overlay.directFormatA) {
                const detail = findFormatFinding(c.from.normText, formatChanges);
                items.push({
                  ...c.from,
                  key: c._key,
                  kind: "formatting",
                  title: "Formatting changed",
                  snippet: c.from.normText,
                  reason: c.reason,
                  detail,
                  fill: "rgba(245, 158, 11, 0.16)",
                  hoverFill: "rgba(245, 158, 11, 0.30)",
                  accent: "#ea580c",
                });
              }
              if (showLayoutShifts) {
                for (const c of overlay.shiftRectsA) {
                  items.push({
                    ...c.from,
                    key: c._key,
                    kind: "layout_shift",
                    title: "Layout shift (unchanged content)",
                    snippet: c.from.normText,
                    reason: c.reason,
                    fill: "rgba(100, 116, 139, 0.06)",
                    hoverFill: "rgba(100, 116, 139, 0.14)",
                    accent: "#64748b",
                    dashed: true,
                  });
                }
              }
            } else {
              for (const c of overlay.directContentB) {
                items.push({
                  ...c.to,
                  key: c._key,
                  kind: "added",
                  title: "Added text",
                  snippet: c.to.normText,
                  reason: "Added or modified in compared version",
                  fill: "rgba(5, 150, 105, 0.13)",
                  hoverFill: "rgba(5, 150, 105, 0.25)",
                  accent: "#059669",
                });
              }
              for (const c of overlay.directFormatB) {
                const detail = findFormatFinding(c.to.normText, formatChanges);
                items.push({
                  ...c.to,
                  key: c._key,
                  kind: "formatting",
                  title: "Formatting changed",
                  snippet: c.to.normText,
                  reason: c.reason,
                  detail,
                  fill: "rgba(245, 158, 11, 0.18)",
                  hoverFill: "rgba(245, 158, 11, 0.32)",
                  accent: "#ea580c",
                });
              }
              if (showLayoutShifts) {
                for (const c of overlay.shiftRectsB) {
                  const tag = c.pageMoved
                    ? `from P${c.from.page}`
                    : `${c.dy > 0 ? "↓" : "↑"}${Math.abs(Math.round(c.dy / zoom))}px`;
                  items.push({
                    ...c.to,
                    key: c._key,
                    kind: "layout_shift",
                    title: "Layout shift (unchanged content)",
                    snippet: c.to.normText,
                    reason: c.reason,
                    fill: "rgba(100, 116, 139, 0.06)",
                    hoverFill: "rgba(100, 116, 139, 0.14)",
                    accent: "#64748b",
                    dashed: true,
                    tag,
                  });
                }
              }
            }
            if (showNonTextDiffs) {
              for (let i = 0; i < overlay.nonTextRects.length; i += 1) {
                const r = overlay.nonTextRects[i];
                items.push({
                  ...r,
                  key: `nt_${i}`,
                  kind: "nontext",
                  title: "Border / graphic shift",
                  snippet: "Non-text visual change (table rule, shading, or image)",
                  reason: "Outside aligned text lines",
                  fill: "rgba(100, 116, 139, 0.07)",
                  hoverFill: "rgba(100, 116, 139, 0.15)",
                  accent: "#64748b",
                  dashed: true,
                  padX: 1,
                  padY: 1,
                });
              }
            }
            return items;
          };

          const leftItems = buildItems("left");
          const rightItems = buildItems("right");
          leftHitItemsRef.current = leftItems;
          rightHitItemsRef.current = rightItems;

          if (leftCanvasRef.current) {
            const c = leftCanvasRef.current;
            c.width = overlay.w; c.height = overlay.h;
            const ctx = c.getContext("2d");
            ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, overlay.w, overlay.h);
            if (hasA) ctx.drawImage(tmpA, 0, 0);
            drawHighlighterMarks(c, leftItems, hoveredKey);
          }
          if (rightCanvasRef.current) {
            const c = rightCanvasRef.current;
            c.width = overlay.w; c.height = overlay.h;
            const ctx = c.getContext("2d");
            ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, overlay.w, overlay.h);
            if (hasB) ctx.drawImage(tmpB, 0, 0);
            drawHighlighterMarks(c, rightItems, hoveredKey);
          }
        } else if (viewMode === "overlay") {
          if (overlayCanvasRef.current) {
            const c = overlayCanvasRef.current;
            c.width = overlay.w; c.height = overlay.h;
            const ctx = c.getContext("2d");
            ctx.clearRect(0, 0, overlay.w, overlay.h);
            ctx.drawImage(overlay.overlayCanvas, 0, 0);
          }
        } else if (viewMode === "slider") {
          if (sliderBaseRef.current) {
            const c = sliderBaseRef.current;
            c.width = overlay.w; c.height = overlay.h;
            const ctx = c.getContext("2d");
            ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, overlay.w, overlay.h);
            if (hasA) ctx.drawImage(tmpA, 0, 0);
          }
          if (sliderTopRef.current) {
            const c = sliderTopRef.current;
            c.width = overlay.w; c.height = overlay.h;
            const ctx = c.getContext("2d");
            ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, overlay.w, overlay.h);
            if (hasB) ctx.drawImage(tmpB, 0, 0);
          }
        }

        tmpA.width = 0; tmpB.width = 0;
        overlay.overlayCanvas.width = 0; overlay.overlayCanvas.height = 0;
      } catch (err) {
        if (err?.name !== "RenderingCancelledException" && !cancelToken.cancelled) {
          setError("Failed while rendering this PDF page. Try retrying.");
        }
      } finally {
        if (!cancelToken.cancelled) setRendering(false);
      }
    }

    renderActive();
    return () => {
      cancelToken.cancelled = true;
      cancelToken.renderTask?.cancel?.();
    };
  }, [
    fromDoc,
    toDoc,
    pageNum,
    zoom,
    viewMode,
    highlightBoxes,
    showLayoutShifts,
    showNonTextDiffs,
    alignmentData,
    formatChanges,
    hoverInfo?.key,
  ]);

  function handleCanvasMouseMove(e, side) {
    const canvas = side === "left" ? leftCanvasRef.current : rightCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const sx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const sy = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const items = side === "left" ? leftHitItemsRef.current : rightHitItemsRef.current;
    const hit = items.find(
      (it) => sx >= it.x - 4 && sx <= it.x + it.w + 4 && sy >= it.y - 2 && sy <= it.y + it.h + 2
    );
    if (hit) {
      canvas.style.cursor = "pointer";
      setHoverInfo({ key: hit.key, clientX: e.clientX, clientY: e.clientY, item: hit });
    } else {
      canvas.style.cursor = "default";
      if (hoverInfo) setHoverInfo(null);
    }
  }

  const directChangedPagesList = useMemo(
    () =>
      Object.entries(pageStats)
        .filter(([, s]) => s.changed)
        .map(([p]) => Number(p))
        .sort((a, b) => a - b),
    [pageStats]
  );

  const nextDirectPage = useMemo(() => {
    if (directChangedPagesList.length === 0) return null;
    return directChangedPagesList.find((p) => p > pageNum) ?? directChangedPagesList[0];
  }, [directChangedPagesList, pageNum]);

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
    setSliderPct(Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100)));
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
    return (
      <Alert
        type="error"
        showIcon
        title={error}
        action={
          <Button size="small" icon={<RefreshCw size={13} />} onClick={() => (onRetry ? onRetry() : setReloadSeq((n) => n + 1))}>
            Retry
          </Button>
        }
      />
    );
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
        <Space wrap size={10}>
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
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--cl-text-secondary)", cursor: "pointer" }}>
              <Switch size="small" checked={highlightBoxes} onChange={setHighlightBoxes} />
              Highlights
            </label>
          ) : null}
          {viewMode !== "slider" ? (
            <>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--cl-text-secondary)", cursor: "pointer" }}>
                <Switch size="small" checked={showLayoutShifts} onChange={setShowLayoutShifts} />
                Layout shifts
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--cl-text-secondary)", cursor: "pointer" }}>
                <Switch size="small" checked={showNonTextDiffs} onChange={setShowNonTextDiffs} />
                Border shifts
              </label>
            </>
          ) : null}
        </Space>

        <Space wrap size={6}>
          <Button size="small" icon={<ChevronLeft size={14} />} disabled={pageNum <= 1} onClick={() => setPageNum((p) => Math.max(1, p - 1))} aria-label="Previous page" />
          <span className="font-mono-meta" style={{ fontSize: 12, minWidth: 84, textAlign: "center" }}>
            Page {pageNum} / {totalPages}
          </span>
          <Button size="small" icon={<ChevronRight size={14} />} disabled={pageNum >= totalPages} onClick={() => setPageNum((p) => Math.min(totalPages, p + 1))} aria-label="Next page" />
          {nextDirectPage && directChangedPagesList.length > 0 ? (
            <Tooltip title={`Jump to page ${nextDirectPage} with direct changes`}>
              <Button size="small" icon={<SkipForward size={13} />} onClick={() => setPageNum(nextDirectPage)}>
                Next change
              </Button>
            </Tooltip>
          ) : null}
          <Button size="small" icon={<ZoomOut size={13} />} disabled={zoom <= 0.65} onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))} aria-label="Zoom out" />
          <span className="font-mono-meta" style={{ fontSize: 11.5, minWidth: 38, textAlign: "center" }}>
            {Math.round(zoom * 100)}%
          </span>
          <Button size="small" icon={<ZoomIn size={13} />} disabled={zoom >= 1.9} onClick={() => setZoom((z) => Math.min(1.9, Number((z + 0.15).toFixed(2))))} aria-label="Zoom in" />
        </Space>
      </div>

      {/* Page strip + Honest Semantic Stats + Clean Legend */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 11.5, color: "var(--cl-text-muted)" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          {Array.from({ length: Math.min(totalPages, 24) }, (_, idx) => idx + 1).map((p) => {
            const st = pageStats[p];
            const active = p === pageNum;
            const hasDirect = Boolean(st?.changed);
            const shiftOnly = Boolean(st?.shiftOnly);
            return (
              <Tooltip
                key={p}
                title={
                  hasDirect
                    ? `P${p}: ${st.direct} text, ${st.format} style${st.shifted ? `, ${st.shifted} shifted` : ""}`
                    : shiftOnly
                      ? `P${p}: unchanged content shifted vertically (${st.shifted} lines)`
                      : `P${p}: no direct differences`
                }
              >
                <button
                  type="button"
                  onClick={() => setPageNum(p)}
                  style={{
                    display: "inline-flex", alignItems: "center", gap: 5, height: 24, padding: "0 8px", borderRadius: 5,
                    fontSize: 11.5, fontWeight: active ? 600 : 500, cursor: "pointer",
                    border: active ? "1px solid var(--cl-primary)" : hasDirect ? "1px solid rgba(234,88,12,0.5)" : "1px solid var(--cl-border)",
                    background: active ? "var(--cl-primary-subtle)" : hasDirect ? "rgba(245,158,11,0.12)" : "var(--cl-surface)",
                    color: active ? "var(--cl-primary)" : "var(--cl-text-secondary)",
                  }}
                >
                  <span style={{ width: 6, height: 6, borderRadius: "50%", background: hasDirect ? "#ea580c" : shiftOnly ? "#64748b" : "var(--cl-border)" }} />
                  P{p}
                </button>
              </Tooltip>
            );
          })}

          {scanProgress ? (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, marginLeft: 4 }}>
              <span>Aligning {scanProgress.done}/{scanProgress.total}…</span>
              <Button size="small" type="text" icon={<StopCircle size={12} />} onClick={() => { scanCancelRef.current = true; setScanProgress(null); }} style={{ fontSize: 11, height: 20, padding: "0 4px" }}>
                Cancel
              </Button>
            </span>
          ) : null}

          {!scanProgress && alignmentData ? (
            <span style={{ marginLeft: 6, color: "var(--cl-text-secondary)" }}>
              P{pageNum}:{" "}
              <strong style={{ color: currentPageMeta.directContent > 0 ? "#dc2626" : "inherit" }}>{currentPageMeta.directContent} text</strong>
              {" · "}
              <strong style={{ color: currentPageMeta.directFormat > 0 ? "#ea580c" : "inherit" }}>{currentPageMeta.directFormat} style</strong>
              {" · "}
              <strong style={{ color: currentPageMeta.shifted > 0 ? "#64748b" : "inherit" }}>{currentPageMeta.shifted} shifted (unchanged)</strong>
              {currentPageMeta.sizeMismatch ? " · page size differs" : ""}
            </span>
          ) : null}
        </div>

        <div style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 4, height: 10, borderRadius: 1, background: "#dc2626" }} /> Removed text
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 4, height: 10, borderRadius: 1, background: "#059669" }} /> Added text
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 4, height: 10, borderRadius: 1, background: "#ea580c" }} /> Color / font / style
          </span>
          <span style={{ color: "var(--cl-text-muted)", fontStyle: "italic" }}>
            Hover any highlight to inspect
          </span>
        </div>
      </div>

      {/* Render area */}
      <div style={{ position: "relative" }} onMouseLeave={() => setHoverInfo(null)}>
        {rendering ? (
          <div style={{ position: "absolute", top: 10, right: 12, zIndex: 10, padding: "4px 10px", borderRadius: 6, background: "var(--cl-surface)", border: "1px solid var(--cl-border)", fontSize: 11.5, color: "var(--cl-text-muted)", display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Spin size="small" /> Rendering…
          </div>
        ) : null}

        {viewMode === "side_by_side" ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))", gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "var(--cl-text-secondary)", marginBottom: 6, display: "flex", justifyContent: "space-between" }}>
                <span>{fromLabel}</span>
                <span style={{ fontSize: 11, color: "var(--cl-text-muted)" }}>Baseline</span>
              </div>
              <div ref={leftScrollRef} onScroll={() => handleSyncScroll("left")} style={{ maxHeight: "62vh", overflow: "auto", border: "1px solid var(--cl-border)", borderRadius: 8, background: "var(--cl-surface-subtle)", padding: 12, textAlign: "center" }}>
                <canvas
                  ref={leftCanvasRef}
                  onMouseMove={(e) => handleCanvasMouseMove(e, "left")}
                  onMouseLeave={() => setHoverInfo(null)}
                  style={{ maxWidth: "100%", height: "auto", boxShadow: "0 1px 4px rgba(0,0,0,0.12)", borderRadius: 2 }}
                />
              </div>
            </div>

            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "var(--cl-text-secondary)", marginBottom: 6, display: "flex", justifyContent: "space-between" }}>
                <span>{toLabel}</span>
                <span style={{ fontSize: 11, color: "var(--cl-primary)" }}>Compared</span>
              </div>
              <div ref={rightScrollRef} onScroll={() => handleSyncScroll("right")} style={{ maxHeight: "62vh", overflow: "auto", border: "1px solid var(--cl-border)", borderRadius: 8, background: "var(--cl-surface-subtle)", padding: 12, textAlign: "center" }}>
                <canvas
                  ref={rightCanvasRef}
                  onMouseMove={(e) => handleCanvasMouseMove(e, "right")}
                  onMouseLeave={() => setHoverInfo(null)}
                  style={{ maxWidth: "100%", height: "auto", boxShadow: "0 1px 4px rgba(0,0,0,0.12)", borderRadius: 2 }}
                />
              </div>
            </div>
          </div>
        ) : null}

        {viewMode === "overlay" ? (
          <div style={{ maxHeight: "64vh", overflow: "auto", border: "1px solid var(--cl-border)", borderRadius: 8, background: "var(--cl-surface-subtle)", padding: 14, textAlign: "center" }}>
            <canvas ref={overlayCanvasRef} style={{ maxWidth: "100%", height: "auto", boxShadow: "0 1px 4px rgba(0,0,0,0.14)", borderRadius: 2 }} />
          </div>
        ) : null}

        {viewMode === "slider" ? (
          <div style={{ maxHeight: "64vh", overflow: "auto", border: "1px solid var(--cl-border)", borderRadius: 8, background: "var(--cl-surface-subtle)", padding: 14, textAlign: "center" }}>
            <div
              ref={sliderWrapRef}
              onPointerDown={(e) => { draggingRef.current = true; e.currentTarget.setPointerCapture?.(e.pointerId); updateSliderFromClientX(e.clientX); }}
              onPointerMove={(e) => { if (draggingRef.current) updateSliderFromClientX(e.clientX); }}
              onPointerUp={() => { draggingRef.current = false; }}
              onPointerCancel={() => { draggingRef.current = false; }}
              style={{ position: "relative", display: "inline-block", maxWidth: "100%", cursor: "ew-resize", userSelect: "none", touchAction: "none", boxShadow: "0 1px 4px rgba(0,0,0,0.14)", borderRadius: 2, overflow: "hidden" }}
            >
              <canvas ref={sliderBaseRef} style={{ display: "block", maxWidth: "100%", height: "auto" }} />
              <canvas ref={sliderTopRef} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", clipPath: `inset(0 0 0 ${sliderPct}%)` }} />
              <div style={{ position: "absolute", top: 0, bottom: 0, left: `${sliderPct}%`, width: 2, background: "var(--cl-primary)", transform: "translateX(-1px)", pointerEvents: "none" }}>
                <div style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)", width: 28, height: 28, borderRadius: "50%", background: "var(--cl-primary)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 2px 6px rgba(0,0,0,0.3)" }}>
                  <MoveHorizontal size={14} />
                </div>
              </div>
              <div style={{ position: "absolute", top: 8, left: 8, padding: "2px 8px", borderRadius: 4, background: "rgba(15,23,42,0.72)", color: "#fff", fontSize: 11, fontWeight: 600, pointerEvents: "none" }}>
                {fromLabel}
              </div>
              <div style={{ position: "absolute", top: 8, right: 8, padding: "2px 8px", borderRadius: 4, background: "rgba(27,70,115,0.85)", color: "#fff", fontSize: 11, fontWeight: 600, pointerEvents: "none" }}>
                {toLabel}
              </div>
            </div>
          </div>
        ) : null}

        {/* Floating hover inspection card showing EXACT before -> after formatting details */}
        {hoverInfo?.item ? (
          <div
            style={{
              position: "fixed",
              left: Math.min(typeof window !== "undefined" ? window.innerWidth - 320 : hoverInfo.clientX + 14, hoverInfo.clientX + 14),
              top: Math.max(12, hoverInfo.clientY - 12),
              zIndex: 2000,
              pointerEvents: "none",
              width: 300,
              padding: "10px 12px",
              borderRadius: 8,
              background: "var(--cl-surface)",
              border: `1px solid ${hoverInfo.item.accent}`,
              boxShadow: "0 10px 28px rgba(0,0,0,0.28)",
              fontSize: 12,
              color: "var(--cl-text)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 4 }}>
              <span style={{ fontWeight: 600, color: hoverInfo.item.accent }}>
                {hoverInfo.item.title}
              </span>
              {hoverInfo.item.detail?.scope ? (
                <span className="font-mono-meta" style={{ fontSize: 10.5, color: "var(--cl-text-muted)" }}>
                  {hoverInfo.item.detail.scope.split("·")[0].trim()}
                </span>
              ) : null}
            </div>
            <div style={{ color: "var(--cl-text-secondary)", fontSize: 11.5, marginBottom: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {hoverInfo.item.snippet}
            </div>
            {hoverInfo.item.detail?.changes?.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {hoverInfo.item.detail.changes.map((ch, idx) => (
                  <div key={idx} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11.5 }}>
                    <span style={{ color: "var(--cl-text-muted)", minWidth: 64 }}>{ch.label}:</span>
                    <span className="font-mono-meta" style={{ display: "inline-flex", alignItems: "center", gap: 3, color: "var(--cl-danger-text)", textDecoration: "line-through" }}>
                      {isHexColor(ch.from_value) ? <span style={{ width: 9, height: 9, borderRadius: 2, background: ch.from_value, border: "1px solid rgba(128,128,128,0.4)" }} /> : null}
                      {ch.from_value}
                    </span>
                    <ArrowRight size={10} style={{ color: "var(--cl-text-muted)" }} />
                    <span className="font-mono-meta" style={{ display: "inline-flex", alignItems: "center", gap: 3, color: "var(--cl-success-text)", fontWeight: 600 }}>
                      {isHexColor(ch.to_value) ? <span style={{ width: 9, height: 9, borderRadius: 2, background: ch.to_value, border: "1px solid rgba(128,128,128,0.4)" }} /> : null}
                      {ch.to_value}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 11.5, color: "var(--cl-text-muted)" }}>
                {hoverInfo.item.reason}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
