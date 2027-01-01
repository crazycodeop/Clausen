"use client";

import { use, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, Checkbox, Col, ConfigProvider, Input, Modal, Row, Segmented, Space, Spin } from "antd";
import { ArrowLeft, CheckCircle2, Eraser, ExternalLink, ShieldAlert, X, XCircle } from "lucide-react";
import { DocumentFileViewer } from "@/components/documents/DocumentFileViewer";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

function SignaturePad({ onChange }) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);

  function getPos(e) {
    const rect = canvasRef.current.getBoundingClientRect();
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const cy = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: cx - rect.left, y: cy - rect.top };
  }

  return (
    <div>
      <canvas
        ref={canvasRef}
        width={420}
        height={130}
        style={{
          width: "100%",
          height: 130,
          border: "1px solid #cbd5e1",
          borderRadius: 6,
          background: "#ffffff",
          cursor: "crosshair",
          touchAction: "none",
          display: "block",
        }}
        onMouseDown={(e) => {
          drawingRef.current = true;
          const ctx = canvasRef.current.getContext("2d");
          const { x, y } = getPos(e);
          ctx.strokeStyle = "#132a27";
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(x, y);
        }}
        onMouseMove={(e) => {
          if (!drawingRef.current) return;
          const ctx = canvasRef.current.getContext("2d");
          const { x, y } = getPos(e);
          ctx.lineTo(x, y);
          ctx.stroke();
        }}
        onMouseUp={() => {
          drawingRef.current = false;
          onChange(canvasRef.current.toDataURL("image/png"));
        }}
      />
      <Button
        type="link"
        size="small"
        icon={<Eraser size={13} />}
        style={{ padding: 0, marginTop: 4 }}
        onClick={() => {
          const ctx = canvasRef.current.getContext("2d");
          ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
          onChange("");
        }}
      >
        Clear
      </Button>
    </div>
  );
}

