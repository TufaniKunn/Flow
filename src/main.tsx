import React from "react";
import ReactDOM from "react-dom/client";
import { platform } from "@tauri-apps/plugin-os";
import App from "./App";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { installCompatShims } from "./lib/compat";
import {
  applyTheme,
  getStoredTheme,
  syncThemeFromSettings,
} from "./lib/utils/theme";
import {
  applyAccent,
  getStoredAccent,
  syncAccentFromSettings,
} from "./lib/utils/accent";

installCompatShims();

// Pause CSS animations when the window is hidden, minimized or unfocused.
// This cuts wakeups and rendering work while Flow sits in the tray.
const setWindowHidden = (hidden: boolean) => {
  document.documentElement.dataset.windowHidden = hidden ? "true" : "false";
};
if (document.visibilityState === "hidden") setWindowHidden(true);
document.addEventListener("visibilitychange", () => {
  setWindowHidden(document.visibilityState === "hidden");
});
void getCurrentWindow().onFocusChanged(({ payload: focused }) => {
  if (!focused) {
    setWindowHidden(true);
  } else if (document.visibilityState === "visible") {
    setWindowHidden(false);
  }
});

// Set platform before render so CSS can scope per-platform (e.g. scrollbar styles)
document.documentElement.dataset.platform = platform();

// Apply the last-known theme synchronously before render to avoid a flash of
// the wrong palette, then reconcile with the persisted setting once it loads.
applyTheme(getStoredTheme());
syncThemeFromSettings();
applyAccent(getStoredAccent());
syncAccentFromSettings();

// Initialize i18n
import "./i18n";

// Initialize model store (loads models and sets up event listeners)
import { useModelStore } from "./stores/modelStore";
import { useNoticeStore } from "./stores/noticeStore";
import { useTranscriptionJobsStore } from "./stores/transcriptionJobsStore";
useModelStore.getState().initialize();
useTranscriptionJobsStore.getState().initialize();
useNoticeStore.getState().initialize();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
