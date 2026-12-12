"use client";

import dynamic from "next/dynamic";

const PdfViewerDynamic = dynamic(() => import("./PdfViewerClient"), {
  ssr: false,
  loading: () => (
    <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-6 text-center text-xs text-[var(--text-muted)]">
      Loading PDF viewer...
    </div>
  ),
});

export function PdfViewer(props) {
  return <PdfViewerDynamic {...props} />;
}
