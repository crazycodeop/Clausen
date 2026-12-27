"""Branded, email-client-safe HTML email templates for Clausen.

Uses table-based layout and inline CSS for consistent rendering across Gmail,
Outlook, Apple Mail, and mobile clients. Avoids orange primary colors in favor
of Clausen's deep slate navy (#1b4673).
"""

import html
from collections.abc import Sequence

BRAND_PRIMARY = "#1b4673"
BRAND_PRIMARY_DARK = "#143558"
BG_CANVAS = "#f4f6f9"
BG_CARD = "#ffffff"
BORDER_COLOR = "#e2e6ec"
TEXT_PRIMARY = "#111827"
TEXT_SECONDARY = "#4b5563"
TEXT_MUTED = "#6b7280"

_BADGE_STYLES: dict[str, tuple[str, str]] = {
    "info": ("#edf3fa", "#1b4673"),
    "success": ("#ecfdf5", "#047857"),
    "warning": ("#fef3c7", "#92400e"),
    "danger": ("#fef2f2", "#b91c1c"),
}


def render_email_html(
    *,
    title: str,
    eyebrow: str = "Clausen",
    badge_label: str | None = None,
    badge_tone: str = "info",
    greeting: str | None = None,
    intro: str | None = None,
    body_html: str | None = None,
    details: Sequence[tuple[str, str]] = (),
    otp_code: str | None = None,
    cta_label: str | None = None,
    cta_url: str | None = None,
    note: str | None = None,
) -> str:
    """Render a complete, responsive HTML email document."""
    bg_badge, fg_badge = _BADGE_STYLES.get(badge_tone, _BADGE_STYLES["info"])

    badge_html = ""
    if badge_label:
        badge_html = (
            f'<div style="margin-bottom:14px;">'
            f'<span style="display:inline-block;padding:4px 10px;border-radius:999px;'
            f'background:{bg_badge};color:{fg_badge};font-size:11px;font-weight:600;'
            f'letter-spacing:0.04em;text-transform:uppercase;">'
            f"{html.escape(badge_label)}</span></div>"
        )

    greeting_html = (
        f'<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:{TEXT_PRIMARY};">'
        f"{html.escape(greeting)}</p>"
        if greeting
        else ""
    )
    intro_html = (
        f'<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:{TEXT_SECONDARY};">'
        f"{intro}</p>"
        if intro
        else ""
    )
    content_html = (
        f'<div style="margin:0 0 16px;font-size:14px;line-height:1.6;color:{TEXT_SECONDARY};">'
        f"{body_html}</div>"
        if body_html
        else ""
    )

    details_html = ""
    if details:
        rows_html = []
        for idx, (label, val) in enumerate(details):
            border_top = f"border-top:1px solid {BORDER_COLOR};" if idx > 0 else ""
            rows_html.append(
                f"<tr>"
                f'<td style="padding:10px 14px;{border_top}font-size:12px;font-weight:600;'
                f'color:{TEXT_MUTED};width:36%;vertical-align:top;">'
                f"{html.escape(label)}</td>"
                f'<td style="padding:10px 14px;{border_top}font-size:13px;font-weight:500;'
                f'color:{TEXT_PRIMARY};vertical-align:top;">'
                f"{html.escape(val)}</td>"
                f"</tr>"
            )
        details_html = (
            f'<table role="presentation" cellpadding="0" cellspacing="0" width="100%" '
            f'style="margin:16px 0 20px;border:1px solid {BORDER_COLOR};border-radius:8px;'
            f'border-collapse:separate;border-spacing:0;background:#fafbfc;">'
            f"{''.join(rows_html)}"
            f"</table>"
        )

    otp_html = ""
    if otp_code:
        otp_html = (
            f'<div style="margin:20px 0;padding:18px 20px;text-align:center;'
            f'background:#f0f5fa;border:1px solid #d4e2f1;border-radius:8px;">'
            f'<div style="font-size:11px;font-weight:600;letter-spacing:0.06em;'
            f'text-transform:uppercase;color:{TEXT_MUTED};margin-bottom:6px;">'
            f"Verification Code</div>"
            f'<div style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;'
            f'font-size:30px;font-weight:700;letter-spacing:0.28em;color:{BRAND_PRIMARY};">'
            f"{html.escape(otp_code)}</div>"
            f"</div>"
        )

    cta_html = ""
    if cta_label and cta_url:
        safe_url = html.escape(cta_url, quote=True)
        cta_html = (
            '<table role="presentation" cellpadding="0" cellspacing="0" '
            'style="margin:22px 0 18px;">'
            "<tr>"
            f'<td style="border-radius:7px;background:{BRAND_PRIMARY};">'
            f'<a href="{safe_url}" target="_blank" '
            f'style="display:inline-block;padding:11px 22px;font-size:14px;font-weight:600;'
            f'color:#ffffff;text-decoration:none;border-radius:7px;">'
            f"{html.escape(cta_label)}</a>"
            f"</td></tr></table>"
            f'<p style="margin:0 0 14px;font-size:11.5px;line-height:1.5;color:{TEXT_MUTED};'
            f'word-break:break-all;">Or copy this link into your browser:<br />'
            f'<a href="{safe_url}" style="color:{BRAND_PRIMARY};text-decoration:none;">'
            f"{safe_url}</a></p>"
        )

    note_html = (
        f'<div style="margin-top:16px;padding:12px 14px;border-left:3px solid {BRAND_PRIMARY};'
        f'background:#f8fafc;font-size:12px;line-height:1.55;color:{TEXT_MUTED};">'
        f"{html.escape(note)}</div>"
        if note
        else ""
    )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{html.escape(title)}</title>
