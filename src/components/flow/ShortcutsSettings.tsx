import React from "react";
import { useTranslation } from "react-i18next";
import { useSettings } from "@/hooks/useSettings";
import { ShortcutInput } from "@/components/settings/ShortcutInput";
import { ShortcutActivationSetting } from "@/components/settings/ShortcutActivation";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { PageHeader } from "./PageHeader";

export const ShortcutsSettings: React.FC = () => {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const bindings = settings?.bindings ?? {};
  const bindingIds = Object.keys(bindings);

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-6 animate-[flow-rise_240ms_ease-out]">
      <PageHeader
        sectionKey="sidebar.shortcuts"
        title={t("flow.shortcuts.title")}
        subtitle={t("flow.shortcuts.subtitle")}
      />

      <SettingsGroup title={t("flow.shortcuts.activationTitle")}>
        <ShortcutActivationSetting descriptionMode="tooltip" grouped={true} />
        {bindingIds.map((id) => (
          <ShortcutInput
            key={id}
            shortcutId={id}
            descriptionMode="tooltip"
            grouped={true}
          />
        ))}
      </SettingsGroup>
    </div>
  );
};
