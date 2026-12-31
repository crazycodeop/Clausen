"use client";

import dynamic from "next/dynamic";

const RichTextEditorDynamic = dynamic(() => import("./RichTextEditorClient"), {
  ssr: false,
  loading: () => (
    <div
      style={{
        minHeight: 288,
        borderRadius: 8,
        border: "1px solid var(--cl-border)",
        background: "var(--cl-surface)",
        padding: 20,
        fontSize: 12.5,
        color: "var(--cl-text-muted)",
      }}
    >
      Loading rich text editor...
    </div>
  ),
});

export function RichTextEditor(props) {
  return <RichTextEditorDynamic {...props} />;
}
