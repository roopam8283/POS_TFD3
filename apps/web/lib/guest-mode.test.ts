import { describe, expect, it } from "vitest";
import {
  canLeaveGuestMode,
  homeForRole,
  idleExpired,
  isGuestModePath,
  shouldBlockGuestNavigation,
} from "./guest-mode";

describe("guest mode lock", () => {
  it("allows only the guest rooms path while guest mode is active", () => {
    expect(isGuestModePath("/guest-rooms")).toBe(true);
    expect(shouldBlockGuestNavigation(true, "/guest-rooms")).toBe(false);
    expect(shouldBlockGuestNavigation(true, "/tables")).toBe(true);
    expect(shouldBlockGuestNavigation(true, "/rooms")).toBe(true);
    expect(shouldBlockGuestNavigation(true, "/manager/menu")).toBe(true);
    expect(shouldBlockGuestNavigation(true, "/orders/abc")).toBe(true);
    expect(shouldBlockGuestNavigation(false, "/tables")).toBe(false);
  });

  it("keeps guest mode closed until the staff PIN succeeds", () => {
    expect(canLeaveGuestMode(false)).toBe(false);
    expect(canLeaveGuestMode(true)).toBe(true);
  });

  it("treats idle timeout as expired after the configured minutes", () => {
    expect(idleExpired(0, 9 * 60 * 1000, 10)).toBe(false);
    expect(idleExpired(0, 10 * 60 * 1000, 10)).toBe(true);
  });

  it("sends each role to its home screen", () => {
    expect(homeForRole("waiter")).toBe("/tables");
    expect(homeForRole("cashier")).toBe("/tables");
    expect(homeForRole("kitchen")).toBe("/menu");
    expect(homeForRole("front_desk")).toBe("/home");
    expect(homeForRole("manager")).toBe("/home");
  });
});
