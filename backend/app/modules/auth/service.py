import re
import secrets
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import (
    AppError,
    AuthenticationError,
    AuthorizationError,
    ConflictError,
    NotFoundError,
)
from app.core.rate_limit import check_rate_limit
from app.core.security import (
    build_totp_uri,
    create_access_token,
    create_mfa_challenge_token,
    decode_jwt,
    decrypt_aes_gcm,
    encrypt_aes_gcm,
    generate_qr_svg_data_uri,
    generate_random_token,
    generate_recovery_codes,
    generate_totp_secret,
    hash_password_async,
    sha256_hex,
    uuid7,
    validate_password_policy,
    verify_password_async,
    verify_totp_code,
)
from app.modules.audit.service import record_audit_log
from app.modules.auth.models import (
    EmailVerificationToken,
    LoginAttempt,
    OAuthAccount,
    PasswordResetToken,
    RefreshToken,
    User,
    UserMfaMethod,
    UserMfaRecoveryCode,
    UserSession,
)
from app.modules.auth.schemas import (
    AuthResponse,
    LoginAttemptItem,
    RegisterResponse,
    SessionItem,
    UserSummary,
    WorkspaceSummary,
)
from app.modules.notifications.email import enqueue_and_send_email
from app.modules.organizations.models import Organization, OrganizationMembership


def _slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60]
    return base or "workspace"


def _user_summary(user: User) -> UserSummary:
    return UserSummary(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        email_verified=user.email_verified_at is not None,
        mfa_enabled=user.mfa_enabled,
        created_at=user.created_at,
    )


async def get_user_workspaces(db: AsyncSession, user_id: UUID) -> list[WorkspaceSummary]:
    """Return active organization workspaces the user belongs to."""
    stmt = (
        select(Organization, OrganizationMembership)
        .join(OrganizationMembership, OrganizationMembership.organization_id == Organization.id)
        .where(
            OrganizationMembership.user_id == user_id,
            OrganizationMembership.status == "active",
            Organization.status == "active",
        )
        .order_by(Organization.created_at.asc())
    )
    rows = (await db.execute(stmt)).all()
    return [
        WorkspaceSummary(
            id=org.id,
            name=org.name,
            slug=org.slug,
            is_owner=mem.is_owner,
            membership_id=mem.id,
            status=org.status,
        )
        for org, mem in rows
    ]


async def create_unique_org_slug(db: AsyncSession, name: str) -> str:
    """Generate a unique slug for a new organization."""
    base = _slugify(name)
    candidate = base
    for _ in range(5):
        exists = (
            await db.execute(select(Organization.id).where(Organization.slug == candidate))
        ).scalar_one_or_none()
        if not exists:
            return candidate
        candidate = f"{base}-{secrets.token_hex(2)}"
    return f"{base}-{secrets.token_hex(4)}"


async def _issue_verification_email(
    db: AsyncSession,
    *,
    user: User,
    organization_id: UUID | None = None,
) -> str:
    raw_token = generate_random_token(32)
    token_row = EmailVerificationToken(
        user_id=user.id,
        email=user.email,
        token_hash=sha256_hex(raw_token),
        expires_at=datetime.now(UTC) + timedelta(hours=24),
    )
    db.add(token_row)
    await db.flush()

    verify_url = f"{settings.frontend_url}/verify-email?token={raw_token}"
    from app.modules.notifications.templates import render_email_html

    await enqueue_and_send_email(
        db,
        recipient_email=user.email,
        subject="Verify your Clausen email address",
        template_key="verify_email",
        html_body=render_email_html(
            title="Verify your email address",
            badge_label="Email Verification",
            badge_tone="info",
            greeting=f"Hi {user.full_name},",
            intro=(
                "Welcome to Clausen. Please confirm your email address to activate "
                "your workspace account and receive contract notifications."
            ),
            cta_label="Verify Email Address",
            cta_url=verify_url,
            note=(
                "This verification link expires in 24 hours. "
                "If you did not sign up, ignore this email."
            ),
        ),
        text_body=(
            f"Welcome to Clausen, {user.full_name}.\n\n"
            f"Verify your email address (valid for 24 hours):\n{verify_url}\n"
        ),
        organization_id=organization_id,
        aggregate_type="user",
        aggregate_id=user.id,
    )
    return raw_token


