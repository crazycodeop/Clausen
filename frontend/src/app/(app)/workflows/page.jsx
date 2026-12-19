"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, GitBranch, Plus, Save } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { WorkflowCanvas } from "@/components/workflows/WorkflowCanvas";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";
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
        type: "smoothstep",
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
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="Automation Studio"
        title="Workflow Engine"
        description="Visual automation and approval builder with versioned releases and conditional routing."
        actions={
          <form onSubmit={handleCreate} className="flex items-center gap-2">
            <Input
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New workflow name..."
              className="h-8 w-56 text-xs"
            />
            <Button type="submit" size="sm">
              <Plus className="size-3.5" />
              New Workflow
            </Button>
          </form>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
        <Card className="gap-2 py-3.5 shadow-[var(--shadow-sm)]">
          <CardHeader className="px-3.5 pb-1">
            <CardTitle className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              Workflows
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 px-3">
            {(workflowsQuery.data || []).length === 0 ? (
              <p className="px-1 py-4 text-xs text-muted-foreground">
                No workflows configured yet.
              </p>
            ) : (
              (workflowsQuery.data || []).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setSelectedId(w.id)}
                  className={cn(
                    "w-full rounded-[6px] border px-3 py-2.5 text-left text-xs transition-colors",
                    activeWf?.id === w.id
                      ? "border-brand-border bg-brand-accent-muted text-brand-accent-foreground"
                      : "border-border hover:bg-secondary/70"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-foreground">{w.name}</span>
                    <StatusPill
                      status={w.is_active ? "Published" : "Draft"}
                      tone={w.is_active ? "success" : "neutral"}
                    />
                  </div>
                  <div className="mt-1 font-mono-meta text-[10px] text-muted-foreground">
                    v{w.latest_version?.version_number || 1} · {w.trigger_type}
                  </div>
                </button>
              ))
            )}
          </CardContent>
        </Card>

        <div className="min-w-0 space-y-4">
          {activeWf ? (
            <>
              <Card className="py-3 shadow-[var(--shadow-sm)]">
                <CardContent className="flex flex-wrap items-center justify-between gap-3 px-4">
                  <div className="flex items-center gap-2">
                    <GitBranch className="size-4 text-muted-foreground" />
                    <span className="text-sm font-semibold">{activeWf.name}</span>
                    <StatusBadge tone="neutral">
                      v{activeWf.latest_version?.version_number || 1}
                    </StatusBadge>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={handleSaveGraph}>
                      <Save className="size-3.5" />
                      Save Draft
                    </Button>
                    <Button size="sm" onClick={handlePublish}>
                      <CheckCircle2 className="size-3.5" />
                      Publish Version
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <WorkflowCanvas
                initialNodes={initialNodes}
                initialEdges={initialEdges}
                onGraphChange={handleGraphChange}
                onSelectNode={setSelectedNode}
              />

              {selectedNode ? (
                <Card className="gap-2 py-4 shadow-[var(--shadow-sm)]">
                  <CardHeader className="px-4 pb-0">
                    <CardTitle className="text-xs font-semibold text-foreground">
                      Node Inspector: {selectedNode.data?.raw?.label || selectedNode.id}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-2 px-4 sm:grid-cols-3">
                    {Object.entries(selectedNode.data?.raw?.config || {}).length === 0 ? (
                      <span className="text-xs text-muted-foreground">
                        No custom properties set.
                      </span>
                    ) : (
                      Object.entries(selectedNode.data?.raw?.config || {}).map(([k, v]) => (
                        <div
                          key={k}
                          className="rounded-md border border-border bg-muted/40 px-2.5 py-1.5"
                        >
                          <div className="text-[10px] uppercase text-muted-foreground">
                            {k}
                          </div>
                          <div className="font-mono-meta text-xs text-foreground">
                            {String(v)}
                          </div>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              ) : null}
            </>
          ) : (
            <Card className="p-12 text-center text-sm text-muted-foreground">
              Create your first workflow to open the visual builder.
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