</head>
<body style="margin:0;padding:0;background:{BG_CANVAS};
  font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,
  'Helvetica Neue',Arial,sans-serif;color:{TEXT_PRIMARY};">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%"
    style="background:{BG_CANVAS};padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%"
          style="max-width:580px;background:{BG_CARD};border:1px solid {BORDER_COLOR};
          border-radius:10px;overflow:hidden;">
          <tr>
            <td style="background:{BRAND_PRIMARY};padding:18px 28px;">
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td style="font-size:17px;font-weight:700;color:#ffffff;letter-spacing:-0.01em;">
                    Clausen
                  </td>
                  <td align="right"
                    style="font-size:11px;font-weight:500;color:#dbe7f5;
                    letter-spacing:0.04em;text-transform:uppercase;">
                    {html.escape(eyebrow)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              {badge_html}
              <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;font-weight:600;
                color:{TEXT_PRIMARY};letter-spacing:-0.015em;">
                {html.escape(title)}
              </h1>
              {greeting_html}
              {intro_html}
              {content_html}
              {details_html}
              {otp_html}
              {cta_html}
              {note_html}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background:#fafbfc;
              border-top:1px solid {BORDER_COLOR};font-size:11.5px;
              line-height:1.5;color:{TEXT_MUTED};">
              Sent by <strong style="color:{TEXT_SECONDARY};">Clausen</strong>
              &middot; Contract Lifecycle Management.<br />
              If you were not expecting this email, you can safely ignore it.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def ensure_branded_html(html_body: str, *, subject: str, template_key: str) -> str:
    """Wrap legacy bare HTML snippets in the branded Clausen email shell."""
    body = (html_body or "").strip()
    if "<html" in body.lower() or "<!doctype html" in body.lower():
        return body

    eyebrow_map = {
        "signature_invitation": "Signature Request",
        "signing_otp": "Verification",
        "signature_completed": "Execution Complete",
        "signature_declined": "Signature Declined",
        "approval_reminder": "Action Reminder",
        "approval_request": "Review & Approval",
        "review_invite": "Review Invitation",
        "org_invite": "Workspace Invitation",
        "verify_email": "Account Verification",
        "password_reset": "Security",
    }
    return render_email_html(
        title=subject,
        eyebrow=eyebrow_map.get(template_key, "Notification"),
        body_html=body,
    )
