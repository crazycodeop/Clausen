from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import TenantContext
from app.core.exceptions import AppError, ConflictError, NotFoundError
from app.core.pagination import PaginatedResponse, build_pagination
from app.modules.audit.service import record_audit_log
from app.modules.counterparties.models import Counterparty, CounterpartyContact
from app.modules.counterparties.schemas import (
    CounterpartyContactCreateRequest,
    CounterpartyContactItem,
    CounterpartyContactUpdateRequest,
    CounterpartyCreateRequest,
    CounterpartyItem,
    CounterpartyUpdateRequest,
    DuplicateCandidate,
    DuplicateCheckRequest,
)


def _cp_item(cp: Counterparty, contacts_count: int = 0) -> CounterpartyItem:
    return CounterpartyItem(
        id=cp.id,
        organization_id=cp.organization_id,
        parent_counterparty_id=cp.parent_counterparty_id,
        legal_name=cp.legal_name,
        trade_name=cp.trade_name,
        registration_number=cp.registration_number,
        gstin=cp.gstin,
        pan=cp.pan,
        tax_id_other=cp.tax_id_other,
        registered_address=cp.registered_address or {},
        billing_address=cp.billing_address or {},
        country_code=cp.country_code,
        industry=cp.industry,
        website=cp.website,
        organization_type=cp.organization_type,
        status=cp.status,
        notes=cp.notes,
        custom_fields=cp.custom_fields or {},
        contacts_count=contacts_count,
        created_at=cp.created_at,
        updated_at=cp.updated_at,
    )


def _contact_item(c: CounterpartyContact) -> CounterpartyContactItem:
    return CounterpartyContactItem(
        id=c.id,
        organization_id=c.organization_id,
        counterparty_id=c.counterparty_id,
        full_name=c.full_name,
        email=c.email,
        phone=c.phone,
        designation=c.designation,
        department=c.department,
        contact_type=c.contact_type,
        is_primary=c.is_primary,
        is_authorized_signatory=c.is_authorized_signatory,
        is_active=c.is_active,
        notes=c.notes,
        created_at=c.created_at,
    )


async def check_duplicates(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    payload: DuplicateCheckRequest,
) -> list[DuplicateCandidate]:
    """Detect exact tax-ID (GSTIN/PAN) or fuzzy pg_trgm legal_name duplicates in current org."""
    candidates: dict[UUID, DuplicateCandidate] = {}

    if payload.gstin:
        gstin_norm = payload.gstin.strip().upper()
        stmt = select(Counterparty).where(
            Counterparty.organization_id == ctx.organization_id,
            Counterparty.deleted_at.is_(None),
            func.upper(Counterparty.gstin) == gstin_norm,
        )
        if payload.exclude_id:
            stmt = stmt.where(Counterparty.id != payload.exclude_id)
        for cp in (await db.execute(stmt)).scalars().all():
            candidates[cp.id] = DuplicateCandidate(
                id=cp.id,
                legal_name=cp.legal_name,
                gstin=cp.gstin,
                pan=cp.pan,
                match_reason="Exact GSTIN match",
                similarity_score=1.0,
            )

    if payload.pan:
        pan_norm = payload.pan.strip().upper()
        stmt = select(Counterparty).where(
            Counterparty.organization_id == ctx.organization_id,
            Counterparty.deleted_at.is_(None),
            func.upper(Counterparty.pan) == pan_norm,
        )
        if payload.exclude_id:
            stmt = stmt.where(Counterparty.id != payload.exclude_id)
        for cp in (await db.execute(stmt)).scalars().all():
            if cp.id not in candidates:
                candidates[cp.id] = DuplicateCandidate(
                    id=cp.id,
                    legal_name=cp.legal_name,
                    gstin=cp.gstin,
                    pan=cp.pan,
                    match_reason="Exact PAN match",
                    similarity_score=1.0,
                )

    sim_expr = func.similarity(Counterparty.legal_name, payload.legal_name.strip())
    trgm_stmt = (
        select(Counterparty, sim_expr.label("sim"))
        .where(
            Counterparty.organization_id == ctx.organization_id,
            Counterparty.deleted_at.is_(None),
            sim_expr >= 0.4,
        )
        .order_by(sim_expr.desc())
        .limit(5)
    )
    if payload.exclude_id:
        trgm_stmt = trgm_stmt.where(Counterparty.id != payload.exclude_id)
    for cp, sim in (await db.execute(trgm_stmt)).all():
        if cp.id not in candidates:
            candidates[cp.id] = DuplicateCandidate(
                id=cp.id,
                legal_name=cp.legal_name,
                gstin=cp.gstin,
                pan=cp.pan,
                match_reason="Similar legal name",
                similarity_score=round(float(sim), 3),
            )

    return list(candidates.values())


