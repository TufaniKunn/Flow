import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { platform } from "@tauri-apps/plugin-os";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";
import { FlowMark } from "./FlowMark";

/** Custom Flow title bar for the borderless Windows window. */
export const TitleBar: React.FC = () => {
  const { t } = useTranslation();
  const [maximized, setMaximized] = useState(false);
  const [isWindows, setIsWindows] = useState(false);

  useEffect(() => {
    try {
      setIsWindows(platform() === "windows");
    } catch {
      setIsWindows(false);
    }
  }, []);

  useEffect(() => {
    if (!isWindows) return;
    const win = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    win
      .isMaximized()
      .then((value) => !cancelled && setMaximized(value))
      .catch(() => {});
    win
      .onResized(() => {
        win
          .isMaximized()
          .then((value) => !cancelled && setMaximized(value))
          .catch(() => {});
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [isWindows]);

  if (!isWindows) return null;

  const win = getCurrentWindow();

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest("button")) return;
        event.preventDefault();
        win.toggleMaximize().catch(() => {});
      }}
      className="relative z-50 flex h-9 flex-none items-center justify-between border-b border-line/60 bg-background/60 select-none backdrop-blur-xl"
    >
      <div
        data-tauri-drag-region
        className="flex h-full flex-1 items-center gap-2 ps-3 pointer-events-none"
      >
        <FlowMark size={18} />
        {/* eslint-disable-next-line i18next/no-literal-string */}
        <span className="text-[13px] font-semibold tracking-tight text-text">
          Flow
        </span>
      </div>
      <div className="flex h-full items-stretch">
        <button
          type="button"
          aria-label={t("titlebar.minimize")}
          title={t("titlebar.minimize")}
          onClick={() => win.minimize().catch(() => {})}
          className="a-press flex w-11 items-center justify-center text-ink-2 transition-colors hover:bg-wash hover:text-text cursor-pointer"
        >
          <Minus className="h-4 w-4" strokeWidth={1.8} />
        </button>
        <button
          type="button"
          aria-label={
            maximized ? t("titlebar.restore") : t("titlebar.maximize")
          }
          title={maximized ? t("titlebar.restore") : t("titlebar.maximize")}
          onClick={() => win.toggleMaximize().catch(() => {})}
          className="a-press flex w-11 items-center justify-center text-ink-2 transition-colors hover:bg-wash hover:text-text cursor-pointer"
        >
          {maximized ? (
            <Copy className="h-3.5 w-3.5" strokeWidth={1.8} />
          ) : (
            <Square className="h-3.5 w-3.5" strokeWidth={1.8} />
          )}
        </button>
        <button
          type="button"
          aria-label={t("titlebar.close")}
          title={t("titlebar.close")}
          onClick={() => win.close().catch(() => {})}
          className="a-press flex w-11 items-center justify-center text-ink-2 transition-colors hover:bg-[#e81123] hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" strokeWidth={1.8} />
        </button>
      </div>
    </header>
  );
};

export default TitleBar;
