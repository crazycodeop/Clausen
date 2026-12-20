import re
from datetime import UTC, date, datetime
from uuid import UUID

from sqlalchemy import delete, func, or_, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import TenantContext
from app.core.exceptions import AppError, ConflictError, NotFoundError
from app.core.pagination import PaginatedResponse, build_pagination
from app.modules.audit.models import AuditLog
from app.modules.audit.service import record_audit_log
from app.modules.contracts.models import (
    Contract,
    ContractCategory,
    ContractContact,
    ContractParty,
    ContractRelationship,
    ContractStatus,
    ContractStatusHistory,
    ContractStatusTransition,
    ContractTag,
    ContractTagAssignment,
)
from app.modules.contracts.schemas import (
    CategoryCreateRequest,
    CategoryItem,
    CategoryUpdateRequest,
    ContractContactInput,
    ContractContactItem,
    ContractCreateRequest,
    ContractItem,
    ContractLifecycleActionRequest,
    ContractPartyInput,
    ContractPartyItem,
    ContractRelationshipInput,
    ContractRelationshipItem,
    ContractStatusHistoryItem,
    ContractTransitionRequest,
    ContractUpdateRequest,
    StatusCreateRequest,
    StatusItem,
    StatusUpdateRequest,
    TransitionRuleInput,
    TransitionRuleItem,
)
from app.modules.counterparties.models import Counterparty, CounterpartyContact
from app.modules.organizations.models import Department
from app.modules.rbac.deps import ensure_resource_permission

DEFAULT_CATEGORIES = [
    ("NDA", "nda", "Non-Disclosure & Confidentiality Agreements"),
    ("MSA", "msa", "Master Services Agreements"),
    ("SLA", "sla", "Service Level Agreements"),
    ("Employment", "employment", "Employment & Contractor Agreements"),
    ("Vendor", "vendor", "Vendor & Procurement Contracts"),
    ("Customer", "customer", "Customer Sales & Order Forms"),
    ("Purchase", "purchase", "Purchase Orders & Supply Agreements"),
    ("Partnership", "partnership", "Channel & Strategic Partnerships"),
    ("Lease", "lease", "Real Estate & Equipment Leases"),
    ("Custom", "custom", "General / Custom Agreements"),
]

DEFAULT_STATUSES = [
    ("Draft", "draft", "draft", "neutral", 10, True),
    ("Internal Review", "internal_review", "review", "info", 20, False),
    ("Negotiation", "negotiation", "negotiation", "warning", 30, False),
    ("Approval", "approval", "approval", "warning", 40, False),
    ("Ready for Signature", "ready_for_signature", "signing", "info", 50, False),
    ("Active", "active", "active", "success", 60, False),
    ("Reopened", "reopened", "review", "warning", 70, False),
    ("Terminated", "terminated", "terminated", "danger", 80, False),
    ("Expired", "expired", "expired", "danger", 90, False),
    ("Archived", "archived", "archived", "neutral", 100, False),
]


def _slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")[:90] or "custom"


async def seed_contract_defaults(db: AsyncSession, *, organization_id: UUID) -> None:
    """Idempotently seed default contract categories and flexible lifecycle statuses."""
    existing_cats = {
        row
        for row in (
            await db.execute(
                select(ContractCategory.slug).where(
                    ContractCategory.organization_id == organization_id
                )
            )
        )
        .scalars()
        .all()
    }
    for name, slug, desc in DEFAULT_CATEGORIES:
        if slug not in existing_cats:
            db.add(
                ContractCategory(
                    organization_id=organization_id,
                    name=name,
                    slug=slug,
                    description=desc,
                    is_system=True,
                )
            )

    existing_statuses = {
        row
        for row in (
            await db.execute(
                select(ContractStatus.slug).where(ContractStatus.organization_id == organization_id)
            )
        )
        .scalars()
        .all()
    }
    for name, slug, sem_group, color, sort_order, is_default in DEFAULT_STATUSES:
        if slug not in existing_statuses:
            db.add(
                ContractStatus(
                    organization_id=organization_id,
                    name=name,
                    slug=slug,
                    semantic_group=sem_group,
                    color_token=color,
                    sort_order=sort_order,
                    is_default_initial=is_default,
                    enforce_explicit_transitions=False,
                )
            )

    await db.flush()


async def _allocate_contract_number(db: AsyncSession, organization_id: UUID) -> str:
    res = await db.execute(
        text(
            "UPDATE organizations "
            "SET contract_number_seq = contract_number_seq + 1 "
            "WHERE id = :org_id "
            "RETURNING contract_number_prefix, contract_number_seq"
        ),
        {"org_id": str(organization_id)},
    )
    row = res.first()
    if not row:
        raise NotFoundError("Organization not found.")
    prefix, seq = row[0], int(row[1])
    year = datetime.now(UTC).year
    return f"{prefix}-{year}-{seq:04d}"


