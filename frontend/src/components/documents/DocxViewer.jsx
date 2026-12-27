"use client";

import dynamic from "next/dynamic";

const DocxViewerDynamic = dynamic(() => import("./DocxViewerClient"), {
  ssr: false,
  loading: () => (
    <div className="rounded-lg border border-border bg-surface-subtle p-8 text-center text-xs text-muted-foreground">
      Loading DOCX viewer...
    </div>
  ),
});

export function DocxViewer(props) {
  return <DocxViewerDynamic {...props} />;
}
