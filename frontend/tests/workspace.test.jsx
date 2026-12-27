import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    isAuthenticated: true,
    activeOrganizationId: "org-123",
    user: { id: "u-1", email: "counsel@example.com", full_name: "Legal Lead" },
    hasPermission: () => true,
  }),
}));

vi.mock("@/components/toast-provider", () => ({
  useToast: () => ({ notify: vi.fn() }),
}));

vi.mock("@/services/apiClient", () => ({
  apiRequest: vi.fn().mockImplementation((path) => {
    if (path.startsWith("/analytics/dashboard")) {
      return Promise.resolve({
        summary: {
          total_contracts: 4,
          total_portfolio_value: 250000,
          active_contracts: 3,
          expiring_30d: 1,
          pending_approvals: 2,
          open_obligations: 5,
        },
        team_workload: [],
      });
    }
    if (path.startsWith("/signatures/requests")) {
      return Promise.resolve([
        {
          id: "sig-1",
          contract_id: "c-1",
          title: "Enterprise MSA Envelope",
          is_sandbox: true,
          sandbox_disclaimer: "SANDBOX / NON-BINDING TEST SIGNATURE",
          status: "sent",
          signing_placement_mode: "footer",
          participants: [{ name: "Alice", status: "sent" }],
        },
      ]);
    }
    return Promise.resolve([]);
  }),
}));

import AIWorkspacePage from "@/app/(app)/ai/page";
import DashboardPage from "@/app/(app)/dashboard/page";
import ReportsPage from "@/app/(app)/reports/page";
import SignaturesPage from "@/app/(app)/signatures/page";

function renderWithQuery(ui) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("Ant Design Workspace Pages", () => {
  it("renders Dashboard portfolio metrics", async () => {
    renderWithQuery(<DashboardPage />);
    expect(await screen.findByText("Dashboard")).toBeInTheDocument();
    expect(await screen.findByText("₹2,50,000")).toBeInTheDocument();
    expect(await screen.findByText("Portfolio value")).toBeInTheDocument();
  });

  it("renders mandatory sandbox legal disclaimer on Signatures page", async () => {
    renderWithQuery(<SignaturesPage />);
    expect(await screen.findByText("Signatures")).toBeInTheDocument();
    expect(await screen.findByText("SANDBOX / NON-BINDING TEST SIGNATURE")).toBeInTheDocument();
  });

  it("renders AI Review page", async () => {
    renderWithQuery(<AIWorkspacePage />);
    expect(await screen.findByText("AI Review")).toBeInTheDocument();
  });

  it("renders Reports page", async () => {
    renderWithQuery(<ReportsPage />);
    expect(await screen.findByText("Reports")).toBeInTheDocument();
  });
});
