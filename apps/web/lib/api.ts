import { getSessionToken } from "./session";
import { ApiRequestError } from "./errors";

export const CONNECTION_EVENT = "pos-connection";

export type StaffMember = {
  id: string;
  name: string;
  role: string;
};

export type AuthUser = {
  id: string;
  name: string;
  role: string;
  outletName?: string;
};

function notifyConnection(online: boolean): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent(CONNECTION_EVENT, { detail: { online } }),
  );
}

type ApiError = {
  error?: string;
};

export async function parseJson(response: Response): Promise<unknown> {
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

  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      headers,
    });
  } catch {
    notifyConnection(false);
    throw new ApiRequestError("Cannot reach the local POS server.", 0);
  }
  notifyConnection(true);
  const body = (await parseJson(response)) as T & ApiError;
  if (!response.ok) {
    throw new ApiRequestError(body.error ?? "Request failed", response.status);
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
  hsnSac: string;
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

export function createMenuCategory(body: {
  name: string;
  sortOrder: number;
  hsnSac?: string;
}): Promise<{ category: ManagerMenuCategory }> {
  return apiRequest("/manager/categories", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateMenuCategory(
  id: string,
  body: { name?: string; sortOrder?: number; hsnSac?: string },
): Promise<{ category: ManagerMenuCategory }> {
  return apiRequest(`/manager/categories/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deactivateMenuCategory(
  id: string,
): Promise<{ category: ManagerMenuCategory }> {
  return apiRequest(`/manager/categories/${id}/deactivate`, { method: "POST" });
}

export function reactivateMenuCategory(
  id: string,
): Promise<{ category: ManagerMenuCategory }> {
  return apiRequest(`/manager/categories/${id}/reactivate`, { method: "POST" });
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

export type BackupStatus = {
  alert: "failed" | "missing" | null;
  last: {
    status: string;
    fileName: string;
    sizeBytes: number;
    error: string | null;
    finishedAt: string | null;
  } | null;
};

export function fetchBackupStatus(): Promise<BackupStatus> {
  return apiRequest("/backups/status");
}

export type ExportRow = {
  id: string;
  format: string;
  rangeFrom: string;
  rangeTo: string;
  dataTypes: string[];
  fileName: string;
  createdAt: string;
};

export function fetchExports(): Promise<{ exports: ExportRow[] }> {
  return apiRequest("/exports");
}

export function createExport(body: {
  month?: string;
  from?: string;
  to?: string;
  types: string[];
  format: "csv" | "json";
  approverUserId: string;
  managerPin: string;
}): Promise<{ export: { id: string; fileName: string } }> {
  return apiRequest("/exports", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function downloadExport(id: string, fileName: string): Promise<void> {
  const token = getSessionToken();
  let response: Response;
  try {
    response = await fetch(`/api/exports/${id}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    notifyConnection(false);
    throw new ApiRequestError("Cannot reach the local POS server.", 0);
  }
  notifyConnection(true);
  if (!response.ok) {
    throw new ApiRequestError("Download failed", response.status);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function isManagerRole(role: string): boolean {
  return role === "owner" || role === "manager";
}

export function isOwnerRole(role: string): boolean {
  return role === "owner";
}

export function canShowRooms(role: string): boolean {
  return (
    role === "owner" ||
    role === "manager" ||
    role === "waiter" ||
    role === "front_desk"
  );
}

export type OwnerStaffMember = {
  id: string;
  name: string;
  role: string;
  isActive: boolean;
  staffCode: string;
};

export function fetchOwnerStaff(): Promise<{ staff: OwnerStaffMember[] }> {
  return apiRequest("/owner/staff");
}

export function createOwnerStaff(body: {
  name: string;
  role: string;
  pin: string;
  approverUserId: string;
  managerPin: string;
}): Promise<{ user: OwnerStaffMember }> {
  return apiRequest("/owner/staff", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function resetOwnerStaffPin(
  id: string,
  body: { pin: string; approverUserId: string; managerPin: string },
): Promise<{ ok: boolean }> {
  return apiRequest(`/owner/staff/${id}/pin`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function deactivateOwnerStaff(
  id: string,
  body: { approverUserId: string; managerPin: string },
): Promise<{ ok: boolean }> {
  return apiRequest(`/owner/staff/${id}/deactivate`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function reactivateOwnerStaff(
  id: string,
  body: { approverUserId: string; managerPin: string },
): Promise<{ ok: boolean }> {
  return apiRequest(`/owner/staff/${id}/reactivate`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function canReadShift(role: string): boolean {
  return (
    role === "owner" ||
    role === "manager" ||
    role === "cashier" ||
    role === "front_desk"
  );
}

export function canTakeOrders(role: string): boolean {
  return (
    role === "owner" ||
    role === "manager" ||
    role === "cashier" ||
    role === "waiter"
  );
}

export type FloorTable = {
  id: string;
  zoneId: string;
  name: string;
  status: "free" | "occupied";
  orderId: string | null;
  openedAt?: string | null;
  totalPaise?: number | null;
};

export type OrderItemView = {
  id: string;
  menuItemId: string;
  itemName: string;
  quantity: number;
  unitPricePaise: number;
  taxRateBps: number;
  batchNumber: number;
  sentToKitchen: boolean;
  note: string | null;
};

export type OrderView = {
  id: string;
  zoneId: string;
  tableId: string | null;
  roomId: string | null;
  stayId: string | null;
  roomNumber: string | null;
  openedByUserId: string;
  orderNumber: string;
  guestName: string | null;
  status: string;
  items: OrderItemView[];
  totals: { subtotalPaise: number; taxPaise: number; totalPaise: number };
};

export function fetchTables(zoneId?: string): Promise<{ tables: FloorTable[] }> {
  const query = zoneId ? `?zoneId=${zoneId}` : "";
  return apiRequest(`/tables${query}`);
}

export type ManagerTable = {
  id: string;
  zoneId: string;
  name: string;
  seats: number;
  isActive: boolean;
};

export function fetchManagerTables(): Promise<{ tables: ManagerTable[] }> {
  return apiRequest("/manager/tables");
}

export function createManagerTable(body: {
  name: string;
  zoneId: string;
  seats: number;
}): Promise<{ table: ManagerTable }> {
  return apiRequest("/manager/tables", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function bulkCreateManagerTables(body: {
  zoneId: string;
  prefix: string;
  from: number;
  to: number;
  seats: number;
}): Promise<{ tables: ManagerTable[] }> {
  return apiRequest("/manager/tables/bulk", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateManagerTable(
  id: string,
  body: { name?: string; zoneId?: string; seats?: number },
): Promise<{ table: ManagerTable }> {
  return apiRequest(`/manager/tables/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deactivateManagerTable(
  id: string,
): Promise<{ table: ManagerTable }> {
  return apiRequest(`/manager/tables/${id}/deactivate`, { method: "POST" });
}

export function reactivateManagerTable(
  id: string,
): Promise<{ table: ManagerTable }> {
  return apiRequest(`/manager/tables/${id}/reactivate`, { method: "POST" });
}

export type RoomTypeView = {
  id: string;
  name: string;
  taxRateBps: number;
  hsnSac: string;
  description: string;
  amenities: string[];
  maxGuests: number;
};

export type RoomStatus = "vacant" | "occupied" | "cleaning" | "out_of_service";

export type RoomView = {
  id: string;
  roomTypeId: string;
  roomTypeName: string | null;
  number: string;
  floor: string;
  bedCount: number;
  tariffPaise: number;
  taxRateBps: number;
  status: RoomStatus;
  isActive: boolean;
  stayId: string | null;
  guestName: string | null;
  expectedCheckOutDate: string | null;
};

export function fetchRoomTypes(): Promise<{ roomTypes: RoomTypeView[] }> {
  return apiRequest("/manager/room-types");
}

export function createRoomType(body: {
  name: string;
  taxRateBps: number;
  hsnSac?: string;
}): Promise<{ roomType: RoomTypeView }> {
  return apiRequest("/manager/room-types", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateRoomType(
  id: string,
  body: {
    name?: string;
    taxRateBps?: number;
    hsnSac?: string;
    description?: string;
    amenities?: string[];
    maxGuests?: number;
  },
): Promise<{ roomType: RoomTypeView }> {
  return apiRequest(`/manager/room-types/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function fetchManagerRooms(): Promise<{ rooms: RoomView[] }> {
  return apiRequest("/manager/rooms");
}

export function fetchRooms(): Promise<{ rooms: RoomView[] }> {
  return apiRequest("/rooms");
}

export function createRoom(body: {
  number: string;
  floor: string;
  roomTypeId: string;
  bedCount: number;
  tariffPaise: number;
}): Promise<{ room: RoomView }> {
  return apiRequest("/manager/rooms", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateRoom(
  id: string,
  body: {
    number?: string;
    floor?: string;
    roomTypeId?: string;
    bedCount?: number;
    tariffPaise?: number;
    status?: RoomStatus;
  },
): Promise<{ room: RoomView }> {
  return apiRequest(`/manager/rooms/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deactivateRoom(id: string): Promise<{ room: RoomView }> {
  return apiRequest(`/manager/rooms/${id}/deactivate`, { method: "POST" });
}

export function reactivateRoom(id: string): Promise<{ room: RoomView }> {
  return apiRequest(`/manager/rooms/${id}/reactivate`, { method: "POST" });
}

export function setRoomStatus(
  id: string,
  status: RoomStatus,
): Promise<{ room: RoomView }> {
  return apiRequest(`/rooms/${id}/status`, {
    method: "POST",
    body: JSON.stringify({ status }),
  });
}

export function fetchOrders(zoneId?: string): Promise<{ orders: OrderView[] }> {
  const query = zoneId ? `?zoneId=${zoneId}` : "";
  return apiRequest(`/orders${query}`);
}

export function createOrder(body: {
  zoneId: string;
  tableId?: string;
  roomId?: string;
}): Promise<{ order: OrderView }> {
  return apiRequest("/orders", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function fetchOrder(id: string): Promise<{ order: OrderView }> {
  return apiRequest(`/orders/${id}`);
}

export function updateOrderGuestName(
  id: string,
  guestName: string,
): Promise<{ order: OrderView }> {
  return apiRequest(`/orders/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ guestName }),
  });
}

export function addOrderItem(
  orderId: string,
  body: { menuItemId: string; quantity: number; note?: string },
): Promise<{ order: OrderView }> {
  return apiRequest(`/orders/${orderId}/items`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateOrderItem(
  orderId: string,
  itemId: string,
  body: {
    quantity?: number;
    note?: string | null;
    reason?: string;
    approverUserId?: string;
    managerPin?: string;
  },
): Promise<{ order: OrderView }> {
  return apiRequest(`/orders/${orderId}/items/${itemId}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function sendOrder(orderId: string): Promise<{ order: OrderView }> {
  return apiRequest(`/orders/${orderId}/send`, { method: "POST" });
}

export function serveOrder(orderId: string): Promise<{ order: OrderView }> {
  return apiRequest(`/orders/${orderId}/serve`, { method: "POST" });
}

export function cancelOrder(orderId: string): Promise<{ order: OrderView }> {
  return apiRequest(`/orders/${orderId}/cancel`, { method: "POST" });
}

export function transferOrder(
  orderId: string,
  tableId: string,
): Promise<{ order: OrderView }> {
  return apiRequest(`/orders/${orderId}/transfer`, {
    method: "POST",
    body: JSON.stringify({ tableId }),
  });
}

export function mergeOrder(
  orderId: string,
  sourceOrderId: string,
): Promise<{ order: OrderView }> {
  return apiRequest(`/orders/${orderId}/merge`, {
    method: "POST",
    body: JSON.stringify({ sourceOrderId }),
  });
}

export function splitOrder(
  orderId: string,
  itemIds: string[],
): Promise<{ order: OrderView; newOrder: OrderView }> {
  return apiRequest(`/orders/${orderId}/split`, {
    method: "POST",
    body: JSON.stringify({ itemIds }),
  });
}

export function canTakePayment(role: string): boolean {
  return role === "owner" || role === "manager" || role === "cashier";
}

export function canTakeStayPayment(role: string): boolean {
  return canTakePayment(role) || role === "front_desk";
}

export function canManageStays(role: string): boolean {
  return canManageBookings(role);
}

export type TaxBreakupLine = {
  taxRateBps: number;
  taxPaise: number;
  partAName: string;
  partAPaise: number;
  partBName: string;
  partBPaise: number;
};

export type BillView = {
  id: string;
  orderId: string;
  billNumber: string;
  status: string;
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  roundingPaise: number;
  totalPaise: number;
  remainingPaise: number;
  taxBreakup: TaxBreakupLine[];
  items: Array<{
    id: string;
    itemName: string;
    quantity: number;
    unitPricePaise: number;
    taxRateBps: number;
  }>;
  payments: Array<{
    id: string;
    method: string;
    amountPaise: number;
    reference: string | null;
    tenderedPaise: number | null;
    changePaise: number | null;
  }>;
  refunds: Array<{ id: string; amountPaise: number; reason: string }>;
};

export function generateBill(orderId: string): Promise<{ bill: BillView }> {
  return apiRequest(`/orders/${orderId}/bill`, { method: "POST" });
}

export function fetchBill(id: string): Promise<{ bill: BillView }> {
  return apiRequest(`/bills/${id}`);
}

export function applyDiscount(
  orderId: string,
  body: {
    type: "flat" | "percent";
    value: number;
    reason: string;
    approverUserId: string;
    managerPin: string;
  },
): Promise<{ ok: boolean; bill: BillView | null }> {
  return apiRequest(`/orders/${orderId}/discount`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function addPayment(
  billId: string,
  body: {
    method: "cash" | "upi" | "card";
    amountPaise: number;
    tenderedPaise?: number;
    reference?: string;
  },
): Promise<{ bill: BillView }> {
  return apiRequest(`/bills/${billId}/payments`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function closeBill(billId: string): Promise<{ bill: BillView }> {
  return apiRequest(`/bills/${billId}/close`, { method: "POST" });
}

export function refundBill(
  billId: string,
  body: {
    amountPaise: number;
    method?: "cash" | "upi" | "card";
    reason: string;
    approverUserId: string;
    managerPin: string;
  },
): Promise<{ bill: BillView }> {
  return apiRequest(`/bills/${billId}/refunds`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function printBill(
  billId: string,
): Promise<{ printJob: { id: string; status: string } }> {
  return apiRequest(`/bills/${billId}/print`, { method: "POST" });
}

export function reprintBill(
  billId: string,
  body: { reason: string; approverUserId: string; managerPin: string },
): Promise<{ printJob: { id: string; status: string } }> {
  return apiRequest(`/bills/${billId}/reprint`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function openCashDrawer(body: {
  reason: string;
  approverUserId: string;
  managerPin: string;
}): Promise<{ printJob: { id: string; status: string } }> {
  return apiRequest("/cash-drawer/open", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function voidOrder(orderId: string): Promise<{ order: OrderView }> {
  return apiRequest(`/orders/${orderId}/void`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export type ShiftView = {
  id: string;
  status: string;
  openingCashPaise: number;
  countedCashPaise: number | null;
  expectedCashPaise: number | null;
  differencePaise: number | null;
};

export function fetchCurrentShift(): Promise<{ shift: ShiftView | null }> {
  return apiRequest("/shifts/current");
}

export function openShift(
  openingCashPaise: number,
): Promise<{ shift: ShiftView }> {
  return apiRequest("/shifts/open", {
    method: "POST",
    body: JSON.stringify({ openingCashPaise }),
  });
}

export function closeShift(
  id: string,
  countedCashPaise: number,
): Promise<{ shift: ShiftView }> {
  return apiRequest(`/shifts/${id}/close`, {
    method: "POST",
    body: JSON.stringify({ countedCashPaise }),
  });
}

export type DayEndReport = {
  businessDate: string;
  billCount: number;
  salesPaise: number;
  discountPaise: number;
  voidCount: number;
  refundPaise: number;
  byPaymentMode: Record<string, number>;
  byTaxRate: Record<string, number>;
  byZone: Record<string, number>;
  byCategory: Record<string, number>;
  shifts: Array<{
    id: string;
    expectedCashPaise: number;
    countedCashPaise: number | null;
    differencePaise: number | null;
  }>;
};

export function fetchDayEnd(): Promise<{
  closed: boolean;
  report: DayEndReport;
  blockers: {
    openOrders: Array<{ id: string; orderNumber: string; status: string }>;
    openShifts: Array<{ id: string }>;
  };
}> {
  return apiRequest("/day-end");
}

export function closeDayEnd(): Promise<{ closed: boolean; report: DayEndReport }> {
  return apiRequest("/day-end/close", { method: "POST" });
}

export function printDayEnd(): Promise<{ printJob: { id: string; status: string } }> {
  return apiRequest("/day-end/print", { method: "POST" });
}

export type AuditEntry = {
  id: string;
  action: string;
  entityType: string;
  createdAt: string;
  detail: unknown;
  actor: { id: string; name: string; role: string } | null;
};

export function fetchAuditLog(query: {
  from?: string;
  to?: string;
  userId?: string;
  action?: string;
}): Promise<{ entries: AuditEntry[] }> {
  const params = new URLSearchParams();
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.userId) params.set("userId", query.userId);
  if (query.action) params.set("action", query.action);
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return apiRequest(`/audit-log${suffix}`);
}

export type PrintJobView = {
  id: string;
  jobType: string;
  status: string;
  attempts: number;
  lastError: string | null;
  isDuplicate: boolean;
  printerName: string | null;
  station: string | null;
  createdAt: string;
};

export function fetchPrintJobs(): Promise<{ jobs: PrintJobView[] }> {
  return apiRequest("/print-jobs");
}

export function fetchFailedPrintCount(): Promise<{ failedCount: number }> {
  return apiRequest("/print-jobs/failed-count");
}

export function retryPrintJob(id: string): Promise<{ job: PrintJobView }> {
  return apiRequest(`/print-jobs/${id}/retry`, { method: "POST" });
}

export function reprintPrintJob(id: string): Promise<{ job: PrintJobView }> {
  return apiRequest(`/print-jobs/${id}/reprint`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export type BookingStatus = "enquiry" | "confirmed" | "completed" | "cancelled";

export type BookingView = {
  id: string;
  tableId: string;
  hallName: string;
  customerName: string;
  customerPhone: string;
  eventType: string;
  startsAt: string;
  endsAt: string;
  guestCount: number;
  packagePerPlatePaise: number;
  packageTaxRateBps: number;
  notes: string;
  specialRequests: string;
  status: BookingStatus;
  orderId: string | null;
  billId: string | null;
  createdBy: { id: string; name: string };
  advancePaise: number;
  balancePaise: number;
  noteHistory: Array<{
    id: string;
    body: string;
    createdAt: string;
    author: { id: string; name: string };
  }>;
  payments: Array<{
    id: string;
    amountPaise: number;
    method: string;
    reference: string | null;
    notes: string;
    paidAt: string;
  }>;
  refunds: Array<{
    id: string;
    amountPaise: number;
    reason: string;
    createdAt: string;
  }>;
};

export function fetchBookings(): Promise<{ bookings: BookingView[] }> {
  return apiRequest("/bookings");
}

export function fetchBookingCalendar(
  from: string,
  to: string,
): Promise<{ bookings: BookingView[] }> {
  return apiRequest(`/bookings/calendar?from=${from}&to=${to}`);
}

export function fetchBooking(id: string): Promise<{ booking: BookingView }> {
  return apiRequest(`/bookings/${id}`);
}

export function createBooking(body: {
  tableId: string;
  customerName: string;
  customerPhone: string;
  eventType: string;
  startsAt: string;
  endsAt: string;
  guestCount: number;
  packagePerPlatePaise: number;
  notes?: string;
  specialRequests?: string;
}): Promise<{ booking: BookingView }> {
  return apiRequest("/bookings", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateBooking(
  id: string,
  body: Record<string, unknown>,
): Promise<{ booking: BookingView }> {
  return apiRequest(`/bookings/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function confirmBooking(id: string): Promise<{ booking: BookingView }> {
  return apiRequest(`/bookings/${id}/confirm`, { method: "POST" });
}

export function cancelBooking(
  id: string,
  reason: string,
): Promise<{ booking: BookingView }> {
  return apiRequest(`/bookings/${id}/cancel`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function addBookingNote(
  id: string,
  body: string,
): Promise<{ booking: BookingView }> {
  return apiRequest(`/bookings/${id}/notes`, {
    method: "POST",
    body: JSON.stringify({ body }),
  });
}

export function addBookingPayment(
  id: string,
  body: {
    amountPaise: number;
    method: "cash" | "upi" | "card";
    reference?: string;
    notes?: string;
  },
): Promise<{ booking: BookingView }> {
  return apiRequest(`/bookings/${id}/payments`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function refundBookingAdvance(
  id: string,
  body: {
    bookingPaymentId: string;
    amountPaise: number;
    reason: string;
    approverUserId: string;
    managerPin: string;
  },
): Promise<{ booking: BookingView }> {
  return apiRequest(`/bookings/${id}/refunds`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function openBookingEventOrder(
  id: string,
): Promise<{ orderId: string }> {
  return apiRequest(`/bookings/${id}/event-order`, { method: "POST" });
}

export function updateBookingGuests(
  id: string,
  body: {
    guestCount: number;
    approverUserId?: string;
    managerPin?: string;
    reason?: string;
  },
): Promise<{ booking: BookingView }> {
  return apiRequest(`/bookings/${id}/guests`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function printBookingSheet(
  id: string,
): Promise<{ printJob: { id: string; status: string } }> {
  return apiRequest(`/bookings/${id}/print-sheet`, { method: "POST" });
}

export function printBookingReceipt(
  id: string,
): Promise<{ printJob: { id: string; status: string } }> {
  return apiRequest(`/bookings/${id}/print-receipt`, { method: "POST" });
}

export function fetchBookingReport(
  from: string,
  to: string,
): Promise<{
  bookings: BookingView[];
  advanceReceivedPaise: number;
  balanceOutstandingPaise: number;
}> {
  return apiRequest(`/bookings/report?from=${from}&to=${to}`);
}

export function canManageBookings(role: string): boolean {
  return (
    role === "owner" ||
    role === "manager" ||
    role === "cashier" ||
    role === "front_desk"
  );
}

export type FolioLineView = {
  id: string;
  kind: string;
  description: string;
  quantity: number;
  unitPricePaise: number;
  taxRateBps: number;
  nightDate: string | null;
  orderId: string | null;
  removed: boolean;
};

export type StayView = {
  id: string;
  roomId: string;
  roomNumber: string;
  guestName: string;
  guestPhone: string;
  guestGstin: string | null;
  idType: string;
  idLastFour: string;
  guestCount: number;
  checkedInAt: string;
  expectedCheckOutDate: string;
  checkedOutAt: string | null;
  tariffPaise: number;
  taxRateBps: number;
  status: string;
  folioLocked: boolean;
  billId: string | null;
  advancePaise: number;
  totalPaise: number;
  remainingPaise: number;
  taxPaise: number;
  discountPaise: number;
  lines: FolioLineView[];
  unpostedOrders: Array<{ id: string; orderNumber: string; status: string }>;
};

export function fetchStay(id: string): Promise<{ stay: StayView }> {
  return apiRequest(`/stays/${id}`);
}

export function checkInStay(body: {
  roomId: string;
  guestName: string;
  guestPhone: string;
  idType: string;
  idLastFour: string;
  guestCount: number;
  expectedCheckOutDate: string;
  tariffPaise: number;
  guestGstin?: string;
}): Promise<{ stay: StayView }> {
  return apiRequest("/stays", { method: "POST", body: JSON.stringify(body) });
}

export function addStayAdvance(
  id: string,
  body: { amountPaise: number; method: "cash" | "upi" | "card"; reference?: string },
): Promise<{ stay: StayView }> {
  return apiRequest(`/stays/${id}/advances`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function addStayExtra(
  id: string,
  body: { description: string; amountPaise: number; taxRateBps: number },
): Promise<{ stay: StayView }> {
  return apiRequest(`/stays/${id}/extras`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function applyStayDiscount(
  id: string,
  body: {
    type: "flat" | "percent";
    value: number;
    reason: string;
    approverUserId: string;
    managerPin: string;
  },
): Promise<{ stay: StayView }> {
  return apiRequest(`/stays/${id}/discount`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function changeStayDates(
  id: string,
  body: {
    expectedCheckOutDate: string;
    reason: string;
    approverUserId: string;
    managerPin: string;
  },
): Promise<{ stay: StayView }> {
  return apiRequest(`/stays/${id}/dates`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function checkoutStay(
  id: string,
  body: {
    method?: "cash" | "upi" | "card";
    amountPaise?: number;
    tenderedPaise?: number;
    reference?: string;
  },
): Promise<{ stay: StayView }> {
  return apiRequest(`/stays/${id}/checkout`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function refundStay(
  id: string,
  body: {
    amountPaise: number;
    method: "cash" | "upi" | "card";
    reason: string;
    approverUserId: string;
    managerPin: string;
  },
): Promise<{ stay: StayView }> {
  return apiRequest(`/stays/${id}/refunds`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function creditStay(
  id: string,
  body: {
    amountPaise: number;
    reason: string;
    approverUserId: string;
    managerPin: string;
  },
): Promise<{ stay: StayView }> {
  return apiRequest(`/stays/${id}/credit-notes`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function printStay(id: string): Promise<{ printJob: { id: string } }> {
  return apiRequest(`/stays/${id}/print`, { method: "POST" });
}

export function updateStayGstin(
  id: string,
  guestGstin: string,
): Promise<{ stay: StayView }> {
  return apiRequest(`/stays/${id}/gstin`, {
    method: "PATCH",
    body: JSON.stringify({ guestGstin }),
  });
}

export type BillTemplateSnapshot = {
  title: string;
  businessName: string;
  addressLines: string[];
  phones: string;
  gstin: string;
  fssai: string;
  footerText: string;
  signatoryLine: string;
  toggles: {
    serialColumn: boolean;
    guestName: boolean;
    waiter: boolean;
    table: boolean;
    taxBreakup: boolean;
    paymentLines: boolean;
    signatory: boolean;
    hsnSac: boolean;
  };
  style: {
    nameBoxed: boolean;
    nameSize: "normal" | "double" | "double_height";
    totalSize: "normal" | "double" | "double_height";
    dividerChar: string;
    currencyMode: "symbol" | "rs" | "none";
    nameAsRaster: boolean;
    copies: number;
    paperWidthChars: 42 | 48;
    roomNightsMode: "per_night" | "summarised";
  };
  zoneOverrides: Record<
    string,
    {
      toggles?: Partial<BillTemplateSnapshot["toggles"]>;
      copies?: number;
      footerText?: string;
    }
  >;
};

export type BillTemplateView = {
  snapshot: BillTemplateSnapshot;
  versionId: string;
  versions: Array<{
    id: string;
    versionNumber: number;
    createdAt: string;
    createdByName: string | null;
  }>;
  outlet: {
    name: string;
    address: string;
    phone: string;
    gstin: string;
    fssai: string;
    paperWidthChars: number;
  };
  series: {
    financialYear: string;
    locked: boolean;
    mode: string;
    prefix: string;
    startNumber: number;
    zonePrefixes: Record<string, string>;
    nextNumbers: Record<string, string>;
  };
};

export function fetchBillTemplate(): Promise<BillTemplateView> {
  return apiRequest("/owner/bill-template");
}

export function previewBillTemplate(body: {
  zoneCode: string;
  snapshot?: BillTemplateSnapshot;
}): Promise<{ text: string }> {
  return apiRequest("/owner/bill-template/preview", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function printTestBill(body: {
  zoneCode: string;
  snapshot?: BillTemplateSnapshot;
}): Promise<{ printJob: { id: string }; text: string }> {
  return apiRequest("/owner/bill-template/test-print", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function saveBillTemplate(body: {
  snapshot: BillTemplateSnapshot;
  phone?: string;
  gstin?: string;
  fssai?: string;
  paperWidthChars?: 42 | 48;
  approverUserId: string;
  managerPin: string;
}): Promise<{ versionId: string; versionNumber: number }> {
  return apiRequest("/owner/bill-template", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function restoreBillTemplate(body: {
  versionId: string;
  approverUserId: string;
  managerPin: string;
}): Promise<{ versionId: string; versionNumber: number }> {
  return apiRequest("/owner/bill-template/restore", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function saveBillSeries(body: {
  mode: "shared" | "per_zone";
  prefix: string;
  startNumber: number;
  zonePrefixes?: Record<string, string>;
  approverUserId: string;
  managerPin: string;
}): Promise<{ series: BillTemplateView["series"] }> {
  return apiRequest("/owner/bill-series", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export type RoomPhotoView = {
  id: string;
  roomTypeId: string;
  roomId: string | null;
  caption: string;
  sortOrder: number;
  isCover: boolean;
  isActive: boolean;
};

export type GuestViewSettings = {
  guestShowPrice: boolean;
  guestShowAvailability: boolean;
  guestShowCount: boolean;
  guestShowRoomNumbers: boolean;
  guestPricesIncludeTax: boolean;
  guestPhone: string;
  guestNotice: string;
  guestIdleMinutes: number;
};

export type GuestRoomTypeView = {
  id: string;
  name: string;
  description: string;
  amenities: string[];
  maxGuests: number;
  price: { minPaise: number; maxPaise: number; includesTax: boolean } | null;
  availability: {
    badge: "available" | "few_left" | "fully_booked";
    freeCount: number | null;
  } | null;
  roomNumbers: string[];
  photos: Array<{ id: string; caption: string; isCover: boolean }>;
};

export function fetchManagerRoomPhotos(query?: {
  roomTypeId?: string;
  roomId?: string;
}): Promise<{ photos: RoomPhotoView[] }> {
  const params = new URLSearchParams();
  if (query?.roomTypeId) {
    params.set("roomTypeId", query.roomTypeId);
  }
  if (query?.roomId) {
    params.set("roomId", query.roomId);
  }
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  return apiRequest(`/manager/room-photos${suffix}`);
}

export async function uploadRoomPhoto(form: FormData): Promise<{ photo: RoomPhotoView }> {
  const token = getSessionToken();
  let response: Response;
  try {
    response = await fetch("/api/manager/room-photos", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
  } catch {
    notifyConnection(false);
    throw new ApiRequestError("Cannot reach the local POS server.", 0);
  }
  notifyConnection(true);
  const body = (await parseJson(response)) as { photo: RoomPhotoView } & ApiError;
  if (!response.ok) {
    throw new ApiRequestError(body.error ?? "Upload failed", response.status);
  }
  return body;
}

export function updateRoomPhoto(
  id: string,
  body: { caption?: string; sortOrder?: number },
): Promise<{ photo: RoomPhotoView }> {
  return apiRequest(`/manager/room-photos/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function setRoomPhotoCover(id: string): Promise<{ photo: RoomPhotoView }> {
  return apiRequest(`/manager/room-photos/${id}/cover`, { method: "POST" });
}

export function reorderRoomPhotos(
  photoIds: string[],
): Promise<{ photos: RoomPhotoView[] }> {
  return apiRequest("/manager/room-photos/reorder", {
    method: "POST",
    body: JSON.stringify({ photoIds }),
  });
}

export function deactivateRoomPhoto(
  id: string,
): Promise<{ photo: RoomPhotoView }> {
  return apiRequest(`/manager/room-photos/${id}/deactivate`, { method: "POST" });
}

export function reactivateRoomPhoto(
  id: string,
): Promise<{ photo: RoomPhotoView }> {
  return apiRequest(`/manager/room-photos/${id}/reactivate`, { method: "POST" });
}

export function deleteRoomPhoto(id: string): Promise<{ ok: boolean }> {
  return apiRequest(`/manager/room-photos/${id}`, { method: "DELETE" });
}

export async function fetchRoomPhotoBlob(
  id: string,
  thumb = false,
): Promise<Blob> {
  const token = getSessionToken();
  let response: Response;
  try {
    response = await fetch(`/api/room-photos/${id}${thumb ? "/thumb" : ""}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    notifyConnection(false);
    throw new ApiRequestError("Cannot reach the local POS server.", 0);
  }
  notifyConnection(true);
  if (!response.ok) {
    throw new ApiRequestError("Could not load photo", response.status);
  }
  return response.blob();
}

export function fetchGuestRooms(): Promise<{
  settings: GuestViewSettings;
  roomTypes: GuestRoomTypeView[];
}> {
  return apiRequest("/guest-rooms");
}

export function unlockGuestMode(pin: string): Promise<{ ok: boolean }> {
  return apiRequest("/guest-mode/unlock", {
    method: "POST",
    body: JSON.stringify({ pin }),
  });
}

export function fetchGuestViewSettings(): Promise<{
  settings: GuestViewSettings;
}> {
  return apiRequest("/manager/guest-view-settings");
}

export function updateGuestViewSettings(
  body: Partial<GuestViewSettings>,
): Promise<{ settings: GuestViewSettings }> {
  return apiRequest("/owner/guest-view-settings", {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}
