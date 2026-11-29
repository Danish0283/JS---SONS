export type Row = Record<string, unknown> & { id?: string | number; _id?: string };
const baseUrl = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...init.headers,
    },
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = await response.json() as { message?: unknown; error?: { message?: unknown } | string };
      const errorMessage = typeof body.error === "object" && body.error !== null
        ? body.error.message
        : body.error;
      message = typeof errorMessage === "string"
        ? errorMessage
        : typeof body.message === "string" ? body.message : message;
    } catch {
      // Keep the HTTP status message when the server does not return JSON.
    }
    throw new ApiError(message, response.status);
  }
  if (response.status === 204) return undefined as T;
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("json")) return (await response.text()) as T;
  const body = await response.json();
  if (body && typeof body === "object" && "success" in body) {
    if (body.success === false) {
      const error = body.error as { message?: unknown } | string | undefined;
      const errorMessage = typeof error === "object" && error !== null ? error.message : error;
      throw new ApiError(
        typeof errorMessage === "string" ? errorMessage : "The request was not successful.",
        response.status,
      );
    }
    if (body.success === true && "data" in body) return body.data as T;
  }
  return body as T;
}

export function rowsFrom(value: unknown): Row[] {
  if (Array.isArray(value)) return value as Row[];
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["items", "data", "results", "rows", "workers", "scans", "events", "claims", "sales", "units"]) {
      if (Array.isArray(record[key])) return record[key] as Row[];
    }
  }
  return [];
}

export function nextCursorFrom(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const pagination = record.pagination && typeof record.pagination === "object"
    ? record.pagination as Record<string, unknown>
    : {};
  const meta = record.meta && typeof record.meta === "object"
    ? record.meta as Record<string, unknown>
    : {};
  const cursor = record.nextCursor ?? record.next ?? pagination.nextCursor ?? pagination.next ?? meta.nextCursor;
  return typeof cursor === "string" && cursor.length > 0 ? cursor : null;
}

export function labelOf(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