async def _sync_contract_tags(
    db: AsyncSession, *, organization_id: UUID, contract_id: UUID, tags: list[str]
) -> None:
    await db.execute(
        delete(ContractTagAssignment).where(
            ContractTagAssignment.organization_id == organization_id,
            ContractTagAssignment.contract_id == contract_id,
        )
    )
    cleaned = [t.strip() for t in tags if t.strip()]
    for tag_name in dict.fromkeys(cleaned):
        tag = (
            await db.execute(
                select(ContractTag).where(
                    ContractTag.organization_id == organization_id,
                    func.lower(ContractTag.name) == tag_name.lower(),
                )
            )
        ).scalar_one_or_none()
        if not tag:
            tag = ContractTag(organization_id=organization_id, name=tag_name)
            db.add(tag)
            await db.flush()
        db.add(
            ContractTagAssignment(
                organization_id=organization_id,
                contract_id=contract_id,
                tag_id=tag.id,
            )
        )


async def _update_search_vector(db: AsyncSession, contract: Contract) -> None:
    content = " ".join(
        part
        for part in [
            contract.contract_number,
            contract.title,
            contract.description,
            contract.governing_law,
        ]
        if part
    )
    await db.execute(
        update(Contract)
        .where(Contract.id == contract.id)
        .values(search_vector=func.to_tsvector("english", content))
    )


async def _hydrate_contract_item(db: AsyncSession, contract: Contract) -> ContractItem:
    cat = await db.get(ContractCategory, contract.category_id)
    st = await db.get(ContractStatus, contract.status_id)

    party_rows = (
        await db.execute(
            select(ContractParty, Counterparty.legal_name)
            .join(
                Counterparty,
                (Counterparty.id == ContractParty.counterparty_id)
                & (Counterparty.organization_id == ContractParty.organization_id),
            )
            .where(
                ContractParty.organization_id == contract.organization_id,
                ContractParty.contract_id == contract.id,
            )
        )
    ).all()

    contact_rows = (
        await db.execute(
            select(ContractContact, CounterpartyContact.full_name, CounterpartyContact.email)
            .join(
                CounterpartyContact,
                (CounterpartyContact.id == ContractContact.counterparty_contact_id)
                & (CounterpartyContact.organization_id == ContractContact.organization_id),
            )
            .where(
                ContractContact.organization_id == contract.organization_id,
                ContractContact.contract_id == contract.id,
            )
        )
    ).all()

    tag_names = list(
        (
            await db.execute(
                select(ContractTag.name)
                .join(
                    ContractTagAssignment,
                    (ContractTagAssignment.tag_id == ContractTag.id)
                    & (ContractTagAssignment.organization_id == ContractTag.organization_id),
                )
                .where(
                    ContractTagAssignment.organization_id == contract.organization_id,
                    ContractTagAssignment.contract_id == contract.id,
                )
                .order_by(ContractTag.name.asc())
            )
        )
        .scalars()
        .all()
    )

    source_template_name = None
    source_template_version_number = None
    if contract.template_id:
        from app.modules.templates.models import Template, TemplateVersion

        tmpl = await db.get(Template, contract.template_id)
        if tmpl:
            source_template_name = tmpl.name
        if contract.source_template_version_id:
            tver = await db.get(TemplateVersion, contract.source_template_version_id)
            if tver:
                source_template_version_number = tver.version_number

    return ContractItem(
        id=contract.id,
        organization_id=contract.organization_id,
        contract_number=contract.contract_number,
        title=contract.title,
        description=contract.description,
        category_id=contract.category_id,
        category_name=cat.name if cat else "Unknown",
        status_id=contract.status_id,
        status_name=st.name if st else "Unknown",
        status_semantic_group=st.semantic_group if st else "draft",
        status_color_token=st.color_token if st else "neutral",
        owner_user_id=contract.owner_user_id,
        department_id=contract.department_id,
        primary_document_id=contract.primary_document_id,
        template_id=contract.template_id,
        source_template_version_id=contract.source_template_version_id,
        source_template_name=source_template_name,
        source_template_version_number=source_template_version_number,
        contract_value=contract.contract_value,
        currency=contract.currency,
        effective_date=contract.effective_date,
        expiry_date=contract.expiry_date,
        renewal_date=contract.renewal_date,
        notice_period_days=contract.notice_period_days,
        auto_renew=contract.auto_renew,
        governing_law=contract.governing_law,
        risk_score=contract.risk_score,
        custom_metadata=contract.custom_metadata or {},
        parties=[
            ContractPartyItem(
                id=cp.id,
                counterparty_id=cp.counterparty_id,
                counterparty_name=name,
                party_role=cp.party_role,
                is_primary=cp.is_primary,
            )
            for cp, name in party_rows
        ],
        contacts=[
            ContractContactItem(
                id=cc.id,
                counterparty_contact_id=cc.counterparty_contact_id,
                full_name=full_name,
                email=email,
                role_in_contract=cc.role_in_contract,
            )
            for cc, full_name, email in contact_rows
        ],
        tags=tag_names,
        terminated_at=contract.terminated_at,
        archived_at=contract.archived_at,
        created_at=contract.created_at,
        updated_at=contract.updated_at,
    )


