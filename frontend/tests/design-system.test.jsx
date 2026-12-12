import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/layout/AppShell";
import { StatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CommandPalette } from "@/components/ui/CommandPalette";
import { DataTable } from "@/components/ui/DataTable";
import { CommandPaletteProvider } from "@/context/CommandPaletteContext";
import { ThemeProvider } from "@/context/ThemeContext";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";

describe("Design System & Foundation", () => {
  it("renders Button variants and disabled loading state", () => {
    render(
      <Button loading onClick={vi.fn()}>
        Save Contract
      </Button>
    );
    const btn = screen.getByRole("button", { name: /save contract/i });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute("aria-busy", "true");
  });

  it("renders StatusPill with text", () => {
    render(<StatusPill status="Executed" tone="success" />);
    expect(screen.getByText("Executed")).toBeInTheDocument();
  });

  it("renders DataTable empty state and triggers sort callback", async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();

    const { rerender } = render(
      <DataTable
        columns={[{ key: "name", header: "Contract", sortable: true }]}
        rows={[]}
        emptyTitle="No contracts yet"
      />
    );
    expect(screen.getByText("No contracts yet")).toBeInTheDocument();

    rerender(
      <DataTable
        columns={[{ key: "name", header: "Contract", sortable: true }]}
        rows={[{ id: "1", name: "Master Services Agreement" }]}
        sortBy="name"
        sortDir="asc"
        onSort={onSort}
      />
    );
    expect(screen.getByText("Master Services Agreement")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /contract/i }));
    expect(onSort).toHaveBeenCalledWith("name");
  });

  it("opens CommandPalette with Ctrl+K and filters commands", async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <CommandPaletteProvider>
          <CommandPalette />
        </CommandPaletteProvider>
      </ThemeProvider>
    );

    expect(screen.queryByPlaceholderText(/type a command/i)).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });

    const input = await screen.findByPlaceholderText(/type a command/i);
    expect(input).toBeInTheDocument();

    await user.type(input, "Security");
    expect(
      screen.getByText("View Security & Compliance Center")
    ).toBeInTheDocument();
    expect(screen.queryByText("Go to Dashboard")).not.toBeInTheDocument();
  });

  it("toggles AppShell sidebar with collapse button and '[' shortcut", async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <CommandPaletteProvider>
          <AppShell>
            <div>Workspace Content</div>
          </AppShell>
        </CommandPaletteProvider>
      </ThemeProvider>
    );

    expect(screen.getByText("PactForge")).toBeInTheDocument();
    const collapseBtn = screen.getByRole("button", {
      name: /collapse sidebar/i,
    });
    await user.click(collapseBtn);
    expect(screen.queryByText("PactForge")).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "[" });
    expect(screen.getByText("PactForge")).toBeInTheDocument();
  });

  it("generates SEO sitemap and robots rules excluding private app routes", () => {
    const siteUrls = sitemap().map((entry) => entry.url);
    expect(siteUrls.some((u) => u.endsWith("/"))).toBe(true);
    expect(siteUrls.some((u) => u.endsWith("/security"))).toBe(true);

    const robotsConfig = robots();
    expect(robotsConfig.rules[0].disallow).toContain("/dashboard");
    expect(robotsConfig.rules[0].disallow).toContain("/contracts");
    expect(robotsConfig.rules[0].allow).toContain("/");
  });
});