async def register_user(
    db: AsyncSession,
    *,
    email: str,
    password: str,
    full_name: str,
    organization_name: str | None,
    ip_address: str | None,
    user_agent: str | None,
    request_id: str | None,
) -> RegisterResponse:
    """Register a user, optional initial organization, and queue verification email."""
    normalized_email = email.strip().lower()
    validate_password_policy(password)

    existing = (
        await db.execute(select(User).where(func.lower(User.email) == normalized_email))
    ).scalar_one_or_none()
    if existing:
        raise ConflictError("An account with this email already exists.", code="EMAIL_EXISTS")

    pw_hash = await hash_password_async(password)
    user = User(
        email=normalized_email,
        full_name=full_name.strip(),
        password_hash=pw_hash,
    )
    db.add(user)
    await db.flush()

    workspace_summary: WorkspaceSummary | None = None
    org_id: UUID | None = None
    if organization_name:
        slug = await create_unique_org_slug(db, organization_name)
        org = Organization(name=organization_name.strip(), slug=slug)
        db.add(org)
        await db.flush()

        membership = OrganizationMembership(
            organization_id=org.id,
            user_id=user.id,
            status="active",
            is_owner=True,
            job_title="Owner",
        )
        db.add(membership)
        await db.flush()
        org_id = org.id

        # Seed default RBAC roles and contract defaults
        try:
            from app.modules.rbac.service import seed_organization_roles

            await seed_organization_roles(db, organization_id=org.id, owner_membership=membership)
        except ImportError:
            pass
        try:
            from app.modules.contracts.service import seed_contract_defaults

            await seed_contract_defaults(db, organization_id=org.id)
        except ImportError:
            pass

        workspace_summary = WorkspaceSummary(
            id=org.id,
            name=org.name,
            slug=org.slug,
            is_owner=True,
            membership_id=membership.id,
            status=org.status,
        )

    await _issue_verification_email(db, user=user, organization_id=org_id)

    await record_audit_log(
        db,
        action="auth.user.registered",
        resource_type="user",
        resource_id=user.id,
        organization_id=org_id,
        actor_user_id=user.id,
        ip_address=ip_address,
        user_agent=user_agent,
        request_id=request_id,
        after_state={"email": user.email, "organization_created": bool(org_id)},
    )
    await db.commit()

    return RegisterResponse(
        user=_user_summary(user),
        organization=workspace_summary,
        verification_required=True,
        message="Account created. Check your email to verify your address before signing in.",
    )


async def verify_email_token(
    db: AsyncSession,
    *,
    token: str,
    ip_address: str | None,
    user_agent: str | None,
    request_id: str | None,
) -> UserSummary:
    """Validate and consume an email verification token."""
    token_hash = sha256_hex(token)
    now = datetime.now(UTC)

    row = (
        await db.execute(
            select(EmailVerificationToken).where(EmailVerificationToken.token_hash == token_hash)
        )
    ).scalar_one_or_none()
    if not row or row.used_at is not None or row.expires_at <= now:
        raise AppError(
            "Verification link is invalid or has expired.",
            code="INVALID_VERIFICATION_TOKEN",
            status_code=400,
        )

    user = await db.get(User, row.user_id)
    if not user:
        raise NotFoundError("User account not found.")

    row.used_at = now
    was_unverified = user.email_verified_at is None
    if was_unverified:
        user.email_verified_at = now
        from app.modules.notifications.templates import render_email_html

        login_url = f"{settings.frontend_url}/login"
        await enqueue_and_send_email(
            db,
            recipient_email=user.email,
            subject="Welcome to Clausen",
            template_key="welcome_user",
            html_body=render_email_html(
                title="Welcome to Clausen",
                badge_label="Account Verified",
                badge_tone="success",
                greeting=f"Hi {user.full_name},",
                intro=(
                    "Your email address is verified and your Clausen account is ready. "
                    "You can now sign in to draft, review, approve, and manage agreements."
                ),
                details=[
                    ("Email", user.email),
                    ("Security", "Optional two-factor authentication (2FA) available in Settings"),
                ],
                cta_label="Open Clausen",
                cta_url=login_url,
                note="Need to protect your account further? Enable 2FA under Profile & Settings.",
            ),
            text_body=(
                f"Welcome to Clausen, {user.full_name}!\n\n"
                f"Your email is verified. Sign in at:\n{login_url}\n"
            ),
            aggregate_type="user",
            aggregate_id=user.id,
        )

    await record_audit_log(
        db,
        action="auth.email.verified",
        resource_type="user",
        resource_id=user.id,
        actor_user_id=user.id,
        ip_address=ip_address,
        user_agent=user_agent,
        request_id=request_id,
    )
    await db.commit()
    return _user_summary(user)


