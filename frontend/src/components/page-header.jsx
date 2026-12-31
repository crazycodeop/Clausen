"use client";

export function PageHeader({
  title,
  count = null,
  subtitle = "",
  actions = null,
  breadcrumb = null,
}) {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "flex-end",
        justifyContent: "space-between",
        gap: 14,
        marginBottom: 22,
      }}
    >
      <div style={{ minWidth: 0, flex: "1 1 260px" }}>
        {breadcrumb ? <div style={{ marginBottom: 8 }}>{breadcrumb}</div> : null}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h1
            style={{
              margin: 0,
              fontSize: 22,
              fontWeight: 600,
              lineHeight: "28px",
              letterSpacing: "-0.025em",
              color: "var(--cl-text)",
            }}
          >
            {title}
          </h1>
          {count !== null && count !== undefined ? (
            <span className="cl-count-pill">{count}</span>
          ) : null}
        </div>
        {subtitle ? (
          <p
            style={{
              margin: "4px 0 0",
              fontSize: 13,
              lineHeight: "19px",
              color: "var(--cl-text-muted)",
            }}
          >
            {subtitle}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
            maxWidth: "100%",
          }}
        >
          {actions}
        </div>
      ) : null}
    </div>
  );
}