async def list_categories(db: AsyncSession, *, ctx: TenantContext) -> list[CategoryItem]:
    await seed_contract_defaults(db, organization_id=ctx.organization_id)
    await db.commit()
    rows = (
        (
            await db.execute(
                select(ContractCategory)
                .where(ContractCategory.organization_id == ctx.organization_id)
                .order_by(ContractCategory.name.asc())
            )
        )
        .scalars()
        .all()
    )
    return [
        CategoryItem(
            id=c.id,
            organization_id=c.organization_id,
            name=c.name,
            slug=c.slug,
            description=c.description,
            is_system=c.is_system,
            is_active=c.is_active,
        )
        for c in rows
    ]


async def create_category(
    db: AsyncSession, *, ctx: TenantContext, payload: CategoryCreateRequest
) -> CategoryItem:
    slug = _slugify(payload.name)
    exists = (
        await db.execute(
            select(ContractCategory.id).where(
                ContractCategory.organization_id == ctx.organization_id,
                ContractCategory.slug == slug,
            )
        )
    ).scalar_one_or_none()
    if exists:
        raise ConflictError("Contract category with this name already exists.")
    cat = ContractCategory(
        organization_id=ctx.organization_id,
        name=payload.name.strip(),
        slug=slug,
        description=payload.description,
        is_system=False,
    )
    db.add(cat)
    await db.commit()
    return CategoryItem(
        id=cat.id,
        organization_id=cat.organization_id,
        name=cat.name,
        slug=cat.slug,
        description=cat.description,
        is_system=cat.is_system,
        is_active=cat.is_active,
    )


