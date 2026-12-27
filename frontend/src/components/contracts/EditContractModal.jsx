"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Checkbox, Col, Input, Modal, Row, Select, Space } from "antd";
import { FileText, Users, X } from "lucide-react";
import { FormField } from "@/components/form-field";
import { OrganizationFormModal } from "@/components/organizations/OrganizationFormModal";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

function toFormState(c) {
  if (!c) {
    return {
      title: "",
      description: "",
      category_id: "",
      internal_party_id: "",
      internal_contact_id: "",
      counterparty_id: "",
      counterparty_contact_id: "",
      contract_value: "",
      currency: "INR",
      effective_date: "",
      expiry_date: "",
      renewal_date: "",
      notice_period_days: "",
      auto_renew: false,
      governing_law: "",
      signing_placement_mode: "footer",
    };
  }
  const parties = c.parties || [];
  const contacts = c.contacts || [];
  const intParty = parties.find((p) => p.party_role === "internal");
  const extParty = parties.find((p) => p.party_role !== "internal");
  const intContact = contacts.find(
    (ct) =>
      ct.party_role === "internal" ||
      String(ct.role_in_contract || "").toLowerCase().includes("internal")
  );
  const extContact = contacts.find((ct) => ct !== intContact);

  return {
    title: c.title || "",
    description: c.description || "",
    category_id: c.category_id || "",
    internal_party_id: intParty?.counterparty_id || "",
    internal_contact_id: intContact?.counterparty_contact_id || "",
    counterparty_id: extParty?.counterparty_id || "",
    counterparty_contact_id: extContact?.counterparty_contact_id || "",
    contract_value: c.contract_value ?? "",
    currency: c.currency || "INR",
    effective_date: c.effective_date || "",
    expiry_date: c.expiry_date || "",
    renewal_date: c.renewal_date || "",
    notice_period_days: c.notice_period_days ?? "",
    auto_renew: Boolean(c.auto_renew),
    governing_law: c.governing_law || "",
    signing_placement_mode: c.signing_placement_mode || "footer",
  };
}