async def list_counterparties(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    q: str | None = None,
    organization_type: str | None = None,
    country_code: str | None = None,
    parent_counterparty_id: UUID | None = None,
    page: int = 1,
    page_size: int = 25,
) -> PaginatedResponse[CounterpartyItem]:
    base = select(Counterparty).where(
        Counterparty.organization_id == ctx.organization_id,
        Counterparty.deleted_at.is_(None),
    )
    if q:
        pattern = f"%{q.strip()}%"
        base = base.where(
            or_(
                Counterparty.legal_name.ilike(pattern),
                Counterparty.trade_name.ilike(pattern),
                Counterparty.gstin.ilike(pattern),
                Counterparty.pan.ilike(pattern),
            )
        )
    if organization_type:
        base = base.where(Counterparty.organization_type == organization_type)
    if country_code:
        base = base.where(Counterparty.country_code == country_code.upper())
    if parent_counterparty_id:
        base = base.where(Counterparty.parent_counterparty_id == parent_counterparty_id)

    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
    rows = (
        (
            await db.execute(
                base.order_by(Counterparty.legal_name.asc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        )
        .scalars()
        .all()
    )

    cp_ids = [r.id for r in rows]
    counts: dict[UUID, int] = {}
    if cp_ids:
        cnt_rows = (
            await db.execute(
                select(CounterpartyContact.counterparty_id, func.count())
                .where(
                    CounterpartyContact.organization_id == ctx.organization_id,
                    CounterpartyContact.counterparty_id.in_(cp_ids),
                )
                .group_by(CounterpartyContact.counterparty_id)
            )
        ).all()
        counts = {cid: int(cnt) for cid, cnt in cnt_rows}

    return PaginatedResponse(
        items=[_cp_item(cp, counts.get(cp.id, 0)) for cp in rows],
        pagination=build_pagination(page, page_size, int(total)),
    )


async def create_counterparty(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    payload: CounterpartyCreateRequest,
) -> CounterpartyItem:
    if payload.parent_counterparty_id:
        parent = (
            await db.execute(
                select(Counterparty).where(
                    Counterparty.id == payload.parent_counterparty_id,
                    Counterparty.organization_id == ctx.organization_id,
                    Counterparty.deleted_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if not parent:
            raise NotFoundError("Parent counterparty not found in this workspace.")

    if not payload.ignore_duplicate_warning:
        dups = await check_duplicates(
            db,
            ctx=ctx,
            payload=DuplicateCheckRequest(
                legal_name=payload.legal_name,
                gstin=payload.gstin,
                pan=payload.pan,
            ),
        )
        if dups:
            raise ConflictError(
                "Potential duplicate counterparty detected. "
                "Pass ignore_duplicate_warning=true to proceed.",
                code="DUPLICATE_COUNTERPARTY_DETECTED",
                details=[d.model_dump(mode="json") for d in dups],
            )

    cp = Counterparty(
        organization_id=ctx.organization_id,
        parent_counterparty_id=payload.parent_counterparty_id,
        legal_name=payload.legal_name.strip(),
        trade_name=payload.trade_name,
        registration_number=payload.registration_number,
        gstin=payload.gstin.strip().upper() if payload.gstin else None,
        pan=payload.pan.strip().upper() if payload.pan else None,
        tax_id_other=payload.tax_id_other,
        registered_address=payload.registered_address,
        billing_address=payload.billing_address,
        country_code=payload.country_code.upper() if payload.country_code else None,
        industry=payload.industry,
        website=payload.website,
        organization_type=payload.organization_type,
        status=payload.status,
        notes=payload.notes,
        custom_fields=payload.custom_fields,
        created_by_user_id=ctx.user_id,
    )
    db.add(cp)
    await db.flush()

    await record_audit_log(
        db,
        action="counterparty.created",
        resource_type="counterparty",
        resource_id=cp.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        request_id=ctx.request_id,
        after_state={"legal_name": cp.legal_name, "gstin": cp.gstin, "pan": cp.pan},
    )
    await db.commit()
    return _cp_item(cp, 0)


async def get_counterparty(
    db: AsyncSession, *, ctx: TenantContext, counterparty_id: UUID
) -> CounterpartyItem:
    cp = (
        await db.execute(
            select(Counterparty).where(
                Counterparty.id == counterparty_id,
                Counterparty.organization_id == ctx.organization_id,
                Counterparty.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not cp:
        raise NotFoundError("Counterparty not found.")
    cnt = (
        await db.execute(
            select(func.count()).where(
                CounterpartyContact.organization_id == ctx.organization_id,
                CounterpartyContact.counterparty_id == cp.id,
            )
        )
    ).scalar_one()
    return _cp_item(cp, int(cnt))


async def update_counterparty(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    counterparty_id: UUID,
    payload: CounterpartyUpdateRequest,
) -> CounterpartyItem:
    cp = (
        await db.execute(
            select(Counterparty).where(
                Counterparty.id == counterparty_id,
                Counterparty.organization_id == ctx.organization_id,
                Counterparty.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not cp:
        raise NotFoundError("Counterparty not found.")

    if payload.parent_counterparty_id is not None:
        if payload.parent_counterparty_id == cp.id:
            raise AppError("Counterparty cannot be its own parent.")
        parent = (
            await db.execute(
                select(Counterparty).where(
                    Counterparty.id == payload.parent_counterparty_id,
                    Counterparty.organization_id == ctx.organization_id,
                    Counterparty.deleted_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if not parent:
            raise NotFoundError("Parent counterparty not found.")
        cp.parent_counterparty_id = parent.id

    for field in (
        "legal_name",
        "trade_name",
        "registration_number",
        "tax_id_other",
        "registered_address",
        "billing_address",
        "industry",
        "website",
        "organization_type",
        "status",
        "notes",
        "custom_fields",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(cp, field, val.strip() if isinstance(val, str) else val)

    if payload.gstin is not None:
        cp.gstin = payload.gstin.strip().upper() or None
    if payload.pan is not None:
        cp.pan = payload.pan.strip().upper() or None
    if payload.country_code is not None:
        cp.country_code = payload.country_code.upper()

    await db.commit()
    await db.refresh(cp)
    return await get_counterparty(db, ctx=ctx, counterparty_id=cp.id)


async def delete_counterparty(
    db: AsyncSession, *, ctx: TenantContext, counterparty_id: UUID
) -> None:
    cp = (
        await db.execute(
            select(Counterparty).where(
                Counterparty.id == counterparty_id,
                Counterparty.organization_id == ctx.organization_id,
                Counterparty.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if not cp:
        raise NotFoundError("Counterparty not found.")
    cp.deleted_at = datetime.now(UTC)
    await record_audit_log(
        db,
        action="counterparty.deleted",
        resource_type="counterparty",
        resource_id=cp.id,
        organization_id=ctx.organization_id,
        actor_user_id=ctx.user_id,
    )
    await db.commit()


async def list_contacts(
    db: AsyncSession, *, ctx: TenantContext, counterparty_id: UUID
) -> list[CounterpartyContactItem]:
    await get_counterparty(db, ctx=ctx, counterparty_id=counterparty_id)
    rows = (
        (
            await db.execute(
                select(CounterpartyContact)
                .where(
                    CounterpartyContact.organization_id == ctx.organization_id,
                    CounterpartyContact.counterparty_id == counterparty_id,
                )
                .order_by(
                    CounterpartyContact.is_primary.desc(), CounterpartyContact.full_name.asc()
                )
            )
        )
        .scalars()
        .all()
    )
    return [_contact_item(c) for c in rows]


async def create_contact(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    counterparty_id: UUID,
    payload: CounterpartyContactCreateRequest,
) -> CounterpartyContactItem:
    await get_counterparty(db, ctx=ctx, counterparty_id=counterparty_id)

    norm_name = payload.full_name.strip()
    norm_email = str(payload.email).strip().lower()
    norm_phone = payload.phone.strip()
    phone_digits = "".join(ch for ch in norm_phone if ch.isdigit())
    if len(phone_digits) < 7:
        raise ConflictError(
            "Enter a valid mobile number with at least 7 digits.",
            code="INVALID_PHONE_NUMBER",
        )

    existing_rows = (
        (
            await db.execute(
                select(CounterpartyContact).where(
                    CounterpartyContact.organization_id == ctx.organization_id,
                    CounterpartyContact.counterparty_id == counterparty_id,
                )
            )
        )
        .scalars()
        .all()
    )
    for ex in existing_rows:
        ex_email = (ex.email or "").strip().lower()
        ex_digits = "".join(ch for ch in (ex.phone or "") if ch.isdigit())
        if ex_email and ex_email == norm_email:
            raise ConflictError(
                f"A contact with email '{norm_email}' already exists for this organization.",
                code="DUPLICATE_CONTACT",
            )
        if phone_digits and ex_digits and ex_digits == phone_digits:
            raise ConflictError(
                f"A contact with mobile '{norm_phone}' already exists for this organization.",
                code="DUPLICATE_CONTACT",
            )

    if payload.is_primary:
        await db.execute(
            update(CounterpartyContact)
            .where(
                CounterpartyContact.organization_id == ctx.organization_id,
                CounterpartyContact.counterparty_id == counterparty_id,
            )
            .values(is_primary=False)
        )

    contact = CounterpartyContact(
        organization_id=ctx.organization_id,
        counterparty_id=counterparty_id,
        full_name=norm_name,
        email=norm_email,
        phone=norm_phone,
        designation=payload.designation,
        department=payload.department,
        contact_type=payload.contact_type,
        is_primary=payload.is_primary,
        is_authorized_signatory=payload.is_authorized_signatory,
        notes=payload.notes,
    )
    db.add(contact)
    await db.commit()
    return _contact_item(contact)


async def update_contact(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    counterparty_id: UUID,
    contact_id: UUID,
    payload: CounterpartyContactUpdateRequest,
) -> CounterpartyContactItem:
    contact = (
        await db.execute(
            select(CounterpartyContact).where(
                CounterpartyContact.id == contact_id,
                CounterpartyContact.counterparty_id == counterparty_id,
                CounterpartyContact.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not contact:
        raise NotFoundError("Counterparty contact not found.")

    if payload.is_primary:
        await db.execute(
            update(CounterpartyContact)
            .where(
                CounterpartyContact.organization_id == ctx.organization_id,
                CounterpartyContact.counterparty_id == counterparty_id,
                CounterpartyContact.id != contact_id,
            )
            .values(is_primary=False)
        )

    for field in (
        "full_name",
        "phone",
        "designation",
        "department",
        "contact_type",
        "is_primary",
        "is_authorized_signatory",
        "is_active",
        "notes",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(contact, field, val.strip() if isinstance(val, str) else val)
    if payload.email is not None:
        contact.email = payload.email.lower()

    await db.commit()
    await db.refresh(contact)
    return _contact_item(contact)


async def delete_contact(
    db: AsyncSession,
    *,
    ctx: TenantContext,
    counterparty_id: UUID,
    contact_id: UUID,
) -> None:
    contact = (
        await db.execute(
            select(CounterpartyContact).where(
                CounterpartyContact.id == contact_id,
                CounterpartyContact.counterparty_id == counterparty_id,
                CounterpartyContact.organization_id == ctx.organization_id,
            )
        )
    ).scalar_one_or_none()
    if not contact:
        raise NotFoundError("Counterparty contact not found.")
    await db.delete(contact)
    await db.commit()
