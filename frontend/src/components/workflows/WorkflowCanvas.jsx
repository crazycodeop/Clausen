"use client";

import dynamic from "next/dynamic";

const WorkflowCanvasDynamic = dynamic(() => import("./WorkflowCanvasClient"), {
  ssr: false,
  loading: () => (
    <div className="h-[580px] rounded-[8px] border border-border bg-secondary/45 p-8 text-center text-xs text-muted-foreground">
      Loading workflow canvas...
    </div>
  ),
});

export function WorkflowCanvas(props) {
  return <WorkflowCanvasDynamic {...props} />;
}
