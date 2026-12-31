"use client";

import { DocxViewer } from "@/components/documents/DocxViewer";
import { PdfViewer } from "@/components/documents/PdfViewer";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function DocumentFileViewer({
  blob = null,
  url = null,
  mimeType = "",
  filename = "document",
  fallbackText = "",
  onDownload = null,
  maxHeightClass = "max-h-[65vh]",
}) {
  const lowerName = (filename || "").toLowerCase();
  const isPdf = mimeType === "application/pdf" || lowerName.endsWith(".pdf");
  const isDocx = mimeType === DOCX_MIME || lowerName.endsWith(".docx");

  if (isDocx && (blob || url)) {
    return (
      <DocxViewer
        blob={blob}
        url={url}
        filename={filename}
        onDownload={onDownload}
        maxHeightClass={maxHeightClass}
      />
    );
  }

  if (isPdf && (blob || url)) {
    return (
      <PdfViewer
        blob={blob}
        url={url}
        filename={filename}
        fallbackText={fallbackText}
        onDownload={onDownload}
        maxHeightClass={maxHeightClass}
      />
    );
  }

  return (
    <pre
      className="font-mono-meta"
      style={{
        maxHeight: 384,
        overflow: "auto",
        whiteSpace: "pre-wrap",
        borderRadius: 8,
        border: "1px solid var(--cl-border)",
        background: "var(--cl-surface-subtle)",
        padding: 16,
        fontSize: 12,
        lineHeight: 1.6,
        color: "var(--cl-text)",
        margin: 0,
      }}
    >
      {fallbackText || "Preview unavailable for this file type. Download the file to view it."}
    </pre>
  );
}
