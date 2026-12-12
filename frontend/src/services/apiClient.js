const DEFAULT_API_BASE =
  typeof window === "undefined"
    ? process.env.INTERNAL_API_URL || "http://localhost:8000/api/v1"
    : process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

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

/**
 * Lightweight API fetch wrapper with structured error parsing and workspace header support.
 * @param {string} path
 * @param {RequestInit & { organizationId?: string }} [options]
 */
export async function apiRequest(path, options = {}) {
  const { organizationId, headers = {}, ...fetchOptions } = options;
  const mergedHeaders = {
    "Content-Type": "application/json",
    ...headers,
  };
  if (organizationId) {
    mergedHeaders["X-Organization-Id"] = organizationId;
  }

  const response = await fetch(`${DEFAULT_API_BASE}${path}`, {
    credentials: "include",
    ...fetchOptions,
    headers: mergedHeaders,
  });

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

export function fetchApiHealth() {
  return apiRequest("/health", { method: "GET" });
}
