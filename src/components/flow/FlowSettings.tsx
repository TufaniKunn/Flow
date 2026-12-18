import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { type } from "@tauri-apps/plugin-os";
import { Check } from "lucide-react";
import { useSettings } from "@/hooks/useSettings";
import { ACCENT_COLORS, applyAccent } from "@/lib/utils/accent";
import { isChinese } from "@/lib/utils/languageSuggestions";
import {
  MicrophoneSelector,
  ChannelSelector,
  MuteWhileRecording,
  AudioFeedback,
  OutputDeviceSelector,
  VolumeSlider,
  AlwaysOnMicrophone,
  PreferredLanguages,
  ChineseScriptSetting,
  PostProcessingToggle,
  HistoryLimit,
  RecordingRetentionPeriodSelector,
  ModelUnloadTimeoutSetting,
  ThemeSelector,
  AppLanguageSelector,
  AdvancedSettings,
  AboutSettings,
} from "@/components/settings";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { SettingContainer } from "@/components/ui/SettingContainer";
import { CorrectionSettings } from "./CorrectionSettings";
import { PageHeader } from "./PageHeader";

type SettingsTab =
  | "appearance"
  | "audio"
  | "ai"
  | "privacy"
  | "performance"
  | "advanced"
  | "about";

const TABS: { id: SettingsTab; labelKey: string }[] = [
  { id: "appearance", labelKey: "flow.settings.tabAppearance" },
  { id: "audio", labelKey: "flow.settings.tabAudio" },
  { id: "ai", labelKey: "flow.settings.tabAi" },
  { id: "privacy", labelKey: "flow.settings.tabPrivacy" },
  { id: "performance", labelKey: "flow.settings.tabPerformance" },
  { id: "advanced", labelKey: "flow.settings.tabAdvanced" },
  { id: "about", labelKey: "flow.settings.tabAbout" },
];

export const FlowSettings: React.FC = () => {
  const { t } = useTranslation();
  const { settings, updateSetting, audioFeedbackEnabled, getSetting } =
    useSettings();
  const [tab, setTab] = useState<SettingsTab>("appearance");
  const isLinux = type() === "linux";
  const speaksChinese =
    (getSetting("spoken_languages") ?? []).some(isChinese) ||
    (getSetting("chinese_script") ?? "as_transcribed") !== "as_transcribed";
  const accent = settings?.accent_color ?? "blue";

  const accentName = (key: string) => {
    switch (key) {
      case "violet":
        return t("flow.settings.accentViolet");
      case "blue":
        return t("flow.settings.accentBlue");
      case "emerald":
        return t("flow.settings.accentEmerald");
      case "amber":
        return t("flow.settings.accentAmber");
      case "slate":
        return t("flow.settings.accentSlate");
      default:
        return t("flow.settings.accentRose");
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-6 animate-[flow-rise_240ms_ease-out]">
      <PageHeader
        sectionKey="sidebar.settings"
        title={t("flow.settings.title")}
      />

      <div className="bento-card inline-flex flex-wrap gap-1 rounded-full p-1.5">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
              tab === item.id
                ? "bg-pill-active text-pill-active-fg shadow-pill"
                : "bg-pill-idle text-pill-idle-fg hover:bg-pill-hover hover:text-pill-hover-fg"
            }`}
          >
            {t(item.labelKey)}
          </button>
        ))}
      </div>

      {tab === "appearance" && (
        <div className="space-y-6">
          <SettingsGroup>
            <ThemeSelector descriptionMode="tooltip" grouped={true} />
            <AppLanguageSelector descriptionMode="tooltip" grouped={true} />
            <SettingContainer
              title={t("flow.settings.accentTitle")}
              description={t("flow.settings.accentDescription")}
              descriptionMode="tooltip"
              grouped={true}
              layout="stacked"
            >
              <div className="flex flex-wrap gap-2">
                {ACCENT_COLORS.map((color) => {
                  const selected = accent === color.key;
                  return (
                    <button
                      key={color.key}
                      type="button"
                      title={accentName(color.key)}
                      aria-label={accentName(color.key)}
                      onClick={() => {
                        applyAccent(color.key);
                        updateSetting("accent_color", color.key);
                      }}
                      className={`accent-swatch flex h-8 w-8 items-center justify-center rounded-full border-2 transition-transform cursor-pointer hover:scale-105 ${
                        selected
                          ? "border-text scale-105"
                          : "border-transparent"
                      }`}
                      style={
                        {
                          "--swatch-light": color.light,
                          "--swatch-dark": color.dark,
                        } as React.CSSProperties
                      }
                    >
                      {selected && (
                        <Check className="h-4 w-4 text-pill-active-fg" />
                      )}
                    </button>
                  );
                })}
              </div>
            </SettingContainer>
          </SettingsGroup>
        </div>
      )}

      {tab === "audio" && (
        <div className="space-y-6">
          <SettingsGroup title={t("settings.sound.title")}>
            <MicrophoneSelector descriptionMode="tooltip" grouped={true} />
            <ChannelSelector descriptionMode="tooltip" grouped={true} />
            <AlwaysOnMicrophone descriptionMode="tooltip" grouped={true} />
            <MuteWhileRecording descriptionMode="tooltip" grouped={true} />
            <AudioFeedback descriptionMode="tooltip" grouped={true} />
            <OutputDeviceSelector
              descriptionMode="tooltip"
              grouped={true}
              disabled={!audioFeedbackEnabled}
            />
            <VolumeSlider disabled={!audioFeedbackEnabled} />
          </SettingsGroup>
          <SettingsGroup title={t("settings.languages.title")}>
            <PreferredLanguages descriptionMode="tooltip" grouped={true} />
            {speaksChinese && (
              <ChineseScriptSetting descriptionMode="tooltip" grouped={true} />
            )}
          </SettingsGroup>
        </div>
      )}

      {tab === "ai" && (
        <div className="space-y-6">
          <SettingsGroup title={t("flow.settings.aiTitle")}>
            <PostProcessingToggle descriptionMode="tooltip" grouped={true} />
          </SettingsGroup>
          <CorrectionSettings />
        </div>
      )}

      {tab === "privacy" && (
        <div className="space-y-6">
          <div className="bento-card-soft p-4">
            <h2 className="text-sm font-semibold text-text">
              {t("flow.settings.privacyTitle")}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-ink-2">
              {t("flow.settings.privacyNote")}
            </p>
          </div>
          <SettingsGroup>
            <HistoryLimit descriptionMode="tooltip" grouped={true} />
            <RecordingRetentionPeriodSelector
              descriptionMode="tooltip"
              grouped={true}
            />
          </SettingsGroup>
        </div>
      )}

      {tab === "performance" && (
        <div className="space-y-6">
          <SettingsGroup>
            <ModelUnloadTimeoutSetting
              descriptionMode="tooltip"
              grouped={true}
            />
          </SettingsGroup>
        </div>
      )}

      {tab === "advanced" && (
        <div className="space-y-6">
          <AdvancedSettings />
        </div>
      )}

      {tab === "about" && <AboutSettings />}
      {isLinux && null}
    </div>
  );
};
