import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, CheckCircle2, PlugZap, XCircle } from "lucide-react";
import { commands } from "@/bindings";
import { useSettings } from "@/hooks/useSettings";
import { ModelsSettings } from "@/components/settings/models/ModelsSettings";
import { PostProcessingSettingsApi } from "@/components/settings/PostProcessingSettingsApi";
import { PostProcessingToggle } from "@/components/settings/PostProcessingToggle";
import { ShortcutInput } from "@/components/settings/ShortcutInput";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { SettingContainer } from "@/components/ui/SettingContainer";
import { Dropdown } from "@/components/ui/Dropdown";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "./PageHeader";

interface AiModelsSettingsProps {
  onChangeLanguages?: () => void;
}

const PROFILE_KEYS = ["speed", "balanced", "accuracy", "custom"] as const;
type ModelsTab = "speech" | "writing";

export const AiModelsSettings: React.FC<AiModelsSettingsProps> = ({
  onChangeLanguages,
}) => {
  const { t } = useTranslation();
  const { settings, updateSetting } = useSettings();
  const [tab, setTab] = useState<ModelsTab | null>(null);
  const [testing, setTesting] = useState(false);
  const [testState, setTestState] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const providerId = settings?.post_process_provider_id ?? "openai";
  const provider = settings?.post_process_providers?.find(
    (p) => p.id === providerId,
  );
  const model = settings?.post_process_models?.[providerId] ?? "";
  const apiKey = settings?.post_process_api_keys?.[providerId] ?? "";
  const keyOptional =
    providerId === "apple_intelligence" || providerId === "custom";
  const providerReady =
    !!provider && model.trim() !== "" && (keyOptional || apiKey.trim() !== "");
  const aiActive = settings?.post_process_enabled ?? false;
  // Land on writing setup only while it's switched on and still missing
  // details; otherwise the built-in speech models are the page's focus.
  const activeTab: ModelsTab =
    tab ?? (aiActive && !providerReady ? "writing" : "speech");
  const profile = settings?.model_profile ?? "balanced";

  const profileOptions = useMemo(
    () =>
      PROFILE_KEYS.map((key) => ({
        value: key,
        label: t(
          `flow.models.profile${key.charAt(0).toUpperCase()}${key.slice(1)}`,
        ),
      })),
    [t],
  );

  const handleTest = async () => {
    setTesting(true);
    setTestState(null);
    try {
      const result = await commands.testPostProcessProvider(providerId);
      if (result.status === "ok") {
        setTestState({
          ok: true,
          message: t("flow.common.connectionOk", { reply: result.data }),
        });
      } else {
        setTestState({
          ok: false,
          message: t("flow.common.connectionFailed", { error: result.error }),
        });
      }
    } catch (error) {
      setTestState({
        ok: false,
        message: t("flow.common.connectionFailed", {
          error: String(error),
        }),
      });
    } finally {
      setTesting(false);
    }
  };

  const tabClass = (active: boolean) =>
    `rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
      active
        ? "bg-pill-active text-pill-active-fg shadow-pill"
        : "bg-pill-idle text-pill-idle-fg hover:bg-pill-hover hover:text-pill-hover-fg"
    }`;

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[1180px] flex-1 flex-col gap-4">
      <PageHeader
        sectionKey="sidebar.aiModels"
        title={t("flow.models.title")}
        actions={
          <div
            role="tablist"
            aria-label={t("flow.models.title")}
            className="bento-card inline-flex flex-wrap gap-1 rounded-full p-1.5"
          >
            <button
              type="button"
              role="tab"
              id="ai-models-tab-speech"
              aria-selected={activeTab === "speech"}
              aria-controls="ai-models-panel-speech"
              onClick={() => setTab("speech")}
              className={tabClass(activeTab === "speech")}
            >
              {t("settings.models.title")}
            </button>
            <button
              type="button"
              role="tab"
              id="ai-models-tab-writing"
              aria-selected={activeTab === "writing"}
              aria-controls="ai-models-panel-writing"
              onClick={() => setTab("writing")}
              className={tabClass(activeTab === "writing")}
            >
              {t("flow.models.providersTitle")}
            </button>
          </div>
        }
      />

      {activeTab === "speech" ? (
        <div
          role="tabpanel"
          id="ai-models-panel-speech"
          aria-labelledby="ai-models-tab-speech"
          className="flex min-h-0 flex-1 flex-col"
        >
          <ModelsSettings onChangeLanguages={onChangeLanguages} />
        </div>
      ) : (
        <div
          role="tabpanel"
          id="ai-models-panel-writing"
          aria-labelledby="ai-models-tab-writing"
          className="min-h-0 flex-1 space-y-5 overflow-y-auto pb-4"
        >
          {aiActive && !providerReady && (
            <div className="flex items-start gap-3 rounded-[18px] border border-warning/30 bg-warning-wash px-4 py-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-text">
                  {t("flow.models.setupTitle")}
                </p>
                <p className="text-xs leading-relaxed text-ink-2">
                  {t("flow.models.setupDesc")}
                </p>
                <ul className="list-disc space-y-0.5 ps-4 text-xs text-ink-2">
                  <li>{t("flow.models.setupProvider")}</li>
                  <li>{t("flow.models.setupKey")}</li>
                  <li>{t("flow.models.setupModel")}</li>
                </ul>
              </div>
            </div>
          )}

          <SettingsGroup title={t("flow.models.enableAi")}>
            <PostProcessingToggle descriptionMode="tooltip" grouped={true} />
            <ShortcutInput
              shortcutId="transcribe_with_post_process"
              descriptionMode="tooltip"
              grouped={true}
            />
            <SettingContainer
              title={t("flow.models.profileTitle")}
              description={t("flow.models.profileDescription")}
              descriptionMode="tooltip"
              grouped={true}
            >
              <Dropdown
                options={profileOptions}
                selectedValue={
                  PROFILE_KEYS.includes(
                    profile as (typeof PROFILE_KEYS)[number],
                  )
                    ? profile
                    : "balanced"
                }
                onSelect={(value) => updateSetting("model_profile", value)}
              />
            </SettingContainer>
          </SettingsGroup>

          <SettingsGroup
            title={t("flow.models.providersTitle")}
            description={t("flow.models.providersDescription")}
          >
            <PostProcessingSettingsApi />
            <div className="space-y-2 px-4 py-3">
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="md"
                  onClick={handleTest}
                  disabled={testing || !provider || model.trim() === ""}
                >
                  <PlugZap className="me-1.5 h-4 w-4" />
                  {testing
                    ? t("flow.models.testing")
                    : t("flow.models.testConnection")}
                </Button>
              </div>
              {testState && (
                <div
                  className={`flex items-start gap-2 rounded-[14px] border px-3 py-2 text-xs ${
                    testState.ok
                      ? "border-moss/40 bg-moss-wash text-text"
                      : "border-error/40 bg-error-wash text-text"
                  }`}
                >
                  {testState.ok ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-moss" />
                  ) : (
                    <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-error" />
                  )}
                  <span className="break-words">{testState.message}</span>
                </div>
              )}
            </div>
          </SettingsGroup>
        </div>
      )}
    </div>
  );
};
