"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Breadcrumb, Card } from "antd";
import { SignaturePlacementEditor } from "@/components/contracts/SignaturePlacementEditor";
import { PageHeader } from "@/components/page-header";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function SigningPlacementPage({ params }) {
  const { id } = use(params);
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { activeOrganizationId } = useAuth();

  const [sigMode, setSigMode] = useState(null);
  const [sigFields, setSigFields] = useState(null);
  const [saving, setSaving] = useState(false);

  const contractQuery = useQuery({
    queryKey: ["contract", activeOrganizationId, id],
    queryFn: () => apiRequest(`/contracts/${id}`),
    enabled: Boolean(activeOrganizationId),
  });

  const docsQuery = useQuery({
    queryKey: ["contract-documents", activeOrganizationId, id],
    queryFn: () => apiRequest(`/documents?contract_id=${id}`),
    enabled: Boolean(activeOrganizationId),
  });

  const contract = contractQuery.data;
  const primaryDoc = (docsQuery.data?.items || []).find(
    (d) => d.id === contract?.primary_document_id
  );

  return (
    <div>
      <PageHeader
        title="Signing Placement"
        subtitle={contract ? `${contract.contract_number} — ${contract.title}` : ""}
        breadcrumb={
          <Breadcrumb
            items={[
              { title: <Link href="/contracts">Contracts</Link> },
              {
                title: (
                  <Link href={`/contracts/${id}`}>
                    {contract?.contract_number || "Contract"}
                  </Link>
                ),
              },
              { title: "Signing Placement" },
            ]}
          />
        }
      />

      {contract ? (
        <Card>
          <SignaturePlacementEditor
            mode={sigMode ?? (contract.signing_placement_mode || "footer")}
            fields={sigFields ?? (contract.signature_fields || [])}
            onModeChange={setSigMode}
            onFieldsChange={setSigFields}
            saving={saving}
            documentId={contract.primary_document_id}
            versionId={primaryDoc?.current_version_id || null}
            documentMime={primaryDoc?.current_version?.mime_type || ""}
            documentFilename={primaryDoc?.current_version?.original_filename || ""}
            onSave={async () => {
              setSaving(true);
              try {
                await apiRequest(`/contracts/${id}`, {
                  method: "PATCH",
                  body: JSON.stringify({
                    signing_placement_mode:
                      sigMode ?? (contract.signing_placement_mode || "footer"),
                    signature_fields: sigFields ?? (contract.signature_fields || []),
                  }),
                });
                queryClient.invalidateQueries({
                  queryKey: ["contract", activeOrganizationId, id],
                });
                notify({ title: "Signing placement saved", tone: "success" });
              } catch (err) {
                notify({
                  title: "Could not save placement",
                  description: err.message,
                  tone: "danger",
                });
              } finally {
                setSaving(false);
              }
            }}
          />
        </Card>
      ) : null}
    </div>
  );
}
