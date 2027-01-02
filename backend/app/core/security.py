import asyncio
import base64
import hashlib
import io
import os
import secrets
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
import pyotp
import qrcode
import qrcode.image.svg
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import settings
from app.core.exceptions import AppError, AuthenticationError

_PASSWORD_HASHER = PasswordHasher(
    time_cost=3,
    memory_cost=65536,
    parallelism=4,
    hash_len=32,
    salt_len=16,
)
_ARGON2_SEMAPHORE = asyncio.Semaphore(4)

COMMON_WEAK_PASSWORDS = frozenset(
    {
        "password123",
        "password1234",
        "1234567890",
        "123456789012",
        "qwertyuiop",
        "qwerty123456",
        "admin12345",
        "letmein1234",
        "welcome1234",
        "clausen123",
    }
)


def uuid7() -> uuid.UUID:
    """Generate an RFC 9562 UUIDv7 for B-tree index locality."""
    timestamp_ms = time.time_ns() // 1_000_000
    rand_bytes = os.urandom(10)
    rand_a = int.from_bytes(rand_bytes[:2], "big") & 0x0FFF
    rand_b = int.from_bytes(rand_bytes[2:], "big") & 0x3FFFFFFFFFFFFFFF
    value = (
        ((timestamp_ms & 0xFFFFFFFFFFFF) << 80)
        | (0x7 << 76)
        | (rand_a << 64)
        | (0x2 << 62)
        | rand_b
    )
    return uuid.UUID(int=value)


def validate_password_policy(password: str) -> None:
    """Enforce NIST-aligned length and basic weak-password checks."""
    if len(password) < 10 or len(password) > 128:
        raise AppError(
            "Password must be between 10 and 128 characters.",
            code="WEAK_PASSWORD",
            status_code=422,
        )
    stripped = password.strip()
    if not stripped or len(set(password)) < 4:
        raise AppError(
            "Password is too predictable; use a stronger passphrase.",
            code="WEAK_PASSWORD",
            status_code=422,
        )
    if password.lower() in COMMON_WEAK_PASSWORDS:
        raise AppError(
            "Password matches a commonly breached pattern; choose a unique passphrase.",
            code="WEAK_PASSWORD",
            status_code=422,
        )


