"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Building2,
  CalendarClock,
  Check,
  CheckCheck,
  ChevronsUpDown,
  EllipsisVertical,
  FilePlus2,
  FileText,
  FolderUp,
  LogOut,
  Moon,
  PenLine,
  PlusCircle,
  Search,
  Settings,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { ClausenLogo, ClausenMark } from "@/components/brand-mark";
import { LayoutControls } from "@/components/layout/LayoutControls";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { useAuth } from "@/context/AuthContext";
import { useCommandPalette } from "@/context/CommandPaletteContext";
import { usePreferences } from "@/context/PreferencesContext";
import { useTheme } from "@/context/ThemeContext";
import { APP_NAV_GROUPS, DOMAIN_ICONS } from "@/lib/icons";
import { cn } from "@/lib/utils";
import { apiRequest } from "@/services/apiClient";

function getInitials(name, fallback = "CL") {
  if (!name) return fallback;
  const parts = String(name).trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[parts.length - 1][0] || ""}`.toUpperCase();
}

function ClausenSidebar({ variant, collapsible }) {
  const pathname = usePathname();
  const router = useRouter();
  const { state, isMobile, toggleSidebar } = useSidebar();
  const {
    user,
    organizations,
    activeOrganization,
    isAuthenticated,
    switchOrganization,
    logout,
  } = useAuth();

  const isCollapsed = state === "collapsed" && !isMobile;

  // Preserve '[' shortcut for collapsing/expanding sidebar
  useEffect(() => {
    function onKeyDown(e) {
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || e.target?.isContentEditable) {
        return;
      }
      if (e.key === "[" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        toggleSidebar();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSidebar]);

  return (
    <Sidebar variant={variant} collapsible={collapsible}>
      <SidebarHeader className="gap-1.5 pb-0.5">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              size="lg"
              tooltip="Clausen"
              className="hover:bg-transparent active:bg-transparent data-[active=true]:bg-transparent"
            >
              <Link href="/dashboard" className="items-center">
                {isCollapsed ? (
                  <ClausenMark className="size-6" />
                ) : (
                  <ClausenLogo wordmarkClassName="h-[22px] w-auto" />
                )}
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>

        {/* Organization Switcher */}
        {!isCollapsed ? (
          isAuthenticated && organizations.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md border border-sidebar-border bg-card/70 px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-card"
                >
                  <Avatar className="size-5 shrink-0 rounded">
                    <AvatarFallback className="rounded bg-muted text-[10px] font-semibold">
                      {getInitials(activeOrganization?.name, "OR")}
                    </AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1 truncate font-medium text-sidebar-foreground">
                    {activeOrganization?.name || "Select organization"}
                  </span>
                  <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-60">
                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                  Organizations
                </DropdownMenuLabel>
                {organizations.map((org) => (
                  <DropdownMenuItem
                    key={org.id}
                    onSelect={() => switchOrganization(org.id)}
                    className="justify-between gap-2"
                  >
                    <span className="truncate">{org.name}</span>
                    {org.id === activeOrganization?.id ? (
                      <Check className="size-3.5 shrink-0" />
                    ) : null}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/settings">
                    <Settings className="size-4" />
                    Organization settings
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Link
              href="/login"
              className="flex w-full items-center gap-2 rounded-md border border-sidebar-border bg-background/70 px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
            >
              <Building2 className="size-3.5 shrink-0" strokeWidth={1.75} />
              <span className="truncate">Sign in to workspace</span>
            </Link>
          )
        ) : null}
      </SidebarHeader>

      <SidebarContent>
        {/* Studio Admin Quick Create + Inbox row */}
        <SidebarGroup className="pb-1">
          <SidebarGroupContent className="flex flex-col gap-2">
            <SidebarMenu>
              <SidebarMenuItem className="flex items-center gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <SidebarMenuButton
                      tooltip="Quick Create"
                      className="min-w-8 bg-primary text-primary-foreground duration-150 hover:bg-primary/90 hover:text-primary-foreground active:bg-primary/90 active:text-primary-foreground"
                    >
                      <PlusCircle className="size-[18px]" strokeWidth={1.75} />
                      <span>Quick Create</span>
                    </SidebarMenuButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side="right" align="start" sideOffset={8} className="w-52">
                    <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                      Create New
                    </DropdownMenuLabel>
                    <DropdownMenuItem onSelect={() => router.push("/contracts?new=1")}>
                      <FilePlus2 className="size-4" />
                      New Contract
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => router.push("/counterparties?new=1")}>
                      <Building2 className="size-4" />
                      New Counterparty
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => router.push("/documents")}>
                      <FolderUp className="size-4" />
                      Upload Document
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => router.push("/signatures")}>
                      <PenLine className="size-4" />
                      Signature Envelope
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                <Button
                  asChild
                  size="icon"
                  variant="outline"
                  className="size-8 shrink-0 group-data-[collapsible=icon]:hidden"
                  aria-label="Approvals Inbox"
                  title="Approvals Inbox"
                >
                  <Link href="/approvals">
                    <DOMAIN_ICONS.approvals className="size-4" strokeWidth={1.75} />
                  </Link>
                </Button>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* Navigation Groups */}
        {APP_NAV_GROUPS.map((group) => (
          <SidebarGroup key={group.label} className="py-0.5">
            <SidebarGroupLabel className="h-5.5 text-[11px] font-medium text-muted-foreground/80 group-data-[collapsible=icon]:pointer-events-none">
              {group.label}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-px">
                {group.items.map((item) => {
                  const Icon = DOMAIN_ICONS[item.iconKey] || FileText;
                  const active =
                    pathname === item.href || pathname?.startsWith(`${item.href}/`);
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        tooltip={item.label}
                        className="h-[30px] text-[13px]"
                      >
                        <Link href={item.href}>
                          <Icon className="size-[18px]" strokeWidth={1.65} />
                          <span>{item.label}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      {/* Studio Admin NavUser Footer */}
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  size="lg"
                  className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                >
                  <Avatar className="size-8 rounded-lg">
                    <AvatarFallback className="rounded-lg bg-muted text-xs font-medium">
                      {getInitials(user?.full_name, "CL")}
                    </AvatarFallback>
                  </Avatar>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">
                      {isAuthenticated ? user?.full_name || "Account" : "Guest"}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {isAuthenticated ? user?.email : "Not signed in"}
                    </span>
                  </div>
                  <EllipsisVertical className="ml-auto size-4" strokeWidth={1.75} />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
                side={isMobile ? "bottom" : "right"}
                align="end"
                sideOffset={4}
              >
                {isAuthenticated ? (
                  <>
                    <DropdownMenuLabel className="p-0 font-normal">
                      <div className="flex items-center gap-2 px-1.5 py-1.5 text-left text-sm">
                        <Avatar className="size-8 rounded-lg">
                          <AvatarFallback className="rounded-lg bg-muted text-xs font-medium">
                            {getInitials(user?.full_name, "CL")}
                          </AvatarFallback>
                        </Avatar>
                        <div className="grid flex-1 text-left text-sm leading-tight">
                          <span className="truncate font-medium">{user?.full_name}</span>
                          <span className="truncate text-xs text-muted-foreground">
                            {user?.email}
                          </span>
                        </div>
                      </div>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuItem asChild>
                        <Link href="/settings">
                          <ShieldCheck className="size-4" />
                          Account & Settings
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link href="/renewals">
                          <Bell className="size-4" />
                          Notifications
                        </Link>
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={async () => {
                        await logout();
                        router.push("/login");
                      }}
                    >
                      <LogOut className="size-4" />
                      Sign out
                    </DropdownMenuItem>
                  </>
                ) : (
                  <>
                    <DropdownMenuItem asChild>
                      <Link href="/login">Sign in</Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/register">Create account</Link>
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

/**
 * Application shell recreated from Studio Admin (MIT License) layout.tsx & header.
 */
export function AppShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const { open: openPalette } = useCommandPalette();
  const { toggleTheme } = useTheme();
  const { sidebarVariant, sidebarCollapsible } = usePreferences();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsData, setNotificationsData] = useState({
    items: [],
    unread_count: 0,
  });

  useEffect(() => {
    if (!isAuthenticated || !activeOrganizationId) return;
    let active = true;
    apiRequest("/notifications?limit=6")
      .then((res) => {
        if (active && res) {
          setNotificationsData({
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

  async function handleMarkAllRead() {
    try {
      await apiRequest("/notifications/read-all", { method: "POST" });
      setNotificationsData((prev) => ({
        items: prev.items.map((n) => ({ ...n, is_read: true })),
        unread_count: 0,
      }));
    } catch {}
  }

  return (
    <SidebarProvider
      defaultOpen
      style={{
        "--sidebar-width": "calc(var(--spacing) * 64)",
      }}
    >
      <ClausenSidebar
        variant={sidebarVariant}
        collapsible={sidebarCollapsible}
      />
      <SidebarInset
        className={cn(
          "ambient-surface",
          "[html[data-content-layout=centered]_&>*]:mx-auto",
          "[html[data-content-layout=centered]_&>*]:w-full",
          "[html[data-content-layout=centered]_&>*]:max-w-screen-2xl",
          "peer-data-[variant=inset]:border peer-data-[variant=inset]:border-border/80 peer-data-[variant=inset]:shadow-none",
          "min-w-0 overflow-x-clip"
        )}
      >
        <header
          className={cn(
            "flex h-12 shrink-0 items-center gap-2 border-b border-border/80 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12",
            "[html[data-navbar-style=sticky]_&]:sticky [html[data-navbar-style=sticky]_&]:top-0 [html[data-navbar-style=sticky]_&]:z-40 [html[data-navbar-style=sticky]_&]:overflow-hidden [html[data-navbar-style=sticky]_&]:rounded-t-[inherit] [html[data-navbar-style=sticky]_&]:bg-background/92"
          )}
        >
          <div className="flex w-full items-center justify-between px-4 lg:px-6">
            <div className="flex items-center gap-1 lg:gap-2">
              <SidebarTrigger
                className="-ml-1"
                aria-label="Collapse sidebar"
              />
              <Separator
                orientation="vertical"
                className="mx-2 data-[orientation=vertical]:h-4 data-[orientation=vertical]:self-center"
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={openPalette}
                aria-label="Search workspace"
                className="h-8 gap-2 px-2 font-normal text-muted-foreground hover:text-foreground"
              >
                <Search className="size-4" strokeWidth={1.75} />
                <span className="hidden sm:inline">Search</span>
                <Kbd className="hidden sm:inline-flex">Ctrl K</Kbd>
              </Button>
            </div>

            <div className="flex items-center gap-1">
              {/* Notifications */}
              <Popover open={notificationsOpen} onOpenChange={setNotificationsOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Notifications"
                    className="relative"
                  >
                    <Bell className="size-4" strokeWidth={1.75} />
                    {notificationsData.unread_count > 0 ? (
                      <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primary ring-2 ring-background" />
                    ) : null}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80 p-0">
                  <div className="flex items-center justify-between border-b px-3.5 py-2.5">
                    <span className="text-xs font-medium">
                      Notifications ({notificationsData.unread_count})
                    </span>
                    {notificationsData.unread_count > 0 ? (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                      >
                        <CheckCheck className="size-3.5" />
                        Mark all read
                      </button>
                    ) : null}
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y">
                    {notificationsData.items.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                        You are all caught up.
                      </div>
                    ) : (
                      notificationsData.items.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setNotificationsOpen(false);
                            router.push("/renewals");
                          }}
                          className="flex w-full flex-col items-start gap-0.5 px-3.5 py-2.5 text-left transition-colors hover:bg-muted/50"
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="truncate text-xs font-medium">{n.title}</span>
                            {!n.is_read ? (
                              <span className="size-1.5 shrink-0 rounded-full bg-primary" />
                            ) : null}
                          </div>
                          {n.body ? (
                            <span className="line-clamp-2 text-[11px] text-muted-foreground">
                              {n.body}
                            </span>
                          ) : null}
                        </button>
                      ))
                    )}
                  </div>
                  <div className="border-t p-1.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full justify-start text-xs"
                      onClick={() => {
                        setNotificationsOpen(false);
                        router.push("/renewals");
                      }}
                    >
                      <CalendarClock className="size-4 text-muted-foreground" />
                      View renewals & alerts
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>

              <LayoutControls />

              <Button
                variant="ghost"
                size="icon-sm"
                onClick={toggleTheme}
                aria-label="Toggle color theme"
                title="Toggle color theme"
              >
                <Sun className="hidden size-4 dark:block" strokeWidth={1.75} />
                <Moon className="size-4 dark:hidden" strokeWidth={1.75} />
              </Button>
            </div>
          </div>
        </header>

        <main className="min-h-0 min-w-0 flex-1 overflow-x-hidden px-4 py-5 md:px-6 md:py-6">
          {children}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
