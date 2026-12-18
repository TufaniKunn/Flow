import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { FlowMark } from "./flow/FlowMark";
import { transcribeFiles } from "./settings/history/transcribeFiles";

interface FileDropOverlayProps {
  // Called as files are dropped, to show them in History.
  onDropped: () => void;
}

// Files dropped anywhere on the window are transcribed into History.
export const FileDropOverlay: React.FC<FileDropOverlayProps> = ({
  onDropped,
}) => {
  const { t } = useTranslation();
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const unlisten = getCurrentWebview().onDragDropEvent(async (event) => {
      const { payload } = event;
      if (payload.type === "enter") {
        setDragging(payload.paths.length > 0);
      } else if (payload.type === "leave") {
        setDragging(false);
      } else if (payload.type === "drop") {
        setDragging(false);
        if (payload.paths.length === 0) return;
        // History shows each file while it's read.
        onDropped();
        await transcribeFiles(payload.paths);
      }
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [onDropped]);

  if (!dragging) return null;

  return (
    <div className="fixed inset-0 z-50 p-4 bg-background/75 backdrop-blur-md pointer-events-none">
      <div className="h-full w-full flex flex-col items-center justify-center gap-3 rounded-[28px] border-2 border-dashed border-drop-border bg-card/70 text-center shadow-bento">
        <FlowMark size={46} />
        <p className="text-base font-semibold">
          {t("settings.history.dropTitle")}
        </p>
        <p className="text-sm text-ink-2">
          {t("settings.history.dropDescription")}
        </p>
      </div>
    </div>
  );
};
