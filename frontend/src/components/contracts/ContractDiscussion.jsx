"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Avatar,
  Button,
  Dropdown,
  Empty,
  Input,
  Popconfirm,
  Popover,
  Segmented,
  Select,
  Space,
  Spin,
  Tooltip,
} from "antd";
import {
  Check,
  CheckCheck,
  CheckCircle2,
  Copy,
  CornerUpLeft,
  Eye,
  Lock,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  Send,
  SmilePlus,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

const QUICK_EMOJIS = ["👍", "❤️", "😂", "🎉", "👀", "✅"];

function initials(name) {
  const parts = String(name || "?")
    .trim()
    .split(/\s+/);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");
}

function formatDateDivider(iso) {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(d, now)) return "Today";
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return "Yesterday";
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function renderBodyWithMentions(text, members) {
  if (!text) return null;
  const knownNames = (members || [])
    .map((m) => m.full_name)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (knownNames.length === 0) return text;

  const escaped = knownNames.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(@(?:${escaped.join("|")}))`, "g");
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    part.startsWith("@") && knownNames.some((n) => part === `@${n}`) ? (
      <span
        key={idx}
        style={{
          color: "var(--cl-primary)",
          fontWeight: 500,
          background: "var(--cl-primary-subtle, rgba(59, 130, 246, 0.14))",
          borderRadius: 4,
          padding: "0 4px",
        }}
      >
        {part}
      </span>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

export function ContractDiscussion({ contractId, documents = [] }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { user, isOwner, activeOrganizationId, isAuthenticated } = useAuth();

  const [visibility, setVisibility] = useState("internal");
  const [search, setSearch] = useState("");
  const [versionFilter, setVersionFilter] = useState("");
  const [body, setBody] = useState("");
  const [anchorText, setAnchorText] = useState("");
  const [pageNumber, setPageNumber] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [mentionIds, setMentionIds] = useState([]);
  const [mentionQuery, setMentionQuery] = useState(null);
  const [mentionStart, setMentionStart] = useState(null);
  const [sending, setSending] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editBody, setEditBody] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [highlightedId, setHighlightedId] = useState(null);
  const [pinIndex, setPinIndex] = useState(0);

  const textareaRef = useRef(null);
  const bottomRef = useRef(null);
  const msgRefs = useRef({});
  const lastMarkedRef = useRef("");
  const prevCountRef = useRef(0);

  const membersQuery = useQuery({
    queryKey: ["org-members-mentions", activeOrganizationId],
    queryFn: () => apiRequest("/organizations/current/members"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });
  const members = useMemo(() => membersQuery.data || [], [membersQuery.data]);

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
  const pinnedComments = useMemo(
    () =>
      comments
        .filter((c) => Boolean(c.pinned_at))
        .sort((a, b) => new Date(b.pinned_at) - new Date(a.pinned_at)),
    [comments]
  );

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return members.filter(
      (m) =>
        (m.full_name || "").toLowerCase().includes(q) ||
        (m.email || "").toLowerCase().includes(q)
    );
  }, [members, mentionQuery]);

  // Auto-mark visible unread messages as read
  useEffect(() => {
    if (!user?.id || !contractId || comments.length === 0 || search.trim()) return;
    const unreadIds = comments
      .filter((c) => !(c.read_by || []).some((r) => r.user_id === user.id))
      .map((c) => c.id);
    if (unreadIds.length === 0) return;
    const key = `${visibility}:${unreadIds.join(",")}`;
    if (lastMarkedRef.current === key) return;
    lastMarkedRef.current = key;
    apiRequest(`/contracts/${contractId}/comments/mark-read`, {
      method: "POST",
      body: JSON.stringify({ visibility, comment_ids: unreadIds }),
    })
      .then(() => {
        queryClient.invalidateQueries({
          queryKey: ["contract-comments", activeOrganizationId, contractId],
        });
      })
      .catch(() => {
        lastMarkedRef.current = "";
      });
  }, [comments, user?.id, contractId, visibility, search, queryClient, activeOrganizationId]);

  // Auto-scroll to bottom on new message or channel switch
  useEffect(() => {
    if (comments.length > prevCountRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
    prevCountRef.current = comments.length;
  }, [comments.length, visibility]);

  function invalidateComments() {
    queryClient.invalidateQueries({
      queryKey: ["contract-comments", activeOrganizationId, contractId],
    });
  }

  function jumpToMessage(targetId) {
    const el = msgRefs.current[targetId];
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedId(targetId);
    setTimeout(() => {
      setHighlightedId((prev) => (prev === targetId ? null : prev));
    }, 1800);
  }

  function handleBodyChange(e) {
    const val = e.target.value;
    setBody(val);
    const cursor = e.target.selectionStart ?? val.length;
    const before = val.slice(0, cursor);
    const atIdx = before.lastIndexOf("@");
    if (atIdx !== -1 && (atIdx === 0 || /\s/.test(before[atIdx - 1]))) {
      const q = before.slice(atIdx + 1);
      if (!q.includes("\n") && q.length <= 40) {
        setMentionStart(atIdx);
        setMentionQuery(q);
        return;
      }
    }
    setMentionStart(null);
    setMentionQuery(null);
  }

  function insertMention(member) {
    const cursor = textareaRef.current?.selectionStart ?? body.length;
    const start = mentionStart ?? body.length;
    const prefix = body.slice(0, start);
    const suffix = body.slice(cursor);
    const inserted = `@${member.full_name} `;
    const next = `${prefix}${inserted}${suffix}`;
    setBody(next);
    setMentionIds((prev) =>
      prev.includes(member.user_id) ? prev : [...prev, member.user_id]
    );
    setMentionStart(null);
    setMentionQuery(null);
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        const pos = prefix.length + inserted.length;
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange?.(pos, pos);
      }
    });
  }

  async function handlePost(e) {
    e?.preventDefault?.();
    if (!body.trim() || sending) return;
    setSending(true);
    try {
      // Collect any mentioned user IDs whose @Full Name appears in body
      const autoIds = members
        .filter((m) => m.full_name && body.includes(`@${m.full_name}`))
        .map((m) => m.user_id);
      const finalMentions = Array.from(new Set([...mentionIds, ...autoIds]));

      await apiRequest(`/contracts/${contractId}/comments`, {
        method: "POST",
        body: JSON.stringify({
          body: body.trim(),
          visibility,
          is_internal: visibility !== "external",
          parent_comment_id: replyTo?.id || null,
          mentions: finalMentions,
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
      setMentionQuery(null);
      setMentionStart(null);
      invalidateComments();
    } catch (err) {
      notify({
        title: "Could not send message",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setSending(false);
    }
  }

  async function handleReact(commentId, emoji) {
    try {
      await apiRequest(`/contracts/${contractId}/comments/${commentId}/react`, {
        method: "POST",
        body: JSON.stringify({ emoji }),
      });
      invalidateComments();
    } catch (err) {
      notify({ title: "Reaction failed", description: err.message, tone: "danger" });
    }
  }

  async function handlePin(commentId) {
    try {
      const res = await apiRequest(`/contracts/${contractId}/comments/${commentId}/pin`, {
        method: "POST",
      });
      invalidateComments();
      notify({
        title: res.pinned_at ? "Message pinned" : "Message unpinned",
        tone: "success",
      });
    } catch (err) {
      notify({ title: "Could not update pin", description: err.message, tone: "danger" });
    }
  }

  async function handleSaveEdit(commentId) {
    if (!editBody.trim()) return;
    setSavingEdit(true);
    try {
      await apiRequest(`/contracts/${contractId}/comments/${commentId}`, {
        method: "PATCH",
        body: JSON.stringify({ body: editBody.trim() }),
      });
      setEditingId(null);
      setEditBody("");
      invalidateComments();
      notify({ title: "Message updated", tone: "success" });
    } catch (err) {
      notify({ title: "Edit failed", description: err.message, tone: "danger" });
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleToggleResolve(comment) {
    const endpoint = comment.status === "resolved" ? "reopen" : "resolve";
    try {
      await apiRequest(`/contracts/${contractId}/comments/${comment.id}/${endpoint}`, {
        method: "POST",
      });
      invalidateComments();
    } catch (err) {
      notify({ title: "Action failed", description: err.message, tone: "danger" });
    }
  }

  async function handleDelete(commentId) {
    try {
      await apiRequest(`/contracts/${contractId}/comments/${commentId}`, {
        method: "DELETE",
      });
      if (replyTo?.id === commentId) setReplyTo(null);
      invalidateComments();
      notify({ title: "Message deleted", tone: "success" });
    } catch (err) {
      notify({ title: "Delete failed", description: err.message, tone: "danger" });
    }
  }

  async function handleCopy(text) {
    try {
      await navigator.clipboard.writeText(text);
      notify({ title: "Copied to clipboard", tone: "success" });
    } catch {
      notify({ title: "Could not copy", tone: "danger" });
    }
  }

  const activePinned = pinnedComments[pinIndex % Math.max(1, pinnedComments.length)] || null;

  function renderSeenIndicator(c) {
    const readers = c.read_by || [];
    const others = readers.filter((r) => r.user_id !== c.author_user_id);
    const hasOthers = others.length > 0;
    const isMine = c.author_user_id && c.author_user_id === user?.id;

    const popoverContent = (
      <div style={{ maxWidth: 260 }}>
        <div
          style={{
            fontSize: 12,
            fontWeight: 600,
            marginBottom: 6,
            color: "var(--cl-text)",
          }}
        >
          Seen by {readers.length}
        </div>
        {readers.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
            No read receipts yet.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {readers.map((r) => (
              <div
                key={r.user_id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  fontSize: 12,
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <Avatar size={20} style={{ fontSize: 10 }}>
                    {initials(r.name)}
                  </Avatar>
                  <span style={{ color: "var(--cl-text)" }}>
                    {r.user_id === user?.id ? `${r.name} (You)` : r.name}
                  </span>
                </span>
                <span
                  className="font-mono-meta"
                  style={{ fontSize: 11, color: "var(--cl-text-muted)", whiteSpace: "nowrap" }}
                >
                  {r.read_at ? new Date(r.read_at).toLocaleTimeString() : ""}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );

    return (
      <Popover content={popoverContent} trigger="click" placement="topRight">
        <button
          type="button"
          title="View read receipts"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 3,
            background: "transparent",
            border: "none",
            padding: "0 2px",
            cursor: "pointer",
            fontSize: 11,
            color: hasOthers ? "var(--cl-primary)" : "var(--cl-text-muted)",
          }}
        >
          {isMine ? (
            hasOthers ? (
              <CheckCheck size={13} />
            ) : (
              <Check size={13} />
            )
          ) : (
            <Eye size={12} />
          )}
          {readers.length > 0 ? <span>{readers.length}</span> : null}
        </button>
      </Popover>
    );
  }

  function renderMessage(c) {
    const isMine = Boolean(c.author_user_id && c.author_user_id === user?.id);
    const canModify = isMine || isOwner;
    const isHighlighted = highlightedId === c.id;
    const reactionEntries = Object.entries(c.reaction_details || {});
    const isEditing = editingId === c.id;

    const menuItems = [
      {
        key: "reply",
        label: "Reply (Quote)",
        icon: <CornerUpLeft size={13} />,
        onClick: () => {
          setReplyTo(c);
          textareaRef.current?.focus();
        },
      },
      {
        key: "pin",
        label: c.pinned_at ? "Unpin message" : "Pin message",
        icon: c.pinned_at ? <PinOff size={13} /> : <Pin size={13} />,
        onClick: () => handlePin(c.id),
      },
      {
        key: "resolve",
        label: c.status === "resolved" ? "Reopen" : "Mark resolved",
        icon:
          c.status === "resolved" ? <RotateCcw size={13} /> : <CheckCircle2 size={13} />,
        onClick: () => handleToggleResolve(c),
      },
      {
        key: "copy",
        label: "Copy text",
        icon: <Copy size={13} />,
        onClick: () => handleCopy(c.body),
      },
      ...(canModify
        ? [
            { type: "divider" },
            {
              key: "edit",
              label: "Edit",
              icon: <Pencil size={13} />,
              onClick: () => {
                setEditingId(c.id);
                setEditBody(c.body);
              },
            },
          ]
        : []),
    ];

    return (
      <div
        key={c.id}
        ref={(el) => {
          if (el) msgRefs.current[c.id] = el;
        }}
        style={{
          display: "flex",
          justifyContent: isMine ? "flex-end" : "flex-start",
          padding: "2px 0",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: isMine ? "row-reverse" : "row",
            alignItems: "flex-start",
            gap: 8,
            maxWidth: "min(86%, 680px)",
          }}
        >
          <Avatar
            size={28}
            style={{
              flexShrink: 0,
              marginTop: 2,
              fontSize: 11,
              fontWeight: 600,
              background: isMine ? "var(--cl-primary)" : "var(--cl-surface-subtle)",
              color: isMine ? "#fff" : "var(--cl-text-secondary)",
              border: "1px solid var(--cl-border-subtle)",
            }}
          >
            {initials(c.author_name)}
          </Avatar>

          <div
            style={{
              minWidth: 0,
              flex: 1,
              borderRadius: 10,
              padding: "9px 12px",
              border: isHighlighted
                ? "1px solid var(--cl-primary)"
                : c.pinned_at
                  ? "1px solid var(--cl-border)"
                  : "1px solid var(--cl-border-subtle)",
              background: isHighlighted
                ? "var(--cl-primary-subtle, rgba(59, 130, 246, 0.14))"
                : isMine
                  ? "var(--cl-surface-elevated, var(--cl-surface-subtle))"
                  : "var(--cl-surface)",
              boxShadow: isHighlighted
                ? "0 0 0 2px rgba(59, 130, 246, 0.2)"
                : "none",
              transition: "background 0.25s ease, border-color 0.25s ease, box-shadow 0.25s ease",
            }}
          >
            {/* Author + Timestamp + Quick Actions */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "2px 6px",
                  minWidth: 0,
                }}
              >
                <span style={{ fontWeight: 600, fontSize: 12.5, color: "var(--cl-text)" }}>
                  {isMine ? `${c.author_name} (You)` : c.author_name}
                </span>
                <span
                  className="font-mono-meta"
                  style={{ fontSize: 11, color: "var(--cl-text-muted)" }}
                >
                  {new Date(c.created_at).toLocaleString()}
                </span>
                {c.edited_at ? (
                  <span style={{ fontSize: 11, color: "var(--cl-text-muted)" }}>
                    (edited)
                  </span>
                ) : null}
                {c.pinned_at ? (
                  <Tooltip
                    title={`Pinned${c.pinned_by_name ? ` by ${c.pinned_by_name}` : ""}`}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 2,
                        fontSize: 11,
                        color: "var(--cl-primary)",
                      }}
                    >
                      <Pin size={11} />
                    </span>
                  </Tooltip>
                ) : null}
                {c.status === "resolved" ? (
                  <StatusBadge tone="success">Resolved</StatusBadge>
                ) : null}
              </div>

              <div style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
                <Tooltip title="Reply">
                  <Button
                    type="text"
                    size="small"
                    icon={<CornerUpLeft size={13} />}
                    onClick={() => {
                      setReplyTo(c);
                      textareaRef.current?.focus();
                    }}
                  />
                </Tooltip>
                <Popover
                  trigger="click"
                  placement="top"
                  content={
                    <div style={{ display: "flex", gap: 4 }}>
                      {QUICK_EMOJIS.map((em) => (
                        <Button
                          key={em}
                          type="text"
                          size="small"
                          style={{ fontSize: 16, padding: "2px 6px" }}
                          onClick={() => handleReact(c.id, em)}
                        >
                          {em}
                        </Button>
                      ))}
                    </div>
                  }
                >
                  <Button type="text" size="small" icon={<SmilePlus size={13} />} />
                </Popover>
                <Dropdown menu={{ items: menuItems }} trigger={["click"]} placement="bottomRight">
                  <Button type="text" size="small" icon={<MoreHorizontal size={14} />} />
                </Dropdown>
                {canModify ? (
                  <Popconfirm
                    title="Delete this message?"
                    okText="Delete"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => handleDelete(c.id)}
                  >
                    <Button
                      type="text"
                      size="small"
                      danger
                      icon={<Trash2 size={13} />}
                    />
                  </Popconfirm>
                ) : null}
              </div>
            </div>

            {/* Quoted reply preview (clickable jump to original) */}
            {c.parent_preview ? (
              <button
                type="button"
                onClick={() =>
                  !c.parent_preview.deleted && jumpToMessage(c.parent_preview.id)
                }
                style={{
                  display: "block",
                  width: "100%",
                  textAlign: "left",
                  marginTop: 6,
                  padding: "5px 9px",
                  borderRadius: 6,
                  border: "none",
                  borderLeft: "2px solid var(--cl-primary)",
                  background: "var(--cl-surface-subtle)",
                  cursor: c.parent_preview.deleted ? "default" : "pointer",
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: "var(--cl-primary)",
                  }}
                >
                  {c.parent_preview.author_name}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--cl-text-muted)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {c.parent_preview.body_snippet}
                </div>
              </button>
            ) : null}

            {/* Document anchor preview */}
            {c.anchor_text || c.page_number ? (
              <div
                style={{
                  marginTop: 6,
                  padding: "4px 8px",
                  borderLeft: "2px solid var(--cl-border)",
                  background: "var(--cl-surface-subtle)",
                  fontSize: 12,
                  color: "var(--cl-text-muted)",
                  borderRadius: 4,
                }}
              >
                {c.page_number ? <strong>Page {c.page_number}: </strong> : null}
                {c.anchor_text ? `“${c.anchor_text}”` : null}
              </div>
            ) : null}

            {/* Message body or inline editor */}
            {isEditing ? (
              <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 6 }}>
                <Input.TextArea
                  autoSize={{ minRows: 2, maxRows: 6 }}
                  value={editBody}
                  onChange={(e) => setEditBody(e.target.value)}
                />
                <Space size={6}>
                  <Button
                    type="primary"
                    size="small"
                    loading={savingEdit}
                    onClick={() => handleSaveEdit(c.id)}
                  >
                    Save
                  </Button>
                  <Button
                    size="small"
                    onClick={() => {
                      setEditingId(null);
                      setEditBody("");
                    }}
                  >
                    Cancel
                  </Button>
                </Space>
              </div>
            ) : (
              <div
                style={{
                  marginTop: 6,
                  fontSize: 13.5,
                  lineHeight: 1.5,
                  color: "var(--cl-text)",
                  whiteSpace: "pre-wrap",
                  overflowWrap: "anywhere",
                }}
              >
                {renderBodyWithMentions(c.body, members)}
              </div>
            )}

            {/* Footer row: Reactions + Read receipt */}
            <div
              style={{
                marginTop: 6,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "inline-flex", flexWrap: "wrap", gap: 4 }}>
                {reactionEntries.map(([emoji, users]) => {
                  const reacted = users.some((u) => u.user_id === user?.id);
                  return (
                    <Tooltip
                      key={emoji}
                      title={users.map((u) => u.name).join(", ")}
                    >
                      <button
                        type="button"
                        onClick={() => handleReact(c.id, emoji)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "1px 7px",
                          borderRadius: 999,
                          fontSize: 12,
                          cursor: "pointer",
                          border: reacted
                            ? "1px solid var(--cl-primary)"
                            : "1px solid var(--cl-border-subtle)",
                          background: reacted
                            ? "var(--cl-primary-subtle, rgba(59, 130, 246, 0.14))"
                            : "var(--cl-surface-subtle)",
                          color: "var(--cl-text)",
                        }}
                      >
                        <span>{emoji}</span>
                        <span style={{ fontSize: 11 }}>{users.length}</span>
                      </button>
                    </Tooltip>
                  );
                })}
              </div>
              {renderSeenIndicator(c)}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="cl-panel">
      {/* Header */}
      <div
        className="cl-panel-header"
        style={{ flexWrap: "wrap", gap: 10 }}
      >
        <h2
          className="cl-panel-title"
          style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
        >
          <MessageSquare size={15} style={{ color: "var(--cl-primary)" }} />
          <span>Discussion & Collaboration</span>
        </h2>
        <Input
          allowClear
          size="small"
          style={{ width: 210, maxWidth: "100%" }}
          prefix={<Search size={13} style={{ color: "var(--cl-text-muted)" }} />}
          placeholder="Search messages..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="cl-panel-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {/* Channel Switcher */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
          }}
        >
          <div className="cl-segmented-scroll">
            <Segmented
              value={visibility}
              onChange={(v) => {
                setVisibility(v);
                setReplyTo(null);
                setPinIndex(0);
                prevCountRef.current = 0;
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
                      <Users size={13} /> External
                    </span>
                  ),
                },
                {
                  value: "document_comment",
                  label: "Doc Comments",
                },
              ]}
            />
          </div>
          {visibility === "document_comment" ? (
            <Select
              size="small"
              style={{ minWidth: 200 }}
              value={versionFilter}
              onChange={setVersionFilter}
              options={versionOptions}
            />
          ) : null}
        </div>

        <Alert
          type={visibility === "external" ? "warning" : "info"}
          showIcon
          title={
            visibility === "internal"
              ? "Internal discussion — strictly hidden from external parties."
              : visibility === "external"
                ? "Shared with authorized external party review links."
                : "Comments anchored to specific document versions, pages, or clauses."
          }
        />

        {/* Pinned message banner */}
        {activePinned ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              padding: "7px 12px",
              borderRadius: 8,
              border: "1px solid var(--cl-border)",
              background: "var(--cl-surface-subtle)",
            }}
          >
            <button
              type="button"
              onClick={() => {
                jumpToMessage(activePinned.id);
                if (pinnedComments.length > 1) {
                  setPinIndex((i) => (i + 1) % pinnedComments.length);
                }
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                minWidth: 0,
                flex: 1,
                textAlign: "left",
                background: "transparent",
                border: "none",
                padding: 0,
                cursor: "pointer",
              }}
            >
              <Pin size={13} style={{ color: "var(--cl-primary)", flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: "var(--cl-primary)" }}>
                  Pinned{pinnedComments.length > 1 ? ` (${(pinIndex % pinnedComments.length) + 1}/${pinnedComments.length})` : ""} · {activePinned.author_name}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--cl-text-secondary)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {activePinned.body}
                </div>
              </div>
            </button>
            <Tooltip title="Unpin">
              <Button
                type="text"
                size="small"
                icon={<PinOff size={13} />}
                onClick={() => handlePin(activePinned.id)}
              />
            </Tooltip>
          </div>
        ) : null}

        {/* Message Stream */}
        <div
          style={{
            minHeight: 220,
            maxHeight: 480,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 8,
            padding: "4px 2px",
          }}
        >
          {commentsQuery.isLoading ? (
            <div style={{ textAlign: "center", padding: 36 }}>
              <Spin />
            </div>
          ) : comments.length === 0 ? (
            <Empty
              description="No messages in this channel yet."
              image={Empty.PRESENTED_IMAGE_SIMPLE}
            />
          ) : (
            comments.map((c, idx) => {
              const label = formatDateDivider(c.created_at);
              const prevLabel =
                idx > 0 ? formatDateDivider(comments[idx - 1].created_at) : null;
              return (
                <div key={c.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {label !== prevLabel ? (
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "center",
                        margin: "8px 0 4px",
                      }}
                    >
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 500,
                          color: "var(--cl-text-muted)",
                          background: "var(--cl-surface-subtle)",
                          border: "1px solid var(--cl-border-subtle)",
                          borderRadius: 999,
                          padding: "2px 10px",
                        }}
                      >
                        {label}
                      </span>
                    </div>
                  ) : null}
                  {renderMessage(c)}
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={handlePost}
          style={{
            position: "relative",
            display: "flex",
            flexDirection: "column",
            gap: 8,
            borderTop: "1px solid var(--cl-border-subtle)",
            paddingTop: 12,
          }}
        >
          {/* Reply quote bar */}
          {replyTo ? (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
                padding: "6px 10px",
                borderRadius: 6,
                borderLeft: "3px solid var(--cl-primary)",
                background: "var(--cl-surface-subtle)",
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--cl-primary)" }}>
                  Replying to {replyTo.author_user_id === user?.id ? "yourself" : replyTo.author_name}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--cl-text-muted)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {replyTo.body}
                </div>
              </div>
              <Button
                type="text"
                size="small"
                icon={<X size={14} />}
                onClick={() => setReplyTo(null)}
              />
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
                style={{ width: 300, maxWidth: "100%" }}
                placeholder="Quoted clause or text selection (optional)"
                value={anchorText}
                onChange={(e) => setAnchorText(e.target.value)}
              />
            </Space>
          ) : null}

          {/* Floating @mention autocomplete */}
          {mentionQuery !== null && mentionCandidates.length > 0 ? (
            <div
              style={{
                maxHeight: 190,
                overflowY: "auto",
                borderRadius: 8,
                border: "1px solid var(--cl-border)",
                background: "var(--cl-surface)",
                padding: 4,
              }}
            >
              {mentionCandidates.map((m) => (
                <button
                  key={m.user_id}
                  type="button"
                  onClick={() => insertMention(m)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    width: "100%",
                    padding: "6px 8px",
                    border: "none",
                    borderRadius: 6,
                    background: "transparent",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <Avatar size={22} style={{ fontSize: 10 }}>
                      {initials(m.full_name)}
                    </Avatar>
                    <span style={{ fontSize: 13, fontWeight: 500, color: "var(--cl-text)" }}>
                      {m.full_name}
                      {m.user_id === user?.id ? " (You)" : ""}
                    </span>
                  </span>
                  <span style={{ fontSize: 11.5, color: "var(--cl-text-muted)" }}>
                    {m.email}
                  </span>
                </button>
              ))}
            </div>
          ) : null}

          <Input.TextArea
            ref={textareaRef}
            autoSize={{ minRows: 2, maxRows: 5 }}
            value={body}
            onChange={handleBodyChange}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handlePost();
              } else if (e.key === "Escape" && mentionQuery !== null) {
                setMentionQuery(null);
                setMentionStart(null);
              }
            }}
            placeholder={
              visibility === "internal"
                ? "Write a message... type @ to mention anyone"
                : visibility === "external"
                  ? "Message authorized external reviewers... type @ to mention"
                  : "Add a version-anchored document comment... type @ to mention"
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
            <div style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <Select
                mode="multiple"
                size="small"
                style={{ minWidth: 200 }}
                placeholder="@Mention members..."
                value={mentionIds}
                onChange={setMentionIds}
                options={members.map((m) => ({
                  value: m.user_id,
                  label: `@${m.full_name}${m.user_id === user?.id ? " (You)" : ""}`,
                }))}
              />
              <span style={{ fontSize: 11.5, color: "var(--cl-text-muted)" }}>
                Enter to send · Shift+Enter for new line
              </span>
            </div>
            <Button
              type="primary"
              htmlType="submit"
              icon={<Send size={14} />}
              loading={sending}
              disabled={!body.trim()}
            >
              Send
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
