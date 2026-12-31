"use client";

import { use, useEffect, useState } from "react";
import { Alert, Button, Card, ConfigProvider, Input, Spin } from "antd";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

export default function ExternalReviewPage({ params }) {
  const { token } = use(params);
  const [data, setData] = useState(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    fetch(`${API_BASE}/public/external-review/${encodeURIComponent(token)}`)
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!ok) setError(j?.error?.message || "Invalid link.");
        else setData(j);
      })
      .catch(() => setError("Could not load review link."));
  }, [token]);

  async function handleComment(e) {
    e.preventDefault();
    if (!comment.trim()) return;
    const r = await fetch(
      `${API_BASE}/public/external-review/${encodeURIComponent(token)}/comments`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: comment.trim() }),
      }
    );
    if (r.ok) {
      setComment("");
      setSent(true);
    }
  }

  return (
    <ConfigProvider theme={{ token: { colorPrimary: "#0f766e", borderRadius: 6 } }}>
      <div className="cl-portal-teal">
        <header className="cl-portal-header" style={{ paddingInline: "clamp(14px, 3vw, 24px)" }}>
          <div style={{ maxWidth: 960, margin: "0 auto", fontWeight: 600 }}>
            Clausen External Review
          </div>
        </header>
        <main style={{ maxWidth: 960, margin: "0 auto", padding: "clamp(14px, 3vw, 24px)" }}>
          {error ? (
            <Alert type="error" showIcon title={error} />
          ) : !data ? (
            <div style={{ textAlign: "center", padding: 48 }}>
              <Spin />
            </div>
          ) : (
            <Card title={data.contract_title || "Contract Review"}>
              <form
                onSubmit={handleComment}
                style={{ display: "flex", flexDirection: "column", gap: 12 }}
              >
                <Input.TextArea
                  rows={4}
                  placeholder="Share your comments or suggested edits..."
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  required
                />
                {sent ? <Alert type="success" showIcon title="Comment submitted." /> : null}
                <div>
                  <Button type="primary" htmlType="submit">
                    Submit Comment
                  </Button>
                </div>
              </form>
            </Card>
          )}
        </main>
      </div>
    </ConfigProvider>
  );
}
