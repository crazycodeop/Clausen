"use client";

import dynamic from "next/dynamic";

const RichTextEditorDynamic = dynamic(() => import("./RichTextEditorClient"), {
  ssr: false,
  loading: () => (
    <div className="min-h-56 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 text-xs text-[var(--text-muted)]">
      Loading rich text editor...
    </div>
  ),
});

export function RichTextEditor(props) {
  return <RichTextEditorDynamic {...props} />;
}