async def resend_verification_email(db: AsyncSession, *, email: str) -> None:
    """Resend verification email (rate-limited, enumeration-safe)."""
    normalized = email.strip().lower()
    await check_rate_limit(
        f"resend_verify:{normalized}",
        limit=3,
        window_seconds=900,
        message="Too many verification email requests. Try again in 15 minutes.",
    )
    user = (
        await db.execute(select(User).where(func.lower(User.email) == normalized))
    ).scalar_one_or_none()
    if user and user.email_verified_at is None and user.is_active:
        await _issue_verification_email(db, user=user)
        await db.commit()


async def _issue_session_and_tokens(
    db: AsyncSession,
    *,
    user: User,
    mfa_verified: bool,
    ip_address: str | None,
    user_agent: str | None,
    device_label: str | None,
) -> tuple[AuthResponse, str]:
    now = datetime.now(UTC)
    workspaces = await get_user_workspaces(db, user.id)
    default_org_id = workspaces[0].id if workspaces else None

    session = UserSession(
        user_id=user.id,
        active_organization_id=default_org_id,
        ip_address=ip_address,
        user_agent=user_agent,
        device_label=device_label or (user_agent[:140] if user_agent else "Web Browser"),
        mfa_verified_at=now if mfa_verified else None,
        last_active_at=now,
        expires_at=now + timedelta(days=settings.jwt_refresh_token_expire_days),
    )
    db.add(session)
    await db.flush()

    raw_refresh = generate_random_token(32)
    refresh_row = RefreshToken(
        session_id=session.id,
        user_id=user.id,
        family_id=uuid7(),
        token_hash=sha256_hex(raw_refresh),
        expires_at=now + timedelta(days=settings.jwt_refresh_token_expire_days),
    )
    db.add(refresh_row)

    user.last_login_at = now
    user.failed_login_attempts = 0
    user.locked_until = None
    await db.flush()

    access_token = create_access_token(
        user_id=user.id,
        session_id=session.id,
        mfa_verified=mfa_verified,
    )
    response = AuthResponse(
        status="authenticated",
        access_token=access_token,
        token_type="bearer",
        expires_in=settings.jwt_access_token_expire_minutes * 60,
        user=_user_summary(user),
        organizations=workspaces,
        active_organization_id=default_org_id,
    )
    return response, raw_refresh


