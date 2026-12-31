"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Drawer, Dropdown } from "antd";
import {
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  CalendarClock,
  CheckSquare,
  ChevronDown,
  FileDiff,
  FileText,
  FolderKanban,
  LayoutDashboard,
  LayoutTemplate,
  Menu,
  Settings,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { AppContainer } from "@/components/layout/AppContainer";
import { useAuth } from "@/context/AuthContext";

const WORK_ITEMS = [
  {
    href: "/obligations",
    label: "Obligations",
    icon: CheckSquare,
    desc: "Org-wide obligation register",
  },
  {
    href: "/redline-reviews",
    label: "Redline Reviews",
    icon: FileDiff,
    desc: "External party revision queue",
  },
  {
    href: "/renewals",
    label: "Renewals",
    icon: CalendarClock,
    desc: "Notice deadlines & schedules",
  },
];

const LIBRARY_ITEMS = [
  {
    href: "/templates",
    label: "Contract Templates",
    icon: LayoutTemplate,
    desc: "Approved drafting templates",
  },
  {
    href: "/clauses",
    label: "Clause Library",
    icon: BookOpen,
    desc: "Reusable standard clauses",
  },
];

function isPathActive(pathname, href) {
  return pathname === href || pathname?.startsWith(`${href}/`);
}

export function AppNavbar() {
  const pathname = usePathname();
  const { isAuthenticated, isOwner, hasPermission } = useAuth();

  const isDrafter =
    !isAuthenticated || isOwner || hasPermission("contracts:contract:write");

  const workActive = WORK_ITEMS.some((i) => isPathActive(pathname, i.href));
  const libActive = LIBRARY_ITEMS.some((i) => isPathActive(pathname, i.href));

  const renderDropdownMenu = (items) => ({
    items: items.map((item) => {
      const Icon = item.icon;
      const active = isPathActive(pathname, item.href);
      return {
        key: item.href,
        label: (
          <Link
            href={item.href}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "4px 2px",
              color: active ? "var(--cl-primary)" : "var(--cl-text)",
              minWidth: 220,
            }}
          >
            <Icon size={15} style={{ flexShrink: 0, opacity: active ? 1 : 0.7 }} />
            <span>
              <span style={{ display: "block", fontSize: 13, fontWeight: active ? 600 : 500 }}>
                {item.label}
              </span>
              <span style={{ display: "block", fontSize: 11.5, color: "var(--cl-text-muted)" }}>
                {item.desc}
              </span>
            </span>
          </Link>
        ),
      };
    }),
  });

  return (
    <nav className="cl-navbar cl-desktop-nav" aria-label="Primary navigation">
      <AppContainer className="cl-navbar-row">
        <div className="cl-nav-list">
          <Link
            href="/dashboard"
            className={`cl-nav-link${isPathActive(pathname, "/dashboard") ? " is-active" : ""}`}
            aria-current={isPathActive(pathname, "/dashboard") ? "page" : undefined}
          >
            <LayoutDashboard size={14} strokeWidth={1.85} />
            <span>Dashboard</span>
          </Link>

          {isDrafter ? (
            <>
              <Link
                href="/contracts"
                className={`cl-nav-link${isPathActive(pathname, "/contracts") ? " is-active" : ""}`}
                aria-current={isPathActive(pathname, "/contracts") ? "page" : undefined}
              >
                <FileText size={14} strokeWidth={1.85} />
                <span>Contracts</span>
              </Link>

              <Dropdown
                menu={renderDropdownMenu(WORK_ITEMS)}
                trigger={["click", "hover"]}
                placement="bottomLeft"
              >
                <button
                  type="button"
                  className={`cl-nav-link cl-nav-dropdown-btn${workActive ? " is-active" : ""}`}
                >
                  <Briefcase size={14} strokeWidth={1.85} />
                  <span>Work</span>
                  <ChevronDown size={12} style={{ opacity: 0.7 }} />
                </button>
              </Dropdown>

              <Dropdown
                menu={renderDropdownMenu(LIBRARY_ITEMS)}
                trigger={["click", "hover"]}
                placement="bottomLeft"
              >
                <button
                  type="button"
                  className={`cl-nav-link cl-nav-dropdown-btn${libActive ? " is-active" : ""}`}
                >
                  <FolderKanban size={14} strokeWidth={1.85} />
                  <span>Libraries</span>
                  <ChevronDown size={12} style={{ opacity: 0.7 }} />
                </button>
              </Dropdown>

              <Link
                href="/risk-compliance"
                className={`cl-nav-link${isPathActive(pathname, "/risk-compliance") ? " is-active" : ""}`}
                aria-current={isPathActive(pathname, "/risk-compliance") ? "page" : undefined}
              >
                <ShieldAlert size={14} strokeWidth={1.85} />
                <span>Risk & Compliance</span>
              </Link>

              <Link
                href="/counterparties"
                className={`cl-nav-link${isPathActive(pathname, "/counterparties") ? " is-active" : ""}`}
                aria-current={isPathActive(pathname, "/counterparties") ? "page" : undefined}
              >
                <Building2 size={14} strokeWidth={1.85} />
                <span>Organizations</span>
              </Link>

              <Link
                href="/reports"
                className={`cl-nav-link${isPathActive(pathname, "/reports") ? " is-active" : ""}`}
                aria-current={isPathActive(pathname, "/reports") ? "page" : undefined}
              >
                <BarChart3 size={14} strokeWidth={1.85} />
                <span>Reports</span>
              </Link>
            </>
          ) : null}
        </div>
      </AppContainer>
    </nav>
  );
}