def hash_password(password: str) -> str:
    """Hash a password synchronously using Argon2id."""
    return _PASSWORD_HASHER.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a password synchronously against an Argon2id hash."""
    try:
        return _PASSWORD_HASHER.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError):
        return False


async def hash_password_async(password: str) -> str:
    """Hash password with Argon2id bounded by a memory-safety semaphore."""
    async with _ARGON2_SEMAPHORE:
        return await asyncio.to_thread(hash_password, password)


async def verify_password_async(password: str, password_hash: str) -> bool:
    """Verify password with Argon2id bounded by a memory-safety semaphore."""
    async with _ARGON2_SEMAPHORE:
        return await asyncio.to_thread(verify_password, password, password_hash)


def generate_random_token(nbytes: int = 32) -> str:
    """Generate a URL-safe cryptographically random token."""
    return secrets.token_urlsafe(nbytes)


def sha256_hex(value: str) -> str:
    """Return hex-encoded SHA-256 digest of a string."""
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _derive_aes_key(raw_key: str) -> bytes:
    """Normalize configured encryption key into 32 AES-256 key bytes."""
    raw_bytes = raw_key.encode("utf-8")
    if len(raw_bytes) == 32:
        return raw_bytes
    try:
        decoded = base64.urlsafe_b64decode(raw_bytes + b"=" * (-len(raw_bytes) % 4))
        if len(decoded) == 32:
            return decoded
    except Exception:
        pass
    return hashlib.sha256(raw_bytes).digest()


def encrypt_aes_gcm(plaintext: str, *, aad: str = "") -> str:
    """Encrypt plaintext using AES-256-GCM with 96-bit nonce and optional AAD."""
    key = _derive_aes_key(settings.integration_encryption_key)
    nonce = os.urandom(12)
    aesgcm = AESGCM(key)
    ciphertext = aesgcm.encrypt(
        nonce,
        plaintext.encode("utf-8"),
        aad.encode("utf-8") if aad else None,
    )
    return base64.urlsafe_b64encode(nonce + ciphertext).decode("ascii")


def decrypt_aes_gcm(encoded_payload: str, *, aad: str = "") -> str:
    """Decrypt AES-256-GCM payload, supporting rotated previous encryption keys."""
    raw = base64.urlsafe_b64decode(encoded_payload.encode("ascii"))
    if len(raw) < 13:
        raise AuthenticationError("Invalid encrypted payload.", code="CRYPTO_DECRYPT_FAILED")
    nonce, ciphertext = raw[:12], raw[12:]
    aad_bytes = aad.encode("utf-8") if aad else None

    candidate_keys = [settings.integration_encryption_key]
    if settings.integration_encryption_previous_keys:
        candidate_keys.extend(
            k.strip()
            for k in settings.integration_encryption_previous_keys.split(",")
            if k.strip()
        )

    for raw_key in candidate_keys:
        key = _derive_aes_key(raw_key)
        aesgcm = AESGCM(key)
        try:
            plaintext = aesgcm.decrypt(nonce, ciphertext, aad_bytes)
            return plaintext.decode("utf-8")
        except Exception:
            continue

    raise AuthenticationError(
        "Unable to decrypt protected secret.",
        code="CRYPTO_DECRYPT_FAILED",
    )


def create_access_token(
    *,
    user_id: uuid.UUID,
    session_id: uuid.UUID,
    mfa_verified: bool,
) -> str:
    """Issue a short-lived JWT access token with minimal identity claims."""
    now = datetime.now(UTC)
    exp = now + timedelta(minutes=settings.jwt_access_token_expire_minutes)
    payload = {
        "sub": str(user_id),
        "sid": str(session_id),
        "jti": str(uuid7()),
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
        "mfa": mfa_verified,
        "type": "access",
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm="HS256")


def create_mfa_challenge_token(
    *,
    user_id: uuid.UUID,
    provider: str = "password",
) -> str:
    """Issue a 5-minute MFA challenge token (cannot access API resources)."""
    now = datetime.now(UTC)
    exp = now + timedelta(minutes=5)
    payload = {
        "sub": str(user_id),
        "jti": str(uuid7()),
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
        "scope": "mfa_challenge",
        "provider": provider,
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm="HS256")


def create_signed_state_token(payload: dict[str, Any], ttl_minutes: int = 10) -> str:
    """Create a short-lived signed JWT for OAuth PKCE state verification."""
    now = datetime.now(UTC)
    exp = now + timedelta(minutes=ttl_minutes)
    data = {
        **payload,
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    return jwt.encode(data, settings.jwt_secret_key, algorithm="HS256")


def decode_jwt(token: str) -> dict[str, Any]:
    """Decode and validate an HS256 JWT."""
    try:
        return jwt.decode(token, settings.jwt_secret_key, algorithms=["HS256"])
    except jwt.ExpiredSignatureError as exc:
        raise AuthenticationError("Token has expired.", code="TOKEN_EXPIRED") from exc
    except jwt.InvalidTokenError as exc:
        raise AuthenticationError("Invalid authentication token.", code="INVALID_TOKEN") from exc


def generate_totp_secret() -> str:
    """Generate a 160-bit Base32 TOTP secret."""
    return pyotp.random_base32(length=32)


def build_totp_uri(secret: str, email: str, issuer: str = "Clausen") -> str:
    """Build standard otpauth:// provisioning URI."""
    return pyotp.TOTP(secret).provisioning_uri(name=email, issuer_name=issuer)


def generate_qr_svg_data_uri(provisioning_uri: str) -> str:
    """Render provisioning URI as a compact inline SVG data URI."""
    img = qrcode.make(
        provisioning_uri,
        image_factory=qrcode.image.svg.SvgPathImage,
        box_size=8,
        border=2,
    )
    buf = io.BytesIO()
    img.save(buf)
    encoded = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/svg+xml;base64,{encoded}"


def verify_totp_code(
    secret: str,
    code: str,
    *,
    last_timestep: int | None = None,
) -> tuple[bool, int | None]:
    """Verify a 6-digit TOTP code with ±1 window and replay timestep protection."""
    cleaned = "".join(ch for ch in code if ch.isdigit())
    if len(cleaned) != 6:
        return False, None

    totp = pyotp.TOTP(secret)
    now_ts = int(time.time())
    current_step = now_ts // totp.interval

    for offset in (-1, 0, 1):
        candidate_step = current_step + offset
        if last_timestep is not None and candidate_step <= last_timestep:
            continue
        expected = totp.at(candidate_step * totp.interval)
        if secrets.compare_digest(expected, cleaned):
            return True, candidate_step

    return False, None


def generate_recovery_codes(count: int = 10) -> list[str]:
    """Generate human-readable single-use MFA recovery codes."""
    codes: list[str] = []
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    for _ in range(count):
        part1 = "".join(secrets.choice(alphabet) for _ in range(4))
        part2 = "".join(secrets.choice(alphabet) for _ in range(4))
        codes.append(f"{part1}-{part2}")
    return codes
