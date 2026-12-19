"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpenCheck, FileCheck2, MessageSquareText, Send, Sparkles } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";
import { apiRequest } from "@/services/apiClient";

export default function AIWorkspacePage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [conversationId, setConversationId] = useState(null);
  const [question, setQuestion] = useState("");
  const [draftPrompt, setDraftPrompt] = useState("");
  const [draftResult, setDraftResult] = useState(null);

  const [playbookName, setPlaybookName] = useState("");
  const [ruleTitle, setRuleTitle] = useState("");
  const [rulePosition, setRulePosition] = useState("");
  const [ruleSeverity, setRuleSeverity] = useState("high");
  const [selectedContractId, setSelectedContractId] = useState("");
  const [playbookRunResult, setPlaybookRunResult] = useState(null);

  const configQuery = useQuery({
    queryKey: ["ai-config", activeOrganizationId],
    queryFn: () => apiRequest("/ai/config"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const playbooksQuery = useQuery({
    queryKey: ["ai-playbooks", activeOrganizationId],
    queryFn: () => apiRequest("/ai/playbooks"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const contractsQuery = useQuery({
    queryKey: ["ai-contracts", activeOrganizationId],
    queryFn: () => apiRequest("/contracts?limit=50"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const messagesQuery = useQuery({
    queryKey: ["ai-messages", activeOrganizationId, conversationId],
    queryFn: () => apiRequest(`/ai/conversations/${conversationId}/messages`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(conversationId),
  });

  async function handleAskQuestion(e) {
    e.preventDefault();
    if (!question.trim()) return;
    try {
      let convId = conversationId;
      if (!convId) {
        const conv = await apiRequest("/ai/conversations", {
          method: "POST",
          body: JSON.stringify({
            scope_type: selectedContractId ? "contract" : "repository",
            contract_id: selectedContractId || null,
            title: "Contract Intelligence Session",
          }),
        });
        convId = conv.id;
        setConversationId(convId);
      }
      await apiRequest(`/ai/conversations/${convId}/messages`, {
        method: "POST",
        body: JSON.stringify({ content: question.trim() }),
      });
      setQuestion("");
      queryClient.invalidateQueries({
        queryKey: ["ai-messages", activeOrganizationId, convId],
      });
      queryClient.invalidateQueries({ queryKey: ["ai-config", activeOrganizationId] });
    } catch (err) {
      notify({ title: "AI Q&A failed", description: err.message, tone: "danger" });
    }
  }

  async function handleDraft(e) {
    e.preventDefault();
    if (!draftPrompt.trim()) return;
    try {
      const res = await apiRequest("/ai/draft", {
        method: "POST",
        body: JSON.stringify({ prompt: draftPrompt.trim() }),
      });
      setDraftResult(res);
      queryClient.invalidateQueries({ queryKey: ["ai-config", activeOrganizationId] });
    } catch (err) {
      notify({ title: "Draft failed", description: err.message, tone: "danger" });
    }
  }

  async function handleCreatePlaybook(e) {
    e.preventDefault();
    if (!playbookName.trim() || !ruleTitle.trim() || !rulePosition.trim()) return;
    try {
      await apiRequest("/ai/playbooks", {
        method: "POST",
        body: JSON.stringify({
          name: playbookName.trim(),
          rules: [
            {
              rule_title: ruleTitle.trim(),
              preferred_position: rulePosition.trim(),
              severity: ruleSeverity,
            },
          ],
        }),
      });
      setPlaybookName("");
      setRuleTitle("");
      setRulePosition("");
      queryClient.invalidateQueries({ queryKey: ["ai-playbooks", activeOrganizationId] });
      notify({ title: "AI Playbook saved", tone: "success" });
    } catch (err) {
      notify({ title: "Could not save playbook", description: err.message, tone: "danger" });
    }
  }

  async function handleRunPlaybook(playbookId) {
    if (!selectedContractId) {
      notify({ title: "Select a target contract first", tone: "warning" });
      return;
    }
    try {
      const res = await apiRequest(`/ai/contracts/${selectedContractId}/run-playbook`, {
        method: "POST",
        body: JSON.stringify({ playbook_id: playbookId }),
      });
      setPlaybookRunResult(res);
      notify({ title: "Playbook review completed", tone: "success" });
    } catch (err) {
      notify({ title: "Playbook run failed", description: err.message, tone: "danger" });
    }
  }

  const cfg = configQuery.data;

  return (
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="Contract Intelligence"
        title="AI Legal Assistant & Playbooks"
        description="Grounded Q&A with page citations, guided clause drafting, and human-verified risk playbooks."
        actions={
          cfg ? (
            <div className="rounded-md border border-border bg-card px-3 py-1.5 text-xs shadow-[var(--shadow-sm)]">
              <span className="font-mono-meta font-semibold text-foreground">
                {cfg.llm_provider}
              </span>
              <span className="mx-2 text-muted-foreground">·</span>
              <span className="font-mono-meta text-muted-foreground">
                {cfg.tokens_used_current_month.toLocaleString()} usage units
              </span>
            </div>
          ) : null
        }
      />

      <Tabs defaultValue="qa">
        <div className="border-b border-border">
          <TabsList variant="line" className="h-10">
            <TabsTrigger value="qa">
              <MessageSquareText className="size-4" strokeWidth={1.75} />
              Page-Cited RAG Q&A
            </TabsTrigger>
            <TabsTrigger value="playbooks">
              <BookOpenCheck className="size-3.5" />
              Review Playbooks
            </TabsTrigger>
            <TabsTrigger value="draft">
              <Sparkles className="size-3.5" />
              Clause Drafter
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="qa" className="mt-4 space-y-4">
          <NativeSelect
            value={selectedContractId}
            onChange={(e) => {
              setSelectedContractId(e.target.value);
              setConversationId(null);
            }}
            className="w-full max-w-md"
          >
            <NativeSelectOption value="">
              All Repository Contracts (Organization-Wide)
            </NativeSelectOption>
            {(contractsQuery.data?.items || []).map((c) => (
              <NativeSelectOption key={c.id} value={c.id}>
                {c.contract_number} — {c.title}
              </NativeSelectOption>
            ))}
          </NativeSelect>

          <Card className="gap-4 py-5 shadow-[var(--shadow-sm)]">
            <CardContent className="space-y-4 px-5">
              <ScrollArea className="max-h-[420px] pr-2">
                <div className="space-y-3">
                  {(messagesQuery.data || []).length === 0 ? (
                    <p className="py-8 text-sm text-muted-foreground">
                      Ask about indemnity caps, termination notice windows, or renewal terms to retrieve cited contract excerpts.
                    </p>
                  ) : (
                    (messagesQuery.data || []).map((m) => (
                      <div
                        key={m.id}
                        className={cn(
                          "rounded-md p-3.5 text-sm",
                          m.role === "user"
                            ? "bg-muted font-medium"
                            : "border border-border bg-background"
                        )}
                      >
                        <div className="mb-1 font-mono-meta text-[10px] uppercase text-muted-foreground">
                          {m.role} {m.model_used ? `· ${m.model_used}` : ""}
                        </div>
                        <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                        {m.citations?.length > 0 ? (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {m.citations.map((cit, i) => (
                              <StatusBadge key={cit.chunk_id || i} tone="accent">
                                Page {cit.page_number}: {(cit.snippet || "").slice(0, 48)}...
                              </StatusBadge>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </ScrollArea>

              <form
                onSubmit={handleAskQuestion}
                className="flex gap-2 border-t border-border pt-4"
              >
                <Input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask a question grounded in your contract repository..."
                />
                <Button type="submit">
                  <Send className="size-3.5" />
                  Ask
                </Button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="playbooks" className="mt-4 space-y-5">
          <Card className="py-4 shadow-[var(--shadow-sm)]">
            <CardContent className="flex flex-wrap items-center gap-3 px-4">
              <span className="text-xs font-medium text-muted-foreground">
                Target Contract for Playbook Evaluation:
              </span>
              <NativeSelect
                value={selectedContractId}
                onChange={(e) => setSelectedContractId(e.target.value)}
                className="w-full max-w-md"
              >
                <NativeSelectOption value="">Select contract...</NativeSelectOption>
                {(contractsQuery.data?.items || []).map((c) => (
                  <NativeSelectOption key={c.id} value={c.id}>
                    {c.contract_number} — {c.title}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </CardContent>
          </Card>

          <Card className="py-5 shadow-[var(--shadow-sm)]">
            <CardContent className="px-5">
              <form
                onSubmit={handleCreatePlaybook}
                className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
              >
                <Input
                  value={playbookName}
                  onChange={(e) => setPlaybookName(e.target.value)}
                  placeholder="Playbook Name (e.g. SaaS Buyer)"
                  required
                />
                <Input
                  value={ruleTitle}
                  onChange={(e) => setRuleTitle(e.target.value)}
                  placeholder="Rule Title (e.g. Liability Cap)"
                  required
                />
                <Input
                  value={rulePosition}
                  onChange={(e) => setRulePosition(e.target.value)}
                  placeholder="Preferred position (12 mo fees)"
                  required
                />
                <NativeSelect
                  className="w-full"
                  value={ruleSeverity}
                  onChange={(e) => setRuleSeverity(e.target.value)}
                >
                  <NativeSelectOption value="low">Low</NativeSelectOption>
                  <NativeSelectOption value="medium">Medium</NativeSelectOption>
                  <NativeSelectOption value="high">High</NativeSelectOption>
                  <NativeSelectOption value="critical">Critical</NativeSelectOption>
                </NativeSelect>
                <Button type="submit" size="sm">
                  Create Playbook
                </Button>
              </form>
            </CardContent>
          </Card>

          <DataTable
            columns={[
              { key: "name", header: "Playbook", sortable: true },
              {
                key: "rules",
                header: "Rules",
                render: (pb) =>
                  (pb.rules || []).map((r) => `${r.rule_title} [${r.severity}]`).join(", "),
              },
              {
                key: "run",
                header: "Evaluate",
                align: "right",
                render: (pb) => (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => handleRunPlaybook(pb.id)}
                  >
                    <FileCheck2 className="size-3.5" />
                    Run vs Contract
                  </Button>
                ),
              },
            ]}
            rows={playbooksQuery.data || []}
            emptyTitle="No review playbooks created yet"
          />

          {playbookRunResult ? (
            <Card className="gap-3 py-5 shadow-[var(--shadow-sm)]">
              <CardHeader className="flex flex-row items-center justify-between px-5 pb-0">
                <CardTitle className="text-sm font-semibold text-foreground">
                  Latest Playbook Evaluation Results
                </CardTitle>
                <StatusBadge tone="neutral">
                  {playbookRunResult.verification_status || "unreviewed"}
                </StatusBadge>
              </CardHeader>
              <CardContent className="grid gap-3 px-5 sm:grid-cols-2 lg:grid-cols-3">
                {Object.entries(playbookRunResult.result_payload || playbookRunResult).map(
                  ([key, val]) => (
                    <div
                      key={key}
                      className="rounded-md border border-border bg-muted/40 p-3 text-xs"
                    >
                      <div className="font-medium text-muted-foreground">
                        {key.replace(/_/g, " ")}
                      </div>
                      <div className="mt-1 text-foreground">
                        {typeof val === "object" ? JSON.stringify(val) : String(val)}
                      </div>
                    </div>
                  )
                )}
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>

        <TabsContent value="draft" className="mt-4 space-y-4">
          <Card className="py-5 shadow-[var(--shadow-sm)]">
            <CardContent className="px-5">
              <form onSubmit={handleDraft} className="space-y-3">
                <Label htmlFor="draft-prompt" className="text-sm font-medium text-foreground">
                  Clause or Contract Drafting Brief
                </Label>
                <Textarea
                  id="draft-prompt"
                  value={draftPrompt}
                  onChange={(e) => setDraftPrompt(e.target.value)}
                  rows={4}
                  placeholder="Draft a mutual confidentiality clause with a 3-year survival period..."
                />
                <Button type="submit" size="sm">
                  <Sparkles className="size-3.5" />
                  Generate Draft
                </Button>
              </form>
            </CardContent>
          </Card>

          {draftResult ? (
            <Card className="gap-2.5 py-5 shadow-[var(--shadow-sm)]">
              <CardHeader className="px-5 pb-0">
                <CardTitle className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  Draft Output ({draftResult.model_used})
                </CardTitle>
              </CardHeader>
              <CardContent className="px-5">
                <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                  {draftResult.draft_text}
                </div>
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>
      </Tabs>
    </div>
  );
}
