import { commands } from "@/bindings";

/** Accent color choices for the Flow interface. */
export interface AccentColor {
  key: string;
  /** Light-theme accent. */
  light: string;
  /** Dark-theme accent. */
  dark: string;
}

export const ACCENT_COLORS: AccentColor[] = [
  { key: "blue", light: "#2563eb", dark: "#60a5fa" },
  { key: "violet", light: "#7c3aed", dark: "#a78bfa" },
  { key: "emerald", light: "#059669", dark: "#34d399" },
  { key: "amber", light: "#d97706", dark: "#fbbf24" },
  { key: "slate", light: "#475569", dark: "#94a3b8" },
  { key: "rose", light: "#e11d48", dark: "#fb7185" },
];

const STORAGE_KEY = "flow.accent";

/** Apply an accent color key to the document root and persist it locally. */
export const applyAccent = (key: string): void => {
  const accent = ACCENT_COLORS.find((c) => c.key === key) ?? ACCENT_COLORS[0];
  const root = document.documentElement;
  // Theme.css picks the light or dark accent from these two variables, so the
  // accent follows the theme without re-running this on every theme change.
  root.style.setProperty("--flow-accent-light", accent.light);
  root.style.setProperty("--flow-accent-dark", accent.dark);
  try {
    localStorage.setItem(STORAGE_KEY, accent.key);
  } catch {
    // localStorage can be unavailable; the setting still persists in Rust.
  }
};

export const getStoredAccent = (): string => {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "blue";
  } catch {
    return "blue";
  }
};

export const syncAccentFromSettings = async (): Promise<void> => {
  try {
    const result = await commands.getAppSettings();
    if (result.status === "ok") {
      applyAccent(result.data.accent_color ?? "blue");
    }
  } catch (e) {
    console.warn("Failed to sync accent color:", e);
  }
};
