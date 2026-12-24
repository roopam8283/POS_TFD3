const TOKEN_KEY = "pos_session_token";
export const SESSION_CHANGED_EVENT = "pos-session-changed";

function storage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  return window.sessionStorage;
}

function notifySessionChanged(): void {
  window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
}

export function getSessionToken(): string | null {
  return storage()?.getItem(TOKEN_KEY) ?? null;
}

export function setSessionToken(token: string): void {
  storage()?.setItem(TOKEN_KEY, token);
  if (typeof window !== "undefined") {
    notifySessionChanged();
  }
}

export function clearSessionToken(): void {
  storage()?.removeItem(TOKEN_KEY);
  if (typeof window !== "undefined") {
    notifySessionChanged();
  }
}
