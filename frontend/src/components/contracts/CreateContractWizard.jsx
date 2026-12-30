"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Checkbox, Col, Descriptions, Input, Modal, Row, Select, Space, Steps } from "antd";
import { Check, FileText, Search, X } from "lucide-react";
import { FormField } from "@/components/form-field";
import { OrganizationFormModal } from "@/components/organizations/OrganizationFormModal";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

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
    description: "",
    category_id: "",
    internal_party_id: "",
    counterparty_id: "",
    contract_value: "",
    currency: "INR",
    effective_date: "",
    expiry_date: "",
    governing_law: "",
    signing_placement_mode: "footer",
  });
  const [fieldValues, setFieldValues] = useState({});
  const [fieldError, setFieldError] = useState("");

  const [showNewContact, setShowNewContact] = useState(false);
  const [newContact, setNewContact] = useState({
    full_name: "",
    email: "",
    phone: "",
    is_authorized_signatory: true,
  });
  const [savingContact, setSavingContact] = useState(false);
  const [selectedContactId, setSelectedContactId] = useState("");
  const [showNewInternalContact, setShowNewInternalContact] = useState(false);
  const [newInternalContact, setNewInternalContact] = useState({
    full_name: "",
    email: "",
    phone: "",
    is_authorized_signatory: true,
  });
  const [savingInternalContact, setSavingInternalContact] = useState(false);
  const [selectedInternalContactId, setSelectedInternalContactId] = useState("");
  const [addOrgOpen, setAddOrgOpen] = useState(false);

  const templatesQuery = useQuery({
    queryKey: ["templates-picker", activeOrganizationId, templateSearch],
    queryFn: () => {
      const p = new URLSearchParams();
      if (templateSearch.trim()) p.set("q", templateSearch.trim());
      return apiRequest(`/templates?${p.toString()}`);
    },
    enabled: Boolean(open) && isAuthenticated && Boolean(activeOrganizationId),
  });

  const categoriesQuery = useQuery({
    queryKey: ["contract-categories", activeOrganizationId],
    queryFn: () => apiRequest("/contracts/categories"),
    enabled: Boolean(open) && isAuthenticated && Boolean(activeOrganizationId),
  });

  const counterpartiesQuery = useQuery({
    queryKey: ["counterparties-options", activeOrganizationId],
    queryFn: () => apiRequest("/counterparties?page_size=100"),
    enabled: Boolean(open) && isAuthenticated && Boolean(activeOrganizationId),
  });

  const allOrgs = useMemo(
    () => counterpartiesQuery.data?.items || [],
    [counterpartiesQuery.data]
  );

  // Client's own organization is always the fixed internal party
  const clientInternalOrg = useMemo(() => {
    const internals = allOrgs.filter((cp) => cp.organization_type === "internal");
    return (
      internals.find(
        (cp) =>
          activeOrganization?.name &&
          cp.legal_name?.toLowerCase() === activeOrganization.name.toLowerCase()
      ) ||
      internals[0] ||
      allOrgs.find(
        (cp) =>
          activeOrganization?.name &&
          cp.legal_name?.toLowerCase() === activeOrganization.name.toLowerCase()
      ) ||
      null
    );
  }, [allOrgs, activeOrganization]);

  const effectiveInternalPartyId = clientInternalOrg?.id || details.internal_party_id || "";

  const internalContactsQuery = useQuery({
    queryKey: ["int-contacts-picker", activeOrganizationId, effectiveInternalPartyId],
    queryFn: () => apiRequest(`/counterparties/${effectiveInternalPartyId}/contacts`),
    enabled: Boolean(open) && Boolean(effectiveInternalPartyId),
  });

  const contactsQuery = useQuery({
    queryKey: ["cp-contacts-picker", activeOrganizationId, details.counterparty_id],
    queryFn: () => apiRequest(`/counterparties/${details.counterparty_id}/contacts`),
    enabled: Boolean(open) && Boolean(details.counterparty_id),
  });

  const selectedTemplate = useMemo(
    () => (templatesQuery.data || []).find((t) => t.id === selectedTemplateId) || null,
    [templatesQuery.data, selectedTemplateId]
  );

  const templateFields = useMemo(
    () => selectedTemplate?.current_version?.variables_schema || [],
    [selectedTemplate]
  );

  const visibleSteps = selectedTemplate
    ? ["Template", "Details", "Fields", "Review"]
    : ["Template", "Details", "Review"];
  const stepName = visibleSteps[step] || "Template";

  function resetAll() {
    setStep(0);
    setTemplateSearch("");
    setSelectedTemplateId("");
    setDraftFormat("docx");
    setDetails({
      title: "",
      description: "",
      category_id: "",
      internal_party_id: "",
      counterparty_id: "",
      contract_value: "",
      currency: "INR",
      effective_date: "",
      expiry_date: "",
      governing_law: "",
      signing_placement_mode: "footer",
    });
    setFieldValues({});
    setFieldError("");
    setShowNewContact(false);
    setSelectedContactId("");
    setShowNewInternalContact(false);
    setSelectedInternalContactId("");
  }

  function resolveFieldValue(key) {
    if (fieldValues[key] !== undefined) return fieldValues[key];
    if (key === "contract_title") return details.title;
    if (key === "contract_value") return details.contract_value;
    if (key === "currency") return details.currency;
    if (key === "effective_date") return details.effective_date;
    if (key === "expiry_date") return details.expiry_date;
    if (key === "governing_law") return details.governing_law;
    if (key === "party_name") return activeOrganization?.name || "";
    return "";
  }

  async function resolveOrCreateInternalOrgId() {
    if (effectiveInternalPartyId) return effectiveInternalPartyId;
    const legalName = activeOrganization?.name || "Internal Organization";
    const created = await apiRequest("/counterparties", {
      method: "POST",
      body: JSON.stringify({
        legal_name: legalName,
        organization_type: "internal",
        ignore_duplicate_warning: true,
      }),
    });
    await queryClient.invalidateQueries({ queryKey: ["counterparties-options"] });
    await queryClient.invalidateQueries({ queryKey: ["counterparties"] });
    setDetails((d) => ({ ...d, internal_party_id: created.id }));
    return created.id;
  }

  async function handleSaveInternalContact() {
    if (
      !newInternalContact.full_name.trim() ||
      !newInternalContact.email.trim() ||
      !newInternalContact.phone.trim()
    ) {
      notify({ title: "Name, email, and mobile are required", tone: "danger" });
      return;
    }
    setSavingInternalContact(true);
    try {
      const orgId = await resolveOrCreateInternalOrgId();
      const created = await apiRequest(`/counterparties/${orgId}/contacts`, {
        method: "POST",
        body: JSON.stringify({
          full_name: newInternalContact.full_name.trim(),
          email: newInternalContact.email.trim(),
          phone: newInternalContact.phone.trim(),
          contact_type: "signatory",
          is_authorized_signatory: newInternalContact.is_authorized_signatory,
        }),
      });
      await queryClient.invalidateQueries({
        queryKey: ["int-contacts-picker", activeOrganizationId, orgId],
      });
      setSelectedInternalContactId(created.id);
      setNewInternalContact({
        full_name: "",
        email: "",
        phone: "",
        is_authorized_signatory: true,
      });
      setShowNewInternalContact(false);
      notify({ title: "Internal signatory added", tone: "success" });
    } catch (err) {
      notify({ title: "Could not add contact", description: err.message, tone: "danger" });
    } finally {
      setSavingInternalContact(false);
    }
  }

  async function handleSaveContact() {
    if (
      !newContact.full_name.trim() ||
      !newContact.email.trim() ||
      !newContact.phone.trim()
    ) {
      notify({ title: "Name, email, and mobile are required", tone: "danger" });
      return;
    }
    setSavingContact(true);
    try {
      const created = await apiRequest(`/counterparties/${details.counterparty_id}/contacts`, {
        method: "POST",
        body: JSON.stringify({
          full_name: newContact.full_name.trim(),
          email: newContact.email.trim(),
          phone: newContact.phone.trim(),
          contact_type: "signatory",
          is_authorized_signatory: newContact.is_authorized_signatory,
        }),
      });
      await queryClient.invalidateQueries({
        queryKey: ["cp-contacts-picker", activeOrganizationId, details.counterparty_id],
      });
      setSelectedContactId(created.id);
      setNewContact({ full_name: "", email: "", phone: "", is_authorized_signatory: true });
      setShowNewContact(false);
      notify({ title: "Contact added", tone: "success" });
    } catch (err) {
      notify({ title: "Could not add contact", description: err.message, tone: "danger" });
    } finally {
      setSavingContact(false);
    }
  }

  async function handleCreate() {
    if (!details.title.trim()) {
      notify({ title: "Contract title is required", tone: "danger" });
      return;
    }
    if (!details.counterparty_id) {
      notify({ title: "Select an external party organization", tone: "danger" });
      return;
    }
    setSubmitting(true);
    const internalOrgId = await resolveOrCreateInternalOrgId().catch((err) => {
      notify({
        title: "Could not resolve internal organization",
        description: err.message,
        tone: "danger",
      });
      return null;
    });
    if (!internalOrgId) {
      setSubmitting(false);
      return;
    }
    const parties = [
      {
        counterparty_id: internalOrgId,
        party_role: "internal",
        is_primary: false,
      },
      {
        counterparty_id: details.counterparty_id,
        party_role: "vendor",
        is_primary: true,
      },
    ];
    const contacts = [];
    if (selectedInternalContactId) {
      contacts.push({
        counterparty_contact_id: selectedInternalContactId,
        role_in_contract: "internal_signatory",
      });
    }
    if (selectedContactId) {
      contacts.push({
        counterparty_contact_id: selectedContactId,
        role_in_contract: "signatory",
      });
    }

    const resolvedVars = {};
    if (selectedTemplate) {
      for (const f of templateFields) {
        const val = resolveFieldValue(f.key);
        if (val !== undefined && val !== "") resolvedVars[f.key] = val;
      }
    }

    setSubmitting(true);
    try {
      const created = await apiRequest("/contracts", {
        method: "POST",
        body: JSON.stringify({
          title: details.title.trim(),
          description: details.description.trim() || null,
          category_id: details.category_id || null,
          contract_value: details.contract_value ? Number(details.contract_value) : null,
          currency: details.currency || "INR",
          effective_date: details.effective_date || null,
          expiry_date: details.expiry_date || null,
          governing_law: details.governing_law || null,
          signing_placement_mode: details.signing_placement_mode || "footer",
          parties,
          contacts,
          template_id: selectedTemplateId || null,
          template_variables: resolvedVars,
          generate_draft_format: draftFormat,
        }),
      });
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      onOpenChange(false);
      resetAll();
      notify({ title: "Contract created", tone: "success" });
      router.push(`/contracts/${created.id}`);
    } catch (err) {
      notify({ title: "Could not create contract", description: err.message, tone: "danger" });
    } finally {
      setSubmitting(false);
    }
  }

  function handleNext() {
    if (stepName === "Details") {
      if (!details.title.trim()) {
        notify({ title: "Enter a contract title", tone: "danger" });
        return;
      }
      if (!details.counterparty_id) {
        notify({ title: "Select an external party organization", tone: "danger" });
        return;
      }
    }
    if (stepName === "Fields") {
      const missing = templateFields.filter(
        (f) => f.required && !String(resolveFieldValue(f.key) || "").trim()
      );
      if (missing.length > 0) {
        setFieldError(
          `Required fields missing: ${missing.map((m) => m.label || m.key).join(", ")}`
        );
        return;
      }
      setFieldError("");
    }
    setStep((s) => Math.min(visibleSteps.length - 1, s + 1));
  }

  return (
    <Modal
      open={open}
      onCancel={() => {
        onOpenChange(false);
        resetAll();
      }}
      title="Create Contract"
      width={760}
      closeIcon={<X size={16} />}
      footer={
        <div style={{ display: "flex", justifyContent: "space-between", width: "100%" }}>
          <div>
            {step > 0 ? (
              <Button onClick={() => setStep((s) => s - 1)}>Back</Button>
            ) : null}
          </div>
          <Space>
            <Button
              onClick={() => {
                onOpenChange(false);
                resetAll();
              }}
            >
              Cancel
            </Button>
            {step < visibleSteps.length - 1 ? (
              <Button type="primary" onClick={handleNext}>
                Next
              </Button>
            ) : (
              <Button type="primary" loading={submitting} onClick={handleCreate}>
                Create Contract
              </Button>
            )}
          </Space>
        </div>
      }
    >
      <Steps
        size="small"
        current={step}
        items={visibleSteps.map((label) => ({ title: label }))}
        style={{ marginBottom: 20, marginTop: 8 }}
      />

      {stepName === "Template" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Input
            allowClear
            placeholder="Search templates..."
            prefix={<Search size={14} style={{ color: "var(--cl-text-muted)" }} />}
            value={templateSearch}
            onChange={(e) => setTemplateSearch(e.target.value)}
          />
          <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 360, overflowY: "auto" }}>
            <button
              type="button"
              onClick={() => setSelectedTemplateId("")}
              style={{
                textAlign: "left",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "10px 14px",
                borderRadius: 6,
                cursor: "pointer",
                border:
                  selectedTemplateId === ""
                    ? "1px solid var(--cl-primary)"
                    : "1px solid var(--cl-border)",
                background:
                  selectedTemplateId === "" ? "var(--cl-primary-subtle)" : "var(--cl-surface)",
                color: "var(--cl-text)",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                <FileText size={15} /> Start with a blank contract
              </span>
              {selectedTemplateId === "" ? <Check size={15} style={{ color: "var(--cl-primary)" }} /> : null}
            </button>

            {(templatesQuery.data || []).map((t) => {
              const selected = selectedTemplateId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSelectedTemplateId(t.id);
                    if (!details.category_id && t.category_id) {
                      setDetails((d) => ({ ...d, category_id: t.category_id }));
                    }
                  }}
                  style={{
                    textAlign: "left",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    padding: "10px 14px",
                    borderRadius: 6,
                    cursor: "pointer",
                    border: selected
                      ? "1px solid var(--cl-primary)"
                      : "1px solid var(--cl-border)",
                    background: selected ? "var(--cl-primary-subtle)" : "var(--cl-surface)",
                    color: "var(--cl-text)",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 500, fontSize: 13 }}>
                      {t.name}{" "}
                      <span className="font-mono-meta" style={{ color: "var(--cl-text-muted)" }}>
                        v{t.current_version?.version_number || 1}
                      </span>
                    </div>
                    {t.description ? (
                      <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                        {t.description}
                      </div>
                    ) : null}
                  </div>
                  <StatusBadge tone="neutral">
                    {String(t.template_format || "docx").toUpperCase()}
                  </StatusBadge>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {stepName === "Details" ? (
        <Row gutter={[12, 14]}>
          <Col span={24}>
            <FormField label="Contract title" htmlFor="wiz-title" required>
              <Input
                id="wiz-title"
                value={details.title}
                onChange={(e) => setDetails((d) => ({ ...d, title: e.target.value }))}
                placeholder="Master Services Agreement"
              />
            </FormField>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="Contract type" htmlFor="wiz-cat">
              <Select
                id="wiz-cat"
                style={{ width: "100%" }}
                value={details.category_id}
                onChange={(val) => setDetails((d) => ({ ...d, category_id: val }))}
                options={[
                  { value: "", label: "Default" },
                  ...(categoriesQuery.data || []).map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            </FormField>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="Expiry date" htmlFor="wiz-exp">
              <Input
                id="wiz-exp"
                type="date"
                value={details.expiry_date}
                onChange={(e) => setDetails((d) => ({ ...d, expiry_date: e.target.value }))}
              />
            </FormField>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="Internal party (fixed)" htmlFor="wiz-int-party" required>
              <Input
                id="wiz-int-party"
                readOnly
                value={
                  clientInternalOrg?.legal_name ||
                  activeOrganization?.name ||
                  "Your Organization"
                }
                style={{
                  background: "var(--cl-surface-subtle)",
                  color: "var(--cl-text)",
                  fontWeight: 500,
                }}
              />
            </FormField>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="External party organization" htmlFor="wiz-cp" required>
              <Space.Compact style={{ width: "100%" }}>
                <Select
                  id="wiz-cp"
                  showSearch
                  optionFilterProp="label"
                  style={{ width: "100%" }}
                  value={details.counterparty_id}
                  onChange={(val) => {
                    setDetails((d) => ({ ...d, counterparty_id: val }));
                    setSelectedContactId("");
                    setShowNewContact(false);
                  }}
                  options={[
                    { value: "", label: "Select organization..." },
                    ...allOrgs
                      .filter((cp) => cp.organization_type !== "internal")
                      .map((cp) => ({ value: cp.id, label: cp.legal_name })),
                  ]}
                />
                <Button onClick={() => setAddOrgOpen(true)}>Add Org</Button>
              </Space.Compact>
            </FormField>
          </Col>

          <Col span={24}>
            <div
              style={{
                border: "1px solid var(--cl-border)",
                borderRadius: 6,
                padding: 12,
                background: "var(--cl-surface-subtle)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 8,
                }}
              >
                <span style={{ fontWeight: 600, fontSize: 12 }}>
                  Internal signatory (signs on behalf of{" "}
                  {clientInternalOrg?.legal_name || activeOrganization?.name || "your org"})
                </span>
                <Button
                  size="small"
                  onClick={() => setShowNewInternalContact((v) => !v)}
                >
                  {showNewInternalContact ? "Cancel" : "Add Contact"}
                </Button>
              </div>
              <Select
                style={{ width: "100%" }}
                value={selectedInternalContactId}
                onChange={setSelectedInternalContactId}
                options={[
                  { value: "", label: "Select existing internal signatory..." },
                  ...(internalContactsQuery.data || []).map((c) => ({
                    value: c.id,
                    label: `${c.full_name} (${c.email || "—"} · ${c.phone || "—"})${
                      c.is_authorized_signatory ? " — Authorized Signatory" : ""
                    }`,
                  })),
                ]}
              />

              {showNewInternalContact ? (
                <Row gutter={[8, 8]} style={{ marginTop: 10 }}>
                  <Col xs={24} md={8}>
                    <Input
                      placeholder="Full name *"
                      value={newInternalContact.full_name}
                      onChange={(e) =>
                        setNewInternalContact((c) => ({ ...c, full_name: e.target.value }))
                      }
                    />
                  </Col>
                  <Col xs={24} md={8}>
                    <Input
                      type="email"
                      placeholder="Email *"
                      value={newInternalContact.email}
                      onChange={(e) =>
                        setNewInternalContact((c) => ({ ...c, email: e.target.value }))
                      }
                    />
                  </Col>
                  <Col xs={24} md={8}>
                    <Input
                      placeholder="Mobile number *"
                      value={newInternalContact.phone}
                      onChange={(e) =>
                        setNewInternalContact((c) => ({ ...c, phone: e.target.value }))
                      }
                    />
                  </Col>
                  <Col span={24}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <Checkbox
                        checked={newInternalContact.is_authorized_signatory}
                        onChange={(e) =>
                          setNewInternalContact((c) => ({
                            ...c,
                            is_authorized_signatory: e.target.checked,
                          }))
                        }
                      >
                        Authorized signatory
                      </Checkbox>
                      <Button
                        type="primary"
                        size="small"
                        loading={savingInternalContact}
                        onClick={handleSaveInternalContact}
                      >
                        Save Contact
                      </Button>
                    </div>
                  </Col>
                </Row>
              ) : null}
            </div>
          </Col>

          {details.counterparty_id ? (
            <Col span={24}>
              <div
                style={{
                  border: "1px solid var(--cl-border)",
                  borderRadius: 6,
                  padding: 12,
                  background: "var(--cl-surface-subtle)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 8,
                  }}
                >
                  <span style={{ fontWeight: 600, fontSize: 12 }}>External party contact</span>
                  <Button size="small" onClick={() => setShowNewContact((v) => !v)}>
                    {showNewContact ? "Cancel" : "Add Contact"}
                  </Button>
                </div>
                <Select
                  style={{ width: "100%" }}
                  value={selectedContactId}
                  onChange={setSelectedContactId}
                  options={[
                    { value: "", label: "Select existing contact..." },
                    ...(contactsQuery.data || []).map((c) => ({
                      value: c.id,
                      label: `${c.full_name} (${c.email})${
                        c.is_authorized_signatory ? " — Authorized Signatory" : ""
                      }`,
                    })),
                  ]}
                />

                {showNewContact ? (
                  <Row gutter={[8, 8]} style={{ marginTop: 10 }}>
                    <Col xs={24} md={8}>
                      <Input
                        placeholder="Full name *"
                        value={newContact.full_name}
                        onChange={(e) =>
                          setNewContact((c) => ({ ...c, full_name: e.target.value }))
                        }
                      />
                    </Col>
                    <Col xs={24} md={8}>
                      <Input
                        type="email"
                        placeholder="Email *"
                        value={newContact.email}
                        onChange={(e) =>
                          setNewContact((c) => ({ ...c, email: e.target.value }))
                        }
                      />
                    </Col>
                    <Col xs={24} md={8}>
                      <Input
                        placeholder="Mobile number *"
                        value={newContact.phone}
                        onChange={(e) =>
                          setNewContact((c) => ({ ...c, phone: e.target.value }))
                        }
                      />
                    </Col>
                    <Col span={24}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <Checkbox
                          checked={newContact.is_authorized_signatory}
                          onChange={(e) =>
                            setNewContact((c) => ({
                              ...c,
                              is_authorized_signatory: e.target.checked,
                            }))
                          }
                        >
                          Authorized signatory
                        </Checkbox>
                        <Button
                          type="primary"
                          size="small"
                          loading={savingContact}
                          onClick={handleSaveContact}
                        >
                          Save Contact
                        </Button>
                      </div>
                    </Col>
                  </Row>
                ) : null}
              </div>
            </Col>
          ) : null}

          <Col xs={24} md={8}>
            <FormField label="Value" htmlFor="wiz-val">
              <Input
                id="wiz-val"
                type="number"
                step="0.01"
                value={details.contract_value}
                onChange={(e) =>
                  setDetails((d) => ({ ...d, contract_value: e.target.value }))
                }
              />
            </FormField>
          </Col>
          <Col xs={24} md={8}>
            <FormField label="Currency" htmlFor="wiz-cur">
              <Select
                id="wiz-cur"
                style={{ width: "100%" }}
                value={details.currency}
                onChange={(val) => setDetails((d) => ({ ...d, currency: val }))}
                options={["INR", "USD", "EUR", "GBP"].map((c) => ({ value: c, label: c }))}
              />
            </FormField>
          </Col>
          <Col xs={24} md={8}>
            <FormField label="Effective date" htmlFor="wiz-eff">
              <Input
                id="wiz-eff"
                type="date"
                value={details.effective_date}
                onChange={(e) =>
                  setDetails((d) => ({ ...d, effective_date: e.target.value }))
                }
              />
            </FormField>
          </Col>
          <Col span={24}>
            <FormField label="Description" htmlFor="wiz-desc">
              <Input.TextArea
                id="wiz-desc"
                rows={2}
                value={details.description}
                onChange={(e) =>
                  setDetails((d) => ({ ...d, description: e.target.value }))
                }
              />
            </FormField>
          </Col>
        </Row>
      ) : null}

      {stepName === "Fields" ? (
        <Row gutter={[12, 14]}>
          {fieldError ? (
            <Col span={24}>
              <Alert type="error" showIcon title={fieldError} />
            </Col>
          ) : null}
          {templateFields.length === 0 ? (
            <Col span={24} style={{ fontSize: 13, color: "var(--cl-text-muted)" }}>
              This template has no dynamic placeholders.
            </Col>
          ) : (
            templateFields.map((f) => (
              <Col key={f.key} xs={24} md={12}>
                <FormField
                  label={f.label || f.key}
                  htmlFor={`fld-${f.key}`}
                  required={Boolean(f.required)}
                >
                  <Input
                    id={`fld-${f.key}`}
                    type={
                      f.type === "date" ? "date" : f.type === "number" ? "number" : "text"
                    }
                    value={resolveFieldValue(f.key)}
                    onChange={(e) =>
                      setFieldValues((prev) => ({ ...prev, [f.key]: e.target.value }))
                    }
                  />
                </FormField>
              </Col>
            ))
          )}
        </Row>
      ) : null}

      {stepName === "Review" ? (
        <Descriptions
          column={1}
          size="small"
          bordered
          items={[
            { key: "title", label: "Title", children: details.title || "—" },
            {
              key: "template",
              label: "Template",
              children: selectedTemplate?.name || "Blank document",
            },
            {
              key: "value",
              label: "Value",
              children: details.contract_value
                ? `${details.currency} ${details.contract_value}`
                : "—",
            },
            {
              key: "expiry",
              label: "Expiry date",
              children: details.expiry_date || "—",
            },
            {
              key: "stage",
              label: "Initial stage",
              children: <StatusBadge tone="neutral">Draft</StatusBadge>,
            },
          ]}
        />
      ) : null}

      <OrganizationFormModal
        open={addOrgOpen}
        onClose={() => setAddOrgOpen(false)}
        onSaved={(saved) => {
          queryClient.invalidateQueries({ queryKey: ["counterparties-options"] });
          queryClient.invalidateQueries({ queryKey: ["counterparties"] });
          if (saved?.id && saved.organization_type !== "internal") {
            setDetails((d) => ({ ...d, counterparty_id: saved.id }));
            setSelectedContactId("");
          }
        }}
      />
    </Modal>
  );
}
