"use client";

import { useState } from "react";
import { Col, Input, Modal, Row, Select } from "antd";
import { X } from "lucide-react";
import { FormField } from "@/components/form-field";
import { useToast } from "@/components/toast-provider";
import { apiRequest } from "@/services/apiClient";

const EMPTY_FORM = {
  legal_name: "",
  trade_name: "",
  organization_type: "vendor",
  industry: "",
  country_code: "",
  website: "",
  registration_number: "",
  gstin: "",
  pan: "",
  status: "active",
  notes: "",
};

function toFormState(org) {
  if (!org) return { ...EMPTY_FORM };
  return {
    legal_name: org.legal_name || "",
    trade_name: org.trade_name || "",
    organization_type: org.organization_type || "vendor",
    industry: org.industry || "",
    country_code: org.country_code || "",
    website: org.website || "",
    registration_number: org.registration_number || "",
    gstin: org.gstin || "",
    pan: org.pan || "",
    status: org.status || "active",
    notes: org.notes || "",
  };
}

export function OrganizationFormModal({
  open,
  organization = null,
  onClose,
  onSaved,
}) {
  const { notify } = useToast();
  const isEdit = Boolean(organization?.id);

  const [prevKey, setPrevKey] = useState(null);
  const currentKey = open ? `${organization?.id || "new"}` : null;
  const [form, setForm] = useState(() => toFormState(organization));
  const [saving, setSaving] = useState(false);

  if (currentKey !== prevKey) {
    setPrevKey(currentKey);
    if (open) {
      setForm(toFormState(organization));
    }
  }

  async function handleSave() {
    if (!form.legal_name.trim()) {
      notify({ title: "Enter a legal name", tone: "danger" });
      return;
    }
    const cc = form.country_code.trim().toUpperCase();
    if (cc && cc.length !== 2) {
      notify({
        title: "Country code must be 2 letters (e.g. IN, US, GB)",
        tone: "danger",
      });
      return;
    }

    const payload = {
      legal_name: form.legal_name.trim(),
      trade_name: form.trade_name.trim() || null,
      organization_type: form.organization_type,
      industry: form.industry.trim() || null,
      country_code: cc || null,
      website: form.website.trim() || null,
      registration_number: form.registration_number.trim() || null,
      gstin: form.gstin.trim() || null,
      pan: form.pan.trim() || null,
      status: form.status || "active",
      notes: form.notes.trim() || null,
    };

    setSaving(true);
    try {
      const saved = isEdit
        ? await apiRequest(`/counterparties/${organization.id}`, {
            method: "PATCH",
            body: JSON.stringify(payload),
          })
        : await apiRequest("/counterparties", {
            method: "POST",
            body: JSON.stringify(payload),
          });
      notify({
        title: isEdit ? "Organization updated" : "Organization created",
        tone: "success",
      });
      if (onSaved) onSaved(saved);
      onClose();
    } catch (err) {
      notify({
        title: isEdit ? "Could not update organization" : "Could not create organization",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={isEdit ? "Edit Organization" : "Add Organization"}
      closeIcon={<X size={16} />}
      onOk={handleSave}
      okText={isEdit ? "Save Changes" : "Save Organization"}
      confirmLoading={saving}
      width={640}
    >
      <Row gutter={[12, 14]} style={{ paddingTop: 4 }}>
        <Col xs={24} md={12}>
          <FormField label="Legal Name" htmlFor="org-legal-name" required>
            <Input
              id="org-legal-name"
              value={form.legal_name}
              onChange={(e) => setForm((f) => ({ ...f, legal_name: e.target.value }))}
            />
          </FormField>
        </Col>
        <Col xs={24} md={12}>
          <FormField label="Trade Name" htmlFor="org-trade-name">
            <Input
              id="org-trade-name"
              value={form.trade_name}
              onChange={(e) => setForm((f) => ({ ...f, trade_name: e.target.value }))}
            />
          </FormField>
        </Col>
        <Col xs={24} md={8}>
          <FormField label="Type" htmlFor="org-type">
            <Select
              id="org-type"
              style={{ width: "100%" }}
              value={form.organization_type}
              onChange={(val) => setForm((f) => ({ ...f, organization_type: val }))}
              options={[
                { value: "vendor", label: "Vendor" },
                { value: "client", label: "Client" },
                { value: "partner", label: "Partner" },
                { value: "internal", label: "Internal Party" },
              ]}
            />
          </FormField>
        </Col>
        <Col xs={24} md={8}>
          <FormField label="Status" htmlFor="org-status">
            <Select
              id="org-status"
              style={{ width: "100%" }}
              value={form.status}
              onChange={(val) => setForm((f) => ({ ...f, status: val }))}
              options={[
                { value: "active", label: "Active" },
                { value: "inactive", label: "Inactive" },
              ]}
            />
          </FormField>
        </Col>
        <Col xs={24} md={8}>
          <FormField label="Country Code" htmlFor="org-country" hint="2 letters (e.g. IN)">
            <Input
              id="org-country"
              maxLength={2}
              placeholder="IN"
              className="font-mono-meta"
              value={form.country_code}
              onChange={(e) => setForm((f) => ({ ...f, country_code: e.target.value }))}
            />
          </FormField>
        </Col>
        <Col xs={24} md={12}>
          <FormField label="Industry" htmlFor="org-industry">
            <Input
              id="org-industry"
              value={form.industry}
              onChange={(e) => setForm((f) => ({ ...f, industry: e.target.value }))}
            />
          </FormField>
        </Col>
        <Col xs={24} md={12}>
          <FormField label="Website" htmlFor="org-website">
            <Input
              id="org-website"
              placeholder="https://company.com"
              value={form.website}
              onChange={(e) => setForm((f) => ({ ...f, website: e.target.value }))}
            />
          </FormField>
        </Col>
        <Col xs={24} md={8}>
          <FormField label="Registration No." htmlFor="org-reg">
            <Input
              id="org-reg"
              value={form.registration_number}
              onChange={(e) =>
                setForm((f) => ({ ...f, registration_number: e.target.value }))
              }
            />
          </FormField>
        </Col>
        <Col xs={24} md={8}>
          <FormField label="GSTIN" htmlFor="org-gstin">
            <Input
              id="org-gstin"
              className="font-mono-meta"
              value={form.gstin}
              onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value }))}
            />
          </FormField>
        </Col>
        <Col xs={24} md={8}>
          <FormField label="PAN" htmlFor="org-pan">
            <Input
              id="org-pan"
              className="font-mono-meta"
              value={form.pan}
              onChange={(e) => setForm((f) => ({ ...f, pan: e.target.value }))}
            />
          </FormField>
        </Col>
        <Col span={24}>
          <FormField label="Notes" htmlFor="org-notes">
            <Input.TextArea
              id="org-notes"
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </FormField>
        </Col>
      </Row>
    </Modal>
  );
}