export function EditContractModal({ open, contract, onClose, onSaved }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId, activeOrganization } = useAuth();

  const [prevKey, setPrevKey] = useState(null);
  const currentKey = open && contract?.id ? `${contract.id}:${contract.updated_at || ""}` : null;
  const [form, setForm] = useState(() => toFormState(contract));
  const [saving, setSaving] = useState(false);

  const [addOrgOpen, setAddOrgOpen] = useState(false);
  const [showNewInt, setShowNewInt] = useState(false);
  const [newInt, setNewInt] = useState({ full_name: "", email: "", phone: "" });
  const [savingInt, setSavingInt] = useState(false);

  const [showNewCp, setShowNewCp] = useState(false);
  const [newCp, setNewCp] = useState({ full_name: "", email: "", phone: "" });
  const [savingCp, setSavingCp] = useState(false);

  if (currentKey !== prevKey) {
    setPrevKey(currentKey);
    if (open && contract) {
      setForm(toFormState(contract));
      setShowNewInt(false);
      setShowNewCp(false);
    }
  }

  const categoriesQuery = useQuery({
    queryKey: ["contract-categories", activeOrganizationId],
    queryFn: () => apiRequest("/contracts/categories"),
    enabled: Boolean(open) && isAuthenticated && Boolean(activeOrganizationId),
  });

  const orgsQuery = useQuery({
    queryKey: ["counterparties-options", activeOrganizationId],
    queryFn: () => apiRequest("/counterparties?page_size=100"),
    enabled: Boolean(open) && isAuthenticated && Boolean(activeOrganizationId),
  });

  const allOrgs = useMemo(() => orgsQuery.data?.items || [], [orgsQuery.data]);
  const clientInternalOrg = useMemo(() => {
    const internals = allOrgs.filter((cp) => cp.organization_type === "internal");
    return (
      internals.find(
        (cp) =>
          activeOrganization?.name &&
          cp.legal_name?.toLowerCase() === activeOrganization.name.toLowerCase()
      ) ||
      internals[0] ||
      allOrgs.find((cp) => cp.id === form.internal_party_id) ||
      null
    );
  }, [allOrgs, activeOrganization, form.internal_party_id]);

  const effectiveInternalPartyId = clientInternalOrg?.id || form.internal_party_id || "";

  const internalContactsQuery = useQuery({
    queryKey: ["edit-int-contacts", activeOrganizationId, effectiveInternalPartyId],
    queryFn: () => apiRequest(`/counterparties/${effectiveInternalPartyId}/contacts`),
    enabled: Boolean(open) && Boolean(effectiveInternalPartyId),
  });

  const cpContactsQuery = useQuery({
    queryKey: ["edit-cp-contacts", activeOrganizationId, form.counterparty_id],
    queryFn: () => apiRequest(`/counterparties/${form.counterparty_id}/contacts`),
    enabled: Boolean(open) && Boolean(form.counterparty_id),
  });

  async function resolveOrCreateInternalOrgId() {
    if (effectiveInternalPartyId) return effectiveInternalPartyId;
    const created = await apiRequest("/counterparties", {
      method: "POST",
      body: JSON.stringify({
        legal_name: activeOrganization?.name || "Internal Organization",
        organization_type: "internal",
        ignore_duplicate_warning: true,
      }),
    });
    await queryClient.invalidateQueries({ queryKey: ["counterparties-options"] });
    await queryClient.invalidateQueries({ queryKey: ["counterparties"] });
    setForm((f) => ({ ...f, internal_party_id: created.id }));
    return created.id;
  }

  async function handleAddContact(kind) {
    const draft = kind === "internal" ? newInt : newCp;
    if (!draft.full_name.trim() || !draft.email.trim() || !draft.phone.trim()) {
      notify({ title: "Name, email, and mobile are required", tone: "danger" });
      return;
    }
    const setBusy = kind === "internal" ? setSavingInt : setSavingCp;
    setBusy(true);
    try {
      const targetOrgId =
        kind === "internal"
          ? await resolveOrCreateInternalOrgId()
          : form.counterparty_id;
      const created = await apiRequest(`/counterparties/${targetOrgId}/contacts`, {
        method: "POST",
        body: JSON.stringify({
          full_name: draft.full_name.trim(),
          email: draft.email.trim(),
          phone: draft.phone.trim(),
          contact_type: "signatory",
          is_authorized_signatory: true,
        }),
      });
      await queryClient.invalidateQueries({
        queryKey: [
          kind === "internal" ? "edit-int-contacts" : "edit-cp-contacts",
          activeOrganizationId,
          targetOrgId,
        ],
      });
      if (kind === "internal") {
        setForm((f) => ({ ...f, internal_contact_id: created.id }));
        setNewInt({ full_name: "", email: "", phone: "" });
        setShowNewInt(false);
      } else {
        setForm((f) => ({ ...f, counterparty_contact_id: created.id }));
        setNewCp({ full_name: "", email: "", phone: "" });
        setShowNewCp(false);
      }
      notify({ title: "Contact added", tone: "success" });
    } catch (err) {
      notify({ title: "Could not add contact", description: err.message, tone: "danger" });
    } finally {
      setBusy(false);
    }
  }

  async function syncPartyAndContactChanges(internalOrgId) {
    const existingParties = contract.parties || [];
    const existingContacts = contract.contacts || [];

    const oldIntParty = existingParties.find((p) => p.party_role === "internal");
    const oldExtParty = existingParties.find((p) => p.party_role !== "internal");
    const oldIntContact = existingContacts.find(
      (ct) =>
        ct.party_role === "internal" ||
        String(ct.role_in_contract || "").toLowerCase().includes("internal")
    );
    const oldExtContact = existingContacts.find((ct) => ct !== oldIntContact);

    if ((oldIntParty?.counterparty_id || "") !== (internalOrgId || "")) {
      if (oldIntParty) {
        await apiRequest(`/contracts/${contract.id}/parties/${oldIntParty.id}`, {
          method: "DELETE",
        });
      }
      if (internalOrgId) {
        await apiRequest(`/contracts/${contract.id}/parties`, {
          method: "POST",
          body: JSON.stringify({
            counterparty_id: internalOrgId,
            party_role: "internal",
            is_primary: false,
          }),
        });
      }
    }

    if ((oldExtParty?.counterparty_id || "") !== (form.counterparty_id || "")) {
      if (oldExtParty) {
        await apiRequest(`/contracts/${contract.id}/parties/${oldExtParty.id}`, {
          method: "DELETE",
        });
      }
      if (form.counterparty_id) {
        await apiRequest(`/contracts/${contract.id}/parties`, {
          method: "POST",
          body: JSON.stringify({
            counterparty_id: form.counterparty_id,
            party_role: "vendor",
            is_primary: true,
          }),
        });
      }
    }

    if ((oldIntContact?.counterparty_contact_id || "") !== (form.internal_contact_id || "")) {
      if (oldIntContact) {
        await apiRequest(`/contracts/${contract.id}/contacts/${oldIntContact.id}`, {
          method: "DELETE",
        });
      }
      if (form.internal_contact_id) {
        await apiRequest(`/contracts/${contract.id}/contacts`, {
          method: "POST",
          body: JSON.stringify({
            counterparty_contact_id: form.internal_contact_id,
            role_in_contract: "internal_signatory",
          }),
        });
      }
    }

    if ((oldExtContact?.counterparty_contact_id || "") !== (form.counterparty_contact_id || "")) {
      if (oldExtContact) {
        await apiRequest(`/contracts/${contract.id}/contacts/${oldExtContact.id}`, {
          method: "DELETE",
        });
      }
      if (form.counterparty_contact_id) {
        await apiRequest(`/contracts/${contract.id}/contacts`, {
          method: "POST",
          body: JSON.stringify({
            counterparty_contact_id: form.counterparty_contact_id,
            role_in_contract: "signatory",
          }),
        });
      }
    }
  }

  async function handleSave() {
    if (!form.title.trim()) {
      notify({ title: "Contract title is required", tone: "danger" });
      return;
    }
    if (!form.counterparty_id) {
      notify({ title: "Select a counterparty organization", tone: "danger" });
      return;
    }
    setSaving(true);
    try {
      const internalOrgId = await resolveOrCreateInternalOrgId();
      const updated = await apiRequest(`/contracts/${contract.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: form.title.trim(),
          description: form.description.trim() || null,
          ...(form.category_id ? { category_id: form.category_id } : {}),
          contract_value:
            form.contract_value === "" || form.contract_value === null
              ? null
              : Number(form.contract_value),
          currency: form.currency || "INR",
          effective_date: form.effective_date || null,
          expiry_date: form.expiry_date || null,
          renewal_date: form.renewal_date || null,
          notice_period_days:
            form.notice_period_days === "" || form.notice_period_days === null
              ? null
              : Number(form.notice_period_days),
          auto_renew: Boolean(form.auto_renew),
          governing_law: form.governing_law.trim() || null,
          signing_placement_mode: form.signing_placement_mode || "footer",
        }),
      });
      await syncPartyAndContactChanges(internalOrgId);
      notify({ title: "Contract updated", tone: "success" });
      if (onSaved) onSaved(updated);
      onClose();
    } catch (err) {
      notify({
        title: "Could not update contract",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setSaving(false);
    }
  }

  const internalDisplayName =
    clientInternalOrg?.legal_name || activeOrganization?.name || "Your Organization";

  return (
    <>
      <Modal
        open={open}
        onCancel={onClose}
        title="Edit Contract"
        closeIcon={<X size={16} />}
        onOk={handleSave}
        okText="Save Changes"
        confirmLoading={saving}
        width={720}
      >
        <Row gutter={[12, 14]} style={{ paddingTop: 4 }}>
          <Col span={24}>
            <FormField label="Title" htmlFor="ec-title" required>
              <Input
                id="ec-title"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              />
            </FormField>
          </Col>
          <Col span={24}>
            <FormField label="Description" htmlFor="ec-desc">
              <Input.TextArea
                id="ec-desc"
                rows={2}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              />
            </FormField>
          </Col>

          <Col span={24}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                paddingTop: 14,
                marginTop: 4,
                borderTop: "1px solid var(--cl-border-subtle)",
                fontSize: 13,
                fontWeight: 600,
                letterSpacing: "-0.01em",
                color: "var(--cl-text)",
              }}
            >
              <Users size={14} strokeWidth={1.85} style={{ color: "var(--cl-primary)" }} />
              <span>Parties & Signatories</span>
            </div>
          </Col>

          <Col xs={24} md={12}>
            <FormField label="Internal Party (fixed)" htmlFor="ec-int-party" required>
              <Input
                id="ec-int-party"
                readOnly
                value={internalDisplayName}
                style={{
                  background: "var(--cl-surface-subtle)",
                  color: "var(--cl-text)",
                  fontWeight: 500,
                }}
              />
            </FormField>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="Counterparty Organization" htmlFor="ec-cp-party" required>
              <Space.Compact style={{ width: "100%" }}>
                <Select
                  id="ec-cp-party"
                  showSearch
                  optionFilterProp="label"
                  style={{ width: "100%" }}
                  value={form.counterparty_id || undefined}
                  placeholder="Select counterparty..."
                  onChange={(val) =>
                    setForm((f) => ({
                      ...f,
                      counterparty_id: val || "",
                      counterparty_contact_id: "",
                    }))
                  }
                  options={allOrgs
                    .filter((o) => o.organization_type !== "internal")
                    .map((o) => ({ value: o.id, label: o.legal_name }))}
                />
                <Button onClick={() => setAddOrgOpen(true)}>Add Org</Button>
              </Space.Compact>
            </FormField>
          </Col>

          <Col xs={24} md={12}>
            <div
              style={{
                border: "1px solid var(--cl-border)",
                borderRadius: 6,
                padding: 10,
                background: "var(--cl-surface-subtle)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 6,
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 600 }}>Internal Signatory</span>
                <Button size="small" onClick={() => setShowNewInt((v) => !v)}>
                  {showNewInt ? "Cancel" : "Add Contact"}
                </Button>
              </div>
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                style={{ width: "100%" }}
                value={form.internal_contact_id || undefined}
                placeholder="Select internal signatory..."
                onChange={(val) =>
                  setForm((f) => ({ ...f, internal_contact_id: val || "" }))
                }
                options={(internalContactsQuery.data || []).map((c) => ({
                  value: c.id,
                  label: `${c.full_name} (${c.email || "—"} · ${c.phone || "—"})`,
                }))}
              />
              {showNewInt ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
                  <Input
                    size="small"
                    placeholder="Full name *"
                    value={newInt.full_name}
                    onChange={(e) => setNewInt((d) => ({ ...d, full_name: e.target.value }))}
                  />
                  <Input
                    size="small"
                    type="email"
                    placeholder="Email *"
                    value={newInt.email}
                    onChange={(e) => setNewInt((d) => ({ ...d, email: e.target.value }))}
                  />
                  <Input
                    size="small"
                    placeholder="Mobile number *"
                    value={newInt.phone}
                    onChange={(e) => setNewInt((d) => ({ ...d, phone: e.target.value }))}
                  />
                  <Button
                    type="primary"
                    size="small"
                    loading={savingInt}
                    onClick={() => handleAddContact("internal")}
                  >
                    Save Contact
                  </Button>
                </div>
              ) : null}
            </div>
          </Col>

          <Col xs={24} md={12}>
            <div
              style={{
                border: "1px solid var(--cl-border)",
                borderRadius: 6,
                padding: 10,
                background: "var(--cl-surface-subtle)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 6,
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 600 }}>Counterparty Signatory</span>
                <Button
                  size="small"
                  disabled={!form.counterparty_id}
                  onClick={() => setShowNewCp((v) => !v)}
                >
                  {showNewCp ? "Cancel" : "Add Contact"}
                </Button>
              </div>
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                style={{ width: "100%" }}
                disabled={!form.counterparty_id}
                value={form.counterparty_contact_id || undefined}
                placeholder="Select counterparty signatory..."
                onChange={(val) =>
                  setForm((f) => ({ ...f, counterparty_contact_id: val || "" }))
                }
                options={(cpContactsQuery.data || []).map((c) => ({
                  value: c.id,
                  label: `${c.full_name} (${c.email || "—"} · ${c.phone || "—"})`,
                }))}
              />
              {showNewCp ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
                  <Input
                    size="small"
                    placeholder="Full name *"
                    value={newCp.full_name}
                    onChange={(e) => setNewCp((d) => ({ ...d, full_name: e.target.value }))}
                  />
                  <Input
                    size="small"
                    type="email"
                    placeholder="Email *"
                    value={newCp.email}
                    onChange={(e) => setNewCp((d) => ({ ...d, email: e.target.value }))}
                  />
                  <Input
                    size="small"
                    placeholder="Mobile number *"
                    value={newCp.phone}
                    onChange={(e) => setNewCp((d) => ({ ...d, phone: e.target.value }))}
                  />
                  <Button
                    type="primary"
                    size="small"
                    loading={savingCp}
                    onClick={() => handleAddContact("counterparty")}
                  >
                    Save Contact
                  </Button>
                </div>
              ) : null}
            </div>
          </Col>

          <Col span={24}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                paddingTop: 14,
                marginTop: 4,
                borderTop: "1px solid var(--cl-border-subtle)",
                fontSize: 13,
                fontWeight: 600,
                letterSpacing: "-0.01em",
                color: "var(--cl-text)",
              }}
            >
              <FileText size={14} strokeWidth={1.85} style={{ color: "var(--cl-primary)" }} />
              <span>Commercial Terms & Dates</span>
            </div>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="Contract Type" htmlFor="ec-cat">
              <Select
                id="ec-cat"
                style={{ width: "100%" }}
                value={form.category_id || undefined}
                onChange={(val) => setForm((f) => ({ ...f, category_id: val }))}
                options={(categoriesQuery.data || []).map((c) => ({
                  value: c.id,
                  label: c.name,
                }))}
              />
            </FormField>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="Governing Law" htmlFor="ec-law">
              <Input
                id="ec-law"
                placeholder="e.g. Laws of India"
                value={form.governing_law}
                onChange={(e) => setForm((f) => ({ ...f, governing_law: e.target.value }))}
              />
            </FormField>
          </Col>
          <Col xs={24} md={8}>
            <FormField label="Value" htmlFor="ec-val">
              <Input
                id="ec-val"
                type="number"
                step="0.01"
                value={form.contract_value}
                onChange={(e) => setForm((f) => ({ ...f, contract_value: e.target.value }))}
              />
            </FormField>
          </Col>
          <Col xs={24} md={6}>
            <FormField label="Currency" htmlFor="ec-cur">
              <Select
                id="ec-cur"
                style={{ width: "100%" }}
                value={form.currency}
                onChange={(val) => setForm((f) => ({ ...f, currency: val }))}
                options={["INR", "USD", "EUR", "GBP"].map((c) => ({
                  value: c,
                  label: c,
                }))}
              />
            </FormField>
          </Col>
          <Col xs={24} md={10}>
            <FormField label="Signing Placement" htmlFor="ec-sign">
              <Select
                id="ec-sign"
                style={{ width: "100%" }}
                value={form.signing_placement_mode}
                onChange={(val) =>
                  setForm((f) => ({ ...f, signing_placement_mode: val }))
                }
                options={[
                  { value: "footer", label: "Footer signing" },
                  { value: "custom", label: "Custom drag & drop placement" },
                ]}
              />
            </FormField>
          </Col>
          <Col xs={24} md={8}>
            <FormField label="Effective Date" htmlFor="ec-eff">
              <Input
                id="ec-eff"
                type="date"
                value={form.effective_date}
                onChange={(e) => setForm((f) => ({ ...f, effective_date: e.target.value }))}
              />
            </FormField>
          </Col>
          <Col xs={24} md={8}>
            <FormField label="Expiry Date" htmlFor="ec-exp">
              <Input
                id="ec-exp"
                type="date"
                value={form.expiry_date}
                onChange={(e) => setForm((f) => ({ ...f, expiry_date: e.target.value }))}
              />
            </FormField>
          </Col>
          <Col xs={24} md={8}>
            <FormField label="Renewal Date" htmlFor="ec-ren">
              <Input
                id="ec-ren"
                type="date"
                value={form.renewal_date}
                onChange={(e) => setForm((f) => ({ ...f, renewal_date: e.target.value }))}
              />
            </FormField>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="Notice Period (days)" htmlFor="ec-notice">
              <Input
                id="ec-notice"
                type="number"
                min="0"
                value={form.notice_period_days}
                onChange={(e) =>
                  setForm((f) => ({ ...f, notice_period_days: e.target.value }))
                }
              />
            </FormField>
          </Col>
          <Col xs={24} md={12} style={{ display: "flex", alignItems: "flex-end", paddingBottom: 6 }}>
            <Checkbox
              checked={form.auto_renew}
              onChange={(e) => setForm((f) => ({ ...f, auto_renew: e.target.checked }))}
            >
              Auto renew agreement
            </Checkbox>
          </Col>
        </Row>
      </Modal>

      <OrganizationFormModal
        open={addOrgOpen}
        onClose={() => setAddOrgOpen(false)}
        onSaved={(saved) => {
          queryClient.invalidateQueries({ queryKey: ["counterparties-options"] });
          queryClient.invalidateQueries({ queryKey: ["counterparties"] });
          if (saved?.id && saved.organization_type !== "internal") {
            setForm((f) => ({
              ...f,
              counterparty_id: saved.id,
              counterparty_contact_id: "",
            }));
          }
        }}
      />
    </>
  );
}
