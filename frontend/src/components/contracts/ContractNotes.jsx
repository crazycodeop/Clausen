"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Empty,
  Input,
  Popconfirm,
  Space,
  Spin,
} from "antd";
import { Lock, Pencil, Plus, StickyNote, Trash2 } from "lucide-react";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export function ContractNotes({ contractId }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { activeOrganizationId, isAuthenticated } = useAuth();

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const notesQuery = useQuery({
    queryKey: ["contract-notes", activeOrganizationId, contractId],
    queryFn: () => apiRequest(`/contracts/${contractId}/notes`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(contractId),
  });

  const notes = notesQuery.data || [];

  function invalidateNotes() {
    queryClient.invalidateQueries({
      queryKey: ["contract-notes", activeOrganizationId, contractId],
    });
  }

  async function handleCreate(e) {
    e?.preventDefault?.();
    if (!body.trim() || saving) return;
    setSaving(true);
    try {
      await apiRequest(`/contracts/${contractId}/notes`, {
        method: "POST",
        body: JSON.stringify({
          title: title.trim() || null,
          body: body.trim(),
        }),
      });
      setTitle("");
      setBody("");
      invalidateNotes();
      notify({ title: "Note saved", tone: "success" });
    } catch (err) {
      notify({
        title: "Could not save note",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(noteId) {
    if (!editBody.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      await apiRequest(`/contracts/${contractId}/notes/${noteId}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: editTitle.trim(),
          body: editBody.trim(),
        }),
      });
      setEditingId(null);
      setEditTitle("");
      setEditBody("");
      invalidateNotes();
      notify({ title: "Note updated", tone: "success" });
    } catch (err) {
      notify({
        title: "Could not update note",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete(noteId) {
    try {
      await apiRequest(`/contracts/${contractId}/notes/${noteId}`, {
        method: "DELETE",
      });
      invalidateNotes();
      notify({ title: "Note deleted", tone: "success" });
    } catch (err) {
      notify({
        title: "Could not delete note",
        description: err.message,
        tone: "danger",
      });
    }
  }

  return (
    <div className="cl-panel">
      <div className="cl-panel-header" style={{ flexWrap: "wrap", gap: 8 }}>
        <h2
          className="cl-panel-title"
          style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
        >
          <StickyNote size={15} style={{ color: "var(--cl-primary)" }} />
          <span>My Notes ({notes.length})</span>
        </h2>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            fontSize: 12,
            color: "var(--cl-text-muted)",
          }}
        >
          <Lock size={12} />
          Private to you
        </span>
      </div>

      {/* Add note form */}
      <form
        onSubmit={handleCreate}
        className="cl-panel-body"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          borderBottom: "1px solid var(--cl-border-subtle)",
        }}
      >
        <Input
          placeholder="Note title (optional)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
        />
        <Input.TextArea
          autoSize={{ minRows: 3, maxRows: 8 }}
          placeholder="Write your personal notes for this contract..."
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={10000}
        />
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button
            type="primary"
            htmlType="submit"
            icon={<Plus size={14} />}
            loading={saving}
            disabled={!body.trim()}
          >
            Save Note
          </Button>
        </div>
      </form>

      {/* Saved notes list */}
      {notesQuery.isLoading ? (
        <div style={{ textAlign: "center", padding: 32 }}>
          <Spin />
        </div>
      ) : notes.length === 0 ? (
        <div style={{ padding: "28px 16px" }}>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="No personal notes saved for this contract yet."
          />
        </div>
      ) : (
        notes.map((n) => {
          const isEditing = editingId === n.id;
          const wasEdited = n.updated_at && n.created_at && n.updated_at !== n.created_at;
          return (
            <div key={n.id} className="cl-list-row" style={{ padding: "14px 18px" }}>
              {isEditing ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <Input
                    placeholder="Note title (optional)"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    maxLength={200}
                  />
                  <Input.TextArea
                    autoSize={{ minRows: 3, maxRows: 10 }}
                    value={editBody}
                    onChange={(e) => setEditBody(e.target.value)}
                    maxLength={10000}
                  />
                  <Space size={6}>
                    <Button
                      type="primary"
                      size="small"
                      loading={savingEdit}
                      disabled={!editBody.trim()}
                      onClick={() => handleSaveEdit(n.id)}
                    >
                      Save
                    </Button>
                    <Button
                      size="small"
                      onClick={() => {
                        setEditingId(null);
                        setEditTitle("");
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
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ minWidth: 0, flex: "1 1 240px" }}>
                    {n.title ? (
                      <div
                        style={{
                          fontWeight: 600,
                          fontSize: 13.5,
                          color: "var(--cl-text)",
                          marginBottom: 4,
                          overflowWrap: "anywhere",
                        }}
                      >
                        {n.title}
                      </div>
                    ) : null}
                    <div
                      style={{
                        fontSize: 13.5,
                        lineHeight: 1.55,
                        color: "var(--cl-text-secondary)",
                        whiteSpace: "pre-wrap",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {n.body}
                    </div>
                    <div
                      className="font-mono-meta"
                      style={{
                        fontSize: 11.5,
                        color: "var(--cl-text-muted)",
                        marginTop: 6,
                      }}
                    >
                      {new Date(n.updated_at || n.created_at).toLocaleString()}
                      {wasEdited ? " · edited" : ""}
                    </div>
                  </div>
                  <Space size={4} style={{ flexShrink: 0 }}>
                    <Button
                      type="text"
                      size="small"
                      icon={<Pencil size={13} />}
                      onClick={() => {
                        setEditingId(n.id);
                        setEditTitle(n.title || "");
                        setEditBody(n.body || "");
                      }}
                    >
                      Edit
                    </Button>
                    <Popconfirm
                      title="Delete this note?"
                      okText="Delete"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => handleDelete(n.id)}
                    >
                      <Button
                        type="text"
                        size="small"
                        danger
                        icon={<Trash2 size={13} />}
                      />
                    </Popconfirm>
                  </Space>
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
