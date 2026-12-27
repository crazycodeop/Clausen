"use client";

import { useEffect, useRef, useState } from "react";
import { renderAsync } from "docx-preview";
import { Alert, Button, Space, Spin, Tag } from "antd";
import { Download, ZoomIn, ZoomOut } from "lucide-react";

function paginateDocxContainer(container) {
  const sections = [...container.querySelectorAll("section.clausen-docx")];
  const wrapper = container.querySelector(".clausen-docx-wrapper") || container;

  for (const section of sections) {
    const article = section.querySelector("article");
    if (!article) continue;

    const cs = window.getComputedStyle(section);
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

    if (article.scrollHeight <= maxBodyH + 16) continue;

    const blocks = [...article.children];
    if (blocks.length <= 1) continue;

    const heights = blocks.map((el) => {
      const bcs = window.getComputedStyle(el);
      const mt = parseFloat(bcs.marginTop) || 0;
      const mb = parseFloat(bcs.marginBottom) || 0;
      return el.getBoundingClientRect().height + mt + mb;
    });

    const pages = [[]];
    let used = 0;
    for (let i = 0; i < blocks.length; i += 1) {
      const el = blocks[i];
      const h = heights[i];
      const isHeading =
        /^H[1-4]$/i.test(el.tagName) ||
        (el.tagName === "P" &&
          el.textContent.trim().length < 75 &&
          el.textContent.trim().length > 0 &&
          /^(?:\d+\.|SIGNATURES)/i.test(el.textContent.trim()));
      const nextH = i + 1 < blocks.length ? heights[i + 1] : 0;
      const shouldKeepWithNext = isHeading && nextH > 0 && used + h + nextH > maxBodyH;

      if (pages[pages.length - 1].length > 0 && (used + h > maxBodyH || shouldKeepWithNext)) {
        pages.push([el]);
        used = h;
      } else {
        pages[pages.length - 1].push(el);
        used += h;
      }
    }

    if (pages.length <= 1) continue;

    article.innerHTML = "";
    pages[0].forEach((node) => article.appendChild(node));

    let insertAfter = section;
    for (let pIdx = 1; pIdx < pages.length; pIdx += 1) {
      const newSection = section.cloneNode(false);
      newSection.style.height = "";
      newSection.style.minHeight = `${pageMinH}px`;
      if (header) newSection.appendChild(header.cloneNode(true));
      const newArticle = article.cloneNode(false);
      pages[pIdx].forEach((node) => newArticle.appendChild(node));
      newSection.appendChild(newArticle);
      if (footer) newSection.appendChild(footer.cloneNode(true));
      insertAfter.after(newSection);
      insertAfter = newSection;
    }
  }

  return wrapper.querySelectorAll("section.clausen-docx").length || 1;
}

export default function DocxViewerClient({
  blob = null,
  url = null,
  filename = "document.docx",
  onDownload = null,
  maxHeight = "65vh",
}) {
  const containerRef = useRef(null);
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(Boolean(blob || url));
  const [error, setError] = useState("");
  const [pageCount, setPageCount] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!blob && !url) {
      el.innerHTML = "";
      return;
    }

    let cancelled = false;

    async function loadAndRender() {
      setLoading(true);
      setError("");
      setPageCount(0);
      try {
        let data;
        if (blob) {
          data = await blob.arrayBuffer();
        } else {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          data = await res.arrayBuffer();
        }
        if (cancelled || !containerRef.current) return;
        containerRef.current.innerHTML = "";
        await renderAsync(data, containerRef.current, undefined, {
          className: "clausen-docx",
          inWrapper: true,
          ignoreWidth: false,
          ignoreHeight: false,
          ignoreFonts: false,
          breakPages: true,
          ignoreLastRenderedPageBreak: false,
          experimental: false,
          renderHeaders: true,
          renderFooters: true,
          renderFootnotes: true,
          renderEndnotes: true,
        });
        if (!cancelled && containerRef.current) {
          await new Promise((r) => window.requestAnimationFrame(r));
          if (!cancelled && containerRef.current) {
            setPageCount(paginateDocxContainer(containerRef.current));
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || "Could not render DOCX preview.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadAndRender();
    return () => {
      cancelled = true;
    };
  }, [blob, url]);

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
        <Space size={8}>
          <span
            style={{
              maxWidth: 280,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontWeight: 500,
              color: "var(--cl-text)",
            }}
          >
            {filename}
          </span>
          {pageCount > 0 ? (
            <Tag className="font-mono-meta" style={{ marginInlineEnd: 0 }}>
              {pageCount} {pageCount === 1 ? "page" : "pages"}
            </Tag>
          ) : null}
        </Space>
        <Space size={4}>
          <Button
            type="text"
            size="small"
            icon={<ZoomOut size={14} />}
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.1).toFixed(2))))}
            aria-label="Zoom out"
          />
          <Button
            type="text"
            size="small"
            className="font-mono-meta"
            onClick={() => setZoom(1)}
          >
            {Math.round(zoom * 100)}%
          </Button>
          <Button
            type="text"
            size="small"
            icon={<ZoomIn size={14} />}
            onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.1).toFixed(2))))}
            aria-label="Zoom in"
          />
          <Button
            size="small"
            icon={<Download size={13} />}
            onClick={handleDownload}
            disabled={!blob && !url && !onDownload}
            style={{ marginLeft: 6 }}
          >
            Download
          </Button>
        </Space>
      </div>

      <div
        style={{
          position: "relative",
          overflow: "auto",
          background: "var(--cl-surface-subtle)",
          padding: 20,
          maxHeight,
          scrollbarGutter: "stable",
        }}
      >
        {loading ? (
          <div style={{ textAlign: "center", padding: "48px 0" }}>
            <Spin />
          </div>
        ) : null}
        {error ? <Alert type="error" showIcon title={error} /> : null}
        <div
          style={{
            transform: zoom !== 1 ? `scale(${zoom})` : undefined,
            transformOrigin: "top center",
          }}
        >
          <div ref={containerRef} className="clausen-docx-host" />
        </div>
      </div>
    </div>
  );
}
