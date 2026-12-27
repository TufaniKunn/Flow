import React from "react";
import { useTranslation } from "react-i18next";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { useSettings } from "../../hooks/useSettings";

interface UnloadModelOnCloseProps {
  descriptionMode?: "inline" | "tooltip";
  grouped?: boolean;
}

/** Frees the speech model from memory when Flow is closed to the tray. */
export const UnloadModelOnClose: React.FC<UnloadModelOnCloseProps> = React.memo(
  ({ descriptionMode = "tooltip", grouped = false }) => {
    const { t } = useTranslation();
    const { getSetting, updateSetting, isUpdating } = useSettings();

    const enabled = getSetting("unload_model_on_close") ?? true;

    return (
      <ToggleSwitch
        checked={enabled}
        onChange={(enabled) => updateSetting("unload_model_on_close", enabled)}
        isUpdating={isUpdating("unload_model_on_close")}
        label={t("flow.settings.unloadOnCloseTitle")}
        description={t("flow.settings.unloadOnCloseDesc")}
        descriptionMode={descriptionMode}
        grouped={grouped}
      />
    );
  },
);
