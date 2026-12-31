"use client";

import dynamic from "next/dynamic";

const PdfViewerDynamic = dynamic(() => import("./PdfViewerClient"), {
  ssr: false,
  loading: () => (
    <div
      style={{
        borderRadius: 8,
        border: "1px solid var(--cl-border)",
        background: "var(--cl-surface-subtle)",
        padding: 24,
        textAlign: "center",
        fontSize: 12.5,
        color: "var(--cl-text-muted)",
      }}
    >
      Loading document viewer...
    </div>
  ),
});

export function PdfViewer(props) {
  return <PdfViewerDynamic {...props} />;
}
