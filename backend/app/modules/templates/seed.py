"""Tenant-isolated sample contract template seeder for Clausen.

Seeds the 5 sample DOCX templates stored in `backend/sample_templates/` into an
organization's Contract Templates library using the standard upload pipeline so
every template has real object-storage files, extracted placeholders, typed
required field definitions, and immutable version history.

CLI usage (inside backend container):
    python -m app.modules.templates.seed --email user@example.com
    python -m app.modules.templates.seed --org-id <organization-uuid>
"""

import argparse
import asyncio
from pathlib import Path
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory
from app.core.deps import TenantContext
from app.modules.auth.models import User
from app.modules.contracts.models import ContractCategory
from app.modules.organizations.models import Organization, OrganizationMembership
from app.modules.templates.models import Template, TemplateVersion
from app.modules.templates.schemas import TemplateItem
from app.modules.templates.service import DOCX_MIME, create_template_from_upload

SAMPLE_DIR = Path(__file__).resolve().parents[3] / "sample_templates"


def _field(
    key: str,
    label: str,
    field_type: str = "text",
    *,
    required: bool = False,
    options: list[str] | None = None,
    default: str | None = None,
    contract_field: str | None = None,
    description: str | None = None,
) -> dict[str, Any]:
    return {
        "key": key,
        "label": label,
        "type": field_type,
        "required": required,
        "options": options or [],
        "default": default,
        "contract_field": contract_field,
        "description": description,
    }


