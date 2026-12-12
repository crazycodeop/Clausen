"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  FileStack,
  FileText,
  FolderOpen,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Moon,
  PenTool,
  Plug,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu";
import { useAuth } from "@/context/AuthContext";
import { useCommandPalette } from "@/context/CommandPaletteContext";
import { useTheme } from "@/context/ThemeContext";
import { cn } from "@/utils/cn";

const NAV_GROUPS = [
  {
    label: "Core",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/contracts", label: "Contracts", icon: FileText },
      { href: "/approvals", label: "Approvals", icon: CheckSquare },
      { href: "/signatures", label: "Signatures", icon: PenTool },
    ],
  },
  {
    label: "Directory",
    items: [
      { href: "/counterparties", label: "Counterparties", icon: Building2 },
      { href: "/documents", label: "Documents", icon: FolderOpen },
      { href: "/templates", label: "Templates & Clauses", icon: FileStack },
    ],
  },
  {
    label: "Operations",
    items: [
      { href: "/renewals", label: "Renewals & Obligations", icon: CalendarClock },
      { href: "/workflows", label: "Workflows", icon: GitBranch },
      { href: "/ai", label: "AI Assistant", icon: Sparkles },
      { href: "/reports", label: "Reports & Analytics", icon: BarChart3 },
    ],
  },
  {
    label: "Admin",
    items: [
      { href: "/integrations", label: "Integrations", icon: Plug },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

export function AppShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const { open: openPalette } = useCommandPalette();
  const { theme, toggleTheme } = useTheme();
  const {
    user,
    organizations,
    activeOrganization,
    isAuthenticated,
    switchOrganization,
    logout,
  } = useAuth();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    function onKeyDown(e) {
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || e.target?.isContentEditable) {
        return;
      }
      if (e.key === "[" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setCollapsed((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <aside
        aria-label="Primary Sidebar"
        className={cn(
          "flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] transition-[width] duration-150 shrink-0",
          collapsed ? "w-14" : "w-60"
        )}
      >
        <div className="flex h-13 items-center justify-between border-b border-[var(--border-subtle)] px-3">
          <Link
            href="/dashboard"
            className="flex items-center gap-2 font-semibold tracking-tight text-[var(--text-primary)] overflow-hidden"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--accent-primary)] text-[var(--accent-foreground)]">
              <FileCheck2 className="h-4 w-4" />
            </span>
            {!collapsed ? <span className="truncate text-sm">PactForge</span> : null}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title="Toggle sidebar ([)"
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-2 py-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              {!collapsed ? (
                <div className="mb-1.5 px-2.5 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  {group.label}
                </div>
              ) : null}
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active =
                    pathname === item.href || pathname?.startsWith(`${item.href}/`);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        title={collapsed ? item.label : undefined}
                        className={cn(
                          "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors",
                          active
                            ? "bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-[inset_2px_0_0_var(--accent-primary)]"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]",
                          collapsed && "justify-center px-0"
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        {!collapsed ? (
                          <span className="truncate">{item.label}</span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-13 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5">
          <div className="flex items-center gap-3">
            {isAuthenticated && organizations.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="gap-1.5">
                    <Building2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <span className="max-w-44 truncate">
                      {activeOrganization?.name || "Select Workspace"}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
                  {organizations.map((org) => (
                    <DropdownMenuItem
                      key={org.id}
                      onSelect={() => switchOrganization(org.id)}
                      className="justify-between gap-4"
                    >
                      <span className="truncate">{org.name}</span>
                      {org.id === activeOrganization?.id ? (
                        <Check className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                      ) : null}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link href="/settings?tab=organization">
                      Workspace Settings & New Org
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Link
                href="/login"
                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Sign in to select workspace
              </Link>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={openPalette}
              className="hidden sm:inline-flex text-[var(--text-secondary)] font-normal"
            >
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <span>Search or jump...</span>
              <kbd className="ml-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-1.5 py-0.5 font-mono-meta text-[10px] text-[var(--text-muted)]">
                Ctrl+K
              </kbd>
            </Button>

            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              title="Toggle light/dark theme"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </Button>

            <Button
              variant="ghost"
              size="icon"
              aria-label="Notifications"
              title="Notifications"
              onClick={() => router.push("/renewals")}
            >
              <Bell className="h-4 w-4" />
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="sm">
                  {isAuthenticated ? user?.full_name?.split(" ")[0] || "Account" : "Account"}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {isAuthenticated ? (
                  <>
                    <DropdownMenuLabel className="font-normal">
                      <div className="text-xs font-medium text-[var(--text-primary)]">
                        {user?.full_name}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate max-w-44">
                        {user?.email}
                      </div>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild>
                      <Link href="/settings">
                        <ShieldCheck className="mr-2 h-3.5 w-3.5" />
                        Security, MFA & Settings
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/">Public Landing (SEO)</Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={async () => {
                        await logout();
                        router.push("/login");
                      }}
                    >
                      <LogOut className="mr-2 h-3.5 w-3.5" />
                      Sign out
                    </DropdownMenuItem>
                  </>
                ) : (
                  <>
                    <DropdownMenuItem asChild>
                      <Link href="/login">Sign In</Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/register">Create Account</Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/">Public Landing (SEO)</Link>
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
