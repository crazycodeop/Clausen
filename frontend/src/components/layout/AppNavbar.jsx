"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, FileText, LayoutDashboard, LayoutTemplate } from "lucide-react";
import { AppContainer } from "@/components/layout/AppContainer";
import { useAuth } from "@/context/AuthContext";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  {
    href: "/contracts",
    label: "Contracts",
    icon: FileText,
    permission: "contracts:contract:read",
  },
  {
    href: "/templates",
    label: "Templates",
    icon: LayoutTemplate,
    permission: "templates:template:read",
  },
  {
    href: "/counterparties",
    label: "Organizations",
    icon: Building2,
    permission: "counterparties:counterparty:read",
  },
];

export function AppNavbar() {
  const pathname = usePathname();
  const { isAuthenticated, isOwner, hasPermission } = useAuth();

  const isDrafter =
    !isAuthenticated || isOwner || hasPermission("contracts:contract:write");

  const visibleNav = NAV_ITEMS.filter((item) => {
    if (!isDrafter) return item.href === "/dashboard";
    return (
      !isAuthenticated || isOwner || !item.permission || hasPermission(item.permission)
    );
  });

  const selectedKey =
    visibleNav.find(
      (item) => pathname === item.href || pathname?.startsWith(`${item.href}/`)
    )?.href || "";

  return (
    <nav className="cl-navbar" aria-label="Primary navigation">
      <AppContainer className="cl-navbar-row">
        <div className="cl-nav-list">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = selectedKey === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`cl-nav-link${active ? " is-active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <Icon size={14} strokeWidth={active ? 2 : 1.75} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </AppContainer>
    </nav>
  );
}
