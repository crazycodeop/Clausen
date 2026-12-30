"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  apiRequest,
  getAccessToken,
  getActiveOrganizationId,
  hasSessionHint,
  refreshAccessToken,
  setAccessToken,
  setActiveOrganizationId,
} from "@/services/apiClient";

const AuthContext = createContext({
  user: null,
  organizations: [],
  activeOrganization: null,
  activeOrganizationId: null,
  isAuthenticated: false,
  isLoading: false,
  mfaVerified: false,
  permissions: [],
  isOwner: false,
  hasPermission: () => false,
  refreshSession: async () => {},
  completeAuthSession: () => {},
  switchOrganization: () => {},
  logout: async () => {},
  logoutAll: async () => {},
});

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState(null);
  const [organizations, setOrganizations] = useState([]);
  const [activeOrgId, setActiveOrgIdState] = useState(() =>
    getActiveOrganizationId()
  );
  const [mfaVerified, setMfaVerified] = useState(false);
  const [permissions, setPermissions] = useState([]);
  const [isOwner, setIsOwner] = useState(false);
  const [isLoading, setIsLoading] = useState(() => hasSessionHint());

  const hydrateMe = useCallback(async () => {
    try {
      if (!getAccessToken()) {
        if (!hasSessionHint()) {
          setUser(null);
          setOrganizations([]);
          setIsLoading(false);
          return;
        }
        const refreshed = await refreshAccessToken();
        if (!refreshed?.access_token) {
          setUser(null);
          setOrganizations([]);
          setIsLoading(false);
          return;
        }
      }

      const me = await apiRequest("/auth/me", { method: "GET" });
      setUser(me.user);
      setOrganizations(me.organizations || []);
      setMfaVerified(Boolean(me.mfa_verified));

      const savedOrgId = getActiveOrganizationId();
      const orgList = me.organizations || [];
      const validSaved = orgList.find((o) => o.id === savedOrgId);
      const chosen =
        validSaved?.id ||
        me.active_organization_id ||
        orgList[0]?.id ||
        null;
      setActiveOrganizationId(chosen);
      setActiveOrgIdState(chosen);
      if (chosen) {
        try {
          const permRes = await apiRequest("/rbac/my-permissions", {
            method: "GET",
            organizationId: chosen,
          });
          setPermissions(permRes.permissions || []);
          setIsOwner(Boolean(permRes.is_owner));
        } catch {
          setPermissions([]);
          setIsOwner(false);
        }
      }
    } catch {
      setUser(null);
      setOrganizations([]);
      setPermissions([]);
      setIsOwner(false);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!getAccessToken() && !hasSessionHint()) {
      return;
    }
    let cancelled = false;
    (async () => {
      if (!cancelled) {
        await hydrateMe();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrateMe]);

  const completeAuthSession = useCallback(async (authPayload) => {
    queryClient.clear();
    if (authPayload?.access_token) {
      setAccessToken(authPayload.access_token);
    }
    if (authPayload?.user) {
      setUser(authPayload.user);
    }
    const orgs = authPayload?.organizations || [];
    setOrganizations(orgs);
    const chosen =
      authPayload?.active_organization_id || orgs[0]?.id || null;
    setActiveOrganizationId(chosen);
    setActiveOrgIdState(chosen);
    setMfaVerified(Boolean(authPayload?.user?.mfa_enabled));
    if (chosen && authPayload?.access_token) {
      try {
        const permRes = await apiRequest("/rbac/my-permissions", {
          method: "GET",
          organizationId: chosen,
        });
        setPermissions(permRes.permissions || []);
        setIsOwner(Boolean(permRes.is_owner));
      } catch {
        setPermissions([]);
        setIsOwner(false);
      }
    }
    setIsLoading(false);
  }, [queryClient]);

  const switchOrganization = useCallback(async (orgId) => {
    setActiveOrganizationId(orgId);
    setActiveOrgIdState(orgId);
    if (orgId && getAccessToken()) {
      try {
        const permRes = await apiRequest("/rbac/my-permissions", {
          method: "GET",
          organizationId: orgId,
        });
        setPermissions(permRes.permissions || []);
        setIsOwner(Boolean(permRes.is_owner));
      } catch {
        setPermissions([]);
        setIsOwner(false);
      }
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } catch {
      // Clear local state regardless
    } finally {
      queryClient.clear();
      setAccessToken(null);
      setActiveOrganizationId(null);
      setUser(null);
      setOrganizations([]);
      setActiveOrgIdState(null);
    }
  }, [queryClient]);

  const logoutAll = useCallback(async () => {
    try {
      await apiRequest("/auth/logout-all", { method: "POST" });
    } catch {
      // Clear local state regardless
    } finally {
      queryClient.clear();
      setAccessToken(null);
      setActiveOrganizationId(null);
      setUser(null);
      setOrganizations([]);
      setActiveOrgIdState(null);
    }
  }, [queryClient]);

  const activeOrganization = useMemo(
    () => organizations.find((o) => o.id === activeOrgId) || organizations[0] || null,
    [organizations, activeOrgId]
  );

  const hasPermission = useCallback(
    (code) => isOwner || permissions.includes(code),
    [isOwner, permissions]
  );

  const value = useMemo(
    () => ({
      user,
      organizations,
      activeOrganization,
      activeOrganizationId: activeOrganization?.id || null,
      isAuthenticated: Boolean(user),
      isLoading,
      mfaVerified,
      permissions,
      isOwner,
      hasPermission,
      refreshSession: hydrateMe,
      completeAuthSession,
      switchOrganization,
      logout,
      logoutAll,
    }),
    [
      user,
      organizations,
      activeOrganization,
      isLoading,
      mfaVerified,
      permissions,
      isOwner,
      hasPermission,
      hydrateMe,
      completeAuthSession,
      switchOrganization,
      logout,
      logoutAll,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
