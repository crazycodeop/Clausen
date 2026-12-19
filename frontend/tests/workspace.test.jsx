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

vi.mock("@/context/CommandPaletteContext", () => ({
  useCommandPalette: () => ({ isOpen: false, open: vi.fn(), close: vi.fn() }),
}));

vi.mock("@/components/toast-provider", () => ({
  useToast: () => ({ notify: vi.fn() }),
}));

vi.mock("@/services/apiClient", () => ({
  fetchApiHealth: vi.fn().mockResolvedValue({
    status: "ok",
    runtime_mode: "docker-dev",
    capabilities: {
      celery_workers: true,
      heavy_doc_processing: true,
      ai_default_llm_provider: "local",
    },
  }),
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
          overdue_obligations: 0,
          avg_approval_turnaround_hours: 4.5,
        },
        by_status: [{ status_name: "Active", count: 3, total_value: 200000 }],
        by_category: [],
        top_counterparties: [],
      });
    }
    if (path.startsWith("/signatures/requests")) {
      return Promise.resolve([
        {
          id: "sig-1",
          title: "Enterprise MSA Envelope",
          is_sandbox: true,
          sandbox_disclaimer: "SANDBOX / NON-BINDING TEST SIGNATURE",
          status: "sent",
          participants: [{ name: "Alice", status: "sent" }],
        },
      ]);
    }
    if (path.startsWith("/ai/config")) {
      return Promise.resolve({
        llm_provider: "local",
        tokens_used_current_month: 1200,
      });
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

describe("Workspace Pages (Phases 10-12)", () => {
  it("renders Executive Dashboard portfolio metrics", async () => {
    renderWithQuery(<DashboardPage />);
    expect(await screen.findByText("Executive Dashboard")).toBeInTheDocument();
    expect(await screen.findByText("$250,000")).toBeInTheDocument();
    expect(await screen.findByText("API Connected")).toBeInTheDocument();
  });

  it("renders mandatory sandbox legal disclaimer on Signatures page", async () => {
    renderWithQuery(<SignaturesPage />);
    expect(await screen.findByText("Signature Envelopes")).toBeInTheDocument();
    expect(
      await screen.findByText("SANDBOX / NON-BINDING TEST SIGNATURE")
    ).toBeInTheDocument();
  });

  it("renders AI Legal Assistant & Playbooks studio", async () => {
    renderWithQuery(<AIWorkspacePage />);
    expect(await screen.findByText("AI Legal Assistant & Playbooks")).toBeInTheDocument();
    expect(await screen.findByText(/Page-Cited RAG Q&A/i)).toBeInTheDocument();
  });

  it("renders Reports, Saved Views and Audit Explorer", async () => {
    renderWithQuery(<ReportsPage />);
    expect(await screen.findByText("Exports, Saved Views & Audit Logs")).toBeInTheDocument();
    expect(await screen.findByText("Generate Report")).toBeInTheDocument();
  });
});
