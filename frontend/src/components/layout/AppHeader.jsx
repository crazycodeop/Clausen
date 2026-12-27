"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Badge, Button, Dropdown, Tooltip } from "antd";
import {
  Bell,
  Check,
  ChevronDown,
  LogOut,
  Monitor,
  Moon,
  Sun,
  User,
} from "lucide-react";
import { ClausenLogo } from "@/components/brand-mark";
import { AppContainer } from "@/components/layout/AppContainer";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { apiRequest } from "@/services/apiClient";

function getInitials(name = "") {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AppHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, activeOrganization, isAuthenticated, activeOrganizationId, logout } =
    useAuth();
  const { mode, resolvedTheme, setMode, toggleTheme } = useTheme();

  const [notifications, setNotifications] = useState({ items: [], unread_count: 0 });
  const [profileOpen, setProfileOpen] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || !activeOrganizationId) return;
    let active = true;
    apiRequest("/notifications?limit=8")
      .then((res) => {
        if (active && res) {
          setNotifications({
            items: res.items || [],
            unread_count: res.unread_count || 0,
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthenticated, activeOrganizationId, pathname]);

  async function markAllRead() {
    try {
      await apiRequest("/notifications/read-all", { method: "POST" });
      setNotifications((prev) => ({
        items: prev.items.map((n) => ({ ...n, is_read: true })),
        unread_count: 0,
      }));
    } catch {}
  }

  const notifMenu = (
    <div
      style={{
        width: 336,
        background: "var(--cl-surface)",
        border: "1px solid var(--cl-border)",
        borderRadius: 10,
        boxShadow: "var(--cl-shadow-popover)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "11px 14px",
          borderBottom: "1px solid var(--cl-border-subtle)",
        }}
      >
        <span style={{ fontWeight: 600, fontSize: 13, color: "var(--cl-text)" }}>
          Notifications
          {notifications.unread_count > 0 ? (
            <span
              className="cl-count-pill"
              style={{ marginLeft: 8, height: 18, fontSize: 11 }}
            >
              {notifications.unread_count}
            </span>
          ) : null}
        </span>
        {notifications.unread_count > 0 ? (
          <Button type="link" size="small" onClick={markAllRead} style={{ padding: 0 }}>
            Mark all read
          </Button>
        ) : null}
      </div>
      <div style={{ maxHeight: 300, overflowY: "auto" }}>
        {notifications.items.length === 0 ? (
          <div
            style={{
              padding: "28px 16px",
              textAlign: "center",
              fontSize: 12.5,
              color: "var(--cl-text-muted)",
            }}
          >
            You are all caught up.
          </div>
        ) : (
          notifications.items.map((n, idx) => (
            <div
              key={n.id}
              onClick={() => {
                if (n.action_url) router.push(n.action_url);
              }}
              className="cl-list-row"
              style={{
                flexDirection: "column",
                alignItems: "flex-start",
                gap: 2,
                padding: "11px 14px",
                cursor: n.action_url ? "pointer" : "default",
                borderBottom:
                  idx < notifications.items.length - 1
                    ? "1px solid var(--cl-border-subtle)"
                    : "none",
              }}
            >
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: n.is_read ? 400 : 600,
                  color: "var(--cl-text)",
                }}
              >
                {n.title}
              </div>
              {n.body ? (
                <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                  {n.body}
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>
    </div>
  );

  const profileMenuItemStyle = {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    padding: "8px 12px",
    border: "none",
    background: "transparent",
    borderRadius: 6,
    fontSize: 13,
    lineHeight: "18px",
    color: "var(--cl-text)",
    cursor: "pointer",
    textAlign: "left",
    textDecoration: "none",
  };

  const profileMenu = (
    <div
      style={{
        width: 248,
        padding: 6,
        background: "var(--cl-surface)",
        border: "1px solid var(--cl-border)",
        borderRadius: 10,
        boxShadow: "var(--cl-shadow-popover)",
      }}
    >
      {isAuthenticated ? (
        <>
          <div style={{ padding: "8px 12px 10px" }}>
            <div
              style={{
                fontWeight: 600,
                fontSize: 13,
                lineHeight: "18px",
                color: "var(--cl-text)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {user?.full_name}
            </div>
            <div
              style={{
                fontSize: 12,
                lineHeight: "16px",
                color: "var(--cl-text-muted)",
                marginTop: 2,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {user?.email}
            </div>
          </div>

          <div style={{ height: 1, background: "var(--cl-border-subtle)", margin: "2px 6px 6px" }} />

          <Link
            href="/settings"
            className="cl-list-row"
            style={profileMenuItemStyle}
            onClick={() => setProfileOpen(false)}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
              <User size={14} style={{ color: "var(--cl-text-muted)", flexShrink: 0 }} />
              <span>Profile & Settings</span>
            </span>
          </Link>

          <div style={{ height: 1, background: "var(--cl-border-subtle)", margin: "6px 6px" }} />
        </>
      ) : (
        <>
          <Link
            href="/login"
            className="cl-list-row"
            style={profileMenuItemStyle}
            onClick={() => setProfileOpen(false)}
          >
            <span>Sign in</span>
          </Link>
          <div style={{ height: 1, background: "var(--cl-border-subtle)", margin: "6px 6px" }} />
        </>
      )}

      <div
        style={{
          padding: "4px 12px 6px",
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: "0.04em",
          textTransform: "uppercase",
          color: "var(--cl-text-muted)",
        }}
      >
        Appearance
      </div>

      {[
        { key: "light", label: "Light", Icon: Sun },
        { key: "dark", label: "Dark", Icon: Moon },
        { key: "system", label: "System", Icon: Monitor },
      ].map(({ key, label, Icon }) => {
        const active = mode === key;
        return (
          <button
            key={key}
            type="button"
            className="cl-list-row"
            style={{
              ...profileMenuItemStyle,
              fontWeight: active ? 500 : 400,
            }}
            onClick={() => {
              setMode(key);
              setProfileOpen(false);
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
              <Icon
                size={14}
                style={{
                  color: active ? "var(--cl-accent)" : "var(--cl-text-muted)",
                  flexShrink: 0,
                }}
              />
              <span>{label}</span>
            </span>
            {active ? (
              <Check size={13} style={{ color: "var(--cl-accent)", flexShrink: 0 }} />
            ) : null}
          </button>
        );
      })}

      {isAuthenticated ? (
        <>
          <div style={{ height: 1, background: "var(--cl-border-subtle)", margin: "6px 6px" }} />
          <button
            type="button"
            className="cl-list-row"
            style={{ ...profileMenuItemStyle, color: "var(--cl-danger-text)" }}
            onClick={async () => {
              setProfileOpen(false);
              await logout();
              router.push("/login");
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
              <LogOut size={14} style={{ flexShrink: 0 }} />
              <span>Sign out</span>
            </span>
          </button>
        </>
      ) : null}
    </div>
  );

  const workspaceLabel = activeOrganization?.name || "";

  return (
    <header className="cl-header">
      <AppContainer className="cl-header-row">
        <div className="cl-header-left">
          <Link href="/dashboard" className="cl-brand-link" aria-label="Clausen Home">
            <ClausenLogo height={22} />
          </Link>
          {workspaceLabel ? (
            <>
              <span className="cl-chrome-divider cl-hide-sm" aria-hidden="true" />
              <span className="cl-workspace-pill cl-hide-sm">{workspaceLabel}</span>
            </>
          ) : null}
        </div>

        <div className="cl-header-right">
          <Tooltip title={resolvedTheme === "dark" ? "Switch to light" : "Switch to dark"}>
            <button
              type="button"
              className="cl-icon-btn"
              aria-label="Toggle theme"
              onClick={toggleTheme}
            >
              {resolvedTheme === "dark" ? (
                <Sun size={15} strokeWidth={1.75} />
              ) : (
                <Moon size={15} strokeWidth={1.75} />
              )}
            </button>
          </Tooltip>

          <Dropdown
            trigger={["click"]}
            placement="bottomRight"
            popupRender={() => notifMenu}
          >
            <Badge count={notifications.unread_count} size="small" offset={[-5, 6]}>
              <button type="button" className="cl-icon-btn" aria-label="Notifications">
                <Bell size={15} strokeWidth={1.75} />
              </button>
            </Badge>
          </Dropdown>

          <span className="cl-chrome-divider cl-hide-sm" aria-hidden="true" />

          <Dropdown
            open={profileOpen}
            onOpenChange={setProfileOpen}
            trigger={["click"]}
            placement="bottomRight"
            popupRender={() => profileMenu}
          >
            <button type="button" className="cl-profile-trigger" aria-label="Profile menu">
              <span className="cl-avatar-badge">
                {isAuthenticated ? getInitials(user?.full_name || user?.email) : "G"}
              </span>
              <span className="cl-profile-name">
                {isAuthenticated ? user?.full_name || "Profile" : "Guest"}
              </span>
              <ChevronDown size={13} style={{ color: "var(--cl-text-muted)" }} />
            </button>
          </Dropdown>
        </div>
      </AppContainer>
    </header>
  );
}
