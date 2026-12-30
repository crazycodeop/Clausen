"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Card, Checkbox, Empty, Input, Select, Space, Spin } from "antd";
import {
  Check,
  Copy,
  FileText,
  MessageSquarePlus,
  Send,
  Sparkles,
} from "lucide-react";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

const QUICK_PROMPTS = [
  "Summarize this contract in plain English.",
  "List all key obligations and responsibilities for both parties.",
  "What are the termination conditions, renewal terms, and penalties?",
  "Extract all important dates, amounts, and payment terms.",
  "Are there any missing or potentially concerning clauses?",
];

/**
 * XSS-safe lightweight Markdown renderer returning React elements only
 * (never uses dangerouslySetInnerHTML). Supports headings, **bold**, *italic*,
 * inline `code`, ordered/unordered lists, and paragraphs.
 */
function renderInline(text, keyPrefix) {
  const parts = [];
  const regex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match;
  let idx = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(<strong key={`${keyPrefix}-b-${idx++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(<em key={`${keyPrefix}-i-${idx++}`}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          style={{
            fontSize: "0.9em",
            padding: "1px 5px",
            borderRadius: 4,
            background: "var(--cl-surface)",
            border: "1px solid var(--cl-border-subtle)",
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function SafeMarkdown({ content = "" }) {
  const lines = String(content || "").split(/\r?\n/);
  const blocks = [];
  let listItems = [];
  let listType = null;

  function flushList(idx) {
    if (listItems.length === 0) return;
    const Tag = listType === "ol" ? "ol" : "ul";
    blocks.push(
      <Tag
        key={`list-${idx}`}
        style={{
          margin: "4px 0 8px",
          paddingLeft: 20,
          display: "flex",
          flexDirection: "column",
          gap: 3,
        }}
      >
        {listItems.map((item, j) => (
          <li
            key={j}
            style={{
              marginLeft: item.nested ? 16 : 0,
              listStyleType: item.nested ? "circle" : undefined,
              lineHeight: 1.55,
            }}
          >
            {renderInline(item.text, `li-${idx}-${j}`)}
          </li>
        ))}
      </Tag>
    );
    listItems = [];
    listType = null;
  }

  lines.forEach((rawLine, i) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList(i);
      return;
    }
    const indent = rawLine.match(/^(\s*)/)?.[1]?.length || 0;
    const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/);
    const numMatch = trimmed.match(/^\d+\.\s+(.*)$/);
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);

    if (bulletMatch) {
      if (listType && listType !== "ul" && indent === 0) flushList(i);
      if (!listType) listType = "ul";
      listItems.push({ text: bulletMatch[1], nested: indent >= 2 });
      return;
    }
    if (numMatch) {
      if (indent >= 2 && listType) {
        listItems.push({ text: `${trimmed}`, nested: true });
        return;
      }
      if (listType && listType !== "ol") flushList(i);
      listType = "ol";
      listItems.push({ text: numMatch[1], nested: false });
      return;
    }

    flushList(i);
    if (headingMatch) {
      const level = headingMatch[1].length;
      blocks.push(
        <div
          key={`h-${i}`}
          style={{
            fontWeight: 600,
            fontSize: level <= 2 ? 14.5 : 13.5,
            margin: "8px 0 4px",
            color: "var(--cl-text)",
          }}
        >
          {renderInline(headingMatch[2], `h-${i}`)}
        </div>
      );
      return;
    }

    blocks.push(
      <p key={`p-${i}`} style={{ margin: "0 0 6px", lineHeight: 1.6 }}>
        {renderInline(trimmed, `p-${i}`)}
      </p>
    );
  });
  flushList(lines.length);

  return <div style={{ fontSize: 13.5, color: "var(--cl-text)" }}>{blocks}</div>;
}

export function ContractAiAssistant({
  contractId,
  contractTitle,
  documents = [],
  onOpenCitation,
}) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { user, activeOrganizationId, isAuthenticated } = useAuth();

  const [selectedConvId, setSelectedConvId] = useState(null);
  const [question, setQuestion] = useState("");
  const [selectedVersionId, setSelectedVersionId] = useState("");
  const [includeSupporting, setIncludeSupporting] = useState(true);
  const [sending, setSending] = useState(false);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const bottomRef = useRef(null);

  const versionOptions = useMemo(() => {
    const opts = [{ value: "", label: "All latest contract documents" }];
    documents.forEach((d) => {
      if (d.current_version?.id) {
        opts.push({
          value: d.current_version.id,
          label: `${d.title} (v${d.current_version_number})`,
        });
      }
    });
    return opts;
  }, [documents]);

  const convsQuery = useQuery({
    queryKey: ["ai-convs", activeOrganizationId, contractId],
    queryFn: () => apiRequest(`/ai/conversations?contract_id=${contractId}`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(contractId),
  });

  const activeConvId =
    selectedConvId || (convsQuery.data && convsQuery.data[0]?.id) || null;

  const msgsQuery = useQuery({
    queryKey: ["ai-msgs", activeOrganizationId, activeConvId],
    queryFn: () => apiRequest(`/ai/conversations/${activeConvId}/messages`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(activeConvId),
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgsQuery.data?.length, sending]);

  async function ensureConversation(title = "Contract Q&A") {
    if (activeConvId) return activeConvId;
    setCreating(true);
    try {
      const created = await apiRequest("/ai/conversations", {
        method: "POST",
        body: JSON.stringify({
          scope_type: "contract",
          contract_id: contractId,
          title,
        }),
      });
      setSelectedConvId(created.id);
      await queryClient.invalidateQueries({
        queryKey: ["ai-convs", activeOrganizationId, contractId],
      });
      return created.id;
    } finally {
      setCreating(false);
    }
  }

  async function handleNewConversation() {
    setCreating(true);
    try {
      const count = (convsQuery.data?.length || 0) + 1;
      const created = await apiRequest("/ai/conversations", {
        method: "POST",
        body: JSON.stringify({
          scope_type: "contract",
          contract_id: contractId,
          title: `Contract Q&A #${count}`,
        }),
      });
      setSelectedConvId(created.id);
      await queryClient.invalidateQueries({
        queryKey: ["ai-convs", activeOrganizationId, contractId],
      });
    } catch (err) {
      notify({
        title: "Could not start conversation",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setCreating(false);
    }
  }

  async function handleSend(textOverride = null) {
    const q = (textOverride ?? question).trim();
    if (!q || sending) return;
    setSending(true);
    if (!textOverride) setQuestion("");
    try {
      const convId = await ensureConversation(q.slice(0, 60));
      await apiRequest(`/ai/conversations/${convId}/messages`, {
        method: "POST",
        body: JSON.stringify({
          content: q,
          version_id: selectedVersionId || null,
          include_supporting_docs: includeSupporting,
        }),
      });
      await queryClient.invalidateQueries({
        queryKey: ["ai-msgs", activeOrganizationId, convId],
      });
    } catch (err) {
      notify({
        title: "Clausen AI error",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setSending(false);
    }
  }

  function handleCopy(msg) {
    navigator.clipboard?.writeText(msg.content || "");
    setCopiedId(msg.id);
    notify({ title: "Answer copied", tone: "success" });
    window.setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 2000);
  }

  const messages = msgsQuery.data || [];

  return (
    <Card
      title={
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <Sparkles size={15} style={{ color: "var(--cl-primary)" }} />
          <span>Talk to Contract — {contractTitle}</span>
        </span>
      }
      extra={
        <Space wrap size={8}>
          {(convsQuery.data || []).length > 0 ? (
            <Select
              size="small"
              style={{ width: 200 }}
              value={activeConvId || undefined}
              onChange={setSelectedConvId}
              options={(convsQuery.data || []).map((c) => ({
                value: c.id,
                label: c.title,
              }))}
            />
          ) : null}
          <Button
            size="small"
            icon={<MessageSquarePlus size={13} />}
            loading={creating}
            onClick={handleNewConversation}
          >
            New Chat
          </Button>
        </Space>
      }
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          paddingBottom: 12,
          marginBottom: 12,
          borderBottom: "1px solid var(--cl-border-subtle)",
        }}
      >
        <Space wrap size={10}>
          <span style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>Scope:</span>
          <Select
            size="small"
            style={{ minWidth: 230 }}
            value={selectedVersionId}
            onChange={setSelectedVersionId}
            options={versionOptions}
          />
        </Space>
        <Checkbox
          checked={includeSupporting}
          onChange={(e) => setIncludeSupporting(e.target.checked)}
          disabled={Boolean(selectedVersionId)}
        >
          <span style={{ fontSize: 12.5 }}>Include supporting documents</span>
        </Checkbox>
      </div>

      {/* Messages Thread */}
      <div
        style={{
          minHeight: 280,
          maxHeight: 500,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: "4px 2px 12px",
        }}
      >
        {msgsQuery.isLoading ? (
          <div style={{ textAlign: "center", padding: 36 }}>
            <Spin />
          </div>
        ) : messages.length === 0 ? (
          <div style={{ padding: "12px 0" }}>
            <Empty
              description="Ask anything about this contract, or start with a quick prompt below."
              image={Empty.PRESENTED_IMAGE_SIMPLE}
            />
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 8,
                justifyContent: "center",
                marginTop: 12,
              }}
            >
              {QUICK_PROMPTS.map((prompt) => (
                <Button
                  key={prompt}
                  size="small"
                  disabled={sending}
                  onClick={() => handleSend(prompt)}
                >
                  {prompt}
                </Button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => {
            const isUser = m.role === "user";
            const isCopied = copiedId === m.id;
            return (
              <div
                key={m.id}
                style={{
                  alignSelf: isUser ? "flex-end" : "flex-start",
                  maxWidth: "88%",
                  borderRadius: 10,
                  padding: "10px 14px",
                  border: isUser
                    ? "1px solid var(--cl-primary)"
                    : "1px solid var(--cl-border)",
                  background: isUser
                    ? "var(--cl-primary-subtle)"
                    : "var(--cl-surface-subtle)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    marginBottom: 6,
                    fontSize: 11.5,
                    color: "var(--cl-text-muted)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span style={{ fontWeight: 600, color: "var(--cl-text)" }}>
                      {isUser
                        ? m.author_user_id === user?.id
                          ? `You (${m.author_name || user?.full_name || "Me"})`
                          : m.author_name || "Team Member"
                        : "Clausen AI"}
                    </span>
                    {m.created_at ? (
                      <span style={{ fontSize: 11, color: "var(--cl-text-muted)" }}>
                        {new Date(m.created_at).toLocaleString()}
                      </span>
                    ) : null}
                  </div>
                  {!isUser ? (
                    <Button
                      size="small"
                      type="text"
                      style={{ height: 22, padding: "0 6px", fontSize: 11.5 }}
                      icon={isCopied ? <Check size={12} /> : <Copy size={12} />}
                      onClick={() => handleCopy(m)}
                    >
                      {isCopied ? "Copied" : "Copy"}
                    </Button>
                  ) : null}
                </div>

                {isUser ? (
                  <div
                    style={{
                      fontSize: 13.5,
                      lineHeight: 1.55,
                      whiteSpace: "pre-wrap",
                      color: "var(--cl-text)",
                    }}
                  >
                    {m.content}
                  </div>
                ) : (
                  <SafeMarkdown content={m.content} />
                )}

                {!isUser && (m.citations || []).length > 0 ? (
                  <div
                    style={{
                      marginTop: 10,
                      paddingTop: 8,
                      borderTop: "1px solid var(--cl-border-subtle)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        color: "var(--cl-text-muted)",
                        textTransform: "uppercase",
                        letterSpacing: "0.04em",
                      }}
                    >
                      Sources & Citations
                    </span>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {m.citations.map((cit, idx) => (
                        <Button
                          key={`${cit.chunk_id || idx}`}
                          size="small"
                          icon={<FileText size={12} />}
                          onClick={() => onOpenCitation?.(cit)}
                          title={cit.snippet || ""}
                        >
                          {cit.document_name || "Document"}
                          {cit.version_number ? ` · v${cit.version_number}` : ""}
                          {cit.page_number ? ` · p.${cit.page_number}` : ""}
                        </Button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
        {sending ? (
          <div style={{ alignSelf: "flex-start", padding: "6px 12px" }}>
            <Space size={8}>
              <Spin size="small" />
              <span style={{ fontSize: 12.5, color: "var(--cl-text-muted)" }}>
                Analyzing contract excerpts...
              </span>
            </Space>
          </div>
        ) : null}
        <div ref={bottomRef} />
      </div>

      {/* Input Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        style={{
          display: "flex",
          gap: 8,
          paddingTop: 12,
          borderTop: "1px solid var(--cl-border-subtle)",
        }}
      >
        <Input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask a question about clauses, dates, obligations, renewal, or penalties..."
          disabled={sending}
        />
        <Button
          type="primary"
          htmlType="submit"
          icon={<Send size={14} />}
          loading={sending}
          disabled={!question.trim()}
        >
          Ask
        </Button>
      </form>

      <div
        style={{
          marginTop: 8,
          textAlign: "center",
          fontSize: 11.5,
          color: "var(--cl-text-muted)",
        }}
      >
        Clausen AI can make mistakes. Always verify important terms against the signed contract document.
      </div>
    </Card>
  );
}
