from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from fastapi import Depends, Header, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db, set_tenant_context
from app.core.exceptions import AppError, AuthenticationError, AuthorizationError
from app.core.security import decode_jwt
from app.modules.auth.models import User, UserSession
from app.modules.organizations.models import Organization, OrganizationMembership


@dataclass
class AuthContext:
    user: User
    session: UserSession
    mfa_verified: bool
    ip_address: str | None
    user_agent: str | None
    request_id: str | None


@dataclass
class TenantContext:
    user_id: UUID
    organization_id: UUID
    membership_id: UUID
    session_id: UUID
    is_owner: bool
    user: User
    organization: Organization
    membership: OrganizationMembership
    ip_address: str | None
    user_agent: str | None
    request_id: str | None


def extract_client_meta(request: Request) -> tuple[str | None, str | None, str | None]:
    """Extract client IP, User-Agent, and X-Request-Id safely."""
    forwarded = request.headers.get("X-Forwarded-For")
    ip_addr = (
        forwarded.split(",")[0].strip()
        if forwarded
        else (request.client.host if request.client else None)
    )
    user_agent = request.headers.get("User-Agent")
    request_id = getattr(request.state, "request_id", None)
    return ip_addr, user_agent, request_id


async def get_current_auth(
    request: Request,
    authorization: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> AuthContext:
    """Validate Bearer JWT access token and active UserSession."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AuthenticationError("Missing bearer access token.", code="MISSING_TOKEN")

    token = authorization.split(" ", 1)[1].strip()
    claims = decode_jwt(token)
    if claims.get("type") != "access":
        raise AuthenticationError("Invalid access token type.", code="INVALID_TOKEN")

    try:
        user_id = UUID(str(claims["sub"]))
        session_id = UUID(str(claims["sid"]))
    except (KeyError, ValueError) as exc:
        raise AuthenticationError("Malformed token claims.", code="INVALID_TOKEN") from exc

    user = await db.get(User, user_id)
    if not user or not user.is_active:
        raise AuthenticationError("User account is inactive or missing.", code="USER_INACTIVE")

    session = await db.get(UserSession, session_id)
    now = datetime.now(UTC)
    if (
        not session
        or session.user_id != user.id
        or session.revoked_at is not None
        or session.expires_at <= now
    ):
        raise AuthenticationError("Session has been revoked or expired.", code="SESSION_REVOKED")

    if user.mfa_enabled and not bool(claims.get("mfa")):
        raise AuthenticationError(
            "Multi-factor authentication verification required.",
            code="MFA_REQUIRED",
        )

    session.last_active_at = now
    ip_addr, user_agent, request_id = extract_client_meta(request)
    return AuthContext(
        user=user,
        session=session,
        mfa_verified=bool(claims.get("mfa")),
        ip_address=ip_addr,
        user_agent=user_agent,
        request_id=request_id,
    )


async def get_tenant_context(
    auth: AuthContext = Depends(get_current_auth),
    x_organization_id: str | None = Header(default=None, alias="X-Organization-Id"),
    db: AsyncSession = Depends(get_db),
) -> TenantContext:
    """Resolve and validate active organization membership and bind transaction-local RLS."""
    raw_org_id = x_organization_id or (
        str(auth.session.active_organization_id) if auth.session.active_organization_id else None
    )
    if not raw_org_id:
        raise AppError(
            "X-Organization-Id header is required for workspace operations.",
            code="ORGANIZATION_HEADER_REQUIRED",
            status_code=400,
        )

    try:
        org_id = UUID(raw_org_id)
    except ValueError as exc:
        raise AppError(
            "Invalid X-Organization-Id UUID.",
            code="INVALID_ORGANIZATION_ID",
            status_code=400,
        ) from exc

    stmt = (
        select(OrganizationMembership, Organization)
        .join(Organization, Organization.id == OrganizationMembership.organization_id)
        .where(
            OrganizationMembership.organization_id == org_id,
            OrganizationMembership.user_id == auth.user.id,
        )
    )
    row = (await db.execute(stmt)).first()
    if not row:
        raise AuthorizationError(
            "You do not have access to this organization workspace.",
            code="ORGANIZATION_ACCESS_DENIED",
        )

    membership, organization = row
    if membership.status != "active" or organization.status != "active":
        raise AuthorizationError(
            "Organization or membership is not active.",
            code="ORGANIZATION_INACTIVE",
        )

    await set_tenant_context(db, org_id)

    return TenantContext(
        user_id=auth.user.id,
        organization_id=org_id,
        membership_id=membership.id,
        session_id=auth.session.id,
        is_owner=membership.is_owner,
        user=auth.user,
        organization=organization,
        membership=membership,
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
        request_id=auth.request_id,
    )
