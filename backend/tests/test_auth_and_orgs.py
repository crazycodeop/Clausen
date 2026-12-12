import re
import secrets
from unittest.mock import AsyncMock, patch

import httpx
import jwt
import pyotp
from cryptography.hazmat.primitives.asymmetric import rsa

from app.core.config import settings


async def _fetch_mailpit_token(recipient_email: str, query_param: str = "token") -> str:
    """Fetch the latest email for recipient from Mailpit and extract query token."""
    async with httpx.AsyncClient(timeout=5.0) as client:
        resp = await client.get("http://mailpit:8025/api/v1/messages")
        resp.raise_for_status()
        messages = resp.json().get("messages", [])
        for msg in messages:
            to_addrs = [t.get("Address", "").lower() for t in msg.get("To", [])]
            if recipient_email.lower() in to_addrs:
                detail = await client.get(f"http://mailpit:8025/api/v1/message/{msg['ID']}")
                detail.raise_for_status()
                text = detail.json().get("Text", "")
                match = re.search(rf"{query_param}=([A-Za-z0-9_\-]+)", text)
                if match:
                    return match.group(1)
    raise AssertionError(f"No Mailpit token found for {recipient_email}")


def _unique_email(prefix: str) -> str:
    return f"{prefix}.{secrets.token_hex(4)}@example.com"


async def test_register_verify_login_refresh_and_replay_detection(api_client: httpx.AsyncClient):
    email = _unique_email("alice")
    password = "CorrectHorseBatteryStaple99"
    headers = {"X-Forwarded-For": f"10.0.1.{secrets.randbelow(200) + 1}"}

    # 1. Register user + initial organization
    reg = await api_client.post(
        "/api/v1/auth/register",
        headers=headers,
        json={
            "email": email,
            "password": password,
            "full_name": "Alice Counsel",
            "organization_name": f"Acme Legal {secrets.token_hex(3)}",
        },
    )
    assert reg.status_code == 201, reg.text
    reg_data = reg.json()
    assert reg_data["user"]["email"] == email
    assert reg_data["user"]["email_verified"] is False
    assert reg_data["organization"] is not None
    org_id = reg_data["organization"]["id"]

    # 2. Unverified user cannot log in
    blocked = await api_client.post(
        "/api/v1/auth/login",
        headers=headers,
        json={"email": email, "password": password},
    )
    assert blocked.status_code == 403
    assert blocked.json()["error"]["code"] == "EMAIL_NOT_VERIFIED"

    # 3. Extract verification token from Mailpit & verify email
    verify_token = await _fetch_mailpit_token(email)
    verified = await api_client.post(
        "/api/v1/auth/verify-email",
        headers=headers,
        json={"token": verify_token},
    )
    assert verified.status_code == 200
    assert verified.json()["email_verified"] is True

    # 4. Login succeeds and sets HttpOnly refresh cookie
    login = await api_client.post(
        "/api/v1/auth/login",
        headers=headers,
        json={"email": email, "password": password, "device_label": "Pytest Client"},
    )
    assert login.status_code == 200
    login_data = login.json()
    assert login_data["status"] == "authenticated"
    access_1 = login_data["access_token"]
    refresh_1 = login.cookies.get(settings.refresh_cookie_name)
    assert access_1
    assert refresh_1

    # 5. Authenticated /auth/me + /organizations/current
    me = await api_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {access_1}"})
    assert me.status_code == 200
    assert me.json()["organizations"][0]["id"] == org_id

    org_resp = await api_client.get(
        "/api/v1/organizations/current",
        headers={"Authorization": f"Bearer {access_1}", "X-Organization-Id": org_id},
    )
    assert org_resp.status_code == 200
    assert org_resp.json()["id"] == org_id

    # 6. Refresh token rotates cleanly
    api_client.cookies.set(settings.refresh_cookie_name, refresh_1)
    refreshed = await api_client.post("/api/v1/auth/refresh")
    assert refreshed.status_code == 200
    access_2 = refreshed.json()["access_token"]
    refresh_2 = refreshed.cookies.get(settings.refresh_cookie_name)
    assert access_2 != access_1
    assert refresh_2 and refresh_2 != refresh_1

    # 7. Replay of old refresh_1 triggers theft detection & revokes session + family!
    replay = await api_client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": refresh_1},
    )
    assert replay.status_code == 401
    assert replay.json()["error"]["code"] == "REFRESH_TOKEN_REUSE_DETECTED"

    # Both refresh_2 and access_2 must now fail because the parent session was revoked
    after_revoke_refresh = await api_client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": refresh_2},
    )
    assert after_revoke_refresh.status_code == 401

    after_revoke_me = await api_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {access_2}"},
    )
    assert after_revoke_me.status_code == 401


