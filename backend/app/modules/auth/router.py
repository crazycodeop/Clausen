import base64
import hashlib
import secrets
from urllib.parse import urlencode
from uuid import UUID

import httpx
import jwt as pyjwt
from fastapi import APIRouter, Cookie, Depends, Query, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.deps import AuthContext, extract_client_meta, get_current_auth
from app.core.exceptions import AppError, AuthenticationError
from app.core.security import create_signed_state_token, decode_jwt
from app.modules.auth import service as auth_service
from app.modules.auth.schemas import (
    AuthResponse,
    ForgotPasswordRequest,
    LoginAttemptItem,
    LoginRequest,
    MeResponse,
    MfaChallengeVerifyRequest,
    MfaDisableRequest,
    RecoveryCodesResponse,
    RefreshRequest,
    RegisterRequest,
    RegisterResponse,
    ResendVerificationRequest,
    ResetPasswordRequest,
    SessionItem,
    TotpConfirmRequest,
    TotpEnrollResponse,
    UserSummary,
    VerifyEmailRequest,
)

router = APIRouter(prefix="/auth", tags=["Authentication & MFA"])


def _set_refresh_cookie(response: Response, raw_refresh_token: str) -> None:
    response.set_cookie(
        key=settings.refresh_cookie_name,
        value=raw_refresh_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        max_age=settings.jwt_refresh_token_expire_days * 86400,
        path="/api/v1/auth",
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.refresh_cookie_name,
        path="/api/v1/auth",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
    )