async def login_with_password(
    db: AsyncSession,
    *,
    email: str,
    password: str,
    device_label: str | None,
    ip_address: str | None,
    user_agent: str | None,
    request_id: str | None,
) -> tuple[AuthResponse, str | None]:
    """Authenticate email/password with rate limits, lockout, verification & MFA checks."""
    normalized = email.strip().lower()
    await check_rate_limit(
        f"login_ip:{ip_address or 'unknown'}",
        limit=10,
        window_seconds=900,
        message="Too many login attempts from this IP. Try again later.",
    )
    await check_rate_limit(
        f"login_email:{normalized}",
        limit=5,
        window_seconds=900,
        message="Too many login attempts for this account. Try again later.",
    )

    user = (
        await db.execute(select(User).where(func.lower(User.email) == normalized))
    ).scalar_one_or_none()

    now = datetime.now(UTC)

    async def _log_attempt(outcome: str, uid: UUID | None) -> None:
        db.add(
            LoginAttempt(
                user_id=uid,
                email_entered=normalized,
                ip_address=ip_address,
                user_agent=user_agent,
                outcome=outcome,
            )
        )
        await db.flush()

    if not user or not user.password_hash:
        await _log_attempt("invalid_password", user.id if user else None)
        await db.commit()
        raise AuthenticationError("Invalid email or password.")

    if not user.is_active:
        await _log_attempt("inactive", user.id)
        await db.commit()
        raise AuthenticationError("Account is disabled.")

    if user.locked_until and user.locked_until > now:
        await _log_attempt("locked", user.id)
        await db.commit()
        raise AppError(
            "Account temporarily locked due to repeated failed attempts.",
            code="ACCOUNT_LOCKED",
            status_code=423,
        )

    valid_pw = await verify_password_async(password, user.password_hash)
    if not valid_pw:
        user.failed_login_attempts += 1
        if user.failed_login_attempts >= 10:
            lock_minutes = 60 if user.failed_login_attempts >= 15 else 15
            user.locked_until = now + timedelta(minutes=lock_minutes)
        await _log_attempt("invalid_password", user.id)
        await db.commit()
        raise AuthenticationError("Invalid email or password.")

    if user.email_verified_at is None:
        await _log_attempt("unverified", user.id)
        await db.commit()
        raise AuthorizationError(
            "Please verify your email address before signing in.",
            code="EMAIL_NOT_VERIFIED",
        )

    if user.mfa_enabled:
        await _log_attempt("mfa_required", user.id)
        await db.commit()
        challenge = create_mfa_challenge_token(user_id=user.id, provider="password")
        return (
            AuthResponse(
                status="mfa_required",
                mfa_challenge_token=challenge,
                user=_user_summary(user),
            ),
            None,
        )

    auth_resp, raw_refresh = await _issue_session_and_tokens(
        db,
        user=user,
        mfa_verified=False,
        ip_address=ip_address,
        user_agent=user_agent,
        device_label=device_label,
    )
    await _log_attempt("success", user.id)
    await record_audit_log(
        db,
        action="auth.login.succeeded",
        resource_type="user",
        resource_id=user.id,
        actor_user_id=user.id,
        ip_address=ip_address,
        user_agent=user_agent,
        request_id=request_id,
    )
    await db.commit()
    return auth_resp, raw_refresh


