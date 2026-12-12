"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  FileText,
  GitBranch,
  LayoutDashboard,
  Moon,
  Search,
  Settings,
  Shield,
  Sparkles,
  Sun,
  Users,
} from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/Dialog";
import { useCommandPalette } from "@/context/CommandPaletteContext";
import { useTheme } from "@/context/ThemeContext";
import { cn } from "@/utils/cn";

export function CommandPalette() {
  const { isOpen, close } = useCommandPalette();
  const { theme, toggleTheme } = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const commands = useMemo(
    () => [
      {
        id: "nav-dashboard",
        label: "Go to Dashboard",
        group: "Navigation",
        icon: LayoutDashboard,
        run: () => router.push("/dashboard"),
      },
      {
        id: "nav-contracts",
        label: "Go to Contracts",
        group: "Navigation",
        icon: FileText,
        run: () => router.push("/contracts"),
      },
      {
        id: "nav-counterparties",
        label: "Go to Counterparties CRM",
        group: "Navigation",
        icon: Users,
        run: () => router.push("/counterparties"),
      },
      {
        id: "nav-workflows",
        label: "Go to Workflow Builder",
        group: "Navigation",
        icon: GitBranch,
        run: () => router.push("/workflows"),
      },
      {
        id: "nav-ai",
        label: "Open AI Assistant & Playbooks",
        group: "Navigation",
        icon: Sparkles,
        run: () => router.push("/ai"),
      },
      {
        id: "nav-settings",
        label: "Go to Workspace Settings",
        group: "Navigation",
        icon: Settings,
        run: () => router.push("/settings"),
      },
      {
        id: "action-theme",
        label:
          theme === "dark" ? "Switch to Light Theme" : "Switch to Dark Theme",
        group: "Preferences",
        icon: theme === "dark" ? Sun : Moon,
        run: () => toggleTheme(),
      },
      {
        id: "nav-security",
        label: "View Security & Compliance Center",
        group: "Public",
        icon: Shield,
        run: () => router.push("/security"),
      },
    ],
    [router, theme, toggleTheme]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.group.toLowerCase().includes(q)
    );
  }, [commands, query]);

  function handleSelect(cmd) {
    close();
    setQuery("");
    cmd.run();
  }

  function handleKeyDown(event) {
    if (filtered.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filtered.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      handleSelect(filtered[activeIndex]);
    }
  }

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) {
          setQuery("");
          setActiveIndex(0);
          close();
        }
      }}
    >
      <DialogContent
        hideClose
        aria-label="Global Command Palette"
        className="max-w-xl p-0 overflow-hidden"
      >
        <div className="flex items-center border-b border-[var(--border-subtle)] px-3.5">
          <Search className="mr-2.5 h-4 w-4 text-[var(--text-muted)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Type a command or search contracts, counterparties..."
            aria-label="Command search"
            className="h-11 w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-1.5 py-0.5 font-mono-meta text-[11px] text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>
        <div className="max-h-72 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">
              No matching commands found.
            </p>
          ) : (
            filtered.map((cmd, idx) => {
              const Icon = cmd.icon;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onClick={() => handleSelect(cmd)}
                  className={cn(
                    "flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm transition-colors cursor-pointer",
                    isSelected
                      ? "bg-[var(--bg-surface-elevated)] text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-elevated)]"
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 text-[var(--text-muted)]" />
                    <span>{cmd.label}</span>
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {cmd.group}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
