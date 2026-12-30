const ACTION_LABELS = {
  // Contract lifecycle
  "contract.created": "Created contract",
  "contract.updated": "Updated contract details",
  "contract.status.transitioned": "Changed contract stage",
  "contract.duplicated": "Duplicated contract",
  "contract.amended": "Created amendment",
  "contract.renewed": "Created renewal",
  "contract.archived": "Archived contract",
  "contract.stopped": "Stopped contract",
  "contract.terminated": "Terminated contract",
  "contract.party.added": "Added organization to contract",
  "contract.party.removed": "Removed organization from contract",
  "contract.appendices.updated": "Updated PDF appendix order",
  "contract.follower.added": "Added follower",
  "contract.contact.added": "Added contact to contract",
  "contract.contact.removed": "Removed contact from contract",
  "contract.signing_placement.updated": "Updated signature placement",

  // Documents & WebDAV
  "document.created": "Created document",
  "document.uploaded": "Uploaded document",
  "document.updated": "Updated document details",
  "document.version.uploaded": "Uploaded new document version",
  "document.version.downloaded": "Downloaded document",
  "document.version.restored": "Restored earlier document version",
  "document.version.stage_updated": "Updated draft stage",
  "document.version.webdav_saved": "Saved edits from Word / LibreOffice",
  "document.stamp_paper.uploaded": "Uploaded stamp paper PDF",
  "document.final_agreement.built": "Built final agreement PDF",
  "document.webdav.opened": "Opened document in Word / LibreOffice",
  "document.webdav.locked": "Locked document for desktop editing",
  "document.webdav.unlocked": "Released desktop editing lock",
  "document.comment.created": "Added comment",
  "document.comment.resolved": "Resolved comment",

  // Templates
  "template.created": "Created template",
  "template.uploaded": "Uploaded template file",
  "template.updated": "Updated template details",
  "template.version.uploaded": "Uploaded new template version",
  "template.archived": "Archived template",
  "template.restored": "Restored template",
  "template.webdav.opened": "Opened template in Word / LibreOffice",
  "template.webdav.saved": "Saved template update from Word / LibreOffice",
  "template.document.generated": "Generated draft from template",

  // Signatures & Counterparty Portal
  "signature.request.sent": "Sent contract for signing",
  "signature.link_opened": "Opened secure signing link",
  "signature.otp_sent": "Sent email verification code",
  "signature.otp_verified": "Verified email code",
  "signature.signed": "Signed document",
  "signature.declined": "Declined to sign",
  "signature.completed": "All parties completed signing",
  "signature.reminded": "Sent signing reminder",
  "signature.approval_guard.overridden": "Overrode approval guard to send for signing",

  // Clause Deviations
  "clause.deviation.created": "Logged clause deviation",
  "clause.deviation.approved": "Approved clause deviation",
  "clause.deviation.rejected": "Rejected clause deviation",

  // Approvals & Workflows
  "approval.requested": "Submitted for approval",
  "approval.renotified": "Resent approval notification",
  "approval.approved": "Approved",
  "approval.revision_requested": "Requested revisions",
  "approval.rejected": "Rejected approval",
  "approval.delegated": "Delegated approval",
};

/**
 * Turn technical audit action keys (e.g. `document.version.downloaded`)
 * into clear, plain English labels for end users.
 */
export function formatActivityLabel(action) {
  if (!action) return "Updated record";
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  const words = String(action)
    .replace(/[._-]+/g, " ")
    .trim()
    .toLowerCase();
  if (!words) return "Updated record";
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Build a concise secondary detail string from audit metadata / states.
 */
export function formatActivityDetail(ev) {
  const after = ev?.after_state || {};
  const meta = ev?.metadata || {};
  const parts = [];

  if (after.version_number) parts.push(`v${after.version_number}`);
  if (after.filename) parts.push(after.filename);
  if (after.status) parts.push(String(after.status).replace(/_/g, " "));
  if (after.placement_mode) parts.push(`${after.placement_mode} placement`);
  if (Array.isArray(after.recipients) && after.recipients.length > 0) {
    parts.push(`To: ${after.recipients.join(", ")}`);
  }
  if (meta.reason) parts.push(`Reason: ${meta.reason}`);
  if (meta.approval_title) parts.push(meta.approval_title);
  if (meta.clause_title) parts.push(meta.clause_title);
  if (after.draft_stage) parts.push(String(after.draft_stage).replace(/_/g, " "));
  if (meta.comments) parts.push(`Remarks: ${meta.comments}`);
  if (meta.actor_job_title) parts.push(meta.actor_job_title);
  if (meta.party_role) {
    parts.push(meta.party_role === "internal" ? "Internal party" : "External party");
  }
  if (meta.signature_type) parts.push(`${meta.signature_type} signature`);
  if (after.to_status_name) {
    parts.push(
      after.from_status_name
        ? `${after.from_status_name} → ${after.to_status_name}`
        : after.to_status_name
    );
  }
  if (meta.version_number && !after.version_number) {
    parts.push(`v${meta.version_number}`);
  }
  return parts.join(" · ");
}