export default function ExternalSigningPortalPage({ params }) {
  const { token } = use(params);
  const [data, setData] = useState(null);
  const [docBlob, setDocBlob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [otpSending, setOtpSending] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpError, setOtpError] = useState("");

  const [sigMode, setSigMode] = useState("typed");
  const [typedName, setTypedName] = useState("");
  const [drawnDataUrl, setDrawnDataUrl] = useState("");
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState("");

  const [signedPopup, setSignedPopup] = useState(false);
  const [postSignExpiresAt, setPostSignExpiresAt] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(300);
  const [launchingDocuSign, setLaunchingDocuSign] = useState(false);
  const [syncingDocuSign, setSyncingDocuSign] = useState(false);

  async function fetchDocumentBlob() {
    const docRes = await fetch(`${API_BASE}/public/sign/${encodeURIComponent(token)}/document`);
    if (docRes.ok) {
      const blob = await docRes.blob();
      setDocBlob(blob);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await fetch(`${API_BASE}/public/sign/${encodeURIComponent(token)}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error?.message || "Invalid or expired signing link.");
        if (cancelled) return;
        setData(json);
        setTypedName(json.participant?.name || "");
        const paramsObj = new URLSearchParams(window.location.search);
        if (paramsObj.get("docusign_event") === "returned") {
          setSyncingDocuSign(true);
          try {
            const syncRes = await fetch(
              `${API_BASE}/public/sign/${encodeURIComponent(token)}/docusign/sync`,
              { method: "POST" }
            );
            const syncJson = await syncRes.json();
            if (syncRes.ok && syncJson.participant_status === "signed") {
              json.participant.status = "signed";
              json.participant.signed_at = json.participant.signed_at || new Date().toISOString();
              if (syncJson.post_sign_expires_at) {
                json.participant.post_sign_expires_at = syncJson.post_sign_expires_at;
                setPostSignExpiresAt(syncJson.post_sign_expires_at);
                const rem = Math.max(
                  0,
                  Math.floor(
                    (new Date(syncJson.post_sign_expires_at).getTime() - Date.now()) / 1000
                  )
                );
                setSecondsLeft(rem);
              } else {
                setSecondsLeft(300);
              }
              setData({ ...json });
              setSignedPopup(true);
            }
          } catch {}
          setSyncingDocuSign(false);
          window.history.replaceState({}, "", window.location.pathname);
        }
        if (json.participant?.post_sign_expires_at) {
          setPostSignExpiresAt(json.participant.post_sign_expires_at);
          const rem = Math.max(
            0,
            Math.floor(
              (new Date(json.participant.post_sign_expires_at).getTime() - Date.now()) / 1000
            )
          );
          setSecondsLeft(rem);
          setSignedPopup(true);
        }
        const needsOtp =
          Boolean(json.participant?.otp_required) &&
          !json.participant?.otp_verified &&
          json.participant?.status !== "signed";
        if (!needsOtp) {
          const docRes = await fetch(
            `${API_BASE}/public/sign/${encodeURIComponent(token)}/document`
          );
          if (docRes.ok) {
            const blob = await docRes.blob();
            if (!cancelled) setDocBlob(blob);
          }
        }
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (!signedPopup) return undefined;
    const t = window.setInterval(() => {
      if (postSignExpiresAt) {
        const rem = Math.max(
          0,
          Math.floor((new Date(postSignExpiresAt).getTime() - Date.now()) / 1000)
        );
        setSecondsLeft(rem);
      } else {
        setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [signedPopup, postSignExpiresAt]);

  const docUrl = useMemo(() => (docBlob ? URL.createObjectURL(docBlob) : null), [docBlob]);

  useEffect(() => {
    if (!docUrl) return undefined;
    return () => {
      URL.revokeObjectURL(docUrl);
    };
  }, [docUrl]);

  async function handleSign(e) {
    e.preventDefault();
    setActionError("");
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/public/sign/${encodeURIComponent(token)}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          signature_type: sigMode,
          typed_name: typedName,
          signature_image_data: sigMode === "draw" ? drawnDataUrl : null,
          consent_accepted: consent,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Signing failed.");
      setData((prev) =>
        prev
          ? {
              ...prev,
              participant: {
                ...prev.participant,
                status: "signed",
                signed_at: new Date().toISOString(),
              },
            }
          : prev
      );
      if (json.post_sign_expires_at) {
        setPostSignExpiresAt(json.post_sign_expires_at);
        const rem = Math.max(
          0,
          Math.floor((new Date(json.post_sign_expires_at).getTime() - Date.now()) / 1000)
        );
        setSecondsLeft(rem);
      } else {
        setSecondsLeft(300);
      }
      setSignedPopup(true);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const isInternal = data?.participant?.party_role === "internal";
  const primaryColor = isInternal ? "#1b4673" : "#0f766e";

  return (
    <ConfigProvider
      theme={{
        token: {
          colorPrimary: primaryColor,
          colorLink: primaryColor,
          borderRadius: 6,
        },
      }}
    >
      <div
        className={isInternal ? undefined : "cl-portal-teal"}
        style={isInternal ? { minHeight: "100vh", background: "var(--cl-bg-canvas)" } : undefined}
      >
        <header
          className={isInternal ? undefined : "cl-portal-header"}
          style={
            isInternal
              ? {
                  background: "#1b4673",
                  color: "#ffffff",
                  padding: "12px clamp(14px, 3vw, 24px)",
                  borderBottom: "1px solid #143558",
                }
              : { paddingInline: "clamp(14px, 3vw, 24px)" }
          }
        >
          <div
            style={{
              maxWidth: 1200,
              margin: "0 auto",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <span style={{ fontWeight: 600 }}>
                {isInternal ? "Clausen Internal Signing" : "Clausen External Signing"}
              </span>
              {isInternal ? (
                <Link
                  href="/dashboard"
                  style={{
                    color: "#dbe7f5",
                    fontSize: 12.5,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    textDecoration: "none",
                  }}
                >
                  <ArrowLeft size={13} />
                  <span>Back to Dashboard</span>
                </Link>
              ) : null}
            </div>
            {data?.contract?.contract_number ? (
              <span className="font-mono-meta" style={{ opacity: 0.85 }}>
                {data.contract.contract_number}
              </span>
            ) : null}
          </div>
        </header>

        <main style={{ maxWidth: 1200, margin: "0 auto", padding: "clamp(14px, 3vw, 24px)" }}>
          {loading ? (
            <div style={{ textAlign: "center", padding: 64 }}>
              <Spin />
            </div>
          ) : error ? (
            <Card style={{ maxWidth: 480, margin: "0 auto", textAlign: "center" }}>
              <ShieldAlert size={32} style={{ color: "#b91c1c", marginBottom: 8 }} />
              <h1 style={{ fontSize: 18, fontWeight: 600, margin: "0 0 6px" }}>
                Link unavailable
              </h1>
              <p style={{ fontSize: 13, color: "var(--cl-text-muted)", margin: 0 }}>{error}</p>
            </Card>
          ) : secondsLeft === 0 && signedPopup ? (
            <Card style={{ maxWidth: 480, margin: "0 auto", textAlign: "center" }}>
              <XCircle size={32} style={{ color: "var(--cl-text-muted)", marginBottom: 8 }} />
              <h1 style={{ fontSize: 18, fontWeight: 600, margin: "0 0 6px" }}>
                Session expired
              </h1>
              <p style={{ fontSize: 13, color: "var(--cl-text-muted)", margin: 0 }}>
                Your temporary signing session has ended for security.
              </p>
            </Card>
          ) : (
            <Row gutter={[20, 20]}>
              <Col xs={24} lg={16}>
                <Card title={data.contract.title} styles={{ body: { padding: 8 } }}>
                  {data.participant.otp_required &&
                  !data.participant.otp_verified &&
                  data.participant.status !== "signed" ? (
                    <div
                      style={{
                        minHeight: 360,
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        textAlign: "center",
                        padding: 32,
                        gap: 10,
                      }}
                    >
                      <ShieldAlert size={34} style={{ color: primaryColor }} />
                      <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>
                        Email verification required to view this agreement
                      </h2>
                      <p
                        style={{
                          fontSize: 13,
                          color: "var(--cl-text-muted)",
                          maxWidth: 420,
                          margin: 0,
                        }}
                      >
                        For security, send and verify the one-time code sent to{" "}
                        <strong>{data.participant.email}</strong> on the right panel to unlock
                        the contract document.
                      </p>
                    </div>
                  ) : (
                    <DocumentFileViewer
                      url={docUrl}
                      mimeType={data.document.mime_type}
                      filename={data.document.filename}
                    />
                  )}
                </Card>
              </Col>

              <Col xs={24} lg={8}>
                <Card>
                  <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                    <div>
                      <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>Signer</div>
                      <div style={{ fontWeight: 600 }}>{data.participant.name}</div>
                      <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                        {data.participant.email}
                      </div>
                    </div>

                    {data.participant.status === "signed" ? (
                      <Alert
                        type="success"
                        showIcon
                        icon={<CheckCircle2 size={16} />}
                        title={`Signed on ${new Date(data.participant.signed_at).toLocaleString()}`}
                        description={
                          <Space wrap size={8} style={{ marginTop: 8 }}>
                            {docUrl ? (
                              <Button
                                type="primary"
                                size="small"
                                href={docUrl}
                                download={data.document.filename}
                              >
                                Download Agreement
                              </Button>
                            ) : null}
                            {isInternal ? (
                              <Link href="/dashboard">
                                <Button size="small" icon={<ArrowLeft size={13} />}>
                                  Back to Dashboard
                                </Button>
                              </Link>
                            ) : null}
                          </Space>
                        }
                      />
                    ) : syncingDocuSign ? (
                      <div style={{ textAlign: "center", padding: 16 }}>
                        <Spin />
                        <div style={{ fontSize: 12.5, color: "var(--cl-text-muted)", marginTop: 8 }}>
                          Verifying signature with DocuSign…
                        </div>
                      </div>
                    ) : data.participant.otp_required && !data.participant.otp_verified ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>
                          One-time verification required
                        </div>
                        <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                          Verify the code sent to <strong>{data.participant.email}</strong> before signing.
                        </div>
                        {!otpSent ? (
                          <Button
                            type="primary"
                            loading={otpSending}
                            onClick={async () => {
                              setOtpError("");
                              setOtpSending(true);
                              try {
                                const r = await fetch(
                                  `${API_BASE}/public/sign/${encodeURIComponent(token)}/otp/send`,
                                  { method: "POST" }
                                );
                                if (!r.ok) throw new Error("Could not send code.");
                                setOtpSent(true);
                              } catch (err) {
                                setOtpError(err.message);
                              } finally {
                                setOtpSending(false);
                              }
                            }}
                          >
                            Send Verification Code
                          </Button>
                        ) : (
                          <Space.Compact style={{ width: "100%" }}>
                            <Input
                              className="font-mono-meta"
                              placeholder="6-digit code"
                              value={otpCode}
                              onChange={(e) => setOtpCode(e.target.value)}
                            />
                            <Button
                              type="primary"
                              loading={otpVerifying}
                              onClick={async () => {
                                setOtpError("");
                                setOtpVerifying(true);
                                try {
                                  const r = await fetch(
                                    `${API_BASE}/public/sign/${encodeURIComponent(token)}/otp/verify`,
                                    {
                                      method: "POST",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ code: otpCode }),
                                    }
                                  );
                                  const j = await r.json();
                                  if (!r.ok) throw new Error(j?.error?.message || "Invalid code.");
                                  setData((p) => ({
                                    ...p,
                                    participant: { ...p.participant, otp_verified: true },
                                  }));
                                  await fetchDocumentBlob();
                                } catch (err) {
                                  setOtpError(err.message);
                                } finally {
                                  setOtpVerifying(false);
                                }
                              }}
                            >
                              Verify
                            </Button>
                          </Space.Compact>
                        )}
                        {otpError ? (
                          <div style={{ fontSize: 12, color: "#b91c1c" }}>{otpError}</div>
                        ) : null}
                      </div>
                    ) : data.envelope?.use_embedded_docusign ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>
                          Ready to sign with DocuSign
                        </div>
                        <div style={{ fontSize: 12.5, color: "var(--cl-text-muted)" }}>
                          {data.envelope?.signing_placement_mode === "custom"
                            ? "Signature boxes are pre-placed at the custom locations chosen for this agreement. Enter your authorized signatory name below, then review and sign in DocuSign."
                            : "Signature boxes are automatically placed in the footer of every page. Enter your authorized signatory name below, then review and sign in DocuSign — no manual placement needed."}
                        </div>
                        <div>
                          <label
                            htmlFor="authorized-signatory-name"
                            style={{
                              display: "block",
                              fontSize: 12,
                              fontWeight: 500,
                              marginBottom: 6,
                              color: "var(--cl-text)",
                            }}
                          >
                            Authorized Signatory Name
                          </label>
                          <Input
                            id="authorized-signatory-name"
                            value={typedName}
                            onChange={(e) => setTypedName(e.target.value)}
                            placeholder="Enter full legal name"
                            required
                          />
                        </div>
                        {actionError ? <Alert type="error" showIcon title={actionError} /> : null}
                        <Button
                          type="primary"
                          block
                          loading={launchingDocuSign}
                          disabled={typedName.trim().length < 2}
                          icon={<ExternalLink size={14} />}
                          onClick={async () => {
                            setActionError("");
                            setLaunchingDocuSign(true);
                            try {
                              const r = await fetch(
                                `${API_BASE}/public/sign/${encodeURIComponent(token)}/docusign/launch`,
                                {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ signatory_name: typedName.trim() }),
                                }
                              );
                              const j = await r.json();
                              if (!r.ok) {
                                throw new Error(
                                  j?.error?.message || "Could not launch DocuSign signing."
                                );
                              }
                              window.location.href = j.signing_url;
                            } catch (err) {
                              setActionError(err.message);
                              setLaunchingDocuSign(false);
                            }
                          }}
                        >
                          Continue to DocuSign
                        </Button>
                      </div>
                    ) : (
                      <form
                        onSubmit={handleSign}
                        style={{ display: "flex", flexDirection: "column", gap: 14 }}
                      >
                        <Segmented
                          block
                          value={sigMode}
                          onChange={setSigMode}
                          options={[
                            { label: "Type Name", value: "typed" },
                            { label: "Draw", value: "draw" },
                          ]}
                        />

                        {sigMode === "typed" ? (
                          <Input
                            required
                            value={typedName}
                            onChange={(e) => setTypedName(e.target.value)}
                            placeholder="Full legal name"
                          />
                        ) : (
                          <SignaturePad onChange={setDrawnDataUrl} />
                        )}

                        <Checkbox
                          checked={consent}
                          onChange={(e) => setConsent(e.target.checked)}
                        >
                          I confirm I am authorized to sign electronically.
                        </Checkbox>
                        {actionError ? <Alert type="error" showIcon title={actionError} /> : null}
                        <Button type="primary" htmlType="submit" block loading={submitting}>
                          Sign Agreement
                        </Button>
                      </form>
                    )}
                  </div>
                </Card>
              </Col>
            </Row>
          )}
        </main>

        <Modal
          open={signedPopup}
          onCancel={() => setSignedPopup(false)}
          title="Agreement Signed"
          centered
          width={480}
          closeIcon={<X size={16} />}
          footer={
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "flex-end",
                alignItems: "center",
                gap: 8,
                paddingTop: 6,
              }}
            >
              <Button onClick={() => setSignedPopup(false)}>Close</Button>
              {isInternal ? (
                <Link href="/dashboard" style={{ display: "inline-flex" }}>
                  <Button icon={<ArrowLeft size={13} />}>Back to Dashboard</Button>
                </Link>
              ) : null}
              {docUrl ? (
                <Button
                  type="primary"
                  href={docUrl}
                  download={data?.document?.filename}
                >
                  Download Signed Copy
                </Button>
              ) : null}
            </div>
          }
        >
          <p style={{ fontSize: 13.5, marginTop: 8, marginBottom: 8 }}>
            Thank you for signing <strong>{data?.contract?.title}</strong>.
          </p>
          {isInternal ? (
            <p style={{ fontSize: 12.5, color: "var(--cl-text-muted)", marginBottom: 0 }}>
              The next signatory (if any) has been notified automatically. You can return to
              your dashboard anytime.
            </p>
          ) : (
            <p style={{ fontSize: 12.5, color: "var(--cl-text-muted)", marginBottom: 0 }}>
              You will be logged out automatically after 5 minutes (
              <strong>
                {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
              </strong>{" "}
              remaining). Download your signed copy before this session closes.
            </p>
          )}
        </Modal>
      </div>
    </ConfigProvider>
  );
}
