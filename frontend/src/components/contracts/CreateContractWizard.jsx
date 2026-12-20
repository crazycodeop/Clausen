"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, FileText, Search } from "lucide-react";
import { FormField } from "@/components/form-field";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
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
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";
import { apiRequest } from "@/services/apiClient";

const STEPS = ["Template", "Details", "Fields", "Review"];

export function CreateContractWizard({ open, onOpenChange }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId, activeOrganization } = useAuth();

  const [step, setStep] = useState(0);
  const [templateSearch, setTemplateSearch] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [draftFormat, setDraftFormat] = useState("docx");
  const [submitting, setSubmitting] = useState(false);

  const [details, setDetails] = useState({
    title: "",
    category_id: "",
    counterparty_id: "",
    contract_value: "",
    currency: "USD",
    effective_date: "",
    expiry_date: "",
    governing_law: "",
    tags: "",
  });
  const [fieldValues, setFieldValues] = useState({});
  const [fieldError, setFieldError] = useState("");

  const templatesQuery = useQuery({
    queryKey: ["templates-picker", activeOrganizationId, templateSearch],
    queryFn: () => {
      const p = new URLSearchParams();
      if (templateSearch.trim()) p.set("q", templateSearch.trim());
      return apiRequest(`/templates?${p.toString()}`);
    },
    enabled: open && isAuthenticated && Boolean(activeOrganizationId),
  });

  const categoriesQuery = useQuery({
    queryKey: ["contract-categories", activeOrganizationId],
    queryFn: () => apiRequest("/contracts/categories"),
    enabled: open && isAuthenticated && Boolean(activeOrganizationId),
  });

  const counterpartiesQuery = useQuery({
    queryKey: ["counterparties-options", activeOrganizationId],
    queryFn: () => apiRequest("/counterparties?page_size=100"),
    enabled: open && isAuthenticated && Boolean(activeOrganizationId),
  });

  const selectedTemplate = useMemo(
    () => (templatesQuery.data || []).find((t) => t.id === selectedTemplateId) || null,
    [templatesQuery.data, selectedTemplateId]
  );

  const templateFields = useMemo(
    () => selectedTemplate?.current_version?.variables_schema || [],
    [selectedTemplate]
  );

  const visibleSteps = selectedTemplate ? STEPS : ["Template", "Details", "Review"];

  function resetAll() {
    setStep(0);
    setTemplateSearch("");
    setSelectedTemplateId("");
    setDraftFormat("docx");
    setDetails({
      title: "",
      category_id: "",
      counterparty_id: "",
      contract_value: "",
      currency: "USD",
      effective_date: "",
      expiry_date: "",
      governing_law: "",
      tags: "",
    });
    setFieldValues({});
    setFieldError("");
  }

  function resolveFieldValue(key) {
    if (fieldValues[key] !== undefined) return fieldValues[key];
    if (key === "contract_title") return details.title;
    if (key === "contract_value") return details.contract_value;
    if (key === "currency") return details.currency;
    if (key === "effective_date") return details.effective_date;
    if (key === "expiry_date") return details.expiry_date;
    if (key === "governing_law") return details.governing_law;
    if (
      key === "organization_name" ||
      key === "party_name" ||
      key === "provider_legal_name"
    ) {
      return activeOrganization?.name || "";
    }
    if (key === "counterparty_name" || key === "client_legal_name") {
      const cp = (counterpartiesQuery.data?.items || []).find(
        (c) => c.id === details.counterparty_id
      );
      return cp?.legal_name || "";
    }
    return "";
  }

  function handleNext() {
    setFieldError("");
    const currentStepName = visibleSteps[step];
    if (currentStepName === "Details" && details.title.trim().length < 2) {
      setFieldError("Enter a contract title.");
      return;
    }
    if (currentStepName === "Fields" && selectedTemplate) {
      const missing = templateFields.filter(
        (f) => f.required && !String(resolveFieldValue(f.key) || "").trim()
      );
      if (missing.length > 0) {
        setFieldError(
          `Complete required fields: ${missing.map((m) => m.label || m.key).join(", ")}.`
        );
        return;
      }
    }
    setStep((s) => Math.min(visibleSteps.length - 1, s + 1));
  }

  async function handleCreate() {
    setSubmitting(true);
    setFieldError("");
    try {
      const varsPayload = {};
      if (selectedTemplate) {
        for (const f of templateFields) {
          const val = resolveFieldValue(f.key);
          if (val !== undefined && val !== "") {
            varsPayload[f.key] = val;
          }
        }
      }

      const created = await apiRequest("/contracts", {
        method: "POST",
        body: JSON.stringify({
          title: details.title.trim(),
          category_id: details.category_id || selectedTemplate?.category_id || null,
          contract_value: details.contract_value ? Number(details.contract_value) : null,
          currency: (details.currency || "USD").toUpperCase(),
          effective_date: details.effective_date || null,
          expiry_date: details.expiry_date || null,
          governing_law: details.governing_law || null,
          parties: details.counterparty_id
            ? [{ counterparty_id: details.counterparty_id, party_role: "vendor", is_primary: true }]
            : [],
          tags: details.tags
            ? details.tags
                .split(",")
                .map((t) => t.trim())
                .filter(Boolean)
            : [],
          template_id: selectedTemplate?.id || null,
          template_variables: varsPayload,
          generate_draft_format: draftFormat,
        }),
      });
      onOpenChange(false);
      resetAll();
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      notify({ title: `Created ${created.contract_number}`, tone: "success" });
      router.push(`/contracts/${created.id}`);
    } catch (err) {
      setFieldError(err.message || "Could not create contract.");
      notify({ title: "Create failed", description: err.message, tone: "danger" });
    } finally {
      setSubmitting(false);
    }
  }

  const stepName = visibleSteps[step];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) resetAll();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create contract</DialogTitle>
          <DialogDescription>
            {visibleSteps.map((label, idx) => (
              <span key={label} className="inline-flex items-center">
                {idx > 0 ? <span className="mx-1.5 text-muted-foreground/50">/</span> : null}
                <span
                  className={cn(
                    idx === step ? "font-medium text-foreground" : "text-muted-foreground"
                  )}
                >
                  {idx + 1}. {label}
                </span>
              </span>
            ))}
          </DialogDescription>
        </DialogHeader>

        {fieldError ? (
          <div className="rounded-md border border-destructive-border bg-destructive-subtle px-3 py-2 text-xs text-destructive">
            {fieldError}
          </div>
        ) : null}

        {/* STEP 1: SELECT TEMPLATE */}
        {stepName === "Template" ? (
          <div className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={templateSearch}
                onChange={(e) => setTemplateSearch(e.target.value)}
                placeholder="Search contract templates..."
                className="pl-8 text-xs"
              />
            </div>

            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              <button
                type="button"
                onClick={() => setSelectedTemplateId("")}
                className={cn(
                  "flex w-full items-center justify-between rounded-lg border px-3.5 py-3 text-left transition-colors",
                  selectedTemplateId === ""
                    ? "border-foreground bg-surface-subtle"
                    : "border-border hover:bg-muted/40"
                )}
              >
                <div className="flex items-center gap-3">
                  <FileText className="size-4 text-muted-foreground" />
                  <div>
                    <div className="text-[13px] font-medium text-foreground">Blank document</div>
                    <div className="text-xs text-muted-foreground">
                      Start without a template and upload a document later
                    </div>
                  </div>
                </div>
                {selectedTemplateId === "" ? <Check className="size-4 text-foreground" /> : null}
              </button>

              {(templatesQuery.data || []).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSelectedTemplateId(t.id);
                    if (!details.category_id && t.category_id) {
                      setDetails((d) => ({ ...d, category_id: t.category_id }));
                    }
                  }}
                  className={cn(
                    "flex w-full items-center justify-between rounded-lg border px-3.5 py-3 text-left transition-colors",
                    selectedTemplateId === t.id
                      ? "border-foreground bg-surface-subtle"
                      : "border-border hover:bg-muted/40"
                  )}
                >
                  <div className="min-w-0 pr-3">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-foreground">
                        {t.name}
                      </span>
                      <StatusBadge tone="neutral" className="uppercase">
                        {t.template_format}
                      </StatusBadge>
                      <span className="font-mono-meta text-[11px] text-muted-foreground">
                        v{t.current_version?.version_number || 1}
                      </span>
                    </div>
                    {t.description ? (
                      <div className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                        {t.description}
                      </div>
                    ) : null}
                  </div>
                  {selectedTemplateId === t.id ? (
                    <Check className="size-4 shrink-0 text-foreground" />
                  ) : null}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* STEP 2: CONTRACT DETAILS */}
        {stepName === "Details" ? (
          <div className="space-y-4">
            <FormField label="Contract title" htmlFor="wiz-title" required>
              <Input
                id="wiz-title"
                value={details.title}
                onChange={(e) => setDetails((d) => ({ ...d, title: e.target.value }))}
                placeholder="Master Cloud Services Agreement"
              />
            </FormField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Category" htmlFor="wiz-cat">
                <NativeSelect
                  id="wiz-cat"
                  className="w-full"
                  value={details.category_id}
                  onChange={(e) => setDetails((d) => ({ ...d, category_id: e.target.value }))}
                >
                  <NativeSelectOption value="">Default</NativeSelectOption>
                  {(categoriesQuery.data || []).map((c) => (
                    <NativeSelectOption key={c.id} value={c.id}>
                      {c.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField label="Counterparty" htmlFor="wiz-cp">
                <NativeSelect
                  id="wiz-cp"
                  className="w-full"
                  value={details.counterparty_id}
                  onChange={(e) => setDetails((d) => ({ ...d, counterparty_id: e.target.value }))}
                >
                  <NativeSelectOption value="">Optional</NativeSelectOption>
                  {(counterpartiesQuery.data?.items || []).map((cp) => (
                    <NativeSelectOption key={cp.id} value={cp.id}>
                      {cp.legal_name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </FormField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Value" htmlFor="wiz-val">
                <Input
                  id="wiz-val"
                  type="number"
                  step="0.01"
                  value={details.contract_value}
                  onChange={(e) => setDetails((d) => ({ ...d, contract_value: e.target.value }))}
                  placeholder="50000"
                />
              </FormField>
              <FormField label="Currency" htmlFor="wiz-cur">
                <Input
                  id="wiz-cur"
                  maxLength={3}
                  className="font-mono-meta uppercase"
                  value={details.currency}
                  onChange={(e) => setDetails((d) => ({ ...d, currency: e.target.value }))}
                />
              </FormField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Effective date" htmlFor="wiz-eff">
                <Input
                  id="wiz-eff"
                  type="date"
                  value={details.effective_date}
                  onChange={(e) => setDetails((d) => ({ ...d, effective_date: e.target.value }))}
                />
              </FormField>
              <FormField label="Expiry date" htmlFor="wiz-exp">
                <Input
                  id="wiz-exp"
                  type="date"
                  value={details.expiry_date}
                  onChange={(e) => setDetails((d) => ({ ...d, expiry_date: e.target.value }))}
                />
              </FormField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Governing law" htmlFor="wiz-law">
                <Input
                  id="wiz-law"
                  value={details.governing_law}
                  onChange={(e) => setDetails((d) => ({ ...d, governing_law: e.target.value }))}
                  placeholder="Delaware"
                />
              </FormField>
              <FormField label="Tags" htmlFor="wiz-tags" description="Comma separated.">
                <Input
                  id="wiz-tags"
                  value={details.tags}
                  onChange={(e) => setDetails((d) => ({ ...d, tags: e.target.value }))}
                  placeholder="saas, annual"
                />
              </FormField>
            </div>
          </div>
        ) : null}

        {/* STEP 3: DYNAMIC TEMPLATE FIELDS */}
        {stepName === "Fields" ? (
          <div className="max-h-80 space-y-3.5 overflow-y-auto pr-1">
            {templateFields.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                This template has no required placeholders. Continue to review.
              </p>
            ) : (
              templateFields.map((f) => {
                const value = resolveFieldValue(f.key);
                const label = f.label || f.key.replace(/_/g, " ");
                return (
                  <FormField key={f.key} label={label} htmlFor={`tplf-${f.key}`} required={f.required}>
                    {f.type === "textarea" ? (
                      <Textarea
                        id={`tplf-${f.key}`}
                        rows={2}
                        value={value}
                        onChange={(e) =>
                          setFieldValues((fv) => ({ ...fv, [f.key]: e.target.value }))
                        }
                      />
                    ) : f.type === "select" ? (
                      <NativeSelect
                        id={`tplf-${f.key}`}
                        className="w-full"
                        value={value}
                        onChange={(e) =>
                          setFieldValues((fv) => ({ ...fv, [f.key]: e.target.value }))
                        }
                      >
                        <NativeSelectOption value="">Select option</NativeSelectOption>
                        {(f.options || []).map((opt) => (
                          <NativeSelectOption key={opt} value={opt}>
                            {opt}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    ) : f.type === "counterparty" ? (
                      <NativeSelect
                        id={`tplf-${f.key}`}
                        className="w-full"
                        value={value}
                        onChange={(e) =>
                          setFieldValues((fv) => ({ ...fv, [f.key]: e.target.value }))
                        }
                      >
                        <NativeSelectOption value="">Select counterparty</NativeSelectOption>
                        {(counterpartiesQuery.data?.items || []).map((cp) => (
                          <NativeSelectOption key={cp.id} value={cp.legal_name}>
                            {cp.legal_name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    ) : (
                      <Input
                        id={`tplf-${f.key}`}
                        type={
                          f.type === "date"
                            ? "date"
                            : f.type === "number" || f.type === "currency"
                              ? "number"
                              : "text"
                        }
                        value={value}
                        onChange={(e) =>
                          setFieldValues((fv) => ({ ...fv, [f.key]: e.target.value }))
                        }
                      />
                    )}
                  </FormField>
                );
              })
            )}
          </div>
        ) : null}

        {/* STEP 4: REVIEW & CREATE */}
        {stepName === "Review" ? (
          <div className="space-y-4">
            <div className="divide-y divide-border rounded-lg border border-border bg-surface-subtle text-xs">
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-muted-foreground">Title</span>
                <span className="font-medium text-foreground">{details.title}</span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-muted-foreground">Template</span>
                <span className="font-medium text-foreground">
                  {selectedTemplate
                    ? `${selectedTemplate.name} (v${selectedTemplate.current_version?.version_number || 1})`
                    : "Blank document"}
                </span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-muted-foreground">Value</span>
                <span className="font-mono-meta text-foreground">
                  {details.contract_value
                    ? `${details.currency.toUpperCase()} ${Number(details.contract_value).toLocaleString()}`
                    : "Not specified"}
                </span>
              </div>
              {details.effective_date || details.expiry_date ? (
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-muted-foreground">Dates</span>
                  <span className="font-mono-meta text-foreground">
                    {details.effective_date || "—"} to {details.expiry_date || "—"}
                  </span>
                </div>
              ) : null}
            </div>

            {selectedTemplate ? (
              <FormField label="First draft format" htmlFor="wiz-format">
                <NativeSelect
                  id="wiz-format"
                  className="w-48"
                  value={draftFormat}
                  onChange={(e) => setDraftFormat(e.target.value)}
                >
                  <NativeSelectOption value="docx">DOCX (recommended for Word)</NativeSelectOption>
                  <NativeSelectOption value="pdf">PDF</NativeSelectOption>
                </NativeSelect>
              </FormField>
            ) : null}
            <p className="text-xs text-muted-foreground">
              The generated draft is saved as version 1 of a new document. The original template stays unchanged.
            </p>
          </div>
        ) : null}

        <DialogFooter className="sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            onClick={() => (step === 0 ? onOpenChange(false) : setStep((s) => s - 1))}
          >
            {step > 0 ? <ArrowLeft className="size-4" /> : null}
            {step === 0 ? "Cancel" : "Back"}
          </Button>
          {step < visibleSteps.length - 1 ? (
            <Button type="button" onClick={handleNext}>
              Continue
              <ArrowRight className="size-4" />
            </Button>
          ) : (
            <Button type="button" loading={submitting} onClick={handleCreate}>
              Create Contract
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
