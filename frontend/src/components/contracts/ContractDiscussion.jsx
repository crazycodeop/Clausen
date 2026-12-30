"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Empty, Input, Segmented, Select, Space, Spin } from "antd";
import {
  CheckCircle2,
  CornerDownRight,
  Lock,
  MessageSquare,
  Search,
  Send,
  ThumbsUp,
  Trash2,
  Users,
} from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export function ContractDiscussion({ contractId, documents = [] }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { user, activeOrganizationId, isAuthenticated } = useAuth();

  const [visibility, setVisibility] = useState("internal");
  const [search, setSearch] = useState("");
  const [versionFilter, setVersionFilter] = useState("");
  const [body, setBody] = useState("");
  const [anchorText, setAnchorText] = useState("");
  const [pageNumber, setPageNumber] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [mentionIds, setMentionIds] = useState([]);
  const [sending, setSending] = useState(false);

  const membersQuery = useQuery({
    queryKey: ["org-members-mentions", activeOrganizationId],
    queryFn: () => apiRequest("/organizations/current/members"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const commentsQuery = useQuery({
    queryKey: [
      "contract-comments",
      activeOrganizationId,
      contractId,
      visibility,
      versionFilter,
      search,
    ],
    queryFn: () => {
      const p = new URLSearchParams({ visibility });
      if (versionFilter) p.set("version_id", versionFilter);
      if (search.trim()) p.set("q", search.trim());
      return apiRequest(`/contracts/${contractId}/comments?${p.toString()}`);
    },
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(contractId),
  });

  const versionOptions = useMemo(() => {
    const opts = [{ value: "", label: "All versions" }];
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

  const comments = useMemo(() => commentsQuery.data || [], [commentsQuery.data]);
  const topLevel = useMemo(
    () => comments.filter((c) => !c.parent_comment_id),
    [comments]
  );
  const repliesByParent = useMemo(() => {
    const m = {};
    comments.forEach((c) => {
      if (c.parent_comment_id) {
        if (!m[c.parent_comment_id]) m[c.parent_comment_id] = [];
        m[c.parent_comment_id].push(c);
      }
    });
    return m;
  }, [comments]);

  async function handlePost(e) {
    e?.preventDefault?.();
    if (!body.trim()) return;
    setSending(true);
    try {
      await apiRequest(`/contracts/${contractId}/comments`, {
        method: "POST",
        body: JSON.stringify({
          body: body.trim(),
          visibility,
          is_internal: visibility !== "external",
          parent_comment_id: replyTo?.id || null,
          mentions: mentionIds,
          document_version_id:
            visibility === "document_comment" && versionFilter ? versionFilter : null,
          page_number:
            visibility === "document_comment" && pageNumber ? Number(pageNumber) : null,
          anchor_text:
            visibility === "document_comment" && anchorText.trim()
              ? anchorText.trim()
              : null,
        }),
      });
      setBody("");
      setAnchorText("");
      setPageNumber("");
      setReplyTo(null);
      setMentionIds([]);
      queryClient.invalidateQueries({
        queryKey: ["contract-comments", activeOrganizationId, contractId],
      });
      notify({ title: "Message posted", tone: "success" });
    } catch (err) {
      notify({ title: "Could not post message", description: err.message, tone: "danger" });
    } finally {
      setSending(false);
    }
  }

  async function handleReact(commentId) {
    try {
      await apiRequest(`/contracts/${contractId}/comments/${commentId}/react`, {
        method: "POST",
        body: JSON.stringify({ emoji: "👍" }),
      });
      queryClient.invalidateQueries({
        queryKey: ["contract-comments", activeOrganizationId, contractId],
      });
    } catch (err) {
      notify({ title: "Reaction failed", description: err.message, tone: "danger" });
    }
  }

  async function handleResolve(commentId) {
    try {
      await apiRequest(`/contracts/${contractId}/comments/${commentId}/resolve`, {
        method: "POST",
      });
      queryClient.invalidateQueries({
        queryKey: ["contract-comments", activeOrganizationId, contractId],
      });
    } catch (err) {
      notify({ title: "Could not resolve", description: err.message, tone: "danger" });
    }
  }

  async function handleDelete(commentId) {
    try {
      await apiRequest(`/contracts/${contractId}/comments/${commentId}`, {
        method: "DELETE",
      });
      queryClient.invalidateQueries({
        queryKey: ["contract-comments", activeOrganizationId, contractId],
      });
      notify({ title: "Message deleted", tone: "success" });
    } catch (err) {
      notify({ title: "Delete failed", description: err.message, tone: "danger" });
    }
  }

  function renderComment(c, isReply = false) {
    const likeCount = (c.reactions?.["👍"] || []).length;
    const canDelete = c.author_user_id === user?.id;
    return (
      <div
        key={c.id}
        style={{
          marginLeft: isReply ? 28 : 0,
          padding: "10px 14px",
          borderRadius: 8,
          border: "1px solid var(--cl-border)",
          background: isReply ? "var(--cl-surface-subtle)" : "var(--cl-surface)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <Space size={6} wrap>
            <span style={{ fontWeight: 600, fontSize: 13 }}>{c.author_name}</span>
            <span style={{ fontSize: 11.5, color: "var(--cl-text-muted)" }}>
              {new Date(c.created_at).toLocaleString()}
            </span>
            {c.edited_at ? <span style={{ fontSize: 11, color: "var(--cl-text-muted)" }}>(edited)</span> : null}
            {c.status === "resolved" ? <StatusBadge tone="success">Resolved</StatusBadge> : null}
          </Space>
          <Space size={4}>
            <Button
              size="small"
              icon={<ThumbsUp size={12} />}
              onClick={() => handleReact(c.id)}
            >
              {likeCount > 0 ? likeCount : ""}
            </Button>
            {!isReply ? (
              <Button
                size="small"
                icon={<CornerDownRight size={12} />}
                onClick={() => setReplyTo(c)}
              >
                Reply
              </Button>
            ) : null}
            {c.status !== "resolved" ? (
              <Button
                size="small"
                icon={<CheckCircle2 size={12} />}
                onClick={() => handleResolve(c.id)}
              >
                Resolve
              </Button>
            ) : null}
            {canDelete ? (
              <Button
                size="small"
                danger
                icon={<Trash2 size={12} />}
                onClick={() => handleDelete(c.id)}
              />
            ) : null}
          </Space>
        </div>

        {c.anchor_text || c.page_number ? (
          <div
            style={{
              marginTop: 6,
              padding: "4px 8px",
              borderLeft: "3px solid var(--cl-primary)",
              background: "var(--cl-surface-subtle)",
              fontSize: 12,
              color: "var(--cl-text-muted)",
            }}
          >
            {c.page_number ? <strong>Page {c.page_number}: </strong> : null}
            {c.anchor_text ? `“${c.anchor_text}”` : null}
          </div>
        ) : null}

        <div style={{ marginTop: 6, fontSize: 13.5, whiteSpace: "pre-wrap" }}>{c.body}</div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <Card
        title={
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <MessageSquare size={15} style={{ color: "var(--cl-primary)" }} />
            <span>Discussion & Collaboration</span>
          </span>
        }
        extra={
          <Input
            allowClear
            size="small"
            style={{ width: 210 }}
            prefix={<Search size={13} style={{ color: "var(--cl-text-muted)" }} />}
            placeholder="Search messages..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        }
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            marginBottom: 12,
          }}
        >
          <Segmented
            value={visibility}
            onChange={(v) => {
              setVisibility(v);
              setReplyTo(null);
            }}
            options={[
              {
                value: "internal",
                label: (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Lock size={13} /> Internal Only
                  </span>
                ),
              },
              {
                value: "external",
                label: (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Users size={13} /> External (Shared)
                  </span>
                ),
              },
              {
                value: "document_comment",
                label: "Document Comments",
              },
            ]}
          />
          {visibility === "document_comment" ? (
            <Select
              size="small"
              style={{ minWidth: 210 }}
              value={versionFilter}
              onChange={setVersionFilter}
              options={versionOptions}
            />
          ) : null}
        </div>

        <Alert
          style={{ marginBottom: 12 }}
          type={visibility === "internal" ? "info" : visibility === "external" ? "warning" : "info"}
          showIcon
          title={
            visibility === "internal"
              ? "Internal discussion — strictly hidden from external parties."
              : visibility === "external"
                ? "Shared with authorized external party review links."
                : "Comments anchored to specific document versions, pages, or clauses."
          }
        />

        <div
          style={{
            minHeight: 200,
            maxHeight: 420,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 10,
            marginBottom: 14,
          }}
        >
          {commentsQuery.isLoading ? (
            <div style={{ textAlign: "center", padding: 32 }}>
              <Spin />
            </div>
          ) : topLevel.length === 0 ? (
            <Empty
              description="No messages in this channel yet."
              image={Empty.PRESENTED_IMAGE_SIMPLE}
            />
          ) : (
            topLevel.map((c) => (
              <div key={c.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {renderComment(c, false)}
                {(repliesByParent[c.id] || []).map((rep) => renderComment(rep, true))}
              </div>
            ))
          )}
        </div>

        <form onSubmit={handlePost} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {replyTo ? (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontSize: 12,
                padding: "4px 10px",
                borderRadius: 6,
                background: "var(--cl-surface-subtle)",
              }}
            >
              <span>
                Replying to <strong>{replyTo.author_name}</strong>
              </span>
              <Button size="small" type="link" onClick={() => setReplyTo(null)}>
                Cancel
              </Button>
            </div>
          ) : null}

          {visibility === "document_comment" ? (
            <Space wrap size={8}>
              <Input
                size="small"
                style={{ width: 90 }}
                type="number"
                min={1}
                placeholder="Page #"
                value={pageNumber}
                onChange={(e) => setPageNumber(e.target.value)}
              />
              <Input
                size="small"
                style={{ width: 320 }}
                placeholder="Quoted clause or text selection (optional)"
                value={anchorText}
                onChange={(e) => setAnchorText(e.target.value)}
              />
            </Space>
          ) : null}

          <Input.TextArea
            rows={2}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={
              visibility === "internal"
                ? "Write an internal note for your team..."
                : visibility === "external"
                  ? "Write a message visible to authorized external reviewers..."
                  : "Add a version-anchored document comment..."
            }
          />
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
            }}
          >
            <Select
              mode="multiple"
              size="small"
              style={{ minWidth: 220 }}
              placeholder="@Mention team members..."
              value={mentionIds}
              onChange={setMentionIds}
              options={(membersQuery.data || []).map((m) => ({
                value: m.user_id,
                label: `@${m.full_name}`,
              }))}
            />
            <Button
              type="primary"
              htmlType="submit"
              icon={<Send size={14} />}
              loading={sending}
              disabled={!body.trim()}
            >
              Post
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
