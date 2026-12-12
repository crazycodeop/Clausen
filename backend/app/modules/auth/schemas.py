from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)
    full_name: str = Field(min_length=2, max_length=200)
    organization_name: str | None = Field(default=None, min_length=2, max_length=200)


class VerifyEmailRequest(BaseModel):
    token: str = Field(min_length=10)


class ResendVerificationRequest(BaseModel):
    email: EmailStr


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    device_label: str | None = Field(default=None, max_length=150)


class MfaChallengeVerifyRequest(BaseModel):
    mfa_challenge_token: str = Field(min_length=10)
    code: str = Field(min_length=4, max_length=32)


class RefreshRequest(BaseModel):
    refresh_token: str | None = None


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=10)
    new_password: str = Field(min_length=10, max_length=128)


class TotpConfirmRequest(BaseModel):
    method_id: UUID
    code: str = Field(min_length=6, max_length=10)


class MfaDisableRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    code: str = Field(min_length=6, max_length=10)


class UserSummary(BaseModel):
    id: UUID
    email: EmailStr
    full_name: str
    email_verified: bool
    mfa_enabled: bool
    created_at: datetime


class WorkspaceSummary(BaseModel):
    id: UUID
    name: str
    slug: str
    is_owner: bool
    membership_id: UUID
    status: str


class AuthResponse(BaseModel):
    status: str = "authenticated"
    access_token: str | None = None
    token_type: str = "bearer"
    expires_in: int | None = None
    mfa_challenge_token: str | None = None
    user: UserSummary | None = None
    organizations: list[WorkspaceSummary] = Field(default_factory=list)
    active_organization_id: UUID | None = None


class RegisterResponse(BaseModel):
    user: UserSummary
    organization: WorkspaceSummary | None = None
    verification_required: bool = True
    message: str


class MeResponse(BaseModel):
    user: UserSummary
    session_id: UUID
    mfa_verified: bool
    active_organization_id: UUID | None
    organizations: list[WorkspaceSummary]


class TotpEnrollResponse(BaseModel):
    method_id: UUID
    secret: str
    otpauth_uri: str
    qr_svg_data_uri: str


class RecoveryCodesResponse(BaseModel):
    recovery_codes: list[str]
    message: str


class SessionItem(BaseModel):
    id: UUID
    active_organization_id: UUID | None
    ip_address: str | None
    user_agent: str | None
    device_label: str | None
    mfa_verified_at: datetime | None
    last_active_at: datetime
    expires_at: datetime
    revoked_at: datetime | None
    created_at: datetime
    is_current: bool


class LoginAttemptItem(BaseModel):
    id: UUID
    email_entered: str
    ip_address: str | None
    user_agent: str | None
    outcome: str
    created_at: datetime
