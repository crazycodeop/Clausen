"use client";

import { useEffect } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  addEdge,
  useEdgesState,
  useNodesState,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

export default function WorkflowCanvasClient({
  initialNodes = [],
  initialEdges = [],
  onGraphChange,
  onSelectNode,
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  useEffect(() => {
    setNodes(initialNodes);
    setEdges(initialEdges);
  }, [initialNodes, initialEdges, setNodes, setEdges]);

  useEffect(() => {
    if (onGraphChange) {
      onGraphChange(nodes, edges);
    }
  }, [nodes, edges, onGraphChange]);

  return (
    <div className="h-[580px] w-full overflow-hidden rounded-lg border border-border bg-card">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={(params) =>
          setEdges((eds) =>
            addEdge(
              {
                ...params,
                label: "default",
                type: "smoothstep",
                data: { condition_branch: "default" },
              },
              eds
            )
          )
        }
        onNodeClick={(_, node) => onSelectNode && onSelectNode(node)}
        fitView
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1.2}
          color="var(--input)"
        />
        <Controls showInteractive={false} />
        <MiniMap
          nodeColor="var(--chart-3)"
          maskColor="color-mix(in oklch, var(--foreground) 6%, transparent)"
        />
      </ReactFlow>
    </div>
  );
}