SAMPLE_TEMPLATES: list[dict[str, Any]] = [
    {
        "filename": "01_mutual_nda_sample.docx",
        "name": "Mutual Non Disclosure Agreement (Sample)",
        "description": (
            "Two-way confidentiality agreement covering permitted purpose, exclusions, "
            "compelled disclosure, survival term, and return or destruction of information."
        ),
        "category_slug": "nda",
        "fields": [
            _field(
                "contract_title", "Agreement Title", required=True, contract_field="contract_title"
            ),
            _field("provider_legal_name", "Party A Legal Name", "organization", required=True),
            _field("client_legal_name", "Party B Legal Name", "counterparty", required=True),
            _field(
                "effective_date",
                "Effective Date",
                "date",
                required=True,
                contract_field="effective_date",
            ),
            _field(
                "expiry_date", "Expiry Date", "date", required=True, contract_field="expiry_date"
            ),
            _field(
                "permitted_purpose",
                "Permitted Purpose",
                "textarea",
                required=True,
                default="Evaluating a potential business and technology partnership",
            ),
            _field(
                "confidentiality_term",
                "Confidentiality Survival Term",
                "select",
                required=True,
                options=["2 years", "3 years", "5 years", "7 years"],
                default="3 years",
            ),
            _field(
                "governing_law",
                "Governing Law",
                required=True,
                default="State of Delaware",
                contract_field="governing_law",
            ),
            _field("party_signatory_name", "Party A Signatory Name", required=True),
            _field(
                "party_signatory_title", "Party A Signatory Title", default="Authorized Signatory"
            ),
            _field("signatory_name", "Party B Signatory Name", required=True),
            _field(
                "counterparty_signatory_title",
                "Party B Signatory Title",
                default="Authorized Signatory",
            ),
        ],
    },
    {
        "filename": "02_master_services_agreement_sample.docx",
        "name": "Master Services Agreement (Sample)",
        "description": (
            "Framework agreement for ongoing professional services covering scope, payment terms, "
            "intellectual property, warranties, indemnification, liability cap, and termination."
        ),
        "category_slug": "msa",
        "fields": [
            _field(
                "contract_title", "Agreement Title", required=True, contract_field="contract_title"
            ),
            _field("provider_legal_name", "Service Provider Name", "organization", required=True),
            _field("client_legal_name", "Client Legal Name", "counterparty", required=True),
            _field(
                "effective_date",
                "Effective Date",
                "date",
                required=True,
                contract_field="effective_date",
            ),
            _field(
                "expiry_date", "Expiry Date", "date", required=True, contract_field="expiry_date"
            ),
            _field(
                "currency",
                "Currency",
                "select",
                required=True,
                options=["USD", "EUR", "GBP", "INR"],
                default="USD",
                contract_field="currency",
            ),
            _field(
                "contract_value",
                "Estimated Annual Value",
                "currency",
                required=True,
                contract_field="contract_value",
            ),
            _field(
                "payment_terms",
                "Payment Terms",
                "select",
                required=True,
                options=["Net 15", "Net 30", "Net 45", "Net 60"],
                default="Net 30",
            ),
            _field(
                "scope_summary",
                "Scope Summary",
                "textarea",
                required=True,
                default=(
                    "Advisory, implementation, and ongoing technical services "
                    "under executed Statements of Work"
                ),
            ),
            _field(
                "liability_cap",
                "Liability Cap",
                "text",
                required=True,
                default="fees paid in the preceding twelve (12) months",
            ),
            _field(
                "governing_law",
                "Governing Law",
                required=True,
                default="State of Delaware",
                contract_field="governing_law",
            ),
            _field("party_signatory_name", "Provider Signatory Name", required=True),
            _field(
                "party_signatory_title", "Provider Signatory Title", default="Authorized Signatory"
            ),
            _field("signatory_name", "Client Signatory Name", required=True),
            _field(
                "counterparty_signatory_title",
                "Client Signatory Title",
                default="Authorized Signatory",
            ),
        ],
    },
    {
        "filename": "03_software_development_agreement_sample.docx",
        "name": "Software Development Agreement (Sample)",
        "description": (
            "Custom software delivery contract with milestone table, acceptance criteria, "
            "change requests, source code ownership, confidentiality, and warranty support."
        ),
        "category_slug": "vendor",
        "fields": [
            _field(
                "contract_title",
                "Project Agreement Title",
                required=True,
                contract_field="contract_title",
            ),
            _field("provider_legal_name", "Developer Legal Name", "organization", required=True),
            _field("client_legal_name", "Client Legal Name", "counterparty", required=True),
            _field(
                "effective_date",
                "Start Date",
                "date",
                required=True,
                contract_field="effective_date",
            ),
            _field("milestone_1_date", "Milestone 1 Date (Discovery)", "date", required=True),
            _field("milestone_2_date", "Milestone 2 Date (Core Build)", "date", required=True),
            _field(
                "expiry_date",
                "Target Completion Date",
                "date",
                required=True,
                contract_field="expiry_date",
            ),
            _field(
                "currency",
                "Currency",
                "select",
                required=True,
                options=["USD", "EUR", "GBP", "INR"],
                default="USD",
                contract_field="currency",
            ),
            _field(
                "contract_value",
                "Total Project Fee",
                "currency",
                required=True,
                contract_field="contract_value",
            ),
            _field(
                "payment_terms",
                "Payment Terms",
                "select",
                required=True,
                options=["Net 15", "Net 30", "Net 45"],
                default="Net 30",
            ),
            _field(
                "project_scope",
                "Project Scope",
                "textarea",
                required=True,
                default=(
                    "Custom web application design, backend API development, "
                    "QA testing, and deployment handover"
                ),
            ),
            _field(
                "warranty_period",
                "Warranty Support Period",
                "select",
                required=True,
                options=["30 days", "60 days", "90 days"],
                default="60 days",
            ),
            _field(
                "governing_law",
                "Governing Law",
                required=True,
                default="State of California",
                contract_field="governing_law",
            ),
            _field("party_signatory_name", "Developer Signatory Name", required=True),
            _field(
                "party_signatory_title", "Developer Signatory Title", default="Authorized Signatory"
            ),
            _field("signatory_name", "Client Signatory Name", required=True),
            _field(
                "counterparty_signatory_title",
                "Client Signatory Title",
                default="Authorized Signatory",
            ),
        ],
    },
    {
        "filename": "04_saas_subscription_agreement_sample.docx",
        "name": "SaaS Subscription Agreement (Sample)",
        "description": (
            "Hosted software subscription terms covering plan access, billing, uptime target, "
            "acceptable use, data protection, suspension, termination, and renewal."
        ),
        "category_slug": "customer",
        "fields": [
            _field(
                "contract_title",
                "Order / Agreement Title",
                required=True,
                contract_field="contract_title",
            ),
            _field("provider_legal_name", "SaaS Provider Name", "organization", required=True),
            _field("client_legal_name", "Customer Legal Name", "counterparty", required=True),
            _field(
                "subscription_plan",
                "Subscription Plan",
                "select",
                required=True,
                options=["Starter", "Business", "Enterprise"],
                default="Business",
            ),
            _field(
                "effective_date",
                "Subscription Start Date",
                "date",
                required=True,
                contract_field="effective_date",
            ),
            _field(
                "expiry_date",
                "Subscription End Date",
                "date",
                required=True,
                contract_field="expiry_date",
            ),
            _field(
                "currency",
                "Currency",
                "select",
                required=True,
                options=["USD", "EUR", "GBP", "INR"],
                default="USD",
                contract_field="currency",
            ),
            _field(
                "contract_value",
                "Subscription Fee",
                "currency",
                required=True,
                contract_field="contract_value",
            ),
            _field(
                "payment_terms",
                "Payment Terms",
                "select",
                required=True,
                options=["Due on receipt", "Net 15", "Net 30"],
                default="Net 30",
            ),
            _field(
                "sla_uptime",
                "Service Availability Target",
                "select",
                required=True,
                options=["99.5%", "99.9%", "99.95%"],
                default="99.9%",
            ),
            _field(
                "renewal_terms",
                "Renewal Terms",
                "select",
                required=True,
                options=[
                    "Auto-renews annually unless cancelled 30 days before expiry",
                    "Auto-renews monthly unless cancelled 15 days before expiry",
                    "Manual renewal by mutual written order form",
                ],
                default="Auto-renews annually unless cancelled 30 days before expiry",
            ),
            _field(
                "governing_law",
                "Governing Law",
                required=True,
                default="State of Delaware",
                contract_field="governing_law",
            ),
            _field("party_signatory_name", "Provider Signatory Name", required=True),
            _field(
                "party_signatory_title", "Provider Signatory Title", default="Authorized Signatory"
            ),
            _field("signatory_name", "Customer Signatory Name", required=True),
            _field(
                "counterparty_signatory_title",
                "Customer Signatory Title",
                default="Authorized Signatory",
            ),
        ],
    },
    {
        "filename": "05_statement_of_work_sample.docx",
        "name": "Statement of Work (Sample)",
        "description": (
            "Project schedule referencing a parent MSA with objectives, deliverables table, "
            "milestones, resource responsibilities, fees, acceptance criteria, and change orders."
        ),
        "category_slug": "custom",
        "fields": [
            _field("contract_title", "SOW Title", required=True, contract_field="contract_title"),
            _field(
                "parent_agreement_ref",
                "Parent Agreement Reference",
                required=True,
                default="MSA-2026-001",
            ),
            _field("provider_legal_name", "Service Provider Name", "organization", required=True),
            _field("client_legal_name", "Client Legal Name", "counterparty", required=True),
            _field(
                "effective_date",
                "Start Date",
                "date",
                required=True,
                contract_field="effective_date",
            ),
            _field("milestone_date", "Primary Execution Milestone Date", "date", required=True),
            _field("expiry_date", "End Date", "date", required=True, contract_field="expiry_date"),
            _field(
                "currency",
                "Currency",
                "select",
                required=True,
                options=["USD", "EUR", "GBP", "INR"],
                default="USD",
                contract_field="currency",
            ),
            _field(
                "contract_value",
                "Total SOW Fees",
                "currency",
                required=True,
                contract_field="contract_value",
            ),
            _field(
                "payment_terms",
                "Payment Terms",
                "select",
                required=True,
                options=["Net 15", "Net 30", "Net 45"],
                default="Net 30",
            ),
            _field(
                "project_objectives",
                "Project Objectives",
                "textarea",
                required=True,
                default=(
                    "Implement workflow automation, reporting templates, "
                    "and user onboarding training"
                ),
            ),
            _field(
                "key_deliverables",
                "Key Deliverables",
                "textarea",
                required=True,
                default=(
                    "Configured environment, integration scripts, test summary, "
                    "and handover documentation"
                ),
            ),
            _field("client_contact_name", "Client Point of Contact", required=True),
            _field(
                "governing_law",
                "Governing Law",
                required=True,
                default="State of Delaware",
                contract_field="governing_law",
            ),
            _field("party_signatory_name", "Provider Signatory Name", required=True),
            _field(
                "party_signatory_title", "Provider Signatory Title", default="Authorized Signatory"
            ),
            _field("signatory_name", "Client Signatory Name", required=True),
            _field(
                "counterparty_signatory_title",
                "Client Signatory Title",
                default="Authorized Signatory",
            ),
        ],
    },
]


