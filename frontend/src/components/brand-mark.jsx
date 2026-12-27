"use client";

export function ClausenLogo({ height = 24, className = "" }) {
  return (
    <span
      className={className}
      style={{ display: "inline-flex", alignItems: "center" }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/clausen-logo-light.svg"
        alt="Clausen"
        height={height}
        style={{ height: `${height}px`, width: "auto" }}
        className="cl-logo-light"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/clausen-logo-dark.svg"
        alt="Clausen"
        height={height}
        style={{ height: `${height}px`, width: "auto" }}
        className="cl-logo-dark"
      />
    </span>
  );
}

export function ClausenMark({ size = 24, className = "" }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/clausen-mark.svg"
      alt="Clausen"
      width={size}
      height={size}
      className={className}
    />
  );
}
