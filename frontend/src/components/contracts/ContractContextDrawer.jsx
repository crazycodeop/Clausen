"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, MessageSquare, Sparkles, X } from "lucide-react";
import { FormField } from "@/components/form-field";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

function formatFieldLabel(key) {
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function renderPayloadValue(val) {
  if (val === null || val === undefined || val === "") return "—";
  if (Array.isArray(val)) {
    return val.length > 0 ? val.join(", ") : "None";
  }
  if (typeof val === "object") {
    return Object.entries(val)
      .map(([k, v]) => `${formatFieldLabel(k)}: ${renderPayloadValue(v)}`)
      .join(" · ");
  }
  if (typeof val === "boolean") return val ? "Yes" : "No";
  return String(val);
}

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
        description: "Review extracted insights before applying changes.",
        tone: "info",
      });
    } catch (err) {
      notify({ title: "AI analysis failed", description: err.message, tone: "danger" });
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
      notify({ title: `AI insights marked ${statusValue}`, tone: "success" });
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

  const payloadEntries = aiTask?.result_payload
    ? Object.entries(aiTask.result_payload)
    : [];

  return (
    <Card className="sticky top-18 gap-0 py-0 shadow-[var(--shadow-sm)]">
      <CardHeader className="flex flex-row items-center justify-between border-b border-border px-4 py-3">
        <CardTitle className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
          {mode === "ai" ? (
            <>
              <Sparkles className="size-3.5 text-primary" />
              AI Insights
            </>
          ) : (
            <>
              <MessageSquare className="size-3.5 text-primary" />
              Activity & Comments
            </>
          )}
        </CardTitle>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onClose}
          aria-label="Close drawer"
          className="text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" />
        </Button>
      </CardHeader>

      <CardContent className="p-4">
        {mode === "ai" ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <Button
                size="sm"
                variant="outline"
                loading={busyAi}
                onClick={() => handleRunAi("extract")}
              >
                Extract Metadata
              </Button>
              <Button
                size="sm"
                variant="outline"
                loading={busyAi}
                onClick={() => handleRunAi("analyze")}
              >
                Summarize Risks
              </Button>
            </div>

            {aiTask ? (
              <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono-meta font-semibold text-foreground">
                    {formatFieldLabel(aiTask.task_type)}
                  </span>
                  <StatusBadge
                    tone={
                      aiTask.verification_status === "verified"
                        ? "success"
                        : aiTask.verification_status === "rejected"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {aiTask.verification_status}
                  </StatusBadge>
                </div>

                <ScrollArea className="max-h-72 pr-2">
                  <div className="divide-y divide-border">
                    {payloadEntries.map(([key, value]) => (
                      <div key={key} className="py-2 first:pt-0 last:pb-0">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          {formatFieldLabel(key)}
                        </div>
                        <div className="mt-0.5 text-xs leading-relaxed text-foreground">
                          {renderPayloadValue(value)}
                        </div>
                      </div>
                    ))}
                  </div>
                </ScrollArea>

                {aiTask.verification_status === "unreviewed" ? (
                  <div className="flex gap-2 border-t border-border pt-3">
                    <Button size="sm" onClick={() => handleVerifyTask("verified")}>
                      <Check className="size-3.5" />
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
              <div className="rounded-lg border border-dashed border-border bg-muted/20 p-4 text-xs leading-relaxed text-muted-foreground">
                Run metadata extraction or risk analysis on this contract. All AI findings remain unverified until reviewed and confirmed by your team.
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <form onSubmit={handlePostComment} className="space-y-2">
              <FormField label="New Comment" htmlFor="drawer-comment">
                <Input
                  id="drawer-comment"
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder="Add review comment (@mention)..."
                />
              </FormField>
              <Button type="submit" size="sm" className="w-full">
                Post Comment
              </Button>
            </form>

            <ScrollArea className="max-h-64 pr-1">
              <div className="space-y-2">
                {(commentsQuery.data || []).length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    No comments yet.
                  </p>
                ) : (
                  (commentsQuery.data || []).map((c) => (
                    <div
                      key={c.id}
                      className="rounded-md border border-border bg-muted/35 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {c.author_name || c.external_author_name || "Reviewer"}
                        </span>
                        {!c.is_resolved ? (
                          <button
                            type="button"
                            onClick={() => handleResolveComment(c.id)}
                            className="text-[11px] font-medium text-brand-accent hover:underline"
                          >
                            Resolve
                          </button>
                        ) : (
                          <StatusBadge tone="success">Resolved</StatusBadge>
                        )}
                      </div>
                      <p className="mt-1.5 leading-relaxed text-foreground">{c.body}</p>
                    </div>
                  ))
                )}
              </div>
            </ScrollArea>

            <Separator />

            <div className="space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                Action Items
              </div>
              <form onSubmit={handleAddAction} className="flex gap-1.5">
                <Input
                  value={actionTitle}
                  onChange={(e) => setActionTitle(e.target.value)}
                  placeholder="New action item..."
                  className="h-8 text-xs"
                />
                <Button type="submit" size="sm" variant="secondary">
                  Add
                </Button>
              </form>
              <div className="space-y-1.5">
                {(actionItemsQuery.data || []).map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between rounded-md border border-border px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate pr-2 text-foreground">{a.title}</span>
                    <StatusBadge tone={a.status === "completed" ? "success" : "neutral"}>
                      {a.status}
                    </StatusBadge>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