async def _verify_user_mfa_factor_or_recovery(
    db: AsyncSession,
    *,
    user: User,
    code: str,
) -> bool:
    """Validate either an active TOTP code (with timestep replay guard) or recovery code."""
    methods = (
        (
            await db.execute(
                select(UserMfaMethod).where(
                    UserMfaMethod.user_id == user.id,
                    UserMfaMethod.is_verified.is_(True),
                )
            )
        )
        .scalars()
        .all()
    )

    now = datetime.now(UTC)
    for method in methods:
        secret = decrypt_aes_gcm(method.encrypted_secret, aad=f"mfa:{user.id}")
        valid, matched_step = verify_totp_code(
            secret, code, last_timestep=method.last_totp_timestep
        )
        if valid and matched_step is not None:
            method.last_totp_timestep = matched_step
            method.last_used_at = now
            return True

    # Fallback: single-use recovery code (normalized uppercase without whitespace)
    normalized_code = code.strip().upper()
    code_hash = sha256_hex(normalized_code)
    rec = (
        await db.execute(
            select(UserMfaRecoveryCode).where(
                UserMfaRecoveryCode.user_id == user.id,
                UserMfaRecoveryCode.code_hash == code_hash,
                UserMfaRecoveryCode.used_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if rec:
        rec.used_at = now
        return True

    return False


async def verify_mfa_challenge(
    db: AsyncSession,
    *,
    mfa_challenge_token: str,
    code: str,
    ip_address: str | None,
    user_agent: str | None,
    request_id: str | None,
) -> tuple[AuthResponse, str]:
    """Complete MFA challenge using TOTP or recovery code and issue tokens."""
    claims = decode_jwt(mfa_challenge_token)
    if claims.get("scope") != "mfa_challenge":
        raise AuthenticationError("Invalid MFA challenge token.", code="INVALID_MFA_CHALLENGE")

    jti = str(claims.get("jti", ""))
    await check_rate_limit(
        f"mfa_verify:{jti}",
        limit=5,
        window_seconds=300,
        message="Too many failed MFA attempts. Please log in again.",
    )

    user = await db.get(User, UUID(str(claims["sub"])))
    if not user or not user.is_active or not user.mfa_enabled:
        raise AuthenticationError("MFA verification failed.", code="INVALID_MFA_CHALLENGE")

    verified = await _verify_user_mfa_factor_or_recovery(db, user=user, code=code)
    if not verified:
        db.add(
            LoginAttempt(
                user_id=user.id,
                email_entered=user.email,
                ip_address=ip_address,
                user_agent=user_agent,
                outcome="mfa_failed",
            )
        )
        await db.commit()
        raise AuthenticationError(
            "Invalid authenticator or recovery code.", code="INVALID_MFA_CODE"
        )

    auth_resp, raw_refresh = await _issue_session_and_tokens(
        db,
        user=user,
        mfa_verified=True,
        ip_address=ip_address,
        user_agent=user_agent,
        device_label=None,
    )
    db.add(
        LoginAttempt(
            user_id=user.id,
            email_entered=user.email,
            ip_address=ip_address,
            user_agent=user_agent,
            outcome="success",
        )
    )
    await record_audit_log(
        db,
        action="auth.mfa.verified",
        resource_type="user",
        resource_id=user.id,
        actor_user_id=user.id,
        ip_address=ip_address,
        user_agent=user_agent,
        request_id=request_id,
    )
    await db.commit()
    return auth_resp, raw_refresh


async def rotate_refresh_token(
    db: AsyncSession,
    *,
    raw_refresh_token: str,
    ip_address: str | None,
    user_agent: str | None,
    request_id: str | None,
) -> tuple[AuthResponse, str]:
    """Rotate refresh token atomically and revoke entire family+session on replay."""
    token_hash = sha256_hex(raw_refresh_token)
    now = datetime.now(UTC)

    stmt = select(RefreshToken).where(RefreshToken.token_hash == token_hash).with_for_update()
    token_row = (await db.execute(stmt)).scalar_one_or_none()
    if not token_row:
        raise AuthenticationError("Invalid refresh token.", code="INVALID_REFRESH_TOKEN")

    # Theft / replay detection
    if token_row.used_at is not None or token_row.revoked_at is not None:
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.family_id == token_row.family_id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await db.execute(
            update(UserSession)
            .where(UserSession.id == token_row.session_id, UserSession.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await record_audit_log(
            db,
            action="auth.refresh_token.replay_detected",
            resource_type="user_session",
            resource_id=token_row.session_id,
            actor_user_id=token_row.user_id,
            ip_address=ip_address,
            user_agent=user_agent,
            request_id=request_id,
            metadata={"family_id": str(token_row.family_id)},
        )
        await db.commit()
        raise AuthenticationError(
            "Refresh token reuse detected. Session revoked for security.",
            code="REFRESH_TOKEN_REUSE_DETECTED",
        )

    if token_row.expires_at <= now:
        raise AuthenticationError("Refresh token expired.", code="REFRESH_TOKEN_EXPIRED")

    session = await db.get(UserSession, token_row.session_id)
    user = await db.get(User, token_row.user_id)
    if (
        not session
        or session.revoked_at is not None
        or session.expires_at <= now
        or not user
        or not user.is_active
    ):
        raise AuthenticationError("Session is no longer active.", code="SESSION_REVOKED")

    new_raw_refresh = generate_random_token(32)
    new_refresh_row = RefreshToken(
        session_id=session.id,
        user_id=user.id,
        family_id=token_row.family_id,
        token_hash=sha256_hex(new_raw_refresh),
        expires_at=now + timedelta(days=settings.jwt_refresh_token_expire_days),
    )
    db.add(new_refresh_row)
    await db.flush()

    token_row.used_at = now
    token_row.replaced_by_id = new_refresh_row.id
    session.last_active_at = now

    access_token = create_access_token(
        user_id=user.id,
        session_id=session.id,
        mfa_verified=session.mfa_verified_at is not None,
    )
    workspaces = await get_user_workspaces(db, user.id)
    await db.commit()

    return (
        AuthResponse(
            status="authenticated",
            access_token=access_token,
            token_type="bearer",
            expires_in=settings.jwt_access_token_expire_minutes * 60,
            user=_user_summary(user),
            organizations=workspaces,
            active_organization_id=session.active_organization_id,
        ),
        new_raw_refresh,
    )


async def revoke_session(
    db: AsyncSession,
    *,
    user_id: UUID,
    session_id: UUID,
) -> None:
    """Revoke a specific session and all its refresh tokens."""
    session = await db.get(UserSession, session_id)
    if not session or session.user_id != user_id:
        raise NotFoundError("Session not found.")
    now = datetime.now(UTC)
    if session.revoked_at is None:
        session.revoked_at = now
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.session_id == session_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    await db.commit()


async def revoke_all_sessions(db: AsyncSession, *, user_id: UUID) -> None:
    """Revoke all active sessions and refresh tokens for a user."""
    now = datetime.now(UTC)
    await db.execute(
        update(UserSession)
        .where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    await db.commit()


async def request_password_reset(db: AsyncSession, *, email: str) -> None:
    """Create password reset token and deliver via email if account exists."""
    normalized = email.strip().lower()
    await check_rate_limit(
        f"pw_reset:{normalized}",
        limit=3,
        window_seconds=900,
        message="Too many password reset requests. Please try again later.",
    )
    user = (
        await db.execute(select(User).where(func.lower(User.email) == normalized))
    ).scalar_one_or_none()
    if not user or not user.is_active:
        return

    raw_token = generate_random_token(32)
    db.add(
        PasswordResetToken(
            user_id=user.id,
            email=user.email,
            token_hash=sha256_hex(raw_token),
            expires_at=datetime.now(UTC) + timedelta(minutes=30),
        )
    )
    await db.flush()

    reset_url = f"{settings.frontend_url}/reset-password?token={raw_token}"
    from app.modules.notifications.templates import render_email_html

    await enqueue_and_send_email(
        db,
        recipient_email=user.email,
        subject="Reset your Clausen password",
        template_key="password_reset",
        html_body=render_email_html(
            title="Reset your password",
            badge_label="Password Reset",
            badge_tone="warning",
            greeting=f"Hi {user.full_name},",
            intro=(
                "We received a request to reset the password for your Clausen workspace account. "
                "Click the button below to choose a new password."
            ),
            details=[
                ("Account", user.email),
                ("Link Validity", "30 minutes"),
            ],
            cta_label="Reset Password",
            cta_url=reset_url,
            note="If you did not request a password reset, you can safely ignore this email.",
        ),
        text_body=f"Reset your Clausen password (valid 30 min):\n{reset_url}\n",
        aggregate_type="user",
        aggregate_id=user.id,
    )
    await db.commit()


async def reset_password_with_token(
    db: AsyncSession,
    *,
    token: str,
    new_password: str,
    ip_address: str | None,
    user_agent: str | None,
    request_id: str | None,
) -> None:
    """Consume password reset token, update Argon2id hash, and revoke all sessions."""
    validate_password_policy(new_password)
    token_hash = sha256_hex(token)
    now = datetime.now(UTC)

    row = (
        await db.execute(
            select(PasswordResetToken).where(PasswordResetToken.token_hash == token_hash)
        )
    ).scalar_one_or_none()
    if not row or row.used_at is not None or row.expires_at <= now:
        raise AppError(
            "Password reset token is invalid or expired.",
            code="INVALID_RESET_TOKEN",
            status_code=400,
        )

    user = await db.get(User, row.user_id)
    if not user:
        raise NotFoundError("User account not found.")

    user.password_hash = await hash_password_async(new_password)
    user.failed_login_attempts = 0
    user.locked_until = None
    row.used_at = now

    await record_audit_log(
        db,
        action="auth.password.reset",
        resource_type="user",
        resource_id=user.id,
        actor_user_id=user.id,
        ip_address=ip_address,
        user_agent=user_agent,
        request_id=request_id,
    )
    await revoke_all_sessions(db, user_id=user.id)


async def enroll_totp(db: AsyncSession, *, user: User) -> tuple[UUID, str, str, str]:
    """Generate encrypted TOTP factor awaiting verification."""
    secret = generate_totp_secret()
    uri = build_totp_uri(secret, user.email)
    qr_uri = generate_qr_svg_data_uri(uri)

    method = UserMfaMethod(
        user_id=user.id,
        method_type="totp",
        label="Authenticator App",
        encrypted_secret=encrypt_aes_gcm(secret, aad=f"mfa:{user.id}"),
        is_verified=False,
    )
    db.add(method)
    await db.commit()
    return method.id, secret, uri, qr_uri


async def _replace_recovery_codes(db: AsyncSession, *, user_id: UUID) -> list[str]:
    now = datetime.now(UTC)
    await db.execute(
        update(UserMfaRecoveryCode)
        .where(
            UserMfaRecoveryCode.user_id == user_id,
            UserMfaRecoveryCode.used_at.is_(None),
        )
        .values(used_at=now)
    )
    codes = generate_recovery_codes(10)
    for code in codes:
        db.add(
            UserMfaRecoveryCode(
                user_id=user_id,
                code_hash=sha256_hex(code),
            )
        )
    await db.flush()
    return codes


async def confirm_totp(
    db: AsyncSession,
    *,
    user: User,
    session: UserSession,
    method_id: UUID,
    code: str,
    ip_address: str | None,
    user_agent: str | None,
    request_id: str | None,
) -> list[str]:
    """Verify pending TOTP enrollment, enable MFA on user, and generate recovery codes."""
    method = await db.get(UserMfaMethod, method_id)
    if not method or method.user_id != user.id:
        raise NotFoundError("MFA enrollment method not found.")

    secret = decrypt_aes_gcm(method.encrypted_secret, aad=f"mfa:{user.id}")
    valid, matched_step = verify_totp_code(secret, code)
    if not valid or matched_step is None:
        raise AuthenticationError("Invalid TOTP verification code.", code="INVALID_MFA_CODE")

    now = datetime.now(UTC)
    method.is_verified = True
    method.verified_at = now
    method.last_used_at = now
    method.last_totp_timestep = matched_step
    user.mfa_enabled = True
    session.mfa_verified_at = now

    recovery_codes = await _replace_recovery_codes(db, user_id=user.id)
    await record_audit_log(
        db,
        action="auth.mfa.enabled",
        resource_type="user",
        resource_id=user.id,
        actor_user_id=user.id,
        ip_address=ip_address,
        user_agent=user_agent,
        request_id=request_id,
    )
    await db.commit()
    return recovery_codes


async def disable_mfa(
    db: AsyncSession,
    *,
    user: User,
    password: str,
    code: str,
    ip_address: str | None,
    user_agent: str | None,
    request_id: str | None,
) -> None:
    """Disable MFA after verifying current password and TOTP/recovery code."""
    if not user.password_hash or not await verify_password_async(password, user.password_hash):
        raise AuthenticationError("Invalid current password.")
    if not await _verify_user_mfa_factor_or_recovery(db, user=user, code=code):
        raise AuthenticationError("Invalid TOTP or recovery code.", code="INVALID_MFA_CODE")

    user.mfa_enabled = False
    for method in (
        await db.execute(select(UserMfaMethod).where(UserMfaMethod.user_id == user.id))
    ).scalars():
        await db.delete(method)
    for rec in (
        await db.execute(select(UserMfaRecoveryCode).where(UserMfaRecoveryCode.user_id == user.id))
    ).scalars():
        await db.delete(rec)

    await record_audit_log(
        db,
        action="auth.mfa.disabled",
        resource_type="user",
        resource_id=user.id,
        actor_user_id=user.id,
        ip_address=ip_address,
        user_agent=user_agent,
        request_id=request_id,
    )
    await db.commit()


async def regenerate_recovery_codes(
    db: AsyncSession,
    *,
    user: User,
    password: str,
    code: str,
) -> list[str]:
    """Regenerate backup recovery codes after verifying password and TOTP."""
    if not user.mfa_enabled:
        raise AppError("MFA is not enabled on this account.", code="MFA_NOT_ENABLED")
    if not user.password_hash or not await verify_password_async(password, user.password_hash):
        raise AuthenticationError("Invalid current password.")
    if not await _verify_user_mfa_factor_or_recovery(db, user=user, code=code):
        raise AuthenticationError("Invalid TOTP code.", code="INVALID_MFA_CODE")

    codes = await _replace_recovery_codes(db, user_id=user.id)
    await db.commit()
    return codes


async def list_sessions(
    db: AsyncSession,
    *,
    user_id: UUID,
    current_session_id: UUID,
) -> list[SessionItem]:
    rows = (
        (
            await db.execute(
                select(UserSession)
                .where(UserSession.user_id == user_id)
                .order_by(UserSession.last_active_at.desc())
                .limit(25)
            )
        )
        .scalars()
        .all()
    )
    return [
        SessionItem(
            id=row.id,
            active_organization_id=row.active_organization_id,
            ip_address=str(row.ip_address) if row.ip_address else None,
            user_agent=row.user_agent,
            device_label=row.device_label,
            mfa_verified_at=row.mfa_verified_at,
            last_active_at=row.last_active_at,
            expires_at=row.expires_at,
            revoked_at=row.revoked_at,
            created_at=row.created_at,
            is_current=row.id == current_session_id,
        )
        for row in rows
    ]


async def list_login_history(db: AsyncSession, *, user_id: UUID) -> list[LoginAttemptItem]:
    rows = (
        (
            await db.execute(
                select(LoginAttempt)
                .where(LoginAttempt.user_id == user_id)
                .order_by(LoginAttempt.created_at.desc())
                .limit(30)
            )
        )
        .scalars()
        .all()
    )
    return [
        LoginAttemptItem(
            id=row.id,
            email_entered=row.email_entered,
            ip_address=str(row.ip_address) if row.ip_address else None,
            user_agent=row.user_agent,
            outcome=row.outcome,
            created_at=row.created_at,
        )
        for row in rows
    ]


async def complete_google_oauth_login(
    db: AsyncSession,
    *,
    provider_account_id: str,
    email: str,
    full_name: str,
    email_verified: bool,
    ip_address: str | None,
    user_agent: str | None,
    request_id: str | None,
) -> tuple[AuthResponse, str | None]:
    """Authenticate or create user from verified Google OIDC claims while enforcing MFA."""
    if not email_verified:
        raise AuthenticationError(
            "Google account email must be verified.",
            code="OAUTH_EMAIL_UNVERIFIED",
        )

    normalized_email = email.strip().lower()
    oauth_row = (
        await db.execute(
            select(OAuthAccount).where(
                OAuthAccount.provider == "google",
                OAuthAccount.provider_account_id == provider_account_id,
            )
        )
    ).scalar_one_or_none()

    user: User | None = None
    if oauth_row:
        user = await db.get(User, oauth_row.user_id)
    else:
        user = (
            await db.execute(select(User).where(func.lower(User.email) == normalized_email))
        ).scalar_one_or_none()
        if not user:
            user = User(
                email=normalized_email,
                full_name=full_name or normalized_email.split("@")[0],
                email_verified_at=datetime.now(UTC),
            )
            db.add(user)
            await db.flush()
        elif user.email_verified_at is None:
            user.email_verified_at = datetime.now(UTC)

        db.add(
            OAuthAccount(
                user_id=user.id,
                provider="google",
                provider_account_id=provider_account_id,
                provider_email=normalized_email,
            )
        )
        await db.flush()

    if not user or not user.is_active:
        raise AuthenticationError("Account is disabled.")

    if user.mfa_enabled:
        await db.commit()
        challenge = create_mfa_challenge_token(user_id=user.id, provider="google")
        return (
            AuthResponse(
                status="mfa_required",
                mfa_challenge_token=challenge,
                user=_user_summary(user),
            ),
            None,
        )

    auth_resp, raw_refresh = await _issue_session_and_tokens(
        db,
        user=user,
        mfa_verified=False,
        ip_address=ip_address,
        user_agent=user_agent,
        device_label="Google OAuth",
    )
    await record_audit_log(
        db,
        action="auth.oauth.google_login",
        resource_type="user",
        resource_id=user.id,
        actor_user_id=user.id,
        ip_address=ip_address,
        user_agent=user_agent,
        request_id=request_id,
    )
    await db.commit()
    return auth_resp, raw_refresh
