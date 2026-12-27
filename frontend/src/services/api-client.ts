import type { ApiErrorResponse } from "@shared/types";

export class ApiClientError extends Error {
  status: number;
  errorId?: string;

  constructor(message: string, status: number, errorId?: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.errorId = errorId;
  }
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const response = await fetch(path, {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
    ...init,
  });

  const isJson = response.headers.get("content-type")?.includes("application/json");
  const payload = isJson ? await response.json() : null;

  if (!response.ok) {
    const err = (payload || {}) as Partial<ApiErrorResponse>;
    throw new ApiClientError(
      err.error || `Request failed with status ${response.status}`,
      response.status,
      err.errorId
    );
  }

  return payload as T;
}
