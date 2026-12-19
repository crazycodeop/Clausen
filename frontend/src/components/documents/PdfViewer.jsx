"use client";

import dynamic from "next/dynamic";

const PdfViewerDynamic = dynamic(() => import("./PdfViewerClient"), {
  ssr: false,
  loading: () => (
    <div className="rounded-[8px] border border-border bg-secondary/50 p-6 text-center text-xs text-muted-foreground">
      Loading document viewer...
    </div>
  ),
});

export function PdfViewer(props) {
  return <PdfViewerDynamic {...props} />;
}
