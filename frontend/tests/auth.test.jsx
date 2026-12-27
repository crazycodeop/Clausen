import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LoginPage from "@/app/(auth)/login/page";
import RegisterPage from "@/app/(auth)/register/page";
import { ToastProvider } from "@/components/toast-provider";
import { AuthProvider } from "@/context/AuthContext";
import { setAccessToken } from "@/services/apiClient";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/login",
  useSearchParams: () => new URLSearchParams(),
}));

describe("Phase 2 Auth UI", () => {
  beforeEach(() => {
    setAccessToken(null);
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("handles login -> MFA challenge -> verification flow", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: "mfa_required",
            mfa_challenge_token: "mfa-challenge-jwt",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: "authenticated",
            access_token: "access-jwt-123",
            user: {
              id: "u1",
              email: "counsel@acme.legal",
              full_name: "Priya Counsel",
              mfa_enabled: true,
            },
            organizations: [{ id: "org1", name: "Acme Legal", slug: "acme-legal" }],
            active_organization_id: "org1",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            is_owner: true,
            permissions: ["contracts:contract:read"],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthProvider>
        <ToastProvider>
          <LoginPage />
        </ToastProvider>
      </AuthProvider>
    );

    await user.type(screen.getByLabelText(/work email/i), "counsel@acme.legal");
    await user.type(screen.getByLabelText(/password/i), "SecurePassphrase123");
    await user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(
      await screen.findByRole("heading", { name: /two factor verification/i })
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText(/authenticator or recovery code/i), "123456");
    await user.click(screen.getByRole("button", { name: /verify & sign in/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
  });

  it("submits registration and displays email verification prompt", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            user: { id: "u1", email: "new@acme.legal", full_name: "New Counsel" },
            verification_required: true,
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        )
      )
    );

    render(<RegisterPage />);
    await user.type(screen.getByLabelText(/full name/i), "New Counsel");
    await user.type(screen.getByLabelText(/work email/i), "new@acme.legal");
    await user.type(screen.getByLabelText(/organization name/i), "Acme Legal");
    await user.type(screen.getByLabelText(/password/i), "UniquePassphrase2026");
    await user.click(screen.getByRole("button", { name: /create account/i }));

    expect(await screen.findByText(/check your email/i)).toBeInTheDocument();
  });
});
