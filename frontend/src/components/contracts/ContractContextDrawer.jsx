"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, MessageSquare, Sparkles, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export function ContractContextDrawer({ contractId, mode, onClose }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [commentBody, setCommentBody] = useState("");
  const [actionTitle, setActionTitle] = useState("");
  const [aiTask, setAiTask] = useState(null);
  const [busyAi, setBusyAi] = useState(false);

  const commentsQuery = useQuery({
    queryKey: ["contract-comments", activeOrganizationId, contractId],
    queryFn: () => apiRequest(`/contracts/${contractId}/comments`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && mode === "comments",
  });

  const actionItemsQuery = useQuery({
    queryKey: ["contract-actions", activeOrganizationId, contractId],
    queryFn: () => apiRequest(`/contracts/${contractId}/action-items`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && mode === "comments",
  });

  async function handleRunAi(endpoint) {
    setBusyAi(true);
    try {
      const res = await apiRequest(`/ai/contracts/${contractId}/${endpoint}`, {
        method: "POST",
      });
      setAiTask(res);
      notify({
        title: "AI analysis complete",
        description: "Review extracted output before applying changes.",
        tone: "info",
      });
    } catch (err) {
      notify({ title: "AI failed", description: err.message, tone: "danger" });
    } finally {
      setBusyAi(false);
    }
  }

  async function handleVerifyTask(statusValue) {
    if (!aiTask) return;
    try {
      const res = await apiRequest(`/ai/tasks/${aiTask.id}/verify`, {
        method: "POST",
        body: JSON.stringify({
          verification_status: statusValue,
          apply_fields:
            statusValue === "verified" && aiTask.result_payload?.contract_value
              ? { contract_value: aiTask.result_payload.contract_value }
              : null,
        }),
      });
      setAiTask({ ...aiTask, verification_status: res.verification_status });
      queryClient.invalidateQueries({ queryKey: ["contract", activeOrganizationId, contractId] });
      notify({ title: `AI result marked ${statusValue}`, tone: "success" });
    } catch (err) {
      notify({ title: "Verification error", description: err.message, tone: "danger" });
    }
  }

  async function handlePostComment(e) {
    e.preventDefault();
    if (!commentBody.trim()) return;
    try {
      await apiRequest(`/contracts/${contractId}/comments`, {
        method: "POST",
        body: JSON.stringify({ body: commentBody.trim() }),
      });
      setCommentBody("");
      queryClient.invalidateQueries({
        queryKey: ["contract-comments", activeOrganizationId, contractId],
      });
    } catch (err) {
      notify({ title: "Comment failed", description: err.message, tone: "danger" });
    }
  }

  async function handleAddAction(e) {
    e.preventDefault();
    if (!actionTitle.trim()) return;
    try {
      await apiRequest(`/contracts/${contractId}/action-items`, {
        method: "POST",
        body: JSON.stringify({ title: actionTitle.trim() }),
      });
      setActionTitle("");
      queryClient.invalidateQueries({
        queryKey: ["contract-actions", activeOrganizationId, contractId],
      });
    } catch (err) {
      notify({ title: "Action failed", description: err.message, tone: "danger" });
    }
  }

  async function handleResolveComment(commentId) {
    await apiRequest(`/contracts/${contractId}/comments/${commentId}/resolve`, {
      method: "POST",
    });
    queryClient.invalidateQueries({
      queryKey: ["contract-comments", activeOrganizationId, contractId],
    });
  }

  return (
    <aside className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-4">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          {mode === "ai" ? (
            <>
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              AI Intelligence
            </>
          ) : (
            <>
              <MessageSquare className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              Comments & Actions
            </>
          )}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          aria-label="Close drawer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {mode === "ai" ? (
        <div className="space-y-3">
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busyAi}
              onClick={() => handleRunAi("extract")}
            >
              Extract Metadata
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busyAi}
              onClick={() => handleRunAi("analyze")}
            >
              Summarize Risks
            </Button>
          </div>

          {aiTask ? (
            <div className="space-y-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono-meta font-semibold">{aiTask.task_type}</span>
                <Badge
                  tone={
                    aiTask.verification_status === "verified"
                      ? "success"
                      : aiTask.verification_status === "rejected"
                        ? "danger"
                        : "warning"
                  }
                >
                  {aiTask.verification_status}
                </Badge>
              </div>
              <pre className="max-h-56 overflow-auto font-mono-meta text-[11px] text-[var(--text-secondary)]">
                {JSON.stringify(aiTask.result_payload, null, 2)}
              </pre>
              {aiTask.verification_status === "unreviewed" ? (
                <div className="flex gap-2 pt-1">
                  <Button size="sm" onClick={() => handleVerifyTask("verified")}>
                    <Check className="mr-1 h-3 w-3" />
                    Verify & Apply
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleVerifyTask("rejected")}
                  >
                    Reject
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              Run AI extraction or risk summary. Extracted fields require human verification before updating the contract record.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <form onSubmit={handlePostComment} className="space-y-2">
            <Input
              value={commentBody}
              onChange={(e) => setCommentBody(e.target.value)}
              placeholder="Add review comment (@mention)..."
            />
            <Button type="submit" size="sm" className="w-full">
              Post Comment
            </Button>
          </form>

          <div className="space-y-2 max-h-56 overflow-y-auto">
            {(commentsQuery.data || []).map((c) => (
              <div
                key={c.id}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-xs"
              >
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>{c.author_name || c.external_author_name || "Reviewer"}</span>
                  {!c.is_resolved ? (
                    <button
                      type="button"
                      onClick={() => handleResolveComment(c.id)}
                      className="text-[11px] text-[var(--accent-primary)] hover:underline"
                    >
                      Resolve
                    </button>
                  ) : (
                    <Badge tone="success">Resolved</Badge>
                  )}
                </div>
                <p className="mt-1 text-[var(--text-primary)]">{c.body}</p>
              </div>
            ))}
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-3 space-y-2">
            <div className="text-[11px] font-semibold uppercase text-[var(--text-muted)]">
              Action Items
            </div>
            <form onSubmit={handleAddAction} className="flex gap-1.5">
              <Input
                value={actionTitle}
                onChange={(e) => setActionTitle(e.target.value)}
                placeholder="New action item..."
              />
              <Button type="submit" size="sm" variant="secondary">
                Add
              </Button>
            </form>
            {(actionItemsQuery.data || []).map((a) => (
              <div key={a.id} className="flex items-center justify-between text-xs">
                <span>{a.title}</span>
                <Badge tone={a.status === "completed" ? "success" : "neutral"}>
                  {a.status}
                </Badge>
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
