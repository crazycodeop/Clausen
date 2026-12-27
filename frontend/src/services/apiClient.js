const DEFAULT_API_BASE =
  typeof window === "undefined"
    ? process.env.INTERNAL_API_URL || "http://localhost:8000/api/v1"
    : process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

const ORG_STORAGE_KEY = "clausen_active_org_id";
const SESSION_HINT_KEY = "clausen_has_session";

let accessTokenMemory = null;
let activeOrgIdMemory = null;
let refreshPromise = null;

export function getAccessToken() {
  return accessTokenMemory;
}

export function setAccessToken(token) {
  accessTokenMemory = token || null;
  if (typeof window !== "undefined") {
    if (token) {
      window.localStorage.setItem(SESSION_HINT_KEY, "1");
    } else {
      window.localStorage.removeItem(SESSION_HINT_KEY);
    }
  }
}

export function getActiveOrganizationId() {
  if (activeOrgIdMemory) return activeOrgIdMemory;
  if (typeof window !== "undefined") {
    return window.localStorage.getItem(ORG_STORAGE_KEY);
  }
  return null;
}

export function setActiveOrganizationId(orgId) {
  activeOrgIdMemory = orgId || null;
  if (typeof window !== "undefined") {
    if (orgId) {
      window.localStorage.setItem(ORG_STORAGE_KEY, orgId);
    } else {
      window.localStorage.removeItem(ORG_STORAGE_KEY);
    }
  }
}

export function hasSessionHint() {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(SESSION_HINT_KEY) === "1";
}

export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {number} status
   * @param {string} code
   * @param {Array} details
   */
  constructor(message, status, code = "API_ERROR", details = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function refreshAccessToken() {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const response = await fetch(`${DEFAULT_API_BASE}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!response.ok) {
        setAccessToken(null);
        return null;
      }
      const data = await response.json();
      if (data?.access_token) {
        setAccessToken(data.access_token);
        if (!getActiveOrganizationId() && data.active_organization_id) {
          setActiveOrganizationId(data.active_organization_id);
        }
        return data;
      }
      setAccessToken(null);
      return null;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

/**
 * API fetch wrapper with Bearer token, X-Organization-Id, and automatic 401 token refresh.
 * @param {string} path
 * @param {RequestInit & { organizationId?: string | null, skipAuth?: boolean, _retried?: boolean }} [options]
 */
export async function apiRequest(path, options = {}) {
  const {
    organizationId,
    skipAuth = false,
    _retried = false,
    headers = {},
    body,
    ...fetchOptions
  } = options;

  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  const mergedHeaders = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...headers,
  };

  if (!skipAuth) {
    const token = getAccessToken();
    if (token) {
      mergedHeaders.Authorization = `Bearer ${token}`;
    }
  }

  const orgId =
    organizationId !== undefined ? organizationId : getActiveOrganizationId();
  if (orgId) {
    mergedHeaders["X-Organization-Id"] = orgId;
  }

  const response = await fetch(`${DEFAULT_API_BASE}${path}`, {
    credentials: "include",
    ...fetchOptions,
    body,
    headers: mergedHeaders,
  });

  if (
    response.status === 401 &&
    !skipAuth &&
    !_retried &&
    !path.startsWith("/auth/login") &&
    !path.startsWith("/auth/refresh") &&
    !path.startsWith("/auth/mfa/verify")
  ) {
    const refreshed = await refreshAccessToken();
    if (refreshed?.access_token) {
      return apiRequest(path, { ...options, _retried: true });
    }
  }

  if (response.status === 204) {
    return null;
  }

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : null;

  if (!response.ok) {
    const err = data?.error || {};
    throw new ApiError(
      err.message || `Request failed with status ${response.status}`,
      response.status,
      err.code || "HTTP_ERROR",
      err.details || []
    );
  }

  return data;
}

export async function apiRequestBlob(path, options = {}) {
  const {
    organizationId,
    skipAuth = false,
    _retried = false,
    headers = {},
    body,
    ...fetchOptions
  } = options;

  const mergedHeaders = {
    ...(body ? { "Content-Type": "application/json" } : {}),
    ...headers,
  };

  if (!skipAuth) {
    const token = getAccessToken();
    if (token) {
      mergedHeaders.Authorization = `Bearer ${token}`;
    }
  }

  const orgId =
    organizationId !== undefined ? organizationId : getActiveOrganizationId();
  if (orgId) {
    mergedHeaders["X-Organization-Id"] = orgId;
  }

  const response = await fetch(`${DEFAULT_API_BASE}${path}`, {
    credentials: "include",
    ...fetchOptions,
    body,
    headers: mergedHeaders,
  });

  if (
    response.status === 401 &&
    !skipAuth &&
    !_retried &&
    !path.startsWith("/auth/login") &&
    !path.startsWith("/auth/refresh")
  ) {
    const refreshed = await refreshAccessToken();
    if (refreshed?.access_token) {
      return apiRequestBlob(path, { ...options, _retried: true });
    }
  }

  if (!response.ok) {
    const ct = response.headers.get("content-type") || "";
    const errBody = ct.includes("application/json") ? await response.json() : null;
    const err = errBody?.error || {};
    throw new ApiError(
      err.message || `Download failed with status ${response.status}`,
      response.status,
      err.code || "HTTP_ERROR",
      err.details || []
    );
  }

  const blob = await response.blob();
  const disp = response.headers.get("content-disposition") || "";
  const match = disp.match(/filename="?([^";]+)"?/i);
  return {
    blob,
    filename: match ? match[1] : "document",
    contentType: response.headers.get("content-type") || blob.type || "",
  };
}

export function fetchApiHealth() {
  return apiRequest("/health", { method: "GET", skipAuth: true });
}
