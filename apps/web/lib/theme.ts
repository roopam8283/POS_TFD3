export const THEME_KEY = "pos_theme";
export const ACCENT_KEY = "pos_accent";

export type ThemeName = "light" | "dark";
export type AccentName = "deep-red" | "saffron";

export const ACCENTS: Record<
  AccentName,
  { label: string; value: string; onAccent: string }
> = {
  "deep-red": { label: "Deep red", value: "#9B1B30", onAccent: "#FFFFFF" },
  saffron: { label: "Saffron", value: "#C05621", onAccent: "#FFFFFF" },
};

export const DEFAULT_ACCENT: AccentName = "deep-red";
export const DEFAULT_THEME: ThemeName = "light";

function safeStorage(): Storage | null {
  try {
    if (typeof window === "undefined") {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readTheme(): ThemeName {
  try {
    const value = safeStorage()?.getItem(THEME_KEY);
    return value === "dark" ? "dark" : "light";
  } catch {
    return DEFAULT_THEME;
  }
}

export function readAccent(): AccentName {
  try {
    const value = safeStorage()?.getItem(ACCENT_KEY);
    return value === "saffron" ? "saffron" : DEFAULT_ACCENT;
  } catch {
    return DEFAULT_ACCENT;
  }
}

export function hasSavedTheme(): boolean {
  try {
    return Boolean(safeStorage()?.getItem(THEME_KEY));
  } catch {
    return false;
  }
}

export function writeTheme(theme: ThemeName): void {
  try {
    safeStorage()?.setItem(THEME_KEY, theme);
  } catch {
    // Keep the in-memory theme if storage is blocked.
  }
  applyTheme(theme, readAccent());
}

export function writeAccent(accent: AccentName): void {
  try {
    safeStorage()?.setItem(ACCENT_KEY, accent);
  } catch {
    // Keep the in-memory accent if storage is blocked.
  }
  applyTheme(readTheme(), accent);
}

export function applyTheme(
  theme: ThemeName = readTheme(),
  accent: AccentName = readAccent(),
): void {
  if (typeof document === "undefined") {
    return;
  }
  const root = document.documentElement;
  const preset = ACCENTS[accent] ?? ACCENTS[DEFAULT_ACCENT];
  root.dataset.theme = theme;
  root.style.setProperty("--accent", preset.value);
  root.style.setProperty("--on-accent", preset.onAccent);
}

export function applyKitchenThemeIfNeeded(role: string): void {
  if (role === "kitchen" && !hasSavedTheme()) {
    applyTheme("dark", readAccent());
  }
}
