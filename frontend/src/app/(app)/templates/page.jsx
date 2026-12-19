"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookMarked, Eye, FileOutput, Plus } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { RichTextEditor } from "@/components/templates/RichTextEditor";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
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
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="Authoring Studio"
        title="Templates & Clause Library"
        description="Author reusable versioned clauses, assemble dynamic contract templates, preview variables live, and generate PDF or DOCX agreements."
      />

      <Tabs defaultValue="builder">
        <div className="border-b border-border">
          <TabsList variant="line" className="h-10">
            <TabsTrigger value="builder">Template Builder & Generator</TabsTrigger>
            <TabsTrigger value="clauses">Clause Library</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="builder" className="mt-4 space-y-5">
          <div className="grid gap-5 xl:grid-cols-[260px_minmax(0,1fr)_340px]">
            {/* Left Clause & Placeholder Rail */}
            <Card className="gap-4 py-4 shadow-[var(--shadow-sm)]">
              <CardContent className="space-y-4 px-4">
                <div>
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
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
                        className="rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono-meta text-[11px] text-foreground transition-colors hover:border-input hover:bg-accent"
                      >
                        {`{{${key}}}`}
                      </button>
                    ))}
                  </div>
                </div>

                <Separator />

                <div>
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    Insert Library Clause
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
                            <div className="text-[10px] text-muted-foreground">{c.category}</div>
                          </button>
                        ))
                      )}
                    </div>
                  </ScrollArea>
                </div>
              </CardContent>
            </Card>

            {/* Center Rich Text Editor */}
            <form onSubmit={handleCreateTemplate} className="min-w-0 space-y-3">
              <div className="flex flex-wrap gap-2">
                <Input
                  required
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  placeholder="Template name (e.g. Mutual NDA 2026)"
                  className="min-w-52 flex-1"
                />
                <Button type="submit">
                  <Plus className="size-3.5" />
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
            <Card className="gap-3 py-4 shadow-[var(--shadow-sm)]">
              <CardHeader className="px-4 pb-0">
                <CardTitle className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  Live Preview & Generate
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 px-4">
                <NativeSelect
                  className="w-full"
                  value={selectedTemplateId}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                >
                  <NativeSelectOption value="">Select saved template...</NativeSelectOption>
                  {(templatesQuery.data || []).map((t) => (
                    <NativeSelectOption key={t.id} value={t.id}>
                      {t.name} (v{t.current_version?.version_number || 1})
                    </NativeSelectOption>
                  ))}
                </NativeSelect>

                <NativeSelect
                  className="w-full"
                  value={targetContractId}
                  onChange={(e) => setTargetContractId(e.target.value)}
                >
                  <NativeSelectOption value="">
                    Optional: Bind to Contract...
                  </NativeSelectOption>
                  {(contractsQuery.data?.items || []).map((c) => (
                    <NativeSelectOption key={c.id} value={c.id}>
                      {c.contract_number} — {c.title}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>

                <Textarea
                  rows={3}
                  value={previewVars}
                  onChange={(e) => setPreviewVars(e.target.value)}
                  placeholder='{"governing_law": "Delaware"}'
                  className="font-mono-meta text-xs"
                />

                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={handlePreview}>
                    <Eye className="size-3.5" />
                    Preview
                  </Button>
                  <Button type="button" size="sm" onClick={() => handleGenerate("pdf")}>
                    <FileOutput className="size-3.5" />
                    PDF
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleGenerate("docx")}
                  >
                    DOCX
                  </Button>
                </div>

                {previewHtml ? (
                  <div
                    className="max-h-60 space-y-2 overflow-auto rounded-md border border-border bg-muted/40 p-3 text-xs"
                    dangerouslySetInnerHTML={{ __html: previewHtml }}
                  />
                ) : null}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="clauses" className="mt-4 space-y-5">
          <Card className="gap-3 py-5 shadow-[var(--shadow-sm)]">
            <CardHeader className="px-5 pb-0">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <BookMarked className="size-4 text-primary" strokeWidth={1.75} />
                New Standard Clause
              </CardTitle>
            </CardHeader>
            <CardContent className="px-5">
              <form onSubmit={handleCreateClause} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    required
                    value={clauseTitle}
                    onChange={(e) => setClauseTitle(e.target.value)}
                    placeholder="Clause title (e.g. Mutual Confidentiality)"
                  />
                  <NativeSelect
                    className="w-full"
                    value={clauseCategory}
                    onChange={(e) => setClauseCategory(e.target.value)}
                  >
                    <NativeSelectOption value="confidentiality">
                      Confidentiality
                    </NativeSelectOption>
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
              <Card key={c.id} className="gap-2 py-4 shadow-[var(--shadow-sm)]">
                <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
                  <CardTitle className="text-sm font-medium text-foreground">
                    {c.title}
                  </CardTitle>
                  <div className="flex shrink-0 gap-1.5">
                    <StatusBadge tone="neutral">{c.category}</StatusBadge>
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
    </div>
  );
}