async def seed_sample_templates_for_org(
    db: AsyncSession, *, ctx: TenantContext
) -> list[TemplateItem]:
    """Idempotently seed all 5 sample DOCX templates into ctx.organization_id."""
    cat_rows = (
        await db.execute(
            select(ContractCategory.slug, ContractCategory.id).where(
                ContractCategory.organization_id == ctx.organization_id
            )
        )
    ).all()
    cat_by_slug = {slug: cid for slug, cid in cat_rows}

    existing_names = {
        name
        for name in (
            await db.execute(
                select(Template.name).where(
                    Template.organization_id == ctx.organization_id,
                    Template.archived_at.is_(None),
                )
            )
        )
        .scalars()
        .all()
    }

    created: list[TemplateItem] = []
    for spec in SAMPLE_TEMPLATES:
        if spec["name"] in existing_names:
            continue
        file_path = SAMPLE_DIR / spec["filename"]
        if not file_path.exists():
            raise FileNotFoundError(
                f"Sample template file missing: {file_path}. "
                "Run `python scripts/generate_sample_templates.py` first."
            )
        data = file_path.read_bytes()
        item = await create_template_from_upload(
            db,
            ctx=ctx,
            name=spec["name"],
            description=spec["description"],
            category_id=cat_by_slug.get(spec["category_slug"]),
            filename=spec["filename"],
            content_type=DOCX_MIME,
            data=data,
            change_note="Seeded sample template v1 (legal review required before signing)",
        )
        # Apply curated typed field definitions to the newly created v1 TemplateVersion
        if item.current_version:
            ver = await db.get(TemplateVersion, item.current_version.id)
            if ver and ver.organization_id == ctx.organization_id:
                ver.variables_schema = spec["fields"]
                await db.commit()
                item.current_version.variables_schema = spec["fields"]
        created.append(item)

    return created


