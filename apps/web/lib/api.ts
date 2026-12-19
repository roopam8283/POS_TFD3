import { getSessionToken } from "./session";

export type StaffMember = {
  id: string;
  name: string;
  role: string;
};

export type AuthUser = {
  id: string;
  name: string;
  role: string;
};

type ApiError = {
  error?: string;
};

async function parseJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === "") {
    return {};
  }
  return JSON.parse(text) as unknown;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  const token = getSessionToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`/api${path}`, {
    ...options,
    headers,
  });
  const body = (await parseJson(response)) as T & ApiError;
  if (!response.ok) {
    throw new Error(body.error ?? "Request failed");
  }
  return body;
}

export function fetchStaff(): Promise<{ staff: StaffMember[] }> {
  return apiRequest("/auth/staff");
}

export function login(
  userId: string,
  pin: string,
): Promise<{ token: string; user: AuthUser }> {
  return apiRequest("/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId, pin }),
  });
}

export function fetchMe(): Promise<{ user: AuthUser }> {
  return apiRequest("/auth/me");
}

export function logout(): Promise<{ ok: boolean }> {
  return apiRequest("/auth/logout", { method: "POST" });
}
