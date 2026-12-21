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

export type Zone = {
  id: string;
  name: string;
  code: string;
};

export type MenuItemView = {
  id: string;
  name: string;
  pricePaise: number;
  taxRateBps: number;
  kitchenStation: string;
  isSoldOut: boolean;
};

export type MenuCategoryView = {
  id: string;
  name: string;
  sortOrder: number;
  items: MenuItemView[];
};

export type ManagerMenuItem = MenuItemView & {
  categoryId: string;
  isActive: boolean;
  zoneIds: string[];
};

export type ManagerMenuCategory = {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  items: ManagerMenuItem[];
};

export function fetchZones(): Promise<{ zones: Zone[] }> {
  return apiRequest("/zones");
}

export function fetchMenu(
  zoneId: string,
): Promise<{ zone: Zone; categories: MenuCategoryView[] }> {
  return apiRequest(`/menu?zoneId=${zoneId}`);
}

export function fetchManagerMenu(): Promise<{
  categories: ManagerMenuCategory[];
}> {
  return apiRequest("/manager/menu");
}

export function createMenuItem(body: {
  name: string;
  categoryId: string;
  pricePaise: number;
  taxRateBps: number;
  kitchenStation: string;
  zoneIds: string[];
  isSoldOut: boolean;
}): Promise<{ item: ManagerMenuItem }> {
  return apiRequest("/manager/items", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateMenuItem(
  id: string,
  body: {
    name?: string;
    categoryId?: string;
    pricePaise?: number;
    taxRateBps?: number;
    kitchenStation?: string;
    zoneIds?: string[];
    isSoldOut?: boolean;
  },
): Promise<{ item: ManagerMenuItem }> {
  return apiRequest(`/manager/items/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deactivateMenuItem(
  id: string,
): Promise<{ item: ManagerMenuItem }> {
  return apiRequest(`/manager/items/${id}/deactivate`, { method: "POST" });
}

export function isManagerRole(role: string): boolean {
  return role === "owner" || role === "manager";
}
