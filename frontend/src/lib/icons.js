/**
 * Clausen Centralized Icon System
 *
 * Primary icon library: Lucide React (ISC license — commercial use permitted, no attribution required).
 * Single-family standard enforces uniform stroke weight, optical alignment, and tree-shaking.
 *
 * Standard sizes:
 * - Compact inline / table actions: size-3.5 (14px)
 * - Standard UI / buttons / forms: size-4 (16px)
 * - Navigation rail icons: size-[17px]–size-[18px]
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
  Settings,
  ShieldCheck,
  Sparkles,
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
  ai: Sparkles,
};

export const APP_NAV_GROUPS = [
  {
    label: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", iconKey: "dashboard" },
      { href: "/contracts", label: "Contracts", iconKey: "contracts" },
      { href: "/approvals", label: "Approvals", iconKey: "approvals" },
      { href: "/signatures", label: "Signatures", iconKey: "signatures" },
    ],
  },
  {
    label: "Repository",
    items: [
      { href: "/counterparties", label: "Counterparties", iconKey: "counterparties" },
      { href: "/documents", label: "Documents", iconKey: "documents" },
      { href: "/templates", label: "Templates & Clauses", iconKey: "templates" },
      { href: "/renewals", label: "Renewals & Obligations", iconKey: "renewals" },
    ],
  },
  {
    label: "Intelligence",
    items: [
      { href: "/workflows", label: "Workflows", iconKey: "workflows" },
      { href: "/ai", label: "AI Assistant", iconKey: "ai" },
      { href: "/reports", label: "Reports & Audit", iconKey: "reports" },
    ],
  },
  {
    label: "Administration",
    items: [
      { href: "/integrations", label: "Integrations", iconKey: "integrations" },
      { href: "/settings", label: "Settings", iconKey: "settings" },
    ],
  },
];

export const ROUTE_TITLES = APP_NAV_GROUPS.flatMap((group) =>
  group.items.map((item) => ({ prefix: item.href, label: item.label }))
);
