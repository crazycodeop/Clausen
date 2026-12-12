"use client";

import { use, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileCheck2, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { apiRequest } from "@/services/apiClient";

export default function ExternalReviewPage({ params }) {
  const { token } = use(params);
  const queryClient = useQueryClient();
  const [comment, setComment] = useState("");

  const reviewQuery = useQuery({
    queryKey: ["external-review", token],
    queryFn: () =>
      apiRequest(`/external-review/${token}`, { skipAuth: true, organizationId: null }),
  });

  async function handleComment(e) {
    e.preventDefault();
    if (!comment.trim()) return;
    await apiRequest(`/external-review/${token}/comments`, {
      method: "POST",
      skipAuth: true,
      organizationId: null,
      body: JSON.stringify({ body: comment }),
    });
    setComment("");
    queryClient.invalidateQueries({ queryKey: ["external-review", token] });
  }

  return (
    <div className="mx-auto min-h-screen max-w-2xl bg-[var(--bg-canvas)] px-4 py-10 space-y-6">
      <div className="flex items-center gap-2 font-semibold">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--accent-primary)] text-[var(--accent-foreground)]">
          <FileCheck2 className="h-4 w-4" />
        </span>
        <span className="text-sm">PactForge External Contract Review</span>
      </div>

      {reviewQuery.isError ? (
        <div className="rounded-lg border border-[var(--status-danger)] bg-[var(--bg-surface)] p-5 text-sm text-[var(--status-danger)]">
          This external review link is invalid, revoked, or expired.
        </div>
      ) : reviewQuery.data ? (
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
          <div>
            <div className="font-mono-meta text-xs text-[var(--text-muted)]">
              {reviewQuery.data.contract_number}
            </div>
            <h1 className="text-xl font-semibold">{reviewQuery.data.title}</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Reviewing as {reviewQuery.data.recipient_name}
            </p>
          </div>

          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <MessageSquare className="h-3.5 w-3.5" />
              External Review Discussion
            </div>
            {(reviewQuery.data.comments || []).map((c) => (
              <div
                key={c.id}
                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 text-xs"
              >
                <div className="font-medium text-[var(--text-secondary)]">{c.author}</div>
                <p className="mt-1">{c.body}</p>
              </div>
            ))}
          </div>

          {reviewQuery.data.permissions?.can_comment ? (
            <form onSubmit={handleComment} className="flex gap-2 pt-2">
              <Input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Leave feedback or redline request..."
              />
              <Button type="submit" size="sm">
                Send
              </Button>
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
