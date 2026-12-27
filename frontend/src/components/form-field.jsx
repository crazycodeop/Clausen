"use client";

export function FormField({
  label,
  htmlFor,
  required = false,
  error = "",
  hint = "",
  children,
  className = "",
}) {
  return (
    <div className={className} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
      {label ? (
        <label
          htmlFor={htmlFor}
          style={{
            fontSize: 12.5,
            fontWeight: 500,
            lineHeight: "18px",
            color: "var(--cl-text-secondary)",
          }}
        >
          {label}
          {required ? (
            <span style={{ color: "var(--cl-danger-text)", marginLeft: 3 }}>*</span>
          ) : null}
        </label>
      ) : null}
      {children}
      {hint && !error ? (
        <div style={{ fontSize: 12, color: "var(--cl-text-muted)", lineHeight: "17px" }}>
          {hint}
        </div>
      ) : null}
      {error ? (
        <div style={{ fontSize: 12, color: "var(--cl-danger-text)", lineHeight: "17px" }}>
          {error}
        </div>
      ) : null}
    </div>
  );
}
