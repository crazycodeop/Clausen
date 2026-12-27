"use client";

const TONE_STYLES = {
  success: {
    background: "var(--cl-success-bg)",
    borderColor: "var(--cl-success-border)",
    color: "var(--cl-success-text)",
  },
  danger: {
    background: "var(--cl-danger-bg)",
    borderColor: "var(--cl-danger-border)",
    color: "var(--cl-danger-text)",
  },
  error: {
    background: "var(--cl-danger-bg)",
    borderColor: "var(--cl-danger-border)",
    color: "var(--cl-danger-text)",
  },
  warning: {
    background: "var(--cl-warning-bg)",
    borderColor: "var(--cl-warning-border)",
    color: "var(--cl-warning-text)",
  },
  info: {
    background: "var(--cl-info-bg)",
    borderColor: "var(--cl-info-border)",
    color: "var(--cl-info-text)",
  },
  accent: {
    background: "var(--cl-primary-subtle)",
    borderColor: "var(--cl-info-border)",
    color: "var(--cl-primary)",
  },
  primary: {
    background: "var(--cl-primary-subtle)",
    borderColor: "var(--cl-info-border)",
    color: "var(--cl-primary)",
  },
  neutral: {
    background: "var(--cl-surface-subtle)",
    borderColor: "var(--cl-border)",
    color: "var(--cl-text-muted)",
  },
};

function renderBadge(label, tone, className) {
  const palette = TONE_STYLES[tone] || TONE_STYLES.neutral;
  return (
    <span
      className={className}
      style={{
        display: "inline-flex",
        alignItems: "center",
        height: 22,
        padding: "0 8px",
        borderRadius: 5,
        borderWidth: 1,
        borderStyle: "solid",
        fontSize: 11.5,
        fontWeight: 500,
        lineHeight: 1,
        whiteSpace: "nowrap",
        letterSpacing: "-0.005em",
        ...palette,
      }}
    >
      {label}
    </span>
  );
}

export function StatusBadge({ children, tone = "neutral", className = "" }) {
  return renderBadge(children, tone, className);
}

export function StatusPill({ status, tone = "neutral", className = "" }) {
  return renderBadge(status, tone, className);
}