async def _run_cli(org_id: str | None, email: str | None) -> None:
    async with async_session_factory() as db:
        user: User | None = None
        org: Organization | None = None
        if org_id:
            org = await db.get(Organization, UUID(org_id))
            if not org:
                raise SystemExit(f"Organization not found: {org_id}")
            membership = (
                await db.execute(
                    select(OrganizationMembership)
                    .where(
                        OrganizationMembership.organization_id == org.id,
                        OrganizationMembership.status == "active",
                    )
                    .limit(1)
                )
            ).scalar_one_or_none()
            if not membership:
                raise SystemExit(f"No active member found for organization: {org_id}")
            user = await db.get(User, membership.user_id)
        elif email:
            user = (
                await db.execute(select(User).where(User.email == email.strip().lower()))
            ).scalar_one_or_none()
            if not user:
                raise SystemExit(f"User not found: {email}")
            membership = (
                await db.execute(
                    select(OrganizationMembership)
                    .where(
                        OrganizationMembership.user_id == user.id,
                        OrganizationMembership.status == "active",
                    )
                    .limit(1)
                )
            ).scalar_one_or_none()
            if not membership:
                raise SystemExit(f"No active organization membership found for user: {email}")
            org = await db.get(Organization, membership.organization_id)
        else:
            raise SystemExit("Provide --org-id <uuid> or --email <user_email>")

        assert user is not None and org is not None
        ctx = TenantContext(
            user_id=user.id,
            organization_id=org.id,
            membership_id=membership.id,
            session_id=UUID(int=0),
            is_owner=bool(membership.is_owner),
            user=user,
            organization=org,
            membership=membership,
            ip_address=None,
            user_agent="clausen-seed-cli",
            request_id=None,
        )
        items = await seed_sample_templates_for_org(db, ctx=ctx)
        print(f"Organization '{org.name}' ({org.id}): seeded {len(items)} sample template(s).")
        for it in items:
            print(f"  - {it.name} ({it.id})")


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed Clausen sample DOCX contract templates")
    parser.add_argument("--org-id", default=None, help="Target organization UUID")
    parser.add_argument("--email", default=None, help="Email of an active org member")
    args = parser.parse_args()
    asyncio.run(_run_cli(args.org_id, args.email))


if __name__ == "__main__":
    main()
