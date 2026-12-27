import React from "react";
import ReactDOM from "react-dom/client";
import { listen } from "@tauri-apps/api/event";
import RecordingOverlay from "./RecordingOverlay";
import {
  applyTheme,
  getStoredTheme,
  syncThemeFromSettings,
} from "@/lib/utils/theme";
import type { Theme } from "@/bindings";
import "@/i18n";

// A separate webview from the settings window, so the overlay has to set
// `data-theme` on its own document: last-known theme before render (shared
// localStorage) to avoid a flash, reconcile with the persisted setting in case
// the overlay booted first, then follow live changes.
applyTheme(getStoredTheme());
syncThemeFromSettings();
listen<Theme>("theme-changed", (event) => applyTheme(event.payload));

// The overlay floats over other apps, so a stray right-click must not open the
// webview's default menu (Reload, Save as, Print, ...). Kept in dev for Inspect.
if (import.meta.env.PROD) {
  window.addEventListener("contextmenu", (e) => e.preventDefault());
}

// The Windows overlay is built on demand and destroyed when idle. When it is
// built, the startup script carries the state and payload to render at once.
const VALID_STATES = new Set([
  "recording",
  "streaming",
  "transcribing",
  "processing",
  "notice",
  "live_notice",
  "fallback",
]);
const win = window as typeof window & {
  __FLOW_OVERLAY_STATE__?: string;
  __FLOW_OVERLAY_FALLBACK__?: { transcript: string; error: string };
  __FLOW_OVERLAY_NOTICE__?: import("@/bindings").Notice;
};
const initialState =
  win.__FLOW_OVERLAY_STATE__ && VALID_STATES.has(win.__FLOW_OVERLAY_STATE__)
    ? (win.__FLOW_OVERLAY_STATE__ as
        | "recording"
        | "streaming"
        | "transcribing"
        | "processing"
        | "notice"
        | "live_notice"
        | "fallback")
    : undefined;

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <RecordingOverlay
      initialState={initialState}
      initialFallback={win.__FLOW_OVERLAY_FALLBACK__ ?? null}
      initialNotice={win.__FLOW_OVERLAY_NOTICE__ ?? null}
    />
  </React.StrictMode>,
);
