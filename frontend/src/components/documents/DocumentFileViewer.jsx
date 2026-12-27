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
    <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-surface-subtle p-4 font-mono-meta text-xs leading-relaxed text-foreground">
      {fallbackText || "Preview unavailable for this file type. Download the file to view it."}
    </pre>
  );
}
