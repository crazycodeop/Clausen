"use client";

export function AppContainer({ children, className = "", style = undefined }) {
  return (
    <div className={className ? `cl-container ${className}` : "cl-container"} style={style}>
      {children}
    </div>
  );
}
