"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Eye, FileOutput, Plus } from "lucide-react";
import { RichTextEditor } from "@/components/templates/RichTextEditor";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

const PLACEHOLDERS = [
  "contract_number",
  "contract_title",
  "counterparty_name",
  "organization_name",
  "effective_date",
  "expiry_date",
  "contract_value",
  "currency",
  "governing_law",
];

export default function TemplatesPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [clauseTitle, setClauseTitle] = useState("");
  const [clauseCategory, setClauseCategory] = useState("confidentiality");
  const [clauseText, setClauseText] = useState("");

  const [templateName, setTemplateName] = useState("");
  const [editorState, setEditorState] = useState({
    html: "<p>This Agreement is entered into between {{organization_name}} and {{counterparty_name}} effective {{effective_date}}.</p>",
    json: {},
    text: "",
  });
  const [insertReq, setInsertReq] = useState(null);

  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [targetContractId, setTargetContractId] = useState("");
  const [previewVars, setPreviewVars] = useState("{}");
  const [previewHtml, setPreviewHtml] = useState("");

  const clausesQuery = useQuery({
    queryKey: ["clauses", activeOrganizationId],
    queryFn: () => apiRequest("/clauses"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const templatesQuery = useQuery({
    queryKey: ["templates", activeOrganizationId],
    queryFn: () => apiRequest("/templates"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const contractsQuery = useQuery({
    queryKey: ["contracts-mini", activeOrganizationId],
    queryFn: () => apiRequest("/contracts?page_size=50"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  async function handleCreateClause(e) {
    e.preventDefault();
    try {
      await apiRequest("/clauses", {
        method: "POST",
        body: JSON.stringify({
          title: clauseTitle,
          category: clauseCategory,
          content_text: clauseText,
        }),
      });
      setClauseTitle("");
      setClauseText("");
      queryClient.invalidateQueries({ queryKey: ["clauses"] });
      notify({ title: "Clause added to library", tone: "success" });
    } catch (err) {
      notify({ title: "Clause creation failed", description: err.message, tone: "danger" });
    }
  }

  async function handleCreateTemplate(e) {
    e.preventDefault();
    try {
      const created = await apiRequest("/templates", {
        method: "POST",
        body: JSON.stringify({
          name: templateName,
          template_format: "tiptap",
          content_html: editorState.html,
          content_json: editorState.json,
        }),
      });
      setTemplateName("");
      setSelectedTemplateId(created.id);
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      notify({ title: `Template "${created.name}" saved`, tone: "success" });
    } catch (err) {
      notify({ title: "Save template failed", description: err.message, tone: "danger" });
    }
  }

  async function handlePreview() {
    if (!selectedTemplateId) return;
    try {
      const parsedVars = JSON.parse(previewVars || "{}");
      const res = await apiRequest(`/templates/${selectedTemplateId}/preview`, {
        method: "POST",
        body: JSON.stringify({
          contract_id: targetContractId || null,
          variables: parsedVars,
        }),
      });
      setPreviewHtml(res.rendered_html);
    } catch (err) {
      notify({ title: "Preview failed", description: err.message, tone: "danger" });
    }
  }

  async function handleGenerate(format) {
    if (!selectedTemplateId) return;
    try {
      const parsedVars = JSON.parse(previewVars || "{}");
      const doc = await apiRequest(`/templates/${selectedTemplateId}/generate`, {
        method: "POST",
        body: JSON.stringify({
          contract_id: targetContractId || null,
          output_format: format,
          variables: parsedVars,
        }),
      });
      notify({
        title: `Generated ${format.toUpperCase()} document "${doc.title}"`,
        tone: "success",
      });
    } catch (err) {
      notify({ title: "Generation failed", description: err.message, tone: "danger" });
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Templates & Clause Library
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Author reusable versioned clauses, assemble dynamic TipTap templates, preview variables live, and generate PDF/DOCX documents.
        </p>
      </div>

      <Tabs defaultValue="builder">
        <TabsList>
          <TabsTrigger value="builder">Template Builder & Generator</TabsTrigger>
          <TabsTrigger value="clauses">Clause Library</TabsTrigger>
        </TabsList>

        <TabsContent value="builder" className="mt-4 space-y-5">
          <div className="grid gap-5 lg:grid-cols-[240px_1fr_320px]">
            {/* Left Clause & Placeholder Rail */}
            <aside className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-4">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                  Insert Placeholder
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {PLACEHOLDERS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        setInsertReq({ text: ` {{${key}}} `, id: Date.now() })
                      }
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 font-mono-meta text-[11px] hover:border-[var(--accent-primary)] cursor-pointer"
                    >
                      {`{{${key}}}`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                  Insert Library Clause
                </div>
                <div className="space-y-1.5">
                  {(clausesQuery.data || []).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        setInsertReq({
                          text: ` ${c.current_version?.content_text || ""} `,
                          id: Date.now(),
                        })
                      }
                      className="w-full rounded border border-[var(--border-subtle)] px-2.5 py-1.5 text-left text-xs hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                    >
                      <div className="font-medium truncate">{c.title}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">{c.category}</div>
                    </button>
                  ))}
                </div>
              </div>
            </aside>

            {/* Center TipTap Editor */}
            <form onSubmit={handleCreateTemplate} className="space-y-3">
              <div className="flex gap-2">
                <Input
                  required
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  placeholder="Template name (e.g. Mutual NDA 2026)"
                />
                <Button type="submit">
                  <Plus className="h-3.5 w-3.5" />
                  Save Template
                </Button>
              </div>
              <RichTextEditor
                contentHtml={editorState.html}
                onChange={setEditorState}
                insertTokenRequest={insertReq}
              />
            </form>

            {/* Right Live Preview & Generate */}
            <aside className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Live Preview & Generate
              </div>
              <select
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
              >
                <option value="">Select saved template...</option>
                {(templatesQuery.data || []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} (v{t.current_version?.version_number || 1})
                  </option>
                ))}
              </select>

              <select
                value={targetContractId}
                onChange={(e) => setTargetContractId(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
              >
                <option value="">Optional: Bind to Contract...</option>
                {(contractsQuery.data?.items || []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.contract_number} — {c.title}
                  </option>
                ))}
              </select>

              <textarea
                rows={3}
                value={previewVars}
                onChange={(e) => setPreviewVars(e.target.value)}
                placeholder='{"governing_law": "Delaware"}'
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 font-mono-meta text-xs"
              />

              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="secondary" onClick={handlePreview}>
                  <Eye className="h-3.5 w-3.5" />
                  Preview
                </Button>
                <Button type="button" size="sm" onClick={() => handleGenerate("pdf")}>
                  <FileOutput className="h-3.5 w-3.5" />
                  PDF
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => handleGenerate("docx")}>
                  DOCX
                </Button>
              </div>

              {previewHtml ? (
                <div
                  className="max-h-60 overflow-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 text-xs space-y-2"
                  dangerouslySetInnerHTML={{ __html: previewHtml }}
                />
              ) : null}
            </aside>
          </div>
        </TabsContent>

        <TabsContent value="clauses" className="mt-4 space-y-5">
          <form
            onSubmit={handleCreateClause}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              <BookOpen className="h-4 w-4 text-[var(--accent-primary)]" />
              New Standard Clause
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                required
                value={clauseTitle}
                onChange={(e) => setClauseTitle(e.target.value)}
                placeholder="Clause title (e.g. Mutual Confidentiality)"
              />
              <select
                value={clauseCategory}
                onChange={(e) => setClauseCategory(e.target.value)}
                className="h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-sm"
              >
                <option value="confidentiality">Confidentiality</option>
                <option value="liability">Liability Cap</option>
                <option value="indemnity">Indemnification</option>
                <option value="termination">Termination</option>
                <option value="governing_law">Governing Law</option>
                <option value="general">General</option>
              </select>
            </div>
            <textarea
              rows={3}
              required
              value={clauseText}
              onChange={(e) => setClauseText(e.target.value)}
              placeholder="Clause text with optional {{variables}}..."
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-sm"
            />
            <Button type="submit" size="sm">
              Add Clause
            </Button>
          </form>

          <div className="grid gap-3 md:grid-cols-2">
            {(clausesQuery.data || []).map((c) => (
              <div
                key={c.id}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-sm">{c.title}</span>
                  <div className="flex gap-1.5">
                    <Badge tone="neutral">{c.category}</Badge>
                    <Badge tone="info">v{c.current_version?.version_number || 1}</Badge>
                  </div>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {c.current_version?.content_text}
                </p>
              </div>
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
