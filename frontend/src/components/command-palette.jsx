"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Moon, Sun } from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { useAuth } from "@/context/AuthContext";
import { useCommandPalette } from "@/context/CommandPaletteContext";
import { useTheme } from "@/context/ThemeContext";
import { DOMAIN_ICONS } from "@/lib/icons";
import { apiRequest } from "@/services/apiClient";

export function CommandPalette() {
  const { isOpen, close } = useCommandPalette();
  const { theme, toggleTheme } = useTheme();
  const auth = useAuth();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [remoteResults, setRemoteResults] = useState([]);

  useEffect(() => {
    const q = query.trim();
    if (!isOpen || q.length < 2 || !auth?.isAuthenticated || !auth?.activeOrganizationId) {
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await apiRequest(`/search?q=${encodeURIComponent(q)}&limit=5`, {
          signal: controller.signal,
        });
        const items = [];
        for (const c of res.contracts || []) {
          items.push({
            id: `search-c-${c.id}`,
            label: `${c.contract_number} — ${c.title}`,
            group: "Contract",
            icon: DOMAIN_ICONS.contracts,
            run: () => router.push(`/contracts/${c.id}`),
          });
        }
        for (const cp of res.counterparties || []) {
          items.push({
            id: `search-cp-${cp.id}`,
            label: cp.legal_name,
            group: "Counterparty",
            icon: DOMAIN_ICONS.contacts,
            run: () => router.push(`/counterparties/${cp.id}`),
          });
        }
        for (const doc of res.documents || []) {
          items.push({
            id: `search-doc-${doc.id}`,
            label: doc.title,
            group: "Document",
            icon: DOMAIN_ICONS.documents,
            run: () =>
              router.push(doc.contract_id ? `/contracts/${doc.contract_id}` : "/documents"),
          });
        }
        setRemoteResults(items);
      } catch {
        setRemoteResults([]);
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [auth?.activeOrganizationId, auth?.isAuthenticated, isOpen, query, router]);

  const navGroups = useMemo(
    () => [
      {
        heading: "Navigation",
        items: [
          { id: "nav-dashboard", label: "Go to Dashboard", icon: DOMAIN_ICONS.dashboard, run: () => router.push("/dashboard") },
          { id: "nav-contracts", label: "Go to Contracts", icon: DOMAIN_ICONS.contracts, run: () => router.push("/contracts") },
          { id: "nav-approvals", label: "Go to Approvals", icon: DOMAIN_ICONS.approvals, run: () => router.push("/approvals") },
          { id: "nav-signatures", label: "Go to Signatures", icon: DOMAIN_ICONS.signatures, run: () => router.push("/signatures") },
          { id: "nav-counterparties", label: "Go to Counterparties", icon: DOMAIN_ICONS.counterparties, run: () => router.push("/counterparties") },
          { id: "nav-documents", label: "Go to Documents", icon: DOMAIN_ICONS.documents, run: () => router.push("/documents") },
          { id: "nav-templates", label: "Go to Templates & Clauses", icon: DOMAIN_ICONS.templates, run: () => router.push("/templates") },
          { id: "nav-renewals", label: "Go to Renewals & Obligations", icon: DOMAIN_ICONS.renewals, run: () => router.push("/renewals") },
          { id: "nav-workflows", label: "Go to Workflows", icon: DOMAIN_ICONS.workflows, run: () => router.push("/workflows") },
          { id: "nav-ai", label: "Open AI Assistant & Playbooks", icon: DOMAIN_ICONS.ai, run: () => router.push("/ai") },
          { id: "nav-reports", label: "Go to Reports & Audit Logs", icon: DOMAIN_ICONS.reports, run: () => router.push("/reports") },
          { id: "nav-integrations", label: "Go to Integrations & Webhooks", icon: DOMAIN_ICONS.integrations, run: () => router.push("/integrations") },
          { id: "nav-settings", label: "Go to Workspace Settings", icon: DOMAIN_ICONS.settings, run: () => router.push("/settings") },
        ],
      },
      {
        heading: "Preferences",
        items: [
          {
            id: "action-theme",
            label: theme === "dark" ? "Switch to Light Theme" : "Switch to Dark Theme",
            icon: theme === "dark" ? Sun : Moon,
            run: () => toggleTheme(),
          },
          {
            id: "nav-security",
            label: "View Security & Compliance Center",
            icon: DOMAIN_ICONS.audit,
            run: () => router.push("/security"),
          },
        ],
      },
    ],
    [router, theme, toggleTheme]
  );

  function handleSelect(run) {
    close();
    setQuery("");
    setRemoteResults([]);
    run();
  }

  return (
    <CommandDialog
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) {
          setQuery("");
          setRemoteResults([]);
          close();
        }
      }}
      title="Clausen Command Palette"
      description="Search contracts, counterparties, documents, or run a workspace command."
      className="max-w-xl"
    >
      <Command shouldFilter>
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="Type a command or search contracts, counterparties..."
          aria-label="Command search"
        />
        <CommandList className="max-h-80">
          <CommandEmpty className="py-8 text-center text-xs text-muted-foreground">
            No matching commands found.
          </CommandEmpty>

          {query.trim().length >= 2 && remoteResults.length > 0 ? (
            <>
              <CommandGroup heading="Workspace Results">
                {remoteResults.map((item) => {
                  const Icon = item.icon || FileText;
                  return (
                    <CommandItem
                      key={item.id}
                      value={`${item.label} ${item.group}`}
                      onSelect={() => handleSelect(item.run)}
                    >
                      <Icon className="text-muted-foreground" />
                      <span className="truncate">{item.label}</span>
                      <CommandShortcut className="tracking-normal">
                        {item.group}
                      </CommandShortcut>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
              <CommandSeparator />
            </>
          ) : null}

          {navGroups.map((group, idx) => (
            <div key={group.heading}>
              {idx > 0 ? <CommandSeparator /> : null}
              <CommandGroup heading={group.heading}>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <CommandItem
                      key={item.id}
                      value={`${item.label} ${group.heading}`}
                      onSelect={() => handleSelect(item.run)}
                    >
                      <Icon className="text-muted-foreground" />
                      <span className="truncate">{item.label}</span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </div>
          ))}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