async def test_totp_mfa_enrollment_enforcement_and_recovery(api_client: httpx.AsyncClient):
    email = _unique_email("mfa")
    password = "StrongLegalPassphrase2026"
    headers = {"X-Forwarded-For": f"10.0.2.{secrets.randbelow(200) + 1}"}

    await api_client.post(
        "/api/v1/auth/register",
        headers=headers,
        json={
            "email": email,
            "password": password,
            "full_name": "MFA User",
            "organization_name": "MFA Org",
        },
    )
    await api_client.post(
        "/api/v1/auth/verify-email", json={"token": await _fetch_mailpit_token(email)}
    )

    login = await api_client.post(
        "/api/v1/auth/login", headers=headers, json={"email": email, "password": password}
    )
    access_token = login.json()["access_token"]
    auth_headers = {"Authorization": f"Bearer {access_token}", **headers}

    # Enroll TOTP
    enroll = await api_client.post("/api/v1/auth/mfa/totp/enroll", headers=auth_headers)
    assert enroll.status_code == 200
    enroll_data = enroll.json()
    secret = enroll_data["secret"]
    method_id = enroll_data["method_id"]
    assert enroll_data["qr_svg_data_uri"].startswith("data:image/svg+xml;base64,")

    totp = pyotp.TOTP(secret)
    code_now = totp.now()

    confirm = await api_client.post(
        "/api/v1/auth/mfa/totp/confirm",
        headers=auth_headers,
        json={"method_id": method_id, "code": code_now},
    )
    assert confirm.status_code == 200
    recovery_codes = confirm.json()["recovery_codes"]
    assert len(recovery_codes) == 10

    # New login MUST require MFA challenge and NOT issue tokens
    login2 = await api_client.post(
        "/api/v1/auth/login", headers=headers, json={"email": email, "password": password}
    )
    assert login2.status_code == 200
    assert login2.json()["status"] == "mfa_required"
    assert login2.json()["access_token"] is None
    challenge = login2.json()["mfa_challenge_token"]

    # Replaying the exact same TOTP timestep code MUST fail
    replay_totp = await api_client.post(
        "/api/v1/auth/mfa/verify",
        headers=headers,
        json={"mfa_challenge_token": challenge, "code": code_now},
    )
    assert replay_totp.status_code == 401

    # Single-use recovery code succeeds and burns that recovery code
    verify_rec = await api_client.post(
        "/api/v1/auth/mfa/verify",
        headers=headers,
        json={"mfa_challenge_token": challenge, "code": recovery_codes[0]},
    )
    assert verify_rec.status_code == 200
    mfa_access = verify_rec.json()["access_token"]
    assert mfa_access

    # Using the same recovery code again fails
    login3 = await api_client.post(
        "/api/v1/auth/login", headers=headers, json={"email": email, "password": password}
    )
    challenge3 = login3.json()["mfa_challenge_token"]
    reuse_rec = await api_client.post(
        "/api/v1/auth/mfa/verify",
        headers=headers,
        json={"mfa_challenge_token": challenge3, "code": recovery_codes[0]},
    )
    assert reuse_rec.status_code == 401

    # Disable MFA using another unused recovery code
    disabled = await api_client.post(
        "/api/v1/auth/mfa/disable",
        headers={"Authorization": f"Bearer {mfa_access}"},
        json={"password": password, "code": recovery_codes[1]},
    )
    assert disabled.status_code == 200


async def test_password_reset_revokes_existing_sessions(api_client: httpx.AsyncClient):
    email = _unique_email("reset")
    pw1 = "InitialPassphrase111"
    pw2 = "UpdatedPassphrase222"
    headers = {"X-Forwarded-For": f"10.0.3.{secrets.randbelow(200) + 1}"}

    await api_client.post(
        "/api/v1/auth/register",
        headers=headers,
        json={"email": email, "password": pw1, "full_name": "Reset User"},
    )
    await api_client.post(
        "/api/v1/auth/verify-email", json={"token": await _fetch_mailpit_token(email)}
    )
    login = await api_client.post(
        "/api/v1/auth/login", headers=headers, json={"email": email, "password": pw1}
    )
    old_access = login.json()["access_token"]

    # Forgot password returns generic 202 even for non-existent email
    unknown = await api_client.post(
        "/api/v1/auth/forgot-password",
        json={"email": f"nobody.{secrets.token_hex(4)}@example.com"},
    )
    assert unknown.status_code == 202

    forgot = await api_client.post("/api/v1/auth/forgot-password", json={"email": email})
    assert forgot.status_code == 202

    reset_token = await _fetch_mailpit_token(email)
    reset = await api_client.post(
        "/api/v1/auth/reset-password",
        json={"token": reset_token, "new_password": pw2},
    )
    assert reset.status_code == 200

    # Prior session must be revoked
    me_old = await api_client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {old_access}"}
    )
    assert me_old.status_code == 401

    # New password works
    login_new = await api_client.post(
        "/api/v1/auth/login", headers=headers, json={"email": email, "password": pw2}
    )
    assert login_new.status_code == 200