@router.post("/register", response_model=RegisterResponse, status_code=status.HTTP_201_CREATED)
async def register(
    payload: RegisterRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> RegisterResponse:
    raise AppError(
        "Public registration is disabled. Contact your workspace administrator for an account.",
        code="PUBLIC_SIGNUP_DISABLED",
        status_code=403,
    )


@router.post("/verify-email", response_model=UserSummary)
async def verify_email(
    payload: VerifyEmailRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> UserSummary:
    ip_addr, user_agent, request_id = extract_client_meta(request)
    return await auth_service.verify_email_token(
        db,
        token=payload.token,
        ip_address=ip_addr,
        user_agent=user_agent,
        request_id=request_id,
    )


@router.post("/resend-verification", status_code=status.HTTP_202_ACCEPTED)
async def resend_verification(
    payload: ResendVerificationRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    await auth_service.resend_verification_email(db, email=payload.email)
    return {"message": "If an unverified account exists, a verification email has been sent."}


@router.post("/login", response_model=AuthResponse)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> AuthResponse:
    ip_addr, user_agent, request_id = extract_client_meta(request)
    auth_resp, raw_refresh = await auth_service.login_with_password(
        db,
        email=payload.email,
        password=payload.password,
        device_label=payload.device_label,
        ip_address=ip_addr,
        user_agent=user_agent,
        request_id=request_id,
    )
    if raw_refresh:
        _set_refresh_cookie(response, raw_refresh)
    return auth_resp


@router.post("/mfa/verify", response_model=AuthResponse)
async def verify_mfa(
    payload: MfaChallengeVerifyRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> AuthResponse:
    ip_addr, user_agent, request_id = extract_client_meta(request)
    auth_resp, raw_refresh = await auth_service.verify_mfa_challenge(
        db,
        mfa_challenge_token=payload.mfa_challenge_token,
        code=payload.code,
        ip_address=ip_addr,
        user_agent=user_agent,
        request_id=request_id,
    )
    _set_refresh_cookie(response, raw_refresh)
    return auth_resp


@router.post("/refresh", response_model=AuthResponse)
async def refresh(
    request: Request,
    response: Response,
    payload: RefreshRequest | None = None,
    refresh_cookie: str | None = Cookie(default=None, alias=settings.refresh_cookie_name),
    db: AsyncSession = Depends(get_db),
) -> AuthResponse:
    raw_token = refresh_cookie or (payload.refresh_token if payload else None)
    if not raw_token:
        raise AuthenticationError("Missing refresh token.", code="MISSING_REFRESH_TOKEN")

    ip_addr, user_agent, request_id = extract_client_meta(request)
    try:
        auth_resp, new_raw_refresh = await auth_service.rotate_refresh_token(
            db,
            raw_refresh_token=raw_token,
            ip_address=ip_addr,
            user_agent=user_agent,
            request_id=request_id,
        )
    except AuthenticationError:
        _clear_refresh_cookie(response)
        raise

    _set_refresh_cookie(response, new_raw_refresh)
    return auth_resp


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    response: Response,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> None:
    await auth_service.revoke_session(db, user_id=auth.user.id, session_id=auth.session.id)
    _clear_refresh_cookie(response)


@router.post("/logout-all", status_code=status.HTTP_204_NO_CONTENT)
async def logout_all(
    response: Response,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> None:
    await auth_service.revoke_all_sessions(db, user_id=auth.user.id)
    _clear_refresh_cookie(response)


@router.post("/forgot-password", status_code=status.HTTP_202_ACCEPTED)
async def forgot_password(
    payload: ForgotPasswordRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    await auth_service.request_password_reset(db, email=payload.email)
    return {"message": "If an account exists for this email, a password reset link has been sent."}


@router.post("/reset-password")
async def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    ip_addr, user_agent, request_id = extract_client_meta(request)
    await auth_service.reset_password_with_token(
        db,
        token=payload.token,
        new_password=payload.new_password,
        ip_address=ip_addr,
        user_agent=user_agent,
        request_id=request_id,
    )
    _clear_refresh_cookie(response)
    return {"message": "Password updated. All active sessions have been signed out."}


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=10, max_length=128)


@router.post("/change-password")
async def change_password(
    payload: ChangePasswordRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Allow any authenticated org user to change their password and revoke other sessions."""
    from datetime import UTC, datetime

    from sqlalchemy import update

    from app.core.security import (
        hash_password_async,
        validate_password_policy,
        verify_password_async,
    )
    from app.modules.audit.service import record_audit_log
    from app.modules.auth.models import UserSession

    if not auth.user.password_hash or not await verify_password_async(
        payload.current_password, auth.user.password_hash
    ):
        raise AppError(
            "Current password is incorrect.",
            code="INVALID_CURRENT_PASSWORD",
            status_code=400,
        )
    if payload.current_password == payload.new_password:
        raise AppError(
            "New password must be different from your current password.",
            code="PASSWORD_UNCHANGED",
            status_code=400,
        )
    validate_password_policy(payload.new_password)
    auth.user.password_hash = await hash_password_async(payload.new_password)

    # Revoke all OTHER active sessions so stolen refresh/access tokens stop working immediately.
    now = datetime.now(UTC)
    revoked_res = await db.execute(
        update(UserSession)
        .where(
            UserSession.user_id == auth.user.id,
            UserSession.id != auth.session.id,
            UserSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    revoked_count = int(revoked_res.rowcount or 0)

    await record_audit_log(
        db,
        action="auth.password.changed",
        resource_type="user",
        resource_id=auth.user.id,
        actor_user_id=auth.user.id,
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
        request_id=auth.request_id,
        metadata={"other_sessions_revoked": revoked_count},
    )
    await db.commit()
    return {
        "message": (
            f"Password updated successfully. {revoked_count} other session(s) signed out."
            if revoked_count
            else "Password updated successfully."
        )
    }


@router.get("/oauth/google/start")
async def google_oauth_start(response: Response) -> dict[str, str]:
    if not settings.google_client_id:
        raise AppError(
            "Google OAuth is not configured on this environment.",
            code="OAUTH_NOT_CONFIGURED",
            status_code=501,
        )

    code_verifier = secrets.token_urlsafe(48)
    code_challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(code_verifier.encode("ascii")).digest())
        .rstrip(b"=")
        .decode("ascii")
    )
    nonce = secrets.token_urlsafe(24)
    state_token = create_signed_state_token(
        {"cv": code_verifier, "nonce": nonce},
        ttl_minutes=10,
    )
    response.set_cookie(
        key="oauth_state",
        value=state_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=600,
        path="/api/v1/auth/oauth/google",
    )

    params = urlencode(
        {
            "client_id": settings.google_client_id,
            "redirect_uri": settings.google_redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state_token,
            "nonce": nonce,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
            "access_type": "offline",
            "prompt": "select_account",
        }
    )
    return {"authorization_url": f"https://accounts.google.com/o/oauth2/v2/auth?{params}"}


@router.get("/oauth/google/callback", response_model=AuthResponse)
async def google_oauth_callback(
    request: Request,
    response: Response,
    code: str = Query(...),
    state: str = Query(...),
    oauth_state_cookie: str | None = Cookie(default=None, alias="oauth_state"),
    db: AsyncSession = Depends(get_db),
) -> AuthResponse:
    if not settings.google_client_id or not settings.google_client_secret:
        raise AppError(
            "Google OAuth is not configured on this environment.",
            code="OAUTH_NOT_CONFIGURED",
            status_code=501,
        )

    if not oauth_state_cookie or not secrets.compare_digest(oauth_state_cookie, state):
        raise AuthenticationError("Invalid OAuth state parameter.", code="INVALID_OAUTH_STATE")

    state_claims = decode_jwt(state)
    code_verifier = state_claims.get("cv")
    expected_nonce = state_claims.get("nonce")
    if not code_verifier or not expected_nonce:
        raise AuthenticationError("Malformed OAuth PKCE state.", code="INVALID_OAUTH_STATE")

    async with httpx.AsyncClient(timeout=10.0) as client:
        token_resp = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "redirect_uri": settings.google_redirect_uri,
                "grant_type": "authorization_code",
                "code_verifier": code_verifier,
            },
        )
        if token_resp.status_code != 200:
            raise AuthenticationError("Google OAuth token exchange failed.", code="OAUTH_FAILED")
        id_token = token_resp.json().get("id_token")
        if not id_token:
            raise AuthenticationError("Google OAuth missing ID token.", code="OAUTH_FAILED")

        jwks_resp = await client.get("https://www.googleapis.com/oauth2/v3/certs")
        jwks_resp.raise_for_status()
        jwks_client = pyjwt.PyJWKSet.from_dict(jwks_resp.json())
        header = pyjwt.get_unverified_header(id_token)
        signing_key = next(
            (k.key for k in jwks_client.keys if k.key_id == header.get("kid")),
            None,
        )
        if signing_key is None:
            raise AuthenticationError("Unable to verify Google ID token key.", code="OAUTH_FAILED")

        id_claims = pyjwt.decode(
            id_token,
            key=signing_key,
            algorithms=["RS256"],
            audience=settings.google_client_id,
            issuer=["https://accounts.google.com", "accounts.google.com"],
        )

    if id_claims.get("nonce") != expected_nonce:
        raise AuthenticationError("Google OAuth nonce mismatch.", code="OAUTH_FAILED")

    response.delete_cookie("oauth_state", path="/api/v1/auth/oauth/google")
    ip_addr, user_agent, request_id = extract_client_meta(request)
    auth_resp, raw_refresh = await auth_service.complete_google_oauth_login(
        db,
        provider_account_id=str(id_claims["sub"]),
        email=str(id_claims["email"]),
        full_name=str(id_claims.get("name", "")),
        email_verified=bool(id_claims.get("email_verified")),
        ip_address=ip_addr,
        user_agent=user_agent,
        request_id=request_id,
    )
    if raw_refresh:
        _set_refresh_cookie(response, raw_refresh)
    return auth_resp


@router.get("/me", response_model=MeResponse)
async def get_me(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> MeResponse:
    workspaces = await auth_service.get_user_workspaces(db, auth.user.id)
    return MeResponse(
        user=auth_service._user_summary(auth.user),
        session_id=auth.session.id,
        mfa_verified=auth.mfa_verified,
        active_organization_id=auth.session.active_organization_id,
        organizations=workspaces,
    )


@router.post("/mfa/totp/enroll", response_model=TotpEnrollResponse)
async def enroll_totp(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> TotpEnrollResponse:
    method_id, secret, uri, qr_uri = await auth_service.enroll_totp(db, user=auth.user)
    return TotpEnrollResponse(
        method_id=method_id,
        secret=secret,
        otpauth_uri=uri,
        qr_svg_data_uri=qr_uri,
    )


@router.post("/mfa/totp/confirm", response_model=RecoveryCodesResponse)
async def confirm_totp(
    payload: TotpConfirmRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> RecoveryCodesResponse:
    codes = await auth_service.confirm_totp(
        db,
        user=auth.user,
        session=auth.session,
        method_id=payload.method_id,
        code=payload.code,
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
        request_id=auth.request_id,
    )
    return RecoveryCodesResponse(
        recovery_codes=codes,
        message="TOTP MFA enabled. Save these single-use recovery codes in a secure place.",
    )


@router.post("/mfa/disable")
async def disable_mfa(
    payload: MfaDisableRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    await auth_service.disable_mfa(
        db,
        user=auth.user,
        password=payload.password,
        code=payload.code,
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
        request_id=auth.request_id,
    )
    return {"message": "Two-factor authentication has been disabled."}


@router.post("/mfa/recovery-codes/regenerate", response_model=RecoveryCodesResponse)
async def regenerate_recovery_codes(
    payload: MfaDisableRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> RecoveryCodesResponse:
    codes = await auth_service.regenerate_recovery_codes(
        db,
        user=auth.user,
        password=payload.password,
        code=payload.code,
    )
    return RecoveryCodesResponse(
        recovery_codes=codes,
        message="New recovery codes generated. Previous unused codes have been invalidated.",
    )


@router.get("/sessions", response_model=list[SessionItem])
async def list_sessions(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> list[SessionItem]:
    return await auth_service.list_sessions(
        db, user_id=auth.user.id, current_session_id=auth.session.id
    )


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_session(
    session_id: UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> None:
    await auth_service.revoke_session(db, user_id=auth.user.id, session_id=session_id)


@router.get("/login-history", response_model=list[LoginAttemptItem])
async def get_login_history(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> list[LoginAttemptItem]:
    return await auth_service.list_login_history(db, user_id=auth.user.id)
