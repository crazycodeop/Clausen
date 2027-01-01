"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Layout, Spin } from "antd";
import { AppFooter } from "@/components/layout/AppFooter";
import { AppHeader } from "@/components/layout/AppHeader";
import { AppMain } from "@/components/layout/AppMain";
import { AppNavbar, AppMobileNav } from "@/components/layout/AppNavbar";
import { useAuth } from "@/context/AuthContext";

function isAllowedForNonDrafter(pathname = "") {
  if (!pathname) return true;
  if (pathname === "/dashboard" || pathname === "/settings") return true;
  // Allow ONLY the contract detail page `/contracts/<id>` (never `/contracts` list
  // or drafter sub-routes like `/initiate`, `/append`, `/signing-placement`).
  return /^\/contracts\/[^/]+$/.test(pathname);
}

export function AppShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated, isLoading, isOwner, hasPermission } = useAuth();

  const isDrafter =
    !isAuthenticated || isOwner || hasPermission("contracts:contract:write");
  const blocked =
    !isLoading && isAuthenticated && !isDrafter && !isAllowedForNonDrafter(pathname);

  useEffect(() => {
    if (blocked) {
      router.replace("/dashboard");
    }
  }, [blocked, router]);

  return (
    <>
      <Layout className="cl-shell" style={{ minHeight: "100vh" }}>
        <div className="cl-chrome">
          <AppHeader />
          <AppNavbar />
        </div>
        <AppMain>
          {blocked ? (
            <div style={{ padding: 64, textAlign: "center" }}>
              <Spin />
            </div>
          ) : (
            children
          )}
        </AppMain>
        <AppFooter />
      </Layout>
      <AppMobileNav />
    </>
  );
}
