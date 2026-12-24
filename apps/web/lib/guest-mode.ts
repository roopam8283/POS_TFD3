export const GUEST_MODE_PATH = "/guest-rooms";
export const GUEST_MODE_KEY = "pos_guest_mode";

export function isGuestModePath(path: string): boolean {
  return path === GUEST_MODE_PATH;
}

/** Guest mode may stay only on the guest rooms screen. */
export function shouldBlockGuestNavigation(
  guestModeActive: boolean,
  nextPath: string,
): boolean {
  return guestModeActive && !isGuestModePath(nextPath);
}

export function canLeaveGuestMode(pinAccepted: boolean): boolean {
  return pinAccepted;
}

export function idleExpired(
  lastActivityMs: number,
  nowMs: number,
  idleMinutes: number,
): boolean {
  return nowMs - lastActivityMs >= idleMinutes * 60 * 1000;
}

export function readGuestModeFlag(storage: Pick<Storage, "getItem">): boolean {
  return storage.getItem(GUEST_MODE_KEY) === "1";
}

export function writeGuestModeFlag(
  storage: Pick<Storage, "setItem" | "removeItem">,
  active: boolean,
): void {
  if (active) {
    storage.setItem(GUEST_MODE_KEY, "1");
    return;
  }
  storage.removeItem(GUEST_MODE_KEY);
}

export function readGuestModeActive(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return (
    readGuestModeFlag(window.sessionStorage) ||
    readGuestModeFlag(window.localStorage)
  );
}

export function writeGuestModeActive(active: boolean): void {
  if (typeof window === "undefined") {
    return;
  }
  writeGuestModeFlag(window.sessionStorage, active);
  writeGuestModeFlag(window.localStorage, active);
}

export function homeForRole(role: string): string {
  if (role === "owner" || role === "manager") {
    return "/manager/menu";
  }
  if (role === "waiter") {
    return "/tables";
  }
  if (role === "front_desk") {
    return "/rooms";
  }
  if (role === "cashier") {
    return "/bookings";
  }
  if (role === "kitchen") {
    return "/menu";
  }
  return "/";
}
