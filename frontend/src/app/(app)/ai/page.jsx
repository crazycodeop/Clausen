"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpenCheck, Bot, FileCheck2, Send, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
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
            title: "Repository RAG Session",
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <p className="font-mono-meta text-xs uppercase tracking-wider text-[var(--text-muted)]">
            Hybrid pgvector + tsvector RAG
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            AI Legal Assistant & Playbooks
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Grounded Q&A with page citations, guided clause drafting, and human-verified risk playbooks.
          </p>
        </div>
        {cfg ? (
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
            <span className="font-mono-meta font-semibold">{cfg.llm_provider}</span>
            <span className="mx-2 text-[var(--text-muted)]">•</span>
            <span className="font-mono-meta text-[var(--text-secondary)]">
              {cfg.tokens_used_current_month.toLocaleString()} tokens used
            </span>
          </div>
        ) : null}
      </div>

      <Tabs defaultValue="qa">
        <TabsList>
          <TabsTrigger value="qa">
            <Bot className="mr-1.5 h-3.5 w-3.5" />
            Page-Cited RAG Q&A
          </TabsTrigger>
          <TabsTrigger value="playbooks">
            <BookOpenCheck className="mr-1.5 h-3.5 w-3.5" />
            Review Playbooks
          </TabsTrigger>
          <TabsTrigger value="draft">
            <Sparkles className="mr-1.5 h-3.5 w-3.5" />
            Clause Drafter
          </TabsTrigger>
        </TabsList>

        <TabsContent value="qa" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={selectedContractId}
              onChange={(e) => {
                setSelectedContractId(e.target.value);
                setConversationId(null);
              }}
              className="h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm"
            >
              <option value="">All Repository Contracts (Org-Wide RAG)</option>
              {(contractsQuery.data?.items || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.contract_number} — {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="space-y-3 max-h-96 overflow-y-auto">
              {(messagesQuery.data || []).length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">
                  Ask about indemnity caps, termination notice windows, or renewal terms to retrieve cited excerpts.
                </p>
              ) : (
                (messagesQuery.data || []).map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-md p-3 text-sm ${
                      m.role === "user"
                        ? "bg-[var(--bg-surface-elevated)] font-medium"
                        : "border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                    }`}
                  >
                    <div className="mb-1 font-mono-meta text-[10px] uppercase text-[var(--text-muted)]">
                      {m.role} {m.model_used ? `• ${m.model_used}` : ""}
                    </div>
                    <p className="whitespace-pre-wrap">{m.content}</p>
                    {m.citations?.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {m.citations.map((cit, i) => (
                          <Badge key={cit.chunk_id || i} tone="info">
                            Page {cit.page_number}: {(cit.snippet || "").slice(0, 48)}...
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleAskQuestion} className="flex gap-2 border-t border-[var(--border-subtle)] pt-3">
              <Input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask a question grounded in your contract corpus..."
              />
              <Button type="submit">
                <Send className="mr-1.5 h-3.5 w-3.5" />
                Ask
              </Button>
            </form>
          </div>
        </TabsContent>

        <TabsContent value="playbooks" className="mt-4 space-y-5">
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Target Contract for Playbook Run:</span>
            <select
              value={selectedContractId}
              onChange={(e) => setSelectedContractId(e.target.value)}
              className="h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
            >
              <option value="">Select contract...</option>
              {(contractsQuery.data?.items || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.contract_number} — {c.title}
                </option>
              ))}
            </select>
          </div>

          <form
            onSubmit={handleCreatePlaybook}
            className="grid gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:grid-cols-5"
          >
            <Input
              value={playbookName}
              onChange={(e) => setPlaybookName(e.target.value)}
              placeholder="Playbook Name (e.g. SaaS Buyer Standard)"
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
              placeholder="Preferred position (12 months fees)"
              required
            />
            <select
              value={ruleSeverity}
              onChange={(e) => setRuleSeverity(e.target.value)}
              className="h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-sm"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
            <Button type="submit">Create Playbook</Button>
          </form>

          <DataTable
            columns={[
              { key: "name", header: "Playbook" },
              {
                key: "rules",
                header: "Rules",
                render: (pb) =>
                  (pb.rules || []).map((r) => `${r.rule_title} [${r.severity}]`).join(", "),
              },
              {
                key: "run",
                header: "Evaluate",
                render: (pb) => (
                  <Button size="sm" variant="secondary" onClick={() => handleRunPlaybook(pb.id)}>
                    <FileCheck2 className="mr-1 h-3.5 w-3.5" />
                    Run vs Contract
                  </Button>
                ),
              },
            ]}
            rows={playbooksQuery.data || []}
            emptyTitle="No review playbooks created yet"
          />

          {playbookRunResult ? (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <h3 className="mb-2 text-sm font-semibold">Latest Playbook Evaluation Results</h3>
              <pre className="overflow-x-auto font-mono-meta text-xs text-[var(--text-secondary)]">
                {JSON.stringify(playbookRunResult, null, 2)}
              </pre>
            </div>
          ) : null}
        </TabsContent>

        <TabsContent value="draft" className="mt-4 space-y-4">
          <form
            onSubmit={handleDraft}
            className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
          >
            <label className="block text-sm font-medium">Clause or Contract Drafting Brief</label>
            <textarea
              value={draftPrompt}
              onChange={(e) => setDraftPrompt(e.target.value)}
              rows={4}
              placeholder="Draft a mutual confidentiality clause with a 3-year survival period under Indian law..."
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm"
            />
            <Button type="submit">
              <Sparkles className="mr-1.5 h-3.5 w-3.5" />
              Generate Draft
            </Button>
          </form>

          {draftResult ? (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase text-[var(--text-muted)]">
                  Draft Output ({draftResult.model_used})
                </span>
              </div>
              <pre className="whitespace-pre-wrap text-sm text-[var(--text-primary)]">
                {draftResult.draft_text}
              </pre>
            </div>
          ) : null}
        </TabsContent>
      </Tabs>
    </div>
  );
}
