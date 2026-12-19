"use client";

import dynamic from "next/dynamic";

const RichTextEditorDynamic = dynamic(() => import("./RichTextEditorClient"), {
  ssr: false,
  loading: () => (
    <div className="min-h-72 rounded-[8px] border border-border bg-card p-5 text-xs text-muted-foreground shadow-[var(--shadow-xs)]">
      Loading rich text editor...
    </div>
  ),
});

export function RichTextEditor(props) {
  return <RichTextEditorDynamic {...props} />;
}
