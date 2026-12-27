import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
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
  KeepModelLoaded,
  UnloadModelOnClose,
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
  const tabBarRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<
    Partial<Record<SettingsTab, HTMLButtonElement | null>>
  >({});
  const [indicator, setIndicator] = useState({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    ready: false,
  });

  useLayoutEffect(() => {
    const measure = () => {
      const bar = tabBarRef.current;
      const active = tabRefs.current[tab];
      if (!bar || !active) return;
      setIndicator({
        x: active.offsetLeft,
        y: active.offsetTop,
        width: active.offsetWidth,
        height: active.offsetHeight,
        ready: true,
      });
    };
    measure();
    const bar = tabBarRef.current;
    if (!bar) return;
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [tab]);

  // Re-measure once web fonts arrive, so the pill lines up with the labels.
  useEffect(() => {
    let cancelled = false;
    const remeasure = () => {
      if (cancelled) return;
      const active = tabRefs.current[tab];
      if (!active) return;
      setIndicator((prev) => ({
        ...prev,
        x: active.offsetLeft,
        y: active.offsetTop,
        width: active.offsetWidth,
        height: active.offsetHeight,
        ready: true,
      }));
    };
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    fonts?.ready?.then(remeasure);
    return () => {
      cancelled = true;
    };
  }, [tab]);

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

      <div
        ref={tabBarRef}
        className="bento-card relative inline-flex flex-wrap gap-1 rounded-full p-1.5"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute start-0 top-0 z-0 rounded-full bg-pill-active shadow-pill"
          style={{
            width: indicator.width,
            height: indicator.height,
            opacity: indicator.ready ? 1 : 0,
            transform: `translate3d(${indicator.x}px, ${indicator.y}px, 0)`,
            transition:
              "transform var(--a-dur-4) var(--a-ease-spring), width var(--a-dur-3) var(--a-ease-out), height var(--a-dur-3) var(--a-ease-out), opacity var(--a-dur-2) var(--a-ease-out)",
          }}
        />
        {TABS.map((item) => (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[item.id] = el;
            }}
            type="button"
            onClick={() => setTab(item.id)}
            className={`a-press relative z-10 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
              tab === item.id
                ? "text-pill-active-fg"
                : "bg-pill-idle text-pill-idle-fg hover:bg-pill-hover hover:text-pill-hover-fg"
            }`}
          >
            {t(item.labelKey)}
          </button>
        ))}
      </div>

      {tab === "appearance" && (
        <div key="appearance" className="flow-tab-panel-enter space-y-6">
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
                      className={`a-press accent-swatch flex h-8 w-8 items-center justify-center rounded-full border-2 transition-transform cursor-pointer hover:scale-105 ${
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
        <div key="audio" className="flow-tab-panel-enter space-y-6">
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
        <div key="ai" className="flow-tab-panel-enter space-y-6">
          <SettingsGroup title={t("flow.settings.aiTitle")}>
            <PostProcessingToggle descriptionMode="tooltip" grouped={true} />
          </SettingsGroup>
          <CorrectionSettings />
        </div>
      )}

      {tab === "privacy" && (
        <div key="privacy" className="flow-tab-panel-enter space-y-6">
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
        <div key="performance" className="flow-tab-panel-enter space-y-6">
          <SettingsGroup>
            <KeepModelLoaded descriptionMode="tooltip" grouped={true} />
            <UnloadModelOnClose descriptionMode="tooltip" grouped={true} />
            <ModelUnloadTimeoutSetting
              descriptionMode="tooltip"
              grouped={true}
            />
          </SettingsGroup>
        </div>
      )}

      {tab === "advanced" && (
        <div key="advanced" className="flow-tab-panel-enter space-y-6">
          <AdvancedSettings />
        </div>
      )}

      {tab === "about" && (
        <div key="about" className="flow-tab-panel-enter">
          <AboutSettings />
        </div>
      )}
      {isLinux && null}
    </div>
  );
};
