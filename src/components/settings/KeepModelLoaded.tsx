import React from "react";
import { useTranslation } from "react-i18next";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { useSettings } from "../../hooks/useSettings";

interface KeepModelLoadedProps {
  descriptionMode?: "inline" | "tooltip";
  grouped?: boolean;
}

/** Keeps the speech model in memory so the next recording starts at once. */
export const KeepModelLoaded: React.FC<KeepModelLoadedProps> = React.memo(
  ({ descriptionMode = "tooltip", grouped = false }) => {
    const { t } = useTranslation();
    const { getSetting, updateSetting, isUpdating } = useSettings();

    const enabled = getSetting("keep_model_loaded") || false;

    return (
      <ToggleSwitch
        checked={enabled}
        onChange={(enabled) => updateSetting("keep_model_loaded", enabled)}
        isUpdating={isUpdating("keep_model_loaded")}
        label={t("flow.settings.keepModelLoadedTitle")}
        description={t("flow.settings.keepModelLoadedDesc")}
        descriptionMode={descriptionMode}
        grouped={grouped}
      />
    );
  },
);
