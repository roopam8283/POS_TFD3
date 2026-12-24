import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearSessionToken,
  getSessionToken,
  SESSION_CHANGED_EVENT,
  setSessionToken,
} from "./session";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

describe("session token storage", () => {
  const sessionStorage = memoryStorage();
  const localStorage = memoryStorage();

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    vi.stubGlobal("window", {
      sessionStorage,
      localStorage,
      dispatchEvent: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stores the token in sessionStorage and not localStorage", () => {
    setSessionToken("owner-token");
    expect(getSessionToken()).toBe("owner-token");
    expect(sessionStorage.getItem("pos_session_token")).toBe("owner-token");
    expect(localStorage.getItem("pos_session_token")).toBeNull();
  });

  it("clears the token and notifies listeners", () => {
    setSessionToken("owner-token");
    clearSessionToken();
    expect(getSessionToken()).toBeNull();
    expect(window.dispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: SESSION_CHANGED_EVENT }),
    );
  });
});