/**
 * Rendered OUTSIDE sticky `.cl-chrome` so `position: fixed; bottom: 0`
 * is anchored directly to the viewport on every mobile browser.
 */
export function AppMobileNav() {
  const pathname = usePathname();
  const { isAuthenticated, isOwner, hasPermission } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const isDrafter =
    !isAuthenticated || isOwner || hasPermission("contracts:contract:write");

  return (
    <>
      <nav
        className={`cl-mobile-bottom-nav${isDrafter ? "" : " is-compact"}`}
        aria-label="Mobile navigation"
      >
        <Link
          href="/dashboard"
          className={`cl-mobile-tab${isPathActive(pathname, "/dashboard") ? " is-active" : ""}`}
        >
          <LayoutDashboard size={20} strokeWidth={1.8} />
          <span>Home</span>
        </Link>
        {isDrafter ? (
          <>
            <Link
              href="/contracts"
              className={`cl-mobile-tab${isPathActive(pathname, "/contracts") ? " is-active" : ""}`}
            >
              <FileText size={20} strokeWidth={1.8} />
              <span>Contracts</span>
            </Link>
            <Link
              href="/obligations"
              className={`cl-mobile-tab${isPathActive(pathname, "/obligations") ? " is-active" : ""}`}
            >
              <CheckSquare size={20} strokeWidth={1.8} />
              <span>Obligations</span>
            </Link>
            <button
              type="button"
              className={`cl-mobile-tab${drawerOpen ? " is-active" : ""}`}
              onClick={() => setDrawerOpen(true)}
            >
              <Menu size={20} strokeWidth={1.8} />
              <span>More</span>
            </button>
          </>
        ) : (
          <Link
            href="/settings"
            className={`cl-mobile-tab${isPathActive(pathname, "/settings") ? " is-active" : ""}`}
          >
            <Settings size={20} strokeWidth={1.8} />
            <span>Settings</span>
          </Link>
        )}
      </nav>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        placement="right"
        title="Navigation"
        closeIcon={<X size={16} />}
        styles={{
          wrapper: { maxWidth: "min(320px, 88vw)" },
          body: { padding: "12px 16px 32px" },
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div>
            <div className="cl-drawer-section-label">Work Management</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {WORK_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isPathActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`cl-drawer-link${active ? " is-active" : ""}`}
                    onClick={() => setDrawerOpen(false)}
                  >
                    <Icon size={17} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div>
            <div className="cl-drawer-section-label">Libraries</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {LIBRARY_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isPathActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`cl-drawer-link${active ? " is-active" : ""}`}
                    onClick={() => setDrawerOpen(false)}
                  >
                    <Icon size={17} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div>
            <div className="cl-drawer-section-label">Governance & Workspace</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {[
                { href: "/risk-compliance", label: "Risk & Compliance", icon: ShieldAlert },
                { href: "/counterparties", label: "Organizations", icon: Building2 },
                { href: "/reports", label: "Reports", icon: BarChart3 },
                { href: "/ai", label: "AI Admin & Playbooks", icon: Sparkles },
                { href: "/settings", label: "Profile & Settings", icon: Settings },
              ].map((item) => {
                const Icon = item.icon;
                const active = isPathActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`cl-drawer-link${active ? " is-active" : ""}`}
                    onClick={() => setDrawerOpen(false)}
                  >
                    <Icon size={17} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </Drawer>
    </>
  );
}
