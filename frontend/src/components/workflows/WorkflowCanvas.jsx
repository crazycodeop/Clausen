"use client";

import dynamic from "next/dynamic";

const WorkflowCanvasDynamic = dynamic(() => import("./WorkflowCanvasClient"), {
  ssr: false,
  loading: () => (
    <div className="h-[460px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-6 text-center text-xs text-[var(--text-muted)]">
      Loading visual workflow canvas...
    </div>
  ),
});

export function WorkflowCanvas(props) {
  return <WorkflowCanvasDynamic {...props} />;
}
