"use client";

import { use, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, MessageSquare } from "lucide-react";
import { ClausenLogo } from "@/components/brand-mark";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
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
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <ClausenLogo markClassName="size-6" />
            <span className="text-xs font-medium text-muted-foreground">
              External Review
            </span>
          </div>
          {reviewQuery.data?.recipient_name ? (
            <span className="text-xs text-muted-foreground">
              Reviewer: {reviewQuery.data.recipient_name}
            </span>
          ) : null}
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-6 py-10">
        {reviewQuery.isError ? (
          <Alert variant="destructive">
            <AlertCircle className="size-4" />
            <AlertDescription>
              This external review link is invalid, revoked, or expired.
            </AlertDescription>
          </Alert>
        ) : reviewQuery.data ? (
          <Card className="gap-5 py-6 shadow-[var(--shadow-sm)]">
            <CardHeader className="px-6 pb-0">
              <div className="font-mono-meta text-xs text-muted-foreground">
                {reviewQuery.data.contract_number}
              </div>
              <CardTitle className="mt-1 text-2xl font-semibold tracking-tight">
                {reviewQuery.data.title}
              </CardTitle>
              <CardDescription className="text-xs">
                Reviewing as {reviewQuery.data.recipient_name}
              </CardDescription>
            </CardHeader>

            <Separator />

            <CardContent className="space-y-4 px-6">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                <MessageSquare className="size-3.5" />
                Review Discussion
              </div>
              {(reviewQuery.data.comments || []).length === 0 ? (
                <p className="text-xs text-muted-foreground">No review notes yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {(reviewQuery.data.comments || []).map((c) => (
                    <div
                      key={c.id}
                      className="rounded-md border border-border bg-muted/40 p-3.5 text-xs"
                    >
                      <div className="font-medium text-muted-foreground">{c.author}</div>
                      <p className="mt-1 text-sm text-foreground">{c.body}</p>
                    </div>
                  ))}
                </div>
              )}

              {reviewQuery.data.permissions?.can_comment ? (
                <form
                  onSubmit={handleComment}
                  className="flex gap-2 border-t border-border pt-4"
                >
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
            </CardContent>
          </Card>
        ) : null}
      </main>
    </div>
  );
}
