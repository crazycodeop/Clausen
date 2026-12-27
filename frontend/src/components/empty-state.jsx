"use client";

import { Inbox } from "lucide-react";

export function EmptyState({
  icon: Icon = Inbox,
  title = "No records found",
  description = "",
  action = null,
}) {
  return (
    <div
      style={{
        padding: "44px 16px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        gap: 8,
      }}
    >
      <div
        style={{
          width: 40,
          height: 40,
          borderRadius: 9,
          border: "1px solid var(--cl-border)",
          background: "var(--cl-surface-subtle)",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--cl-text-muted)",
          marginBottom: 4,
        }}
      >
        <Icon size={18} strokeWidth={1.65} />
      </div>
      <div
        style={{
          fontWeight: 600,
          fontSize: 13.5,
          color: "var(--cl-text)",
          letterSpacing: "-0.01em",
        }}
      >
        {title}
      </div>
      {description ? (
        <div
          style={{
            fontSize: 12.5,
            color: "var(--cl-text-muted)",
            maxWidth: 340,
            lineHeight: "18px",
          }}
        >
          {description}
        </div>
      ) : null}
      {action ? <div style={{ marginTop: 8 }}>{action}</div> : null}
    </div>
  );
}
