"use client";

import dynamic from "next/dynamic";

const DocxViewerDynamic = dynamic(() => import("./DocxViewerClient"), {
  ssr: false,
  loading: () => (
    <div
      style={{
        borderRadius: 8,
        border: "1px solid var(--cl-border)",
        background: "var(--cl-surface-subtle)",
        padding: 32,
        textAlign: "center",
        fontSize: 12.5,
        color: "var(--cl-text-muted)",
      }}
    >
      Loading DOCX viewer...
    </div>
  ),
});

export function DocxViewer(props) {
  return <DocxViewerDynamic {...props} />;
}
