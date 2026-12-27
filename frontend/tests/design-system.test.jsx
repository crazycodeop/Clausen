import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DataTable } from "@/components/data-table";
import { AppShell } from "@/components/layout/AppShell";
import { StatusPill } from "@/components/status-badge";
import { ThemeProvider } from "@/context/ThemeContext";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/dashboard",
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { full_name: "Legal Lead", email: "lead@example.com" },
    isAuthenticated: true,
    isOwner: true,
    activeOrganizationId: "org-1",
    hasPermission: () => true,
    logout: vi.fn(),
  }),
}));

describe("Ant Design System & Shell", () => {
  it("renders StatusPill with text", () => {
    render(<StatusPill status="Executed" tone="success" />);
    expect(screen.getByText("Executed")).toBeInTheDocument();
  });

  it("renders DataTable empty state and rows", () => {
    const { rerender } = render(
      <DataTable
        columns={[{ key: "name", header: "Contract" }]}
        rows={[]}
        emptyTitle="No contracts yet"
      />
    );
    expect(screen.getByText("No contracts yet")).toBeInTheDocument();

    rerender(
      <DataTable
        columns={[{ key: "name", header: "Contract" }]}
        rows={[{ id: "1", name: "Master Services Agreement" }]}
      />
    );
    expect(screen.getByText("Master Services Agreement")).toBeInTheDocument();
  });

  it("renders Header -> Navbar -> Main -> Footer shell", () => {
    render(
      <ThemeProvider>
        <AppShell>
          <div>Workspace Content</div>
        </AppShell>
      </ThemeProvider>
    );
    expect(screen.getByRole("navigation", { name: /primary navigation/i })).toBeInTheDocument();
    expect(screen.getByText("Dashboard")).toBeInTheDocument();
    expect(screen.getByText("Contracts")).toBeInTheDocument();
    expect(screen.getByText("Templates")).toBeInTheDocument();
    expect(screen.getByText("Organizations")).toBeInTheDocument();
    expect(screen.getByText("Workspace Content")).toBeInTheDocument();
  });

  it("exposes valid robots.txt and sitemap.xml", () => {
    expect(robots()).toBeTruthy();
    expect(Array.isArray(sitemap())).toBe(true);
  });
});
