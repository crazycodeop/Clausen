# Signature Provider Integrations

## 1. Provider Classification (Production vs Sandbox)
Clausen strictly distinguishes real provider integrations from sandbox/developer configurations:
- **DocuSign (Sandbox / Production API):** Uses real DocuSign REST API v2.1 (`https://demo.docusign.net/restapi` for sandbox; configurable `base_url` for production) with JWT Grant auto-refresh and AES-256-GCM encrypted credentials stored in `integration_credentials`.
- **No silent fake execution:** Missing credentials return `422 DOCUSIGN_CREDENTIALS_MISSING`; expired tokens return `502 DOCUSIGN_TOKEN_EXPIRED`; provider errors return `502 DOCUSIGN_API_ERROR`.

## 2. Signature Placement (Footer & Auto-Footer Custom Placement)
Implemented in `frontend/src/components/contracts/SignaturePlacementEditor.jsx` and `backend/app/modules/signatures/adapters.py`:
- **Footer (Standard):** Automatically places `signHereTabs` on every page (`1..N`) using actual oriented PDF dimensions.
- **Custom Sign Placement:** Automatically initializes default footer signature boxes (**Internal Sign** + **External Party Sign**) across every page as editable drafts. Users can drag to move, drag the corner handle to resize, double-click labels to switch roles, delete individual boxes, clear a page, add multiple boxes per page, or re-apply footer defaults.
- **Large-document performance:** Lazy `IntersectionObserver` canvas rendering + searchable page selector (`Page X (N)`) for 30–50+ page documents.
- **Rotation-aware coordinates:** Backend reads PDF `cropbox`/`mediabox` and swaps width/height when `/Rotate` is `90°` or `270°` so landscape and rotated pages receive DocuSign tabs at the exact configured positions.

## 3. Public Signing Portal Security
- Signers receive opaque hashed capability tokens (`access_token_hash`) with expiration (`access_expires_at`) and strict post-sign session expiration (`post_sign_expires_at`, 5-minute window).
- External signers must verify an emailed one-time code (OTP) before viewing or signing the document.
- Every view, OTP verification, signing launch, completion, and decline is recorded immutably in `audit_logs`.

## 4. Verification Status
- **Implemented & tested:** Rotation-aware coordinate extraction (`test_compare_versions_hardened.py`), automatic multi-page footer placement (`buildFooterPlacements.test.js`: 1, 5, 30, 50 pages + mixed sizes), OTP gate, and DocuSign sandbox integration.
- **Requires production credentials to certify:** Production DocuSign Go-Live review, production HMAC webhook signature verification testing against live DocuSign Connect traffic, and real legally binding certificate verification.
