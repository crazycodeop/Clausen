/**
 * Clausen Centralized Icon System
 *
 * Exclusively uses Lucide React (ISC license) for uniform stroke weight and alignment.
 * Standard sizes:
 * - Compact inline / table actions: size-4 (16px)
 * - Standard controls / inputs: size-[17px]–size-[18px]
 * - Sidebar navigation: size-[18px]–size-5 (18–20px)
 * - Contextual headers / empty states: size-5–size-6 (20–24px)
 */

import {
  BarChart3,
  Bell,
  BookMarked,
  Building2,
  CalendarClock,
  ClipboardCheck,
  Files,
  FileText,
  GitBranch,
  LayoutDashboard,
  LayoutTemplate,
  ListChecks,
  PenLine,
  Plug,
  ScanSearch,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";

export const DOMAIN_ICONS = {
  dashboard: LayoutDashboard,
  contracts: FileText,
  documents: Files,
  counterparties: Building2,
  contacts: Users,
  approvals: ClipboardCheck,
  signatures: PenLine,
  workflows: GitBranch,
  templates: LayoutTemplate,
  clauses: BookMarked,
  obligations: ListChecks,
  renewals: CalendarClock,
  notifications: Bell,
  reports: BarChart3,
  integrations: Plug,
  settings: Settings,
  audit: ShieldCheck,
  ai: ScanSearch,
};

export const APP_NAV_GROUPS = [
  {
    label: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", iconKey: "dashboard" },
      { href: "/tasks", label: "To Do", iconKey: "obligations", permission: "contracts:contract:read" },
      { href: "/contracts", label: "Contracts", iconKey: "contracts", permission: "contracts:contract:read" },
      { href: "/approvals", label: "Approvals", iconKey: "approvals", permission: "workflows:approval:decide" },
      { href: "/signatures", label: "Signatures", iconKey: "signatures", permission: "signatures:signature:read" },
    ],
  },
  {
    label: "Repository",
    items: [
      { href: "/counterparties", label: "Organizations", iconKey: "counterparties", permission: "counterparties:counterparty:read" },
      { href: "/documents", label: "Documents", iconKey: "documents", permission: "documents:document:read" },
      { href: "/templates", label: "Contract Templates", iconKey: "templates", permission: "templates:template:read" },
      { href: "/renewals", label: "Renewals", iconKey: "renewals", permission: "renewals:renewal:read" },
    ],
  },
  {
    label: "Operations",
    items: [
      { href: "/workflows", label: "Workflows", iconKey: "workflows", permission: "workflows:workflow:read" },
      { href: "/ai", label: "AI Review", iconKey: "ai", permission: "ai:assistant:use" },
      { href: "/reports", label: "Reports", iconKey: "reports", permission: "reports:analytics:read" },
    ],
  },
  {
    label: "Administration",
    items: [
      { href: "/integrations", label: "Integrations", iconKey: "integrations", permission: "integrations:integration:manage" },
      { href: "/settings", label: "Settings", iconKey: "settings" },
    ],
  },
];

export const ROUTE_TITLES = APP_NAV_GROUPS.flatMap((group) =>
  group.items.map((item) => ({ prefix: item.href, label: item.label }))
);