async def test_departments_and_workspace_invitations(api_client: httpx.AsyncClient):
    owner_email = _unique_email("owner")
    member_email = _unique_email("member")
    password = "SecureOrgPassword2026"
    headers = {"X-Forwarded-For": f"10.0.4.{secrets.randbelow(200) + 1}"}

    reg = await api_client.post(
        "/api/v1/auth/register",
        headers=headers,
        json={
            "email": owner_email,
            "password": password,
            "full_name": "Owner Admin",
            "organization_name": f"Global Corp {secrets.token_hex(2)}",
        },
    )
    org_id = reg.json()["organization"]["id"]
    await api_client.post(
        "/api/v1/auth/verify-email", json={"token": await _fetch_mailpit_token(owner_email)}
    )
    owner_login = await api_client.post(
        "/api/v1/auth/login", headers=headers, json={"email": owner_email, "password": password}
    )
    owner_token = owner_login.json()["access_token"]
    org_headers = {"Authorization": f"Bearer {owner_token}", "X-Organization-Id": org_id}

    # Create department
    dept = await api_client.post(
        "/api/v1/organizations/current/departments",
        headers=org_headers,
        json={"name": "Legal Operations", "code": "LEGAL"},
    )
    assert dept.status_code == 201
    dept_id = dept.json()["id"]

    # Invite teammate
    invite = await api_client.post(
        "/api/v1/organizations/current/invitations",
        headers=org_headers,
        json={"email": member_email, "department_ids": [dept_id]},
    )
    assert invite.status_code == 201
    invite_token = await _fetch_mailpit_token(member_email)

    # Teammate registers standalone and verifies email
    await api_client.post(
        "/api/v1/auth/register",
        headers=headers,
        json={"email": member_email, "password": password, "full_name": "Teammate Counsel"},
    )
    await api_client.post(
        "/api/v1/auth/verify-email", json={"token": await _fetch_mailpit_token(member_email)}
    )
    mem_login = await api_client.post(
        "/api/v1/auth/login", headers=headers, json={"email": member_email, "password": password}
    )
    mem_token = mem_login.json()["access_token"]

    # Accept invitation
    accept = await api_client.post(
        "/api/v1/invitations/accept",
        headers={"Authorization": f"Bearer {mem_token}"},
        json={"token": invite_token},
    )
    assert accept.status_code == 200
    assert accept.json()["id"] == org_id

    # Verify member appears in org members with Legal Operations department
    members = await api_client.get("/api/v1/organizations/current/members", headers=org_headers)
    assert members.status_code == 200
    teammate = next(m for m in members.json() if m["email"] == member_email)
    assert dept_id in teammate["department_ids"]


async def test_google_oauth_pkce_flow_mocked(api_client: httpx.AsyncClient, monkeypatch):
    monkeypatch.setattr(settings, "google_client_id", "test-google-client-id")
    monkeypatch.setattr(settings, "google_client_secret", "test-google-client-secret")

    start = await api_client.get("/api/v1/auth/oauth/google/start")
    assert start.status_code == 200
    auth_url = start.json()["authorization_url"]
    state = re.search(r"state=([^&]+)", auth_url).group(1)
    nonce = re.search(r"nonce=([^&]+)", auth_url).group(1)
    oauth_cookie = start.cookies.get("oauth_state")

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_jwk = jwt.algorithms.RSAAlgorithm.to_jwk(private_key.public_key(), as_dict=True)
    public_jwk["kid"] = "google-test-kid"

    oauth_email = _unique_email("googleuser")
    id_token = jwt.encode(
        {
            "iss": "https://accounts.google.com",
            "aud": "test-google-client-id",
            "sub": f"google-sub-{secrets.token_hex(4)}",
            "email": oauth_email,
            "email_verified": True,
            "name": "Google OAuth Counsel",
            "nonce": nonce,
        },
        private_key,
        algorithm="RS256",
        headers={"kid": "google-test-kid"},
    )

    mock_token_resp = httpx.Response(
        200,
        json={"id_token": id_token},
        request=httpx.Request("POST", "https://oauth2.googleapis.com/token"),
    )
    mock_jwks_resp = httpx.Response(
        200,
        json={"keys": [public_jwk]},
        request=httpx.Request("GET", "https://www.googleapis.com/oauth2/v3/certs"),
    )

    with patch("app.modules.auth.router.httpx.AsyncClient") as mock_client_cls:
        mock_client = AsyncMock()
        mock_client.post = AsyncMock(return_value=mock_token_resp)
        mock_client.get = AsyncMock(return_value=mock_jwks_resp)
        mock_client.__aenter__ = AsyncMock(return_value=mock_client)
        mock_client.__aexit__ = AsyncMock(return_value=None)
        mock_client_cls.return_value = mock_client

        api_client.cookies.set("oauth_state", oauth_cookie)
        cb = await api_client.get(
            "/api/v1/auth/oauth/google/callback",
            params={"code": "fake-auth-code", "state": state},
        )
        assert cb.status_code == 200, cb.text
        data = cb.json()
        assert data["status"] == "authenticated"
        assert data["user"]["email"] == oauth_email
        assert data["user"]["email_verified"] is True