async def update_category(
    db: AsyncSession, *, ctx: TenantContext, category_id: UUID, payload: CategoryUpdateRequest
) -> CategoryItem:
    cat = (
        await db.execute(
            select(ContractCategory).where(
                ContractCategory.id == category_id,
                ContractCategory.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not cat:
        raise NotFoundError("Category not found.")
    if payload.name is not None:
        cat.name = payload.name.strip()
    if payload.description is not None:
        cat.description = payload.description
    if payload.is_active is not None:
        cat.is_active = payload.is_active
    await db.commit()
    await db.refresh(cat)
    return CategoryItem(
        id=cat.id,
        organization_id=cat.organization_id,
        name=cat.name,
        slug=cat.slug,
        description=cat.description,
        is_system=cat.is_system,
        is_active=cat.is_active,
    )


async def list_statuses(db: AsyncSession, *, ctx: TenantContext) -> list[StatusItem]:
    await seed_contract_defaults(db, organization_id=ctx.organization_id)
    await db.commit()
    rows = (
        (
            await db.execute(
                select(ContractStatus)
                .where(ContractStatus.organization_id == ctx.organization_id)
                .order_by(ContractStatus.sort_order.asc(), ContractStatus.name.asc())
            )
        )
        .scalars()
        .all()
    )
    return [
        StatusItem(
            id=s.id,
            organization_id=s.organization_id,
            name=s.name,
            slug=s.slug,
            semantic_group=s.semantic_group,
            color_token=s.color_token,
            sort_order=s.sort_order,
            is_default_initial=s.is_default_initial,
            enforce_explicit_transitions=s.enforce_explicit_transitions,
            is_active=s.is_active,
        )
        for s in rows
    ]


async def create_status(
    db: AsyncSession, *, ctx: TenantContext, payload: StatusCreateRequest
) -> StatusItem:
    slug = _slugify(payload.name)
    exists = (
        await db.execute(
            select(ContractStatus.id).where(
                ContractStatus.organization_id == ctx.organization_id,
                ContractStatus.slug == slug,
            )
        )
    ).scalar_one_or_none()
    if exists:
        raise ConflictError("Status with this name already exists.")
    if payload.is_default_initial:
        await db.execute(
            update(ContractStatus)
            .where(ContractStatus.organization_id == ctx.organization_id)
            .values(is_default_initial=False)
        )
    st = ContractStatus(
        organization_id=ctx.organization_id,
        name=payload.name.strip(),
        slug=slug,
        semantic_group=payload.semantic_group,
        color_token=payload.color_token,
        sort_order=payload.sort_order,
        is_default_initial=payload.is_default_initial,
        enforce_explicit_transitions=payload.enforce_explicit_transitions,
    )
    db.add(st)
    await db.commit()
    return StatusItem(
        id=st.id,
        organization_id=st.organization_id,
        name=st.name,
        slug=st.slug,
        semantic_group=st.semantic_group,
        color_token=st.color_token,
        sort_order=st.sort_order,
        is_default_initial=st.is_default_initial,
        enforce_explicit_transitions=st.enforce_explicit_transitions,
        is_active=st.is_active,
    )


async def update_status(
    db: AsyncSession, *, ctx: TenantContext, status_id: UUID, payload: StatusUpdateRequest
) -> StatusItem:
    st = (
        await db.execute(
            select(ContractStatus).where(
                ContractStatus.id == status_id,
                ContractStatus.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not st:
        raise NotFoundError("Status not found.")
    if payload.is_default_initial:
        await db.execute(
            update(ContractStatus)
            .where(
                ContractStatus.organization_id == ctx.organization_id,
                ContractStatus.id != status_id,
            )
            .values(is_default_initial=False)
        )
    for field in (
        "name",
        "semantic_group",
        "color_token",
        "sort_order",
        "is_default_initial",
        "enforce_explicit_transitions",
        "is_active",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(st, field, val.strip() if isinstance(val, str) else val)
    await db.commit()
    await db.refresh(st)
    return StatusItem(
        id=st.id,
        organization_id=st.organization_id,
        name=st.name,
        slug=st.slug,
        semantic_group=st.semantic_group,
        color_token=st.color_token,
        sort_order=st.sort_order,
        is_default_initial=st.is_default_initial,
        enforce_explicit_transitions=st.enforce_explicit_transitions,
        is_active=st.is_active,
    )


async def reorder_statuses(
    db: AsyncSession, *, ctx: TenantContext, status_ids: list[UUID]
) -> list[StatusItem]:
    for idx, sid in enumerate(status_ids, start=1):
        await db.execute(
            update(ContractStatus)
            .where(ContractStatus.id == sid, ContractStatus.organization_id == ctx.organization_id)
            .values(sort_order=idx * 10)
        )
    await db.commit()
    return await list_statuses(db, ctx=ctx)


async def list_transitions(db: AsyncSession, *, ctx: TenantContext) -> list[TransitionRuleItem]:
    rows = (
        (
            await db.execute(
                select(ContractStatusTransition).where(
                    ContractStatusTransition.organization_id == ctx.organization_id
                )
            )
        )
        .scalars()
        .all()
    )
    return [
        TransitionRuleItem(
            id=r.id,
            from_status_id=r.from_status_id,
            to_status_id=r.to_status_id,
            requires_reason=r.requires_reason,
            required_permission_code=r.required_permission_code,
        )
        for r in rows
    ]


async def replace_transitions(
    db: AsyncSession, *, ctx: TenantContext, rules: list[TransitionRuleInput]
) -> list[TransitionRuleItem]:
    await db.execute(
        delete(ContractStatusTransition).where(
            ContractStatusTransition.organization_id == ctx.organization_id
        )
    )
    for r in rules:
        db.add(
            ContractStatusTransition(
                organization_id=ctx.organization_id,
                from_status_id=r.from_status_id,
                to_status_id=r.to_status_id,
                requires_reason=r.requires_reason,
                required_permission_code=r.required_permission_code,
            )
        )
    await db.commit()
    return await list_transitions(db, ctx=ctx)


async def list_contracts(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    q: str | None = None,
    status_id: UUID | None = None,
    category_id: UUID | None = None,
    owner_user_id: UUID | None = None,
    department_id: UUID | None = None,
    counterparty_id: UUID | None = None,
    tag: str | None = None,
    include_archived: bool = False,
    expiry_before: date | None = None,
    page: int = 1,
    page_size: int = 25,
) -> PaginatedResponse[ContractItem]:
    base = select(Contract).where(
        Contract.organization_id == ctx.organization_id,
        Contract.deleted_at.is_(None),
    )
    if not include_archived:
        base = base.where(Contract.archived_at.is_(None))
    if q:
        q_clean = q.strip()
        pattern = f"%{q_clean}%"
        base = base.where(
            or_(
                Contract.title.ilike(pattern),
                Contract.contract_number.ilike(pattern),
                Contract.description.ilike(pattern),
                Contract.search_vector.op("@@")(func.plainto_tsquery("english", q_clean)),
            )
        )
    if status_id:
        base = base.where(Contract.status_id == status_id)
    if category_id:
        base = base.where(Contract.category_id == category_id)
    if owner_user_id:
        base = base.where(Contract.owner_user_id == owner_user_id)
    if department_id:
        base = base.where(Contract.department_id == department_id)
    if counterparty_id:
        base = base.join(
            ContractParty,
            (ContractParty.contract_id == Contract.id)
            & (ContractParty.organization_id == Contract.organization_id),
        ).where(ContractParty.counterparty_id == counterparty_id)
    if tag:
        base = (
            base.join(
                ContractTagAssignment,
                (ContractTagAssignment.contract_id == Contract.id)
                & (ContractTagAssignment.organization_id == Contract.organization_id),
            )
            .join(ContractTag, ContractTag.id == ContractTagAssignment.tag_id)
            .where(func.lower(ContractTag.name) == tag.strip().lower())
        )
    if expiry_before:
        base = base.where(Contract.expiry_date <= expiry_before)

    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
    rows = (
        (
            await db.execute(
                base.order_by(Contract.updated_at.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        )
        .scalars()
        .all()
    )

    items = [await _hydrate_contract_item(db, c) for c in rows]
    return PaginatedResponse(items=items, pagination=build_pagination(page, page_size, int(total)))


async def create_contract(
    db: AsyncSession, *, ctx: TenantContext, payload: ContractCreateRequest
) -> ContractItem:
    await seed_contract_defaults(db, organization_id=ctx.organization_id)

    category_id = payload.category_id
    if category_id:
        cat = (
            await db.execute(
                select(ContractCategory).where(
                    ContractCategory.id == category_id,
                    ContractCategory.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if not cat:
            raise NotFoundError("Contract category not found.")
    else:
        cat = (
            await db.execute(
                select(ContractCategory)
                .where(ContractCategory.organization_id == ctx.organization_id)
                .order_by(ContractCategory.name.asc())
                .limit(1)
            )
        ).scalar_one()
        category_id = cat.id

    status_id = payload.status_id
    if status_id:
        st = (
            await db.execute(
                select(ContractStatus).where(
                    ContractStatus.id == status_id,
                    ContractStatus.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if not st:
            raise NotFoundError("Contract status not found.")
    else:
        st = (
            await db.execute(
                select(ContractStatus)
                .where(ContractStatus.organization_id == ctx.organization_id)
                .order_by(ContractStatus.is_default_initial.desc(), ContractStatus.sort_order.asc())
                .limit(1)
            )
        ).scalar_one()
        status_id = st.id

    if payload.department_id:
        dept = (
            await db.execute(
                select(Department).where(
                    Department.id == payload.department_id,
                    Department.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if not dept:
            raise NotFoundError("Department not found in this organization.")

    contract_number = await _allocate_contract_number(db, ctx.organization_id)
    contract = Contract(
        organization_id=ctx.organization_id,
        contract_number=contract_number,
        title=payload.title.strip(),
        description=payload.description,
        category_id=category_id,
        status_id=status_id,
        owner_user_id=payload.owner_user_id or ctx.user_id,
        department_id=payload.department_id,
        contract_value=payload.contract_value,
        currency=payload.currency.upper(),
        effective_date=payload.effective_date,
        expiry_date=payload.expiry_date,
        renewal_date=payload.renewal_date,
        notice_period_days=payload.notice_period_days,
        auto_renew=payload.auto_renew,
        governing_law=payload.governing_law,
        custom_metadata=payload.custom_metadata,
        created_by_user_id=ctx.user_id,
    )
    db.add(contract)
    await db.flush()

    for p in payload.parties:
        await add_party_to_contract(db, ctx=ctx, contract=contract, payload=p)
    for c in payload.contacts:
        await add_contact_to_contract(db, ctx=ctx, contract=contract, payload=c)
    if payload.tags:
        await _sync_contract_tags(
            db, organization_id=ctx.organization_id, contract_id=contract.id, tags=payload.tags
        )

    db.add(
        ContractStatusHistory(
            organization_id=ctx.organization_id,
            contract_id=contract.id,
            from_status_id=None,
            to_status_id=status_id,
            changed_by_user_id=ctx.user_id,
            reason="Initial creation",
        )
    )
    await _update_search_vector(db, contract)
    await record_audit_log(
        db,
        action="contract.created",
        resource_type="contract",
        resource_id=contract.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        request_id=ctx.request_id,
        after_state={"contract_number": contract.contract_number, "title": contract.title},
    )
    await db.commit()
    await db.refresh(contract)

    if payload.template_id:
        from app.modules.templates import service as tmpl_service
        from app.modules.templates.schemas import TemplateGenerateRequest

        await tmpl_service.generate_document_from_template(
            db,
            ctx=ctx,
            template_id=payload.template_id,
            payload=TemplateGenerateRequest(
                contract_id=contract.id,
                document_title=contract.title,
                output_format=payload.generate_draft_format,
                variables=payload.template_variables,
                strict_required=True,
            ),
        )
        await db.refresh(contract)

    return await _hydrate_contract_item(db, contract)


async def _get_contract_model(
    db: AsyncSession, *, ctx: TenantContext, contract_id: UUID, permission_code: str
) -> Contract:
    contract = (
        await db.execute(
            select(Contract).where(
                Contract.id == contract_id,
                Contract.organization_id == ctx.organization_id,
                Contract.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not contract:
        raise NotFoundError("Contract not found.")
    await ensure_resource_permission(
        db,
        ctx=ctx,
        permission_code=permission_code,
        resource_type="contract",
        resource_id=contract.id,
        resource_department_id=contract.department_id,
    )
    return contract


async def get_contract(db: AsyncSession, *, ctx: TenantContext, contract_id: UUID) -> ContractItem:
    contract = await _get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:read"
    )
    return await _hydrate_contract_item(db, contract)


async def update_contract(
    db: AsyncSession, *, ctx: TenantContext, contract_id: UUID, payload: ContractUpdateRequest
) -> ContractItem:
    contract = await _get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:write"
    )
    if payload.category_id is not None:
        cat = (
            await db.execute(
                select(ContractCategory).where(
                    ContractCategory.id == payload.category_id,
                    ContractCategory.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if not cat:
            raise NotFoundError("Contract category not found.")
        contract.category_id = cat.id
    if payload.department_id is not None:
        dept = (
            await db.execute(
                select(Department).where(
                    Department.id == payload.department_id,
                    Department.organization_id == ctx.organization_id,
                )
            )
        ).scalar_one_or_none()
        if not dept:
            raise NotFoundError("Department not found.")
        contract.department_id = dept.id

    for field in (
        "title",
        "description",
        "owner_user_id",
        "primary_document_id",
        "contract_value",
        "effective_date",
        "expiry_date",
        "renewal_date",
        "notice_period_days",
        "auto_renew",
        "governing_law",
        "risk_score",
        "custom_metadata",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(contract, field, val.strip() if isinstance(val, str) else val)
    if payload.currency is not None:
        contract.currency = payload.currency.upper()
    if payload.tags is not None:
        await _sync_contract_tags(
            db, organization_id=ctx.organization_id, contract_id=contract.id, tags=payload.tags
        )

    await _update_search_vector(db, contract)
    await record_audit_log(
        db,
        action="contract.updated",
        resource_type="contract",
        resource_id=contract.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
    )
    await db.commit()
    await db.refresh(contract)

    return await _hydrate_contract_item(db, contract)


async def delete_contract(db: AsyncSession, *, ctx: TenantContext, contract_id: UUID) -> None:
    contract = await _get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:delete"
    )
    contract.deleted_at = datetime.now(UTC)
    await record_audit_log(
        db,
        action="contract.deleted",
        resource_type="contract",
        resource_id=contract.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
    )
    await db.commit()


async def transition_contract_status(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    contract_id: UUID,
    payload: ContractTransitionRequest,
    workflow_instance_id: UUID | None = None,
) -> ContractItem:
    contract = await _get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:transition"
    )
    from_status = await db.get(ContractStatus, contract.status_id)
    target_status = (
        await db.execute(
            select(ContractStatus).where(
                ContractStatus.id == payload.target_status_id,
                ContractStatus.organization_id == ctx.organization_id,
                ContractStatus.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if not target_status:
        raise NotFoundError("Target contract status not found.")

    if from_status and from_status.enforce_explicit_transitions:
        rule = (
            await db.execute(
                select(ContractStatusTransition).where(
                    ContractStatusTransition.organization_id == ctx.organization_id,
                    ContractStatusTransition.from_status_id == from_status.id,
                    ContractStatusTransition.to_status_id == target_status.id,
                )
            )
        ).scalar_one_or_none()
        if not rule:
            raise AppError(
                f"Transition from '{from_status.name}' to '{target_status.name}' "
                "is blocked by explicit transition policy.",
                code="CONTRACT_TRANSITION_BLOCKED",
                status_code=400,
            )
        if rule.requires_reason and not (payload.reason and payload.reason.strip()):
            raise AppError(
                "A reason is required for this status transition.",
                code="TRANSITION_REASON_REQUIRED",
                status_code=422,
            )
        if rule.required_permission_code:
            await ensure_resource_permission(
                db,
                ctx=ctx,
                permission_code=rule.required_permission_code,
                resource_type="contract",
                resource_id=contract.id,
                resource_department_id=contract.department_id,
            )

    old_id = contract.status_id
    contract.status_id = target_status.id
    now = datetime.now(UTC)
    if target_status.semantic_group == "terminated":
        contract.terminated_at = now
    elif target_status.semantic_group == "archived":
        contract.archived_at = now
    else:
        contract.archived_at = None

    db.add(
        ContractStatusHistory(
            organization_id=ctx.organization_id,
            contract_id=contract.id,
            from_status_id=old_id,
            to_status_id=target_status.id,
            changed_by_user_id=ctx.user_id,
            workflow_instance_id=workflow_instance_id,
            reason=payload.reason,
        )
    )
    await record_audit_log(
        db,
        action="contract.status.transitioned",
        resource_type="contract",
        resource_id=contract.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        before_state={"status": from_status.name if from_status else None},
        after_state={"status": target_status.name, "reason": payload.reason},
    )
    await db.commit()
    await db.refresh(contract)

    return await _hydrate_contract_item(db, contract)


async def list_status_history(
    db: AsyncSession, *, ctx: TenantContext, contract_id: UUID
) -> list[ContractStatusHistoryItem]:
    await _get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:read"
    )
    rows = (
        (
            await db.execute(
                select(ContractStatusHistory)
                .where(
                    ContractStatusHistory.organization_id == ctx.organization_id,
                    ContractStatusHistory.contract_id == contract_id,
                )
                .order_by(ContractStatusHistory.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    status_names = {
        s.id: s.name
        for s in (
            await db.execute(
                select(ContractStatus).where(ContractStatus.organization_id == ctx.organization_id)
            )
        )
        .scalars()
        .all()
    }
    return [
        ContractStatusHistoryItem(
            id=h.id,
            from_status_id=h.from_status_id,
            from_status_name=status_names.get(h.from_status_id) if h.from_status_id else None,
            to_status_id=h.to_status_id,
            to_status_name=status_names.get(h.to_status_id, "Unknown"),
            changed_by_user_id=h.changed_by_user_id,
            reason=h.reason,
            created_at=h.created_at,
        )
        for h in rows
    ]


async def add_party_to_contract(
    db: AsyncSession, *, ctx: TenantContext, contract: Contract, payload: ContractPartyInput
) -> ContractPartyItem:
    cp = (
        await db.execute(
            select(Counterparty).where(
                Counterparty.id == payload.counterparty_id,
                Counterparty.organization_id == ctx.organization_id,
                Counterparty.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not cp:
        raise NotFoundError("Counterparty not found in this organization.")

    existing = (
        await db.execute(
            select(ContractParty).where(
                ContractParty.organization_id == ctx.organization_id,
                ContractParty.contract_id == contract.id,
                ContractParty.counterparty_id == cp.id,
            )
        )
    ).scalar_one_or_none()
    if existing:
        raise ConflictError("Counterparty is already linked to this contract.")

    link = ContractParty(
        organization_id=ctx.organization_id,
        contract_id=contract.id,
        counterparty_id=cp.id,
        party_role=payload.party_role,
        is_primary=payload.is_primary,
    )
    db.add(link)
    await db.flush()
    return ContractPartyItem(
        id=link.id,
        counterparty_id=cp.id,
        counterparty_name=cp.legal_name,
        party_role=link.party_role,
        is_primary=link.is_primary,
    )


async def add_contact_to_contract(
    db: AsyncSession, *, ctx: TenantContext, contract: Contract, payload: ContractContactInput
) -> ContractContactItem:
    contact = (
        await db.execute(
            select(CounterpartyContact).where(
                CounterpartyContact.id == payload.counterparty_contact_id,
                CounterpartyContact.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not contact:
        raise NotFoundError("Counterparty contact not found in this organization.")

    link = ContractContact(
        organization_id=ctx.organization_id,
        contract_id=contract.id,
        counterparty_contact_id=contact.id,
        role_in_contract=payload.role_in_contract,
    )
    db.add(link)
    await db.flush()
    return ContractContactItem(
        id=link.id,
        counterparty_contact_id=contact.id,
        full_name=contact.full_name,
        email=contact.email,
        role_in_contract=link.role_in_contract,
    )


async def duplicate_contract(
    db: AsyncSession, *, ctx: TenantContext, contract_id: UUID
) -> ContractItem:
    src = await get_contract(db, ctx=ctx, contract_id=contract_id)
    return await create_contract(
        db,
        ctx=ctx,
        payload=ContractCreateRequest(
            title=f"{src.title} (Copy)",
            description=src.description,
            category_id=src.category_id,
            department_id=src.department_id,
            contract_value=src.contract_value,
            currency=src.currency,
            notice_period_days=src.notice_period_days,
            auto_renew=src.auto_renew,
            governing_law=src.governing_law,
            custom_metadata=src.custom_metadata,
            parties=[
                ContractPartyInput(
                    counterparty_id=p.counterparty_id,
                    party_role=p.party_role,
                    is_primary=p.is_primary,
                )
                for p in src.parties
            ],
            tags=src.tags,
        ),
    )


async def add_relationship(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    contract_id: UUID,
    payload: ContractRelationshipInput,
) -> ContractRelationshipItem:
    parent = await _get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:write"
    )
    child = await _get_contract_model(
        db,
        ctx=ctx,
        contract_id=payload.related_contract_id,
        permission_code="contracts:contract:read",
    )
    if parent.id == child.id:
        raise AppError("Contract cannot relate to itself.")

    rel = ContractRelationship(
        organization_id=ctx.organization_id,
        parent_contract_id=parent.id,
        child_contract_id=child.id,
        relationship_type=payload.relationship_type,
        notes=payload.notes,
    )
    db.add(rel)
    await db.commit()
    return ContractRelationshipItem(
        id=rel.id,
        parent_contract_id=rel.parent_contract_id,
        child_contract_id=rel.child_contract_id,
        relationship_type=rel.relationship_type,
        notes=rel.notes,
    )


async def _find_status_by_semantic(
    db: AsyncSession, organization_id: UUID, semantic_group: str
) -> ContractStatus:
    st = (
        await db.execute(
            select(ContractStatus)
            .where(
                ContractStatus.organization_id == organization_id,
                ContractStatus.semantic_group == semantic_group,
                ContractStatus.is_active.is_(True),
            )
            .order_by(ContractStatus.sort_order.asc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if not st:
        raise NotFoundError(f"No active status configured for '{semantic_group}'.")
    return st


async def renew_or_amend_contract(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    contract_id: UUID,
    action_type: str,
    payload: ContractLifecycleActionRequest,
) -> ContractItem:
    src = await get_contract(db, ctx=ctx, contract_id=contract_id)
    new_title = payload.title or (
        f"{src.title} — Renewal" if action_type == "renewal" else f"{src.title} — Amendment"
    )
    new_contract = await create_contract(
        db,
        ctx=ctx,
        payload=ContractCreateRequest(
            title=new_title,
            description=src.description,
            category_id=src.category_id,
            department_id=src.department_id,
            contract_value=src.contract_value,
            currency=src.currency,
            effective_date=payload.new_effective_date or src.expiry_date,
            expiry_date=payload.new_expiry_date,
            notice_period_days=src.notice_period_days,
            auto_renew=src.auto_renew,
            governing_law=src.governing_law,
            custom_metadata=src.custom_metadata,
            parties=[
                ContractPartyInput(
                    counterparty_id=p.counterparty_id,
                    party_role=p.party_role,
                    is_primary=p.is_primary,
                )
                for p in src.parties
            ],
            tags=src.tags,
        ),
    )
    await add_relationship(
        db,
        ctx=ctx,
        contract_id=src.id,
        payload=ContractRelationshipInput(
            related_contract_id=new_contract.id,
            relationship_type=action_type,
            notes=payload.reason,
        ),
    )
    return new_contract


async def terminate_or_archive_contract(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    contract_id: UUID,
    semantic_group: str,
    reason: str | None,
) -> ContractItem:
    st = await _find_status_by_semantic(db, ctx.organization_id, semantic_group)
    return await transition_contract_status(
        db,
        ctx=ctx,
        contract_id=contract_id,
        payload=ContractTransitionRequest(target_status_id=st.id, reason=reason),
    )


async def get_contract_timeline(
    db: AsyncSession, *, ctx: TenantContext, contract_id: UUID
) -> list[dict]:
    await _get_contract_model(
        db, ctx=ctx, contract_id=contract_id, permission_code="contracts:contract:read"
    )
    audits = (
        (
            await db.execute(
                select(AuditLog)
                .where(
                    AuditLog.organization_id == ctx.organization_id,
                    AuditLog.resource_type == "contract",
                    AuditLog.resource_id == contract_id,
                )
                .order_by(AuditLog.created_at.desc())
                .limit(100)
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": str(a.id),
            "action": a.action,
            "actor_user_id": str(a.actor_user_id) if a.actor_user_id else None,
            "before_state": a.before_state,
            "after_state": a.after_state,
            "created_at": a.created_at.isoformat(),
        }
        for a in audits
    ]
