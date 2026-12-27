"use client";

import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { Alert, Button, Space, Spin } from "antd";
import { Download, ZoomIn, ZoomOut } from "lucide-react";

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

export default function PdfViewerClient({
  url = null,
  blob = null,
  filename = "document.pdf",
  fallbackText = "",
  onDownload = null,
  maxHeight = "68vh",
}) {
  const containerRef = useRef(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [numPages, setNumPages] = useState(0);
  const [zoom, setZoom] = useState(1.1);
  const [loading, setLoading] = useState(Boolean(url || blob));
  const [error, setError] = useState("");

  useEffect(() => {
    if (!url && !blob) return;
    let cancelled = false;
    let loadingTask = null;

    async function loadPdf() {
      setLoading(true);
      setError("");
      try {
        const source = blob ? { data: await blob.arrayBuffer() } : url;
        loadingTask = pdfjsLib.getDocument(source);
        const doc = await loadingTask.promise;
        if (cancelled) return;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
      } catch {
        if (!cancelled) {
          setPdfDoc(null);
          setError("Inline PDF preview unavailable.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadPdf();
    return () => {
      cancelled = true;
      if (loadingTask?.destroy) loadingTask.destroy().catch(() => {});
    };
  }, [url, blob]);

  // Render ALL pages stacked vertically so users can scroll seamlessly through the
  // entire agreement and immediately see every page (Page 1, Page 2, ...).
  useEffect(() => {
    if (!pdfDoc || !containerRef.current) return;
    let cancelled = false;
    const renderTasks = [];
    const host = containerRef.current;
    host.innerHTML = "";

    async function renderAll() {
      for (let i = 1; i <= pdfDoc.numPages; i += 1) {
        if (cancelled) return;
        const page = await pdfDoc.getPage(i);
        if (cancelled) return;
        const viewport = page.getViewport({ scale: zoom });

        const wrap = document.createElement("div");
        wrap.style.cssText =
          "display:flex;flex-direction:column;align-items:center;margin-bottom:20px;";

        const label = document.createElement("div");
        label.textContent = `Page ${i} of ${pdfDoc.numPages}`;
        label.style.cssText =
          "font-size:11px;color:var(--cl-text-muted);margin-bottom:6px;width:100%;max-width:" +
          `${Math.round(viewport.width)}px;text-align:right;`;

        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.style.cssText =
          "display:block;border-radius:4px;border:1px solid var(--cl-border);background:#ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.08);";

        wrap.appendChild(label);
        wrap.appendChild(canvas);
        host.appendChild(wrap);

        const task = page.render({ canvasContext: canvas.getContext("2d"), viewport });
        renderTasks.push(task);
        await task.promise.catch(() => {});
      }
    }

    renderAll();
    return () => {
      cancelled = true;
      renderTasks.forEach((t) => {
        if (t?.cancel) t.cancel();
      });
    };
  }, [pdfDoc, zoom]);

  function handleDownload() {
    if (onDownload) {
      onDownload();
      return;
    }
    if (blob) {
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = filename;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
    } else if (url) {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }

  if ((error || (!url && !blob)) && !loading) {
    return fallbackText ? (
      <pre
        className="font-mono-meta"
        style={{
          maxHeight: 384,
          overflow: "auto",
          whiteSpace: "pre-wrap",
          border: "1px solid var(--cl-border)",
          borderRadius: 6,
          background: "var(--cl-surface-subtle)",
          padding: 16,
          color: "var(--cl-text)",
          margin: 0,
        }}
      >
        {fallbackText}
      </pre>
    ) : (
      <Alert type="info" showIcon title={error || "No preview available."} />
    );
  }

  return (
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
          padding: "8px 12px",
          borderBottom: "1px solid var(--cl-border)",
          background: "var(--cl-surface-subtle)",
          fontSize: 12,
        }}
      >
        <span className="font-mono-meta" style={{ color: "var(--cl-text-muted)" }}>
          {numPages ? `${numPages} ${numPages === 1 ? "page" : "pages"}` : "Loading…"}
        </span>

        <Space size={4}>
          <Button
            type="text"
            size="small"
            icon={<ZoomOut size={14} />}
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
            aria-label="Zoom out"
          />
          <Button
            type="text"
            size="small"
            className="font-mono-meta"
            onClick={() => setZoom(1.1)}
          >
            {Math.round((zoom / 1.1) * 100)}%
          </Button>
          <Button
            type="text"
            size="small"
            icon={<ZoomIn size={14} />}
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
            aria-label="Zoom in"
          />
          <Button
            size="small"
            icon={<Download size={13} />}
            onClick={handleDownload}
            style={{ marginLeft: 6 }}
          >
            Download
          </Button>
        </Space>
      </div>

      <div
        style={{
          overflow: "auto",
          background: "var(--cl-surface-subtle)",
          padding: 16,
          maxHeight,
          scrollbarGutter: "stable",
        }}
      >
        {loading ? (
          <div style={{ textAlign: "center", padding: "48px 0" }}>
            <Spin />
          </div>
        ) : (
          <div ref={containerRef} />
        )}
      </div>
    </div>
  );
}
