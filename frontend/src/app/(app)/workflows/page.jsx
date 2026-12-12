"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, GitBranch, Plus, Save } from "lucide-react";
import { WorkflowCanvas } from "@/components/workflows/WorkflowCanvas";
import { Badge, StatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function WorkflowsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [newName, setNewName] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [selectedNode, setSelectedNode] = useState(null);
  const graphRef = useRef({ nodes: [], edges: [] });

  const workflowsQuery = useQuery({
    queryKey: ["workflows", activeOrganizationId],
    queryFn: () => apiRequest("/workflows"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const activeWf = useMemo(() => {
    const list = workflowsQuery.data || [];
    return list.find((w) => w.id === selectedId) || list[0] || null;
  }, [workflowsQuery.data, selectedId]);

  const initialNodes = useMemo(
    () =>
      (activeWf?.latest_version?.nodes || []).map((n) => ({
        id: n.node_key,
        position: { x: n.position_x, y: n.position_y },
        data: { label: `${n.label} (${n.node_type})`, raw: n },
      })),
    [activeWf]
  );

  const initialEdges = useMemo(
    () =>
      (activeWf?.latest_version?.edges || []).map((e) => ({
        id: e.id,
        source: e.source_key,
        target: e.target_key,
        label: e.condition_branch,
        data: { condition_branch: e.condition_branch },
      })),
    [activeWf]
  );

  const handleGraphChange = useCallback((nodes, edges) => {
    graphRef.current = { nodes, edges };
  }, []);

  async function handleCreate(e) {
    e.preventDefault();
    try {
      const wf = await apiRequest("/workflows", {
        method: "POST",
        body: JSON.stringify({ name: newName, trigger_type: "manual" }),
      });
      setNewName("");
      setSelectedId(wf.id);
      queryClient.invalidateQueries({ queryKey: ["workflows"] });
      notify({ title: `Workflow "${wf.name}" created`, tone: "success" });
    } catch (err) {
      notify({ title: "Create failed", description: err.message, tone: "danger" });
    }
  }

  async function handleSaveGraph() {
    if (!activeWf) return;
    try {
      const { nodes, edges } = graphRef.current;
      await apiRequest(`/workflows/${activeWf.id}/draft-graph`, {
        method: "PUT",
        body: JSON.stringify({
          nodes: nodes.map((n) => ({
            node_key: n.id,
            node_type: n.data?.raw?.node_type || "action",
            label: n.data?.raw?.label || n.data?.label || n.id,
            position_x: n.position.x,
            position_y: n.position.y,
            config: n.data?.raw?.config || {},
          })),
          edges: edges.map((e) => ({
            source_key: e.source,
            target_key: e.target,
            condition_branch: e.data?.condition_branch || e.label || "default",
          })),
        }),
      });
      queryClient.invalidateQueries({ queryKey: ["workflows"] });
      notify({ title: "Draft workflow graph saved", tone: "success" });
    } catch (err) {
      notify({ title: "Save failed", description: err.message, tone: "danger" });
    }
  }

  async function handlePublish() {
    if (!activeWf) return;
    try {
      await apiRequest(`/workflows/${activeWf.id}/publish`, { method: "POST" });
      queryClient.invalidateQueries({ queryKey: ["workflows"] });
      notify({ title: "Workflow published", tone: "success" });
    } catch (err) {
      notify({ title: "Validation failed", description: err.message, tone: "danger" });
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Workflow Engine
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Visual automation & approval builder with immutable versioning and safe condition routing.
          </p>
        </div>

        <form onSubmit={handleCreate} className="flex gap-2">
          <Input
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New workflow name..."
            className="w-56"
          />
          <Button type="submit" size="sm">
            <Plus className="h-3.5 w-3.5" />
            New Workflow
          </Button>
        </form>
      </div>

      <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
        <aside className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Workflows
          </div>
          {(workflowsQuery.data || []).map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => setSelectedId(w.id)}
              className={`w-full rounded-md border px-3 py-2 text-left text-xs cursor-pointer ${
                activeWf?.id === w.id
                  ? "border-[var(--accent-primary)] bg-[var(--bg-surface-elevated)]"
                  : "border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium truncate">{w.name}</span>
                <StatusPill
                  status={w.is_active ? "Published" : "Draft"}
                  tone={w.is_active ? "success" : "neutral"}
                />
              </div>
              <div className="mt-1 font-mono-meta text-[10px] text-[var(--text-muted)]">
                v{w.latest_version?.version_number || 1} • {w.trigger_type}
              </div>
            </button>
          ))}
        </aside>

        <div className="space-y-4">
          {activeWf ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
                <div className="flex items-center gap-2">
                  <GitBranch className="h-4 w-4 text-[var(--accent-primary)]" />
                  <span className="font-semibold text-sm">{activeWf.name}</span>
                  <Badge tone="neutral">
                    v{activeWf.latest_version?.version_number || 1}
                  </Badge>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={handleSaveGraph}>
                    <Save className="h-3.5 w-3.5" />
                    Save Draft
                  </Button>
                  <Button size="sm" onClick={handlePublish}>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Publish Version
                  </Button>
                </div>
              </div>

              <WorkflowCanvas
                initialNodes={initialNodes}
                initialEdges={initialEdges}
                onGraphChange={handleGraphChange}
                onSelectNode={setSelectedNode}
              />

              {selectedNode ? (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs">
                  <div className="font-semibold">
                    Node Inspector: {selectedNode.data?.raw?.label || selectedNode.id}
                  </div>
                  <pre className="mt-2 overflow-auto font-mono-meta text-[11px] text-[var(--text-secondary)]">
                    {JSON.stringify(selectedNode.data?.raw?.config || {}, null, 2)}
                  </pre>
                </div>
              ) : null}
            </>
          ) : (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
              Create your first workflow to open the visual builder.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
