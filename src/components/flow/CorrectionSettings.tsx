import React from "react";
import { useTranslation } from "react-i18next";
import { Check, ShieldCheck, Sparkles } from "lucide-react";
import type { CorrectionLevel } from "@/bindings";
import { useSettings } from "@/hooks/useSettings";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { SettingContainer } from "@/components/ui/SettingContainer";
import { Switch } from "@/components/ui/Switch";

const LEVELS: {
  value: CorrectionLevel;
  titleKey: string;
  descKey: string;
}[] = [
  {
    value: "original",
    titleKey: "flow.formats.correctionOriginal",
    descKey: "flow.formats.correctionOriginalDesc",
  },
  {
    value: "basic",
    titleKey: "flow.formats.correctionBasic",
    descKey: "flow.formats.correctionBasicDesc",
  },
  {
    value: "smart",
    titleKey: "flow.formats.correctionSmart",
    descKey: "flow.formats.correctionSmartDesc",
  },
  {
    value: "advanced",
    titleKey: "flow.formats.correctionAdvanced",
    descKey: "flow.formats.correctionAdvancedDesc",
  },
];

/** Selectable AI correction level and the Preserve My Meaning guard. */
export const CorrectionSettings: React.FC = () => {
  const { t } = useTranslation();
  const { settings, updateSetting } = useSettings();
  const level = settings?.correction_level ?? "smart";
  const preserveMeaning = settings?.preserve_meaning ?? true;

  return (
    <SettingsGroup
      title={t("flow.formats.correctionTitle")}
      description={t("flow.formats.correctionDescription")}
    >
      <div className="grid gap-2 p-3 sm:grid-cols-2">
        {LEVELS.map((option) => {
          const selected = level === option.value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => updateSetting("correction_level", option.value)}
              className={`group relative rounded-xl border p-3 text-left transition-all cursor-pointer ${
                selected
                  ? "border-option-line-strong bg-option-selected shadow-option"
                  : "border-line bg-wash/30 hover:border-option-line hover:bg-wash/60"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-text">
                  {t(option.titleKey)}
                </p>
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full border transition-colors ${
                    selected
                      ? "border-pill-active bg-pill-active text-pill-active-fg"
                      : "border-line text-transparent"
                  }`}
                >
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-ink-2">
                {t(option.descKey)}
              </p>
            </button>
          );
        })}
      </div>
      <SettingContainer
        title={t("flow.formats.preserveMeaning")}
        description={t("flow.formats.preserveMeaningDesc")}
        grouped={true}
      >
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-moss" aria-hidden="true" />
          <Switch
            checked={preserveMeaning}
            onChange={(checked) => updateSetting("preserve_meaning", checked)}
            ariaLabel={t("flow.formats.preserveMeaning")}
          />
        </div>
      </SettingContainer>
      <div className="flex items-start gap-2 px-4 py-3 text-xs text-ink-3">
        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-logo-primary" />
        <span>{t("flow.formats.correctionHint")}</span>
      </div>
    </SettingsGroup>
  );
};

export default CorrectionSettings;
