"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  Eye,
  FileOutput,
  FilePlus2,
  FileUp,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { RichTextEditor } from "@/components/templates/RichTextEditor";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

const PLACEHOLDERS = [
  "contract_title",
  "effective_date",
  "expiry_date",
  "party_name",
  "counterparty_name",
  "contract_value",
  "currency",
  "governing_law",
];

const FIELD_TYPES = [
  { value: "text", label: "Text" },
  { value: "textarea", label: "Long text" },
  { value: "date", label: "Date" },
  { value: "number", label: "Number" },
  { value: "currency", label: "Currency" },
  { value: "select", label: "Dropdown" },
  { value: "counterparty", label: "Counterparty" },
  { value: "organization", label: "Organization" },
];

export default function TemplatesPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  // Library filters
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  // Create template state (upload or editor)
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadForm, setUploadForm] = useState({
    name: "",
    description: "",
    category_id: "",
    change_note: "",
    file: null,
  });
  const [uploading, setUploading] = useState(false);
  const [seedingSamples, setSeedingSamples] = useState(false);

  const [templateName, setTemplateName] = useState("");
  const [templateDesc, setTemplateDesc] = useState("");
  const [templateCategory, setTemplateCategory] = useState("");
  const [editorState, setEditorState] = useState({
    html: "<p>This Agreement is made between {{party_name}} and {{counterparty_name}} on {{effective_date}}.</p>",
    json: {},
    text: "",
  });
  const [insertReq, setInsertReq] = useState(null);

  // Manage template dialog (edit details, fields, replace DOCX, versions)
  const [manageTemplate, setManageTemplate] = useState(null);
  const [editMeta, setEditMeta] = useState({ name: "", description: "", category_id: "", access_scope: "organization" });
  const [editFields, setEditFields] = useState([]);
  const [newVersionFile, setNewVersionFile] = useState(null);
  const [changeNote, setChangeNote] = useState("");
  const [previewVars, setPreviewVars] = useState("{}");
  const [previewHtml, setPreviewHtml] = useState("");

  // Clause library state
  const [clauseTitle, setClauseTitle] = useState("");
  const [clauseCategory, setClauseCategory] = useState("confidentiality");
  const [clauseText, setClauseText] = useState("");

  const categoriesQuery = useQuery({
    queryKey: ["contract-categories", activeOrganizationId],
    queryFn: () => apiRequest("/contracts/categories"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const templatesQuery = useQuery({
    queryKey: ["templates", activeOrganizationId, search, categoryFilter, showArchived],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (categoryFilter) params.set("category_id", categoryFilter);
      if (showArchived) params.set("include_archived", "true");
      return apiRequest(`/templates?${params.toString()}`);
    },
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const clausesQuery = useQuery({
    queryKey: ["clauses", activeOrganizationId],
    queryFn: () => apiRequest("/clauses"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const versionsQuery = useQuery({
    queryKey: ["template-versions", activeOrganizationId, manageTemplate?.id],
    queryFn: () => apiRequest(`/templates/${manageTemplate.id}/versions`),
    enabled: Boolean(manageTemplate?.id),
  });

  function openManage(tmpl) {
    setManageTemplate(tmpl);
    setEditMeta({
      name: tmpl.name || "",
      description: tmpl.description || "",
      category_id: tmpl.category_id || "",
      access_scope: tmpl.access_scope || "organization",
    });
    setEditFields(
      (tmpl.current_version?.variables_schema || []).map((f) => ({
        key: f.key || "",
        label: f.label || f.key || "",
        type: f.type || "text",
        required: Boolean(f.required),
        options: Array.isArray(f.options) ? f.options.join(", ") : "",
        default: f.default || "",
      }))
    );
    setNewVersionFile(null);
    setChangeNote("");
    setPreviewHtml("");
  }

  async function handleSeedSamples() {
    setSeedingSamples(true);
    try {
      const created = await apiRequest("/templates/seed-samples", { method: "POST" });
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      notify({
        title:
          created.length > 0
            ? `Loaded ${created.length} sample template${created.length === 1 ? "" : "s"}`
            : "Sample templates already loaded",
        tone: "success",
      });
    } catch (err) {
      notify({ title: "Could not load sample templates", description: err.message, tone: "danger" });
    } finally {
      setSeedingSamples(false);
    }
  }

  async function handleUploadTemplate(e) {
    e.preventDefault();
    if (!uploadForm.file || !uploadForm.name.trim()) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("name", uploadForm.name.trim());
      if (uploadForm.description.trim()) fd.append("description", uploadForm.description.trim());
      if (uploadForm.category_id) fd.append("category_id", uploadForm.category_id);
      if (uploadForm.change_note.trim()) fd.append("change_note", uploadForm.change_note.trim());
      fd.append("file", uploadForm.file);

      await apiRequest("/templates/upload", { method: "POST", body: fd });
      setUploadOpen(false);
      setUploadForm({ name: "", description: "", category_id: "", change_note: "", file: null });
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      notify({ title: "Template uploaded", tone: "success" });
    } catch (err) {
      notify({ title: "Upload failed", description: err.message, tone: "danger" });
    } finally {
      setUploading(false);
    }
  }

  async function handleCreateTemplate(e) {
    e.preventDefault();
    try {
      const created = await apiRequest("/templates", {
        method: "POST",
        body: JSON.stringify({
          name: templateName,
          description: templateDesc || null,
          category_id: templateCategory || null,
          template_format: "tiptap",
          content_html: editorState.html,
          content_json: editorState.json,
        }),
      });
      setTemplateName("");
      setTemplateDesc("");
      setTemplateCategory("");
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      notify({ title: `Template "${created.name}" saved`, tone: "success" });
    } catch (err) {
      notify({ title: "Could not save template", description: err.message, tone: "danger" });
    }
  }

  async function handleSaveMeta(e) {
    e.preventDefault();
    if (!manageTemplate) return;
    try {
      const updated = await apiRequest(`/templates/${manageTemplate.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editMeta.name.trim(),
          description: editMeta.description.trim() || null,
          category_id: editMeta.category_id || null,
          access_scope: editMeta.access_scope,
        }),
      });
      setManageTemplate(updated);
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      notify({ title: "Template details saved", tone: "success" });
    } catch (err) {
      notify({ title: "Update failed", description: err.message, tone: "danger" });
    }
  }

  async function handleSaveFields() {
    if (!manageTemplate) return;
    try {
      const cleaned = editFields
        .filter((f) => f.key.trim())
        .map((f) => ({
          key: f.key.trim(),
          label: f.label.trim() || f.key.trim(),
          type: f.type,
          required: Boolean(f.required),
          options:
            f.type === "select"
              ? String(f.options || "")
                  .split(",")
                  .map((o) => o.trim())
                  .filter(Boolean)
              : [],
          default: f.default || null,
        }));
      await apiRequest(`/templates/${manageTemplate.id}/versions`, {
        method: "POST",
        body: JSON.stringify({
          variables_schema: cleaned,
          change_note: "Updated template fields",
        }),
      });
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      queryClient.invalidateQueries({
        queryKey: ["template-versions", activeOrganizationId, manageTemplate.id],
      });
      notify({ title: "Fields saved as new version", tone: "success" });
    } catch (err) {
      notify({ title: "Could not save fields", description: err.message, tone: "danger" });
    }
  }

  async function handleReplaceFile(e) {
    e.preventDefault();
    if (!manageTemplate || !newVersionFile) return;
    try {
      const fd = new FormData();
      if (changeNote.trim()) fd.append("change_note", changeNote.trim());
      fd.append("file", newVersionFile);
      await apiRequest(`/templates/${manageTemplate.id}/versions/upload`, {
        method: "POST",
        body: fd,
      });
      setNewVersionFile(null);
      setChangeNote("");
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      queryClient.invalidateQueries({
        queryKey: ["template-versions", activeOrganizationId, manageTemplate.id],
      });
      notify({ title: "New template version uploaded", tone: "success" });
    } catch (err) {
      notify({ title: "Upload failed", description: err.message, tone: "danger" });
    }
  }

  async function handleArchiveToggle(tmpl) {
    const action = tmpl.archived_at || !tmpl.is_active ? "restore" : "archive";
    try {
      await apiRequest(`/templates/${tmpl.id}/${action}`, { method: "POST" });
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      notify({
        title: action === "archive" ? "Template archived" : "Template restored",
        tone: "success",
      });
    } catch (err) {
      notify({ title: "Action failed", description: err.message, tone: "danger" });
    }
  }

  async function handlePreview(templateId) {
    try {
      const parsedVars = JSON.parse(previewVars || "{}");
      const res = await apiRequest(`/templates/${templateId}/preview`, {
        method: "POST",
        body: JSON.stringify({ variables: parsedVars }),
      });
      setPreviewHtml(res.rendered_html);
    } catch (err) {
      notify({ title: "Preview failed", description: err.message, tone: "danger" });
    }
  }

  async function handleGenerateSample(templateId, format) {
    try {
      const parsedVars = JSON.parse(previewVars || "{}");
      const doc = await apiRequest(`/templates/${templateId}/generate`, {
        method: "POST",
        body: JSON.stringify({
          output_format: format,
          variables: parsedVars,
          strict_required: false,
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
      notify({ title: "Clause added", tone: "success" });
    } catch (err) {
      notify({ title: "Could not add clause", description: err.message, tone: "danger" });
    }
  }

  return (
    <div className="w-full space-y-6">
      <PageHeader
        title="Contract Templates"
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              loading={seedingSamples}
              onClick={handleSeedSamples}
            >
              <FilePlus2 className="size-4" />
              Load Sample Templates
            </Button>
            <Button size="sm" onClick={() => setUploadOpen(true)}>
              <FileUp className="size-4" />
              Upload DOCX Template
            </Button>
          </div>
        }
      />

      <Tabs defaultValue="library">
        <div className="border-b border-border">
          <TabsList variant="line" className="h-10">
            <TabsTrigger value="library">Templates</TabsTrigger>
            <TabsTrigger value="builder">Create in Editor</TabsTrigger>
            <TabsTrigger value="clauses">Clause Library</TabsTrigger>
          </TabsList>
        </div>

        {/* TEMPLATE LIBRARY */}
        <TabsContent value="library" className="mt-4 space-y-4">
          <DataTable
            paginated
            pageSize={15}
            toolbarLeft={
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <div className="relative min-w-56 max-w-sm flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search templates..."
                    className="h-8 pl-8 text-xs"
                  />
                </div>
                <NativeSelect
                  size="sm"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-44"
                >
                  <NativeSelectOption value="">All categories</NativeSelectOption>
                  {(categoriesQuery.data || []).map((c) => (
                    <NativeSelectOption key={c.id} value={c.id}>
                      {c.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <Checkbox
                    checked={showArchived}
                    onCheckedChange={(v) => setShowArchived(Boolean(v))}
                  />
                  Show archived
                </label>
              </div>
            }
            columns={[
              {
                key: "name",
                header: "Template",
                sortable: true,
                render: (t) => (
                  <button
                    type="button"
                    onClick={() => openManage(t)}
                    className="text-left hover:underline"
                  >
                    <div className="font-medium text-foreground">{t.name}</div>
                    {t.description ? (
                      <div className="line-clamp-1 text-xs text-muted-foreground">
                        {t.description}
                      </div>
                    ) : null}
                  </button>
                ),
              },
              {
                key: "category_name",
                header: "Category",
                render: (t) =>
                  t.category_name ? (
                    <StatusBadge tone="neutral">{t.category_name}</StatusBadge>
                  ) : (
                    "—"
                  ),
              },
              {
                key: "template_format",
                header: "Format",
                render: (t) => (
                  <StatusBadge tone="neutral" className="uppercase">
                    {t.template_format}
                  </StatusBadge>
                ),
              },
              {
                key: "version",
                header: "Version",
                cellClassName: "font-mono-meta text-xs",
                render: (t) => `v${t.current_version?.version_number || 1}`,
              },
              {
                key: "fields",
                header: "Fields",
                cellClassName: "font-mono-meta text-xs text-muted-foreground",
                render: (t) => t.current_version?.variables_schema?.length || 0,
              },
              {
                key: "status",
                header: "Status",
                render: (t) => (
                  <StatusPill
                    status={t.archived_at || !t.is_active ? "Archived" : "Active"}
                    tone={t.archived_at || !t.is_active ? "neutral" : "success"}
                  />
                ),
              },
              {
                key: "actions",
                header: "",
                align: "right",
                render: (t) => (
                  <div className="inline-flex items-center justify-end gap-1">
                    <Button size="xs" variant="outline" onClick={() => openManage(t)}>
                      <Pencil className="size-3.5" />
                      Manage
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={t.archived_at ? "Restore template" : "Archive template"}
                      onClick={() => handleArchiveToggle(t)}
                    >
                      {t.archived_at || !t.is_active ? (
                        <RotateCcw className="size-3.5" />
                      ) : (
                        <Archive className="size-3.5 text-muted-foreground" />
                      )}
                    </Button>
                  </div>
                ),
              },
            ]}
            rows={templatesQuery.data || []}
            loading={templatesQuery.isLoading}
            emptyTitle="No templates yet"
            emptyDescription="Upload a DOCX file or create a template in the editor."
            emptyAction={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  loading={seedingSamples}
                  onClick={handleSeedSamples}
                >
                  <FilePlus2 className="size-4" />
                  Load Sample Templates
                </Button>
                <Button size="sm" onClick={() => setUploadOpen(true)}>
                  <FileUp className="size-4" />
                  Upload DOCX Template
                </Button>
              </div>
            }
          />
        </TabsContent>

        {/* CREATE IN EDITOR */}
        <TabsContent value="builder" className="mt-4">
          <div className="grid gap-5 xl:grid-cols-[260px_minmax(0,1fr)]">
            <Card className="gap-4 py-4">
              <CardContent className="space-y-4 px-4">
                <div>
                  <div className="mb-2 text-xs font-medium text-muted-foreground">
                    Placeholders
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {PLACEHOLDERS.map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setInsertReq({ text: ` {{${key}}} `, id: Date.now() })}
                        className="rounded-md border border-border bg-surface-subtle px-2 py-0.5 font-mono-meta text-[11px] text-foreground transition-colors hover:bg-accent"
                      >
                        {`{{${key}}}`}
                      </button>
                    ))}
                  </div>
                </div>

                <Separator />

                <div>
                  <div className="mb-2 text-xs font-medium text-muted-foreground">
                    Clauses
                  </div>
                  <ScrollArea className="max-h-72 pr-1">
                    <div className="space-y-1.5">
                      {(clausesQuery.data || []).length === 0 ? (
                        <p className="text-xs text-muted-foreground">No saved clauses yet.</p>
                      ) : (
                        (clausesQuery.data || []).map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() =>
                              setInsertReq({
                                text: ` ${c.current_version?.content_text || ""} `,
                                id: Date.now(),
                              })
                            }
                            className="w-full rounded-md border border-border px-2.5 py-2 text-left text-xs transition-colors hover:bg-muted/50"
                          >
                            <div className="truncate font-medium text-foreground">{c.title}</div>
                            <div className="text-[10px] text-muted-foreground capitalize">
                              {c.category}
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </ScrollArea>
                </div>
              </CardContent>
            </Card>

            <form onSubmit={handleCreateTemplate} className="min-w-0 space-y-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_200px_auto]">
                <Input
                  required
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  placeholder="Template name (e.g. Mutual NDA)"
                />
                <NativeSelect
                  className="w-full"
                  value={templateCategory}
                  onChange={(e) => setTemplateCategory(e.target.value)}
                >
                  <NativeSelectOption value="">Category (optional)</NativeSelectOption>
                  {(categoriesQuery.data || []).map((c) => (
                    <NativeSelectOption key={c.id} value={c.id}>
                      {c.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <Button type="submit">
                  <Plus className="size-4" />
                  Save Template
                </Button>
              </div>
              <Input
                value={templateDesc}
                onChange={(e) => setTemplateDesc(e.target.value)}
                placeholder="Short description (optional)"
              />
              <RichTextEditor
                contentHtml={editorState.html}
                onChange={setEditorState}
                insertTokenRequest={insertReq}
              />
            </form>
          </div>
        </TabsContent>

        {/* CLAUSE LIBRARY */}
        <TabsContent value="clauses" className="mt-4 space-y-5">
          <Card className="gap-3 py-5">
            <CardHeader className="px-5 pb-0">
              <CardTitle className="text-sm font-medium">New clause</CardTitle>
            </CardHeader>
            <CardContent className="px-5">
              <form onSubmit={handleCreateClause} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    required
                    value={clauseTitle}
                    onChange={(e) => setClauseTitle(e.target.value)}
                    placeholder="Clause title"
                  />
                  <NativeSelect
                    className="w-full"
                    value={clauseCategory}
                    onChange={(e) => setClauseCategory(e.target.value)}
                  >
                    <NativeSelectOption value="confidentiality">Confidentiality</NativeSelectOption>
                    <NativeSelectOption value="liability">Liability Cap</NativeSelectOption>
                    <NativeSelectOption value="indemnity">Indemnification</NativeSelectOption>
                    <NativeSelectOption value="termination">Termination</NativeSelectOption>
                    <NativeSelectOption value="governing_law">Governing Law</NativeSelectOption>
                    <NativeSelectOption value="general">General</NativeSelectOption>
                  </NativeSelect>
                </div>
                <Textarea
                  rows={3}
                  required
                  value={clauseText}
                  onChange={(e) => setClauseText(e.target.value)}
                  placeholder="Clause text with optional {{variables}}..."
                />
                <Button type="submit" size="sm">
                  Add Clause
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {(clausesQuery.data || []).map((c) => (
              <Card key={c.id} className="gap-2 py-4">
                <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
                  <CardTitle className="text-sm font-medium text-foreground">{c.title}</CardTitle>
                  <div className="flex shrink-0 gap-1.5">
                    <StatusBadge tone="neutral" className="capitalize">
                      {c.category}
                    </StatusBadge>
                    <StatusBadge tone="accent">
                      v{c.current_version?.version_number || 1}
                    </StatusBadge>
                  </div>
                </CardHeader>
                <CardContent className="px-4">
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {c.current_version?.content_text}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      {/* UPLOAD DOCX TEMPLATE DIALOG */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Upload contract template</DialogTitle>
            <DialogDescription>
              Upload a DOCX, TXT, or MD file containing placeholders like {"{{counterparty_name}}"}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleUploadTemplate} className="space-y-4">
            <FormField label="Template name" htmlFor="tpl-up-name" required>
              <Input
                id="tpl-up-name"
                required
                value={uploadForm.name}
                onChange={(e) => setUploadForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Master Services Agreement"
              />
            </FormField>
            <FormField label="Category" htmlFor="tpl-up-cat">
              <NativeSelect
                id="tpl-up-cat"
                className="w-full"
                value={uploadForm.category_id}
                onChange={(e) => setUploadForm((f) => ({ ...f, category_id: e.target.value }))}
              >
                <NativeSelectOption value="">Select category (optional)</NativeSelectOption>
                {(categoriesQuery.data || []).map((c) => (
                  <NativeSelectOption key={c.id} value={c.id}>
                    {c.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label="Description" htmlFor="tpl-up-desc">
              <Input
                id="tpl-up-desc"
                value={uploadForm.description}
                onChange={(e) => setUploadForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Standard agreement for new vendors"
              />
            </FormField>
            <FormField label="Source file" htmlFor="tpl-up-file" required>
              <Input
                id="tpl-up-file"
                type="file"
                required
                accept=".docx,.txt,.md"
                onChange={(e) =>
                  setUploadForm((f) => ({ ...f, file: e.target.files?.[0] || null }))
                }
              />
            </FormField>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setUploadOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={uploading}>
                Upload Template
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MANAGE TEMPLATE DIALOG */}
      <Dialog
        open={Boolean(manageTemplate)}
        onOpenChange={(open) => !open && setManageTemplate(null)}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{manageTemplate?.name}</DialogTitle>
            <DialogDescription>
              Edit details, configure required fields, upload a new version, or preview output.
            </DialogDescription>
          </DialogHeader>
          {manageTemplate ? (
            <Tabs defaultValue="details">
              <TabsList variant="line" className="border-b border-border w-full justify-start">
                <TabsTrigger value="details">Details</TabsTrigger>
                <TabsTrigger value="fields">Fields ({editFields.length})</TabsTrigger>
                <TabsTrigger value="versions">
                  <History className="size-3.5" />
                  Versions
                </TabsTrigger>
                <TabsTrigger value="preview">Preview</TabsTrigger>
              </TabsList>

              <TabsContent value="details" className="mt-4 space-y-4">
                <form onSubmit={handleSaveMeta} className="space-y-3.5">
                  <FormField label="Name" htmlFor="m-tpl-name" required>
                    <Input
                      id="m-tpl-name"
                      value={editMeta.name}
                      onChange={(e) => setEditMeta((m) => ({ ...m, name: e.target.value }))}
                      required
                    />
                  </FormField>
                  <FormField label="Description" htmlFor="m-tpl-desc">
                    <Textarea
                      id="m-tpl-desc"
                      rows={2}
                      value={editMeta.description}
                      onChange={(e) => setEditMeta((m) => ({ ...m, description: e.target.value }))}
                    />
                  </FormField>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField label="Category" htmlFor="m-tpl-cat">
                      <NativeSelect
                        id="m-tpl-cat"
                        className="w-full"
                        value={editMeta.category_id}
                        onChange={(e) =>
                          setEditMeta((m) => ({ ...m, category_id: e.target.value }))
                        }
                      >
                        <NativeSelectOption value="">None</NativeSelectOption>
                        {(categoriesQuery.data || []).map((c) => (
                          <NativeSelectOption key={c.id} value={c.id}>
                            {c.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </FormField>
                    <FormField label="Access" htmlFor="m-tpl-access">
                      <NativeSelect
                        id="m-tpl-access"
                        className="w-full"
                        value={editMeta.access_scope}
                        onChange={(e) =>
                          setEditMeta((m) => ({ ...m, access_scope: e.target.value }))
                        }
                      >
                        <NativeSelectOption value="organization">
                          All organization members
                        </NativeSelectOption>
                        <NativeSelectOption value="restricted">
                          Restricted to template managers
                        </NativeSelectOption>
                      </NativeSelect>
                    </FormField>
                  </div>
                  <Button type="submit" size="sm">
                    Save Details
                  </Button>
                </form>

                <Separator />

                <form onSubmit={handleReplaceFile} className="space-y-3">
                  <div className="text-xs font-medium text-foreground">
                    Replace source DOCX (creates a new version)
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      type="file"
                      accept=".docx"
                      required
                      onChange={(e) => setNewVersionFile(e.target.files?.[0] || null)}
                    />
                    <Input
                      value={changeNote}
                      onChange={(e) => setChangeNote(e.target.value)}
                      placeholder="Change note (optional)"
                    />
                  </div>
                  <Button type="submit" size="sm" variant="outline">
                    <FileUp className="size-3.5" />
                    Upload New Version
                  </Button>
                </form>
              </TabsContent>

              <TabsContent value="fields" className="mt-4 space-y-3">
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {editFields.map((field, idx) => (
                    <div
                      key={idx}
                      className="grid items-center gap-2 rounded-md border border-border bg-surface-subtle p-2.5 sm:grid-cols-[1fr_1fr_130px_auto_auto]"
                    >
                      <Input
                        value={field.key}
                        onChange={(e) =>
                          setEditFields((arr) =>
                            arr.map((it, i) => (i === idx ? { ...it, key: e.target.value } : it))
                          )
                        }
                        placeholder="placeholder_key"
                        className="h-8 font-mono-meta text-xs"
                      />
                      <Input
                        value={field.label}
                        onChange={(e) =>
                          setEditFields((arr) =>
                            arr.map((it, i) => (i === idx ? { ...it, label: e.target.value } : it))
                          )
                        }
                        placeholder="Display label"
                        className="h-8 text-xs"
                      />
                      <NativeSelect
                        size="sm"
                        value={field.type}
                        onChange={(e) =>
                          setEditFields((arr) =>
                            arr.map((it, i) => (i === idx ? { ...it, type: e.target.value } : it))
                          )
                        }
                        className="w-full"
                      >
                        {FIELD_TYPES.map((ft) => (
                          <NativeSelectOption key={ft.value} value={ft.value}>
                            {ft.label}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Checkbox
                          checked={field.required}
                          onCheckedChange={(v) =>
                            setEditFields((arr) =>
                              arr.map((it, i) =>
                                i === idx ? { ...it, required: Boolean(v) } : it
                              )
                            )
                          }
                        />
                        Req
                      </label>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label="Remove field"
                        onClick={() => setEditFields((arr) => arr.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                      {field.type === "select" ? (
                        <Input
                          value={field.options}
                          onChange={(e) =>
                            setEditFields((arr) =>
                              arr.map((it, i) =>
                                i === idx ? { ...it, options: e.target.value } : it
                              )
                            )
                          }
                          placeholder="Dropdown options (comma separated)"
                          className="h-8 text-xs sm:col-span-5"
                        />
                      ) : null}
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between pt-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setEditFields((arr) => [
                        ...arr,
                        { key: "", label: "", type: "text", required: false, options: "", default: "" },
                      ])
                    }
                  >
                    <Plus className="size-3.5" />
                    Add Field
                  </Button>
                  <Button type="button" size="sm" onClick={handleSaveFields}>
                    Save Field Configuration
                  </Button>
                </div>
              </TabsContent>

              <TabsContent value="versions" className="mt-4 space-y-2">
                {(versionsQuery.data || []).map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between rounded-md border border-border px-3.5 py-2.5 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-meta font-semibold">v{v.version_number}</span>
                        {v.id === manageTemplate.current_version?.id ? (
                          <StatusBadge tone="success">Current</StatusBadge>
                        ) : null}
                        {v.original_filename ? (
                          <span className="text-muted-foreground">{v.original_filename}</span>
                        ) : null}
                      </div>
                      {v.change_note ? (
                        <div className="text-muted-foreground">{v.change_note}</div>
                      ) : null}
                    </div>
                    <span className="font-mono-meta text-[11px] text-muted-foreground">
                      {new Date(v.created_at).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </TabsContent>

              <TabsContent value="preview" className="mt-4 space-y-3">
                <Textarea
                  rows={3}
                  value={previewVars}
                  onChange={(e) => setPreviewVars(e.target.value)}
                  placeholder='{"counterparty_name": "Acme Corp"}'
                  className="font-mono-meta text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => handlePreview(manageTemplate.id)}
                  >
                    <Eye className="size-3.5" />
                    Preview
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleGenerateSample(manageTemplate.id, "docx")}
                  >
                    <FileOutput className="size-3.5" />
                    Generate DOCX
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleGenerateSample(manageTemplate.id, "pdf")}
                  >
                    Generate PDF
                  </Button>
                </div>
                {previewHtml ? (
                  <div
                    className="max-h-56 overflow-auto rounded-md border border-border bg-surface-subtle p-3 text-xs leading-relaxed"
                    dangerouslySetInnerHTML={{ __html: previewHtml }}
                  />
                ) : null}
              </TabsContent>
            </Tabs>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
